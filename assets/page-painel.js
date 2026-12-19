/* Dungeon Co. • Painel executivo */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, section, chart, chartBox, sum, today, ym, addMonths, monthLabel, fmtDate } = D;

  let st = {}, data = {}, userObj = null, notionState = { loading: true, err: '', data: null };

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  D.boot(async (user) => {
    userObj = user;
    const app = document.getElementById('app');
    mount(app,
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Dungeon Co.'), h('p', { class: 'muted' }, 'Carregando visão da operação…'))));

    const [s, many] = await Promise.all([
      D.settings.get('dungeon'),
      D.api('listMany', { cols: ['caixa', 'estoque', 'orcamentos'] })
    ]);
    st = DC.withDefaults(s);
    data = many.data || {};
    document.addEventListener('themechange', () => render());
    render();

    try {
      const [banc, cal, tar] = await Promise.all([
        D.api('notionQuery', { db: 'bancada' }),
        D.api('notionQuery', { db: 'calendario' }),
        D.api('notionQuery', { db: 'tarefas' })
      ]);
      notionState = { loading: false, err: '', data: { banc, cal, tar } };
    } catch (e) {
      notionState = { loading: false, err: e.message || 'Notion indisponível.', data: null };
    }
    render();
  });

  function render() {
    const app = document.getElementById('app');
    const caixa = data.caixa || [];
    const estoque = data.estoque || [];
    const orcamentos = data.orcamentos || [];
    const mes = ym(today());
    const r = DC.resultado(DC.doMes(caixa, mes), st);
    const souJulia = /julia/i.test((userObj && userObj.email) || '');
    const eu = souJulia ? r.julia : r.vinicius;
    const baixos = estoque.filter((e) => Number(e.minimo) && Number(e.quantidade) <= Number(e.minimo));
    const aprovados = orcamentos.filter((o) => o.status === 'Aprovado');

    // Taxa de falha real do mês (de st.impressoes)
    const impMes = (Array.isArray(st.impressoes) ? st.impressoes : []).filter((x) => ym(x.data) === mes);
    const gOk = sum(impMes.filter((x) => x.status !== 'PERDIDO'), (x) => x.peso);
    const gPerd = sum(impMes.filter((x) => x.status === 'PERDIDO'), (x) => x.peso);
    const taxaFalhaMes = (gOk + gPerd) > 0 ? gPerd / (gOk + gPerd) : null;

    const meses = Array.from({ length: 6 }, (_, i) => addMonths(mes, i - 5));
    const box = chartBox(250);
    const temPessoal = userObj && Array.isArray(userObj.roles) && userObj.roles.includes('personal');

    let prodBody;
    if (notionState.loading) {
      prodBody = h('p', { class: 'muted' }, 'Carregando Notion…');
    } else if (notionState.err) {
      prodBody = h('p', { class: 'muted' }, notionState.err);
    } else {
      const { banc, cal, tar } = notionState.data;
      const ativos = banc.pages.filter((p) => p.values['Etapa Atual'] && p.values['Etapa Atual'] !== 'Finalizado');
      const lim = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
      const posts = cal.pages.filter((p) => p.values['Data de Postagem'] && p.values['Data de Postagem'] >= today() && p.values['Data de Postagem'] <= lim)
        .sort((a, b) => a.values['Data de Postagem'].localeCompare(b.values['Data de Postagem']));
      const abertas = tar.pages.filter((p) => p.values.Status !== 'Feito');
      prodBody = h('div', { class: 'grid', style: 'gap:12px' },
        h('div', { class: 'grid g3' },
          kpi('Peças na bancada', String(ativos.length), '', ativos.length ? 'accent' : ''),
          kpi('Posts em 14 dias', String(posts.length)),
          kpi('Tarefas abertas', String(abertas.length), '', abertas.length ? 'warn' : 'ok')),
        posts.length
          ? h('div', {}, posts.slice(0, 5).map((p) => h('div', { class: 'list-item' },
            h('span', { class: 'tag info' }, fmtDate(p.values['Data de Postagem'])),
            h('span', {}, p.values['Título / Gancho do Vídeo'] || '(sem título)'))))
          : h('p', { class: 'muted small', style: 'margin:0' }, 'Nenhum post agendado para os próximos 14 dias.'));
    }

    mount(app,
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Dungeon Co.'),
          h('p', { class: 'muted' }, monthLabel(mes) + ' • visão da operação, caixa, produção e oficina 3D')),
        h('div', { class: 'row' },
          temPessoal ? h('a', { class: 'btn ghost sm', href: '/personal/' }, 'Pessoal ↗') : null,
          h('a', { class: 'btn sm', href: 'orcamento/' }, 'Nova cotação'))),
      h('div', { class: 'grid g4' },
        kpi('Entradas no mês', brl(r.entradas), aprovados.length ? aprovados.length + ' orçamentos aprovados (' + brl(sum(aprovados, (o) => o.precoFinal || o.precoDireto)) + ')' : 'vendas e encomendas', 'accent'),
        kpi('Saídas no mês', brl(r.saidas), 'sem contar repasses'),
        kpi('Lucro operacional', brl(r.lucro), r.entradas > 0 ? 'margem ' + pct(r.lucro / r.entradas) : '', r.lucro >= 0 ? 'ok' : 'err'),
        kpi('Sua parte a receber', brl(Math.max(0, eu.direito - eu.repassado)), 'direito ' + brl(eu.direito) + ' • recebido ' + brl(eu.repassado), eu.direito > eu.repassado ? 'warn' : 'ok')),
      h('div', { class: 'grid g2' },
        section('Caixa · últimos 6 meses', [h('a', { class: 'btn ghost sm', href: 'caixa/' }, 'Abrir caixa →')], box),
        section('Produção agora (Notion)', [h('a', { class: 'btn ghost sm', href: 'producao/' }, 'Abrir produção →')], prodBody)),
      h('div', { class: 'grid g2' },
        section('Oficina 3D · Estoque e impressões', [h('a', { class: 'btn ghost sm', href: 'orcamento/#impressoes' }, 'Impressões →'), h('a', { class: 'btn ghost sm', href: 'orcamento/#estoque' }, 'Estoque →')],
          h('div', { class: 'kv-grid', style: 'margin-bottom:12px' },
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Materiais em estoque'), h('div', { class: 'v' }, String(estoque.length)), h('div', { class: 'sub-cell' }, baixos.length ? baixos.length + ' abaixo do mínimo' : 'todos acima do mínimo')),
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Impressões em ' + monthLabel(mes)), h('div', { class: 'v' }, String(impMes.length)), h('div', { class: 'sub-cell' }, taxaFalhaMes !== null ? 'taxa de falha: ' + pct(taxaFalhaMes, 1) : 'sem registros neste mês'))),
          baixos.length
            ? baixos.map((e) => h('div', { class: 'list-item' },
              h('b', {}, e.item),
              h('span', { class: 'spacer' }),
              h('span', { class: 'tag warn' }, e.quantidade + ' ' + (e.unidade || '') + ' (mín. ' + e.minimo + ')')))
            : h('p', { class: 'muted small', style: 'margin:0' }, 'Nenhum material abaixo do estoque mínimo.')),
        section('Atalhos rápidos', null,
          h('div', { class: 'row', style: 'gap:8px' },
            h('a', { class: 'btn sm', href: 'orcamento/' }, 'Calculadora 3D'),
            h('a', { class: 'btn ghost sm', href: 'orcamento/#impressoes' }, 'Registrar impressão'),
            h('a', { class: 'btn ghost sm', href: 'caixa/' }, 'Lançar no caixa'),
            h('a', { class: 'btn ghost sm', href: 'producao/' }, 'Bancada Notion'),
            userObj && Array.isArray(userObj.roles) && userObj.roles.includes('fiscal') ? h('a', { class: 'btn ghost sm', href: 'fiscal/' }, 'Fiscal (MEI)') : null),
          st.obsSocios ? h('div', { class: 'banner', style: 'margin-top:12px' }, st.obsSocios) : null)));

    const res = meses.map((m) => DC.resultado(DC.doMes(caixa, m), st));
    chart(box.querySelector('canvas'), {
      type: 'bar',
      money: true,
      data: {
        labels: meses.map(monthLabel),
        datasets: [
          { label: 'Entradas', data: res.map((x) => x.entradas), borderRadius: 5 },
          { label: 'Saídas', data: res.map((x) => x.saidas), borderRadius: 5 },
          { label: 'Lucro', data: res.map((x) => x.lucro), type: 'line' }
        ]
      }
    });
  }
})();
