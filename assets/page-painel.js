/* Dungeon Co. • Painel executivo (alertas de filamento + análise mensal de produtos, materiais e foco) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, table, section, chart, chartBox, sum, today, ym, addMonths, monthLabel, fmtDate } = D;

  let st = {}, data = {}, userObj = null;
  let analisePeriodo = ym(today()); // 'YYYY-MM' | '90d' | 'all'
  let notionState = { loading: true, err: '', data: null };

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

  function filtrarPeriodo(arr, dateKey, periodo) {
    if (periodo === 'all') return arr;
    if (periodo === '90d') {
      const lim = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
      return arr.filter((x) => String(x[dateKey] || '') >= lim);
    }
    return arr.filter((x) => ym(x[dateKey]) === periodo);
  }

  function render() {
    const app = document.getElementById('app');
    const caixa = data.caixa || [];
    const estoque = data.estoque || [];
    const orcamentos = data.orcamentos || [];
    const impressoes = Array.isArray(st.impressoes) ? st.impressoes : [];
    const mes = ym(today());
    const r = DC.resultado(DC.doMes(caixa, mes), st);
    const souJulia = /julia/i.test((userObj && userObj.email) || '');
    const eu = souJulia ? r.julia : r.vinicius;

    // Alertas de falta de filamento / resina / materiais
    const zerados = estoque.filter((e) => (Number(e.quantidade) || 0) <= 0);
    const baixos = estoque.filter((e) => (Number(e.quantidade) || 0) > 0 && Number(e.minimo) > 0 && Number(e.quantidade) <= Number(e.minimo));
    const criticos = zerados.concat(baixos);
    const aprovados = orcamentos.filter((o) => o.status === 'Aprovado');

    const alertaEstoque = criticos.length
      ? h('div', { class: 'banner ' + (zerados.length ? 'err' : 'warn'), style: 'display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap' },
        h('div', {},
          h('b', {}, zerados.length
            ? 'Alerta de estoque zerado (' + zerados.length + ' ' + (zerados.length === 1 ? 'material' : 'materiais') + '): '
            : 'Filamento / material acabando (' + baixos.length + ' abaixo do mínimo): '),
          criticos.map((e) => e.item + ' (' + (e.quantidade ?? 0) + (e.unidade || '') + (e.minimo ? '/mín. ' + e.minimo : '') + ')').join(' · ')),
        h('a', { class: 'btn sm', href: 'orcamento/#estoque' }, 'Repor no estoque →'))
      : null;

    // Produção (Notion)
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

    // --- Análise Mensal (Produtos, Materiais, Canais e Dicas) ---
    const mesesDisp = Array.from(new Set(
      caixa.map((x) => ym(x.data))
        .concat(orcamentos.map((x) => ym(x.data)))
        .concat(impressoes.map((x) => ym(x.data)))
        .concat([mes])
    )).filter(Boolean).sort().reverse();

    const cxPer = filtrarPeriodo(caixa, 'data', analisePeriodo);
    const orcPer = filtrarPeriodo(orcamentos, 'data', analisePeriodo);
    const impPer = filtrarPeriodo(impressoes, 'data', analisePeriodo);
    const rPer = DC.resultado(cxPer, st);

    // Produtos / peças que mais saem (orçamentos aprovados/entregues + vendas no caixa)
    const prodMap = {};
    orcPer.filter((o) => o.status === 'Aprovado' || o.status === 'Entregue').forEach((o) => {
      const k = String(o.peca || 'Peça').trim();
      if (!prodMap[k]) prodMap[k] = { nome: k, qtd: 0, receita: 0, custo: 0, material: o.material || '' };
      prodMap[k].qtd += Math.max(1, Number(o.qtdPecas) || 1);
      prodMap[k].receita += Number(o.precoFinal || o.precoDireto) || 0;
      prodMap[k].custo += Number(o.custo) || 0;
    });
    if (!Object.keys(prodMap).length) {
      cxPer.filter((x) => x.tipo === 'Entrada' && x.categoria !== 'Aporte').forEach((x) => {
        const k = String(x.descricao || x.categoria || 'Venda').trim();
        if (!prodMap[k]) prodMap[k] = { nome: k, qtd: 0, receita: 0, custo: 0, material: '' };
        prodMap[k].qtd += 1;
        prodMap[k].receita += Number(x.valor) || 0;
      });
    }
    const topProds = Object.values(prodMap).sort((a, b) => b.receita - a.receita || b.qtd - a.qtd).slice(0, 6);

    // Materiais mais usados e perdas
    const matMap = {};
    impPer.forEach((im) => {
      const k = String(im.material || 'Não informado').trim();
      if (!matMap[k]) matMap[k] = { material: k, prints: 0, gOk: 0, gPerd: 0, rTotal: 0 };
      matMap[k].prints += 1;
      matMap[k].rTotal += Number(im.custoMaterial) || 0;
      if (im.status === 'PERDIDO') matMap[k].gPerd += Number(im.peso) || 0;
      else matMap[k].gOk += Number(im.peso) || 0;
    });
    const topMats = Object.values(matMap).sort((a, b) => (b.gOk + b.gPerd) - (a.gOk + a.gPerd)).slice(0, 6);
    const totalGOk = sum(impPer.filter((x) => x.status !== 'PERDIDO'), (x) => x.peso);
    const totalGPerd = sum(impPer.filter((x) => x.status === 'PERDIDO'), (x) => x.peso);
    const falhaReal = (totalGOk + totalGPerd) > 0 ? totalGPerd / (totalGOk + totalGPerd) : null;

    // Canais de entrada e funil de orçamentos
    const canalMap = {};
    cxPer.filter((x) => x.tipo === 'Entrada' && x.categoria !== 'Aporte').forEach((x) => {
      const c = x.canal || x.categoria || 'Direto';
      canalMap[c] = (canalMap[c] || 0) + (Number(x.valor) || 0);
    });
    const topCanal = Object.entries(canalMap).sort((a, b) => b[1] - a[1])[0];
    const orcFechados = orcPer.filter((o) => o.status === 'Aprovado' || o.status === 'Entregue').length;
    const orcAbertos = orcPer.filter((o) => o.status === 'Orçado').length;
    const taxaConv = orcPer.length ? orcFechados / orcPer.length : null;
    const taxaFalhaCfg = Number((st.calc && st.calc.taxaFalha) ?? 10);

    // Dicas instantâneas automáticas baseadas nos dados
    const dicas = [];
    if (criticos.length) {
      dicas.push('Reposição urgente: ' + criticos.map((e) => e.item).slice(0, 3).join(', ') + ' estão zerados ou abaixo do mínimo.');
    }
    if (falhaReal !== null && falhaReal * 100 > taxaFalhaCfg) {
      dicas.push('Sua taxa de falha real (' + pct(falhaReal, 1) + ') está acima dos ' + taxaFalhaCfg + '% usados na calculadora — revise calibração/fatiamento ou suba a taxa na calculadora.');
    }
    if (orcAbertos > 0) {
      dicas.push('Há ' + orcAbertos + (orcAbertos === 1 ? ' orçamento aguardando' : ' orçamentos aguardando') + ' resposta do cliente — vale fazer follow-up antes que esfrie.');
    }
    if (topMats[0]) {
      dicas.push('Material mais demandado no período: ' + topMats[0].material + ' (' + Math.round(topMats[0].gOk + topMats[0].gPerd) + 'g) — garanta sempre 1 rolo/litro reserva.');
    }
    if (topCanal) {
      dicas.push('Canal com maior faturamento: ' + topCanal[0] + ' (' + brl(topCanal[1]) + ').');
    }
    if (!dicas.length) {
      dicas.push('Registre vendas no Caixa, cotações em Orçamentos e prints em Impressões & Perdas para destravar insights automáticos de produto, material e margem.');
    }

    const aiBox = h('div', { class: 'ai-box' },
      h('p', { class: 'muted', style: 'margin:0' }, 'Clique em "Gerar análise com IA" para cruzar Caixa, Orçamentos, Impressões/Perdas, Estoque e Notion e receber recomendações práticas sobre o que priorizar no próximo mês.'));

    const periodoLabel = analisePeriodo === 'all' ? 'Todo o histórico' : analisePeriodo === '90d' ? 'Últimos 90 dias' : monthLabel(analisePeriodo);
    const meses6 = Array.from({ length: 6 }, (_, i) => addMonths(mes, i - 5));
    const box = chartBox(250);
    const temPessoal = userObj && Array.isArray(userObj.roles) && userObj.roles.includes('personal');

    mount(app,
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Dungeon Co.'),
          h('p', { class: 'muted' }, monthLabel(mes) + ' • operação, caixa, produção, estoque e inteligência mensal')),
        h('div', { class: 'row' },
          temPessoal ? h('a', { class: 'btn ghost sm', href: '/personal/' }, 'Pessoal ↗') : null,
          h('a', { class: 'btn sm', href: 'orcamento/' }, 'Nova cotação'))),
      alertaEstoque,
      h('div', { class: 'grid g4' },
        kpi('Entradas no mês', brl(r.entradas), aprovados.length ? aprovados.length + ' orçamentos aprovados (' + brl(sum(aprovados, (o) => o.precoFinal || o.precoDireto)) + ')' : 'vendas e encomendas', 'accent'),
        kpi('Saídas no mês', brl(r.saidas), 'sem contar repasses'),
        kpi('Lucro operacional', brl(r.lucro), r.entradas > 0 ? 'margem ' + pct(r.lucro / r.entradas) : '', r.lucro >= 0 ? 'ok' : 'err'),
        kpi('Sua parte a receber', brl(Math.max(0, eu.direito - eu.repassado)), 'direito ' + brl(eu.direito) + ' • recebido ' + brl(eu.repassado), eu.direito > eu.repassado ? 'warn' : 'ok')),
      h('div', { class: 'grid g2' },
        section('Caixa · últimos 6 meses', [h('a', { class: 'btn ghost sm', href: 'caixa/' }, 'Abrir caixa →')], box),
        section('Produção agora (Notion)', [h('a', { class: 'btn ghost sm', href: 'producao/' }, 'Abrir produção →')], prodBody)),
      section('Análise mensal · Produtos, Materiais e Foco (' + periodoLabel + ')', [
        h('select', { style: 'width:auto', onchange: (e) => { analisePeriodo = e.target.value; render(); } },
          [h('option', { value: '90d', selected: analisePeriodo === '90d' }, 'Últimos 90 dias'),
            h('option', { value: 'all', selected: analisePeriodo === 'all' }, 'Todo o histórico')]
            .concat(mesesDisp.map((m) => h('option', { value: m, selected: analisePeriodo === m }, monthLabel(m))))),
        h('button', { class: 'btn sm', type: 'button', onclick: () => gerarAnaliseIA(aiBox, periodoLabel, { rPer, topProds, topMats, falhaReal, canalMap, orcPer, criticos }) }, 'Gerar análise com IA')
      ],
        h('div', { class: 'kv-grid', style: 'margin-bottom:14px' },
          h('div', { class: 'kv-box' },
            h('div', { class: 'k' }, 'Produto / venda destaque'),
            h('div', { class: 'v' }, topProds[0] ? topProds[0].nome : '—'),
            h('div', { class: 'sub-cell' }, topProds[0] ? topProds[0].qtd + ' un. · ' + brl(topProds[0].receita) : 'sem vendas no período')),
          h('div', { class: 'kv-box' },
            h('div', { class: 'k' }, 'Material mais usado'),
            h('div', { class: 'v' }, topMats[0] ? topMats[0].material : '—'),
            h('div', { class: 'sub-cell' }, topMats[0] ? Math.round(topMats[0].gOk + topMats[0].gPerd) + 'g · ' + brl(topMats[0].rTotal) : 'sem impressões registradas')),
          h('div', { class: 'kv-box' },
            h('div', { class: 'k' }, 'Conversão de orçamentos'),
            h('div', { class: 'v' }, taxaConv !== null ? pct(taxaConv) : '—'),
            h('div', { class: 'sub-cell' }, orcPer.length ? orcFechados + ' fechados de ' + orcPer.length + (orcAbertos ? ' · ' + orcAbertos + ' abertos' : '') : 'sem cotações no período')),
          h('div', { class: 'kv-box' },
            h('div', { class: 'k' }, 'Taxa de falha real / Canal topo'),
            h('div', { class: 'v' }, falhaReal !== null ? pct(falhaReal, 1) : (topCanal ? topCanal[0] : '—')),
            h('div', { class: 'sub-cell' }, (falhaReal !== null && topCanal ? 'canal: ' + topCanal[0] + ' (' + brl(topCanal[1]) + ')' : (criticos.length ? criticos.length + ' materiais em alerta' : 'estoque OK'))) )),
        h('div', { class: 'grid g2', style: 'margin-bottom:14px' },
          h('div', {},
            h('div', { class: 'split-heading' }, h('h3', {}, 'Produtos que mais saem')),
            table([
              { key: 'nome', label: 'Produto / Peça' },
              { key: 'qtd', label: 'Qtd', align: 'right' },
              { key: 'receita', label: 'Receita', align: 'right', fmt: brl }
            ], topProds, { empty: 'Nenhuma venda/orçamento fechado neste período.' })),
          h('div', {},
            h('div', { class: 'split-heading' }, h('h3', {}, 'Consumo e perdas por material')),
            table([
              { key: 'material', label: 'Material' },
              { key: 'gOk', label: 'Usado', align: 'right', fmt: (v) => Math.round(v) + 'g' },
              { key: 'gPerd', label: 'Perda', align: 'right', render: (x) => x.gPerd ? h('span', { class: 'tag warn' }, Math.round(x.gPerd) + 'g') : '0g' }
            ], topMats, { empty: 'Nenhuma impressão registrada neste período.' }))),
        h('div', { class: 'banner', style: 'margin-bottom:12px' },
          h('b', {}, 'Pontos de atenção: '),
          dicas.join(' ')),
        aiBox));

    const res = meses6.map((m) => DC.resultado(DC.doMes(caixa, m), st));
    chart(box.querySelector('canvas'), {
      type: 'bar',
      money: true,
      data: {
        labels: meses6.map(monthLabel),
        datasets: [
          { label: 'Entradas', data: res.map((x) => x.entradas), borderRadius: 5 },
          { label: 'Saídas', data: res.map((x) => x.saidas), borderRadius: 5 },
          { label: 'Lucro', data: res.map((x) => x.lucro), type: 'line' }
        ]
      }
    });
  }

  function gerarAnaliseIA(box, periodoLabel, ctx) {
    const estoque = data.estoque || [];
    const bancAtivos = notionState.data ? notionState.data.banc.pages.map((p) => p.values['Peça'] + ' (' + (p.values['Etapa Atual'] || '?') + ')') : [];
    const prompt = [
      'Você é um consultor de negócios especializado em estúdios de impressão 3D, pintura artesanal e vendas online/RPG (Dungeon Co.).',
      'Responda em português do Brasil, de forma objetiva e acionável, sem inventar números que não estejam nos dados abaixo.',
      '',
      'PERÍODO ANALISADO: ' + periodoLabel,
      'FINANCEIRO: Entradas ' + brl(ctx.rPer.entradas) + ' | Saídas ' + brl(ctx.rPer.saidas) + ' | Lucro operacional ' + brl(ctx.rPer.lucro),
      'CANAIS DE VENDA: ' + (Object.entries(ctx.canalMap).map(([k, v]) => k + '=' + brl(v)).join(', ') || 'nenhum registrado'),
      'PRODUTOS QUE MAIS SAEM: ' + (ctx.topProds.map((p) => p.nome + ' (' + p.qtd + ' un., receita ' + brl(p.receita) + (p.custo ? ', custo ' + brl(p.custo) : '') + ')').join('; ') || 'nenhum'),
      'ORÇAMENTOS NO PERÍODO: ' + ctx.orcPer.length + ' total (' + ctx.orcPer.filter((o) => o.status === 'Entregue').length + ' entregues, ' + ctx.orcPer.filter((o) => o.status === 'Aprovado').length + ' aprovados, ' + ctx.orcPer.filter((o) => o.status === 'Orçado').length + ' abertos, ' + ctx.orcPer.filter((o) => o.status === 'Recusado').length + ' recusados)',
      'MATERIAIS USADOS / PERDAS: ' + (ctx.topMats.map((m) => m.material + ': OK ' + Math.round(m.gOk) + 'g, Perdido ' + Math.round(m.gPerd) + 'g, custo ' + brl(m.rTotal)).join('; ') || 'nenhuma impressão registrada'),
      'TAXA DE FALHA REAL: ' + (ctx.falhaReal !== null ? pct(ctx.falhaReal, 1) : 'sem dados'),
      'ESTOQUE CRÍTICO / EM FALTA: ' + (ctx.criticos.map((e) => e.item + ' (' + (e.quantidade ?? 0) + (e.unidade || '') + ', mín. ' + (e.minimo || 0) + ')').join('; ') || 'nenhum'),
      'ESTOQUE TOTAL: ' + estoque.map((e) => e.item + '=' + (e.quantidade ?? 0) + (e.unidade || '')).join('; '),
      'BANCADA DE PINTURA (NOTION): ' + (bancAtivos.slice(0, 15).join('; ') || 'sem dados'),
      '',
      'ENTREGUE A ANÁLISE EM 4 BLOCOS PRÁTICOS:',
      '1. Produtos e materiais que mais performam (o que dá mais saída/margem e vale escalar).',
      '2. Gargalos, estoque e desperdícios (filamentos/resinas em risco, perdas de impressão, funil de orçamentos).',
      '3. No que focar nas próximas 4 semanas (3 a 4 ações priorizadas de catálogo, precificação e produção).',
      '4. Sugestão prática de conteúdo/canal para puxar os produtos mais rentáveis.'
    ].join('\n');
    D.askAI(prompt, box);
  }
})();
