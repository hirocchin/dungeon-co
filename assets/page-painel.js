/* Dungeon Co. • Painel */
(function () {
  const D = Dash;
  const { h, brl, kpi, section, chart, chartBox, today, ym, addMonths, monthLabel, fmtDate } = D;

  D.boot(async (user) => {
    const app = document.getElementById('app');
    app.replaceChildren(h('div', { class: 'page-head' }, h('h1', {}, 'Dungeon Co.')), h('p', { class: 'muted' }, 'Carregando…'));
    const [st, many] = await Promise.all([D.settings.get('dungeon'), D.api('listMany', { cols: ['caixa', 'estoque'] })]);
    const caixa = many.data.caixa || [];
    const mes = ym(today());
    const r = DC.resultado(DC.doMes(caixa, mes), st);
    const souJulia = /julia/i.test(user.email);
    const eu = souJulia ? r.julia : r.vinicius;
    const baixos = (many.data.estoque || []).filter((e) => Number(e.minimo) && Number(e.quantidade) <= Number(e.minimo));
    const meses = Array.from({ length: 6 }, (_, i) => addMonths(mes, i - 5));
    const box = chartBox(260);
    const prod = h('div', {}, h('p', { class: 'muted' }, 'Carregando Notion…'));

    app.replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Dungeon Co.'), h('p', { class: 'muted' }, monthLabel(mes) + ' • visão da operação'))),
      h('div', { class: 'grid g4' },
        kpi('Entradas no mês', brl(r.entradas)),
        kpi('Saídas no mês', brl(r.saidas), 'sem contar repasses'),
        kpi('Lucro operacional', brl(r.lucro), '', r.lucro >= 0 ? 'ok' : 'err'),
        kpi('Sua parte a receber', brl(Math.max(0, eu.direito - eu.repassado)), 'direito ' + brl(eu.direito) + ' • recebido ' + brl(eu.repassado))),
      h('div', { class: 'grid g2' },
        section('Últimos 6 meses', [h('a', { class: 'btn ghost sm', href: 'caixa/' }, 'Abrir caixa')], box),
        section('Produção agora', [h('a', { class: 'btn ghost sm', href: 'producao/' }, 'Abrir produção')], prod)),
      baixos.length ? section('Estoque baixo', [h('a', { class: 'btn ghost sm', href: 'orcamento/#estoque' }, 'Ver estoque')],
        baixos.map((e) => h('div', { class: 'list-item' }, h('b', {}, e.item), h('span', { class: 'spacer' }), h('span', { class: 'tag warn' }, e.quantidade + ' ' + (e.unidade || '') + ' (mín. ' + e.minimo + ')')))) : null);

    const res = meses.map((m) => DC.resultado(DC.doMes(caixa, m), st));
    chart(box.querySelector('canvas'), { type: 'bar', money: true, data: { labels: meses.map(monthLabel), datasets: [
      { label: 'Entradas', data: res.map((x) => x.entradas) }, { label: 'Saídas', data: res.map((x) => x.saidas) },
      { label: 'Lucro', data: res.map((x) => x.lucro), type: 'line' }] } });

    try {
      const [banc, cal, tar] = await Promise.all([D.api('notionQuery', { db: 'bancada' }), D.api('notionQuery', { db: 'calendario' }), D.api('notionQuery', { db: 'tarefas' })]);
      const ativos = banc.pages.filter((p) => p.values['Etapa Atual'] && p.values['Etapa Atual'] !== 'Finalizado');
      const lim = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
      const posts = cal.pages.filter((p) => p.values['Data de Postagem'] && p.values['Data de Postagem'] >= today() && p.values['Data de Postagem'] <= lim)
        .sort((a, b) => a.values['Data de Postagem'].localeCompare(b.values['Data de Postagem']));
      const abertas = tar.pages.filter((p) => p.values.Status !== 'Feito');
      prod.replaceChildren(
        h('div', { class: 'grid g3' }, kpi('Peças na bancada', String(ativos.length)), kpi('Posts em 14 dias', String(posts.length)), kpi('Tarefas abertas', String(abertas.length))),
        posts.slice(0, 5).map((p) => h('div', { class: 'list-item' }, h('span', { class: 'tag' }, fmtDate(p.values['Data de Postagem'])), h('span', {}, p.values['Título / Gancho do Vídeo'] || '(sem título)'))));
    } catch (e) {
      prod.replaceChildren(h('p', { class: 'muted' }, e.message));
    }
  });
})();
