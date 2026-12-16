/* Dungeon Co. • Caixa (lançamentos, rateio e repasses) */
(function () {
  const D = Dash;
  const { h, brl, kpi, table, form, section, chart, chartBox, sum, today, ym, monthLabel, fmtDate, groupBy, toast } = D;
  const S = D.store('caixa');
  let rows = [], st = {}, mes = ym(today()), view, user;

  D.boot(async (u) => {
    user = u;
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Caixa'), h('p', { class: 'muted' }, 'Entradas, saídas, rateio e repasses entre sócios.'))),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, list] = await Promise.all([D.settings.get('dungeon'), S.list()]);
    st = DC.withDefaults(s); rows = list;
    render();
  });

  function render() {
    const meses = Array.from(new Set(rows.map((r) => ym(r.data)).concat([ym(today())]))).sort().reverse();
    const sel = mes === 'todos' ? rows : DC.doMes(rows, mes);
    const r = DC.resultado(sel, st);
    const saidasCat = Object.entries(groupBy(sel.filter((x) => x.tipo === 'Saída' && x.categoria !== 'Repasse'), (x) => x.categoria || 'Outros')).map(([k, v]) => [k, sum(v, (x) => x.valor)]);
    const entCanal = Object.entries(groupBy(sel.filter((x) => x.tipo === 'Entrada'), (x) => x.canal || x.categoria || 'Outros')).map(([k, v]) => [k, sum(v, (x) => x.valor)]);
    const c1 = chartBox(240), c2 = chartBox(240);
    const pessoa = (nome, p) => h('div', { class: 'list-item' }, h('b', {}, nome), h('span', { class: 'spacer' }),
      h('span', { class: 'muted' }, 'direito ' + brl(p.direito) + ' • repassado ' + brl(p.repassado) + ' • '), h('b', {}, brl(Math.max(0, p.direito - p.repassado))));

    view.replaceChildren(
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:200px' }, h('span', {}, 'Período'), h('select', { onchange: (e) => { mes = e.target.value; render(); } },
          [h('option', { value: 'todos', selected: mes === 'todos' }, 'Todo o período')].concat(meses.map((m) => h('option', { value: m, selected: m === mes }, monthLabel(m)))))),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => edit({ tipo: 'Saída', categoria: 'Repasse' }) }, 'Registrar repasse'),
        h('button', { class: 'btn', type: 'button', onclick: () => edit() }, 'Novo lançamento')),
      h('div', { class: 'grid g4' },
        kpi('Entradas', brl(r.entradas)), kpi('Saídas', brl(r.saidas), 'sem repasses'),
        kpi('Lucro operacional', brl(r.lucro), '', r.lucro >= 0 ? 'ok' : 'err'), kpi('Para os sócios', brl(r.partilha), st.rateio.lucro + '% do lucro')),
      h('div', { class: 'grid g2' },
        section('Rateio do lucro', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editRateio }, 'Ajustar percentuais')],
          r.reinvest.map(([k, v]) => h('div', { class: 'list-item' }, h('span', {}, { insumos: 'Insumos', equipamentos: 'Equipamentos', caixa: 'Caixa da marca' }[k] + ' (' + st.rateio[k] + '%)'), h('span', { class: 'spacer' }), h('b', {}, brl(v)))),
          pessoa('Julia (' + st.cotaJulia + '%)', r.julia), pessoa('Vinicius (' + (100 - st.cotaJulia) + '%)', r.vinicius)),
        section('Saídas por categoria', null, c1)),
      section('Entradas por canal', null, c2),
      section('Lançamentos', null, table([
        { key: 'data', label: 'Data', fmt: fmtDate },
        { key: 'tipo', label: 'Tipo', render: (x) => h('span', { class: 'tag ' + (x.tipo === 'Entrada' ? 'ok' : 'err') }, x.tipo) },
        { key: 'categoria', label: 'Categoria', render: (x) => x.categoria + (x.para ? ' → ' + x.para : '') },
        { key: 'canal', label: 'Canal' }, { key: 'descricao', label: 'Descrição' },
        { key: 'responsavel', label: 'Quem lançou' },
        { key: 'valor', label: 'Valor', align: 'right', fmt: brl }
      ], sel.slice().sort((a, b) => String(b.data).localeCompare(String(a.data))), { onEdit: edit })));

    chart(c1.querySelector('canvas'), { type: 'doughnut', money: true, data: { labels: saidasCat.map((x) => x[0]), datasets: [{ data: saidasCat.map((x) => x[1]) }] }, options: { plugins: { legend: { position: 'right' } } } });
    chart(c2.querySelector('canvas'), { type: 'bar', money: true, data: { labels: entCanal.map((x) => x[0]), datasets: [{ label: 'Entradas', data: entCanal.map((x) => x[1]) }] }, options: { plugins: { legend: { display: false } } } });
  }

  async function edit(row) {
    row = row || {};
    const tipo = row.tipo || 'Entrada';
    await form({
      title: row.id ? 'Editar lançamento' : (row.categoria === 'Repasse' ? 'Registrar repasse' : 'Novo lançamento'), fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Entrada', 'Saída'], value: tipo },
        { name: 'categoria', label: 'Categoria', type: 'select', options: DC.CATEGORIAS.Entrada.concat(DC.CATEGORIAS['Saída']).filter((v, i, a) => a.indexOf(v) === i), value: row.categoria },
        { name: 'para', label: 'Repasse para (se for repasse)', type: 'select', options: ['', 'Julia', 'Vinicius'], value: row.para || '' },
        { name: 'canal', label: 'Canal', type: 'select', options: ['', 'Pix', 'Instagram', 'Shopee', 'Mercado Livre', 'Feira', 'Site', 'Outro'], value: row.canal || '' },
        { name: 'valor', label: 'Valor', type: 'number', value: row.valor, required: true },
        { name: 'descricao', label: 'Descrição', value: row.descricao, full: true }],
      onSubmit: async (v) => {
        if (v.categoria === 'Repasse' && !v.para) throw new Error('Diga para quem foi o repasse.');
        if (v.categoria !== 'Repasse') v.para = '';
        const saved = await S.save(Object.assign({}, row, v, { responsavel: row.responsavel || (user.name || user.email).split(' ')[0] }));
        const i = rows.findIndex((x) => x.id === saved.id); if (i >= 0) rows[i] = saved; else rows.push(saved);
        render();
      },
      onDelete: row.id ? async () => { await S.remove(row.id); rows = rows.filter((x) => x.id !== row.id); render(); } : null
    });
  }

  async function editRateio() {
    await form({
      title: 'Rateio do lucro', fields: [
        { name: 'insumos', label: 'Insumos (%)', type: 'number', value: st.rateio.insumos },
        { name: 'equipamentos', label: 'Equipamentos (%)', type: 'number', value: st.rateio.equipamentos },
        { name: 'caixa', label: 'Caixa da marca (%)', type: 'number', value: st.rateio.caixa },
        { name: 'lucro', label: 'Lucro dos sócios (%)', type: 'number', value: st.rateio.lucro },
        { name: 'cotaJulia', label: 'Parte da Julia no lucro dos sócios (%)', type: 'number', value: st.cotaJulia }],
      onSubmit: async (v) => {
        const tot = v.insumos + v.equipamentos + v.caixa + v.lucro;
        if (Math.round(tot) !== 100) throw new Error('Os quatro percentuais precisam somar 100% (agora ' + tot + '%).');
        st = DC.withDefaults(await D.settings.set('dungeon', { rateio: { insumos: v.insumos, equipamentos: v.equipamentos, caixa: v.caixa, lucro: v.lucro }, cotaJulia: v.cotaJulia }));
        toast('Rateio atualizado.'); render();
      }
    });
  }
})();
