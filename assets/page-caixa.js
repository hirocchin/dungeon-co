/* Dungeon Co. • Caixa (lançamentos, rateio, repasses e filtros) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, table, form, section, chart, chartBox, sum, today, ym, monthLabel, fmtDate, groupBy, toast } = D;
  const S = D.store('caixa');
  let rows = [], st = {}, mes = ym(today()), view, user;
  let filtroTipo = 'all', filtroBusca = '';

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function paletteColors() {
    const cs = getComputedStyle(document.documentElement);
    return ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => cs.getPropertyValue(v).trim() || '#3ecf9e');
  }

  function buildDonutWidget(entries, centerLabel, centerValue) {
    const valid = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
    if (!valid.length) return { el: h('p', { class: 'muted empty-line' }, 'Sem saídas registradas neste período.'), draw: () => {} };
    const colors = paletteColors();
    const total = sum(valid, (e) => e.value);
    const canvas = h('canvas');
    const stage = h('div', { class: 'donut-stage' },
      canvas,
      h('div', { class: 'donut-center' },
        h('span', { class: 'donut-center-label' }, centerLabel),
        h('span', { class: 'donut-center-val' }, centerValue || brl(total))));
    const legend = h('div', { class: 'donut-legend' }, valid.map((e, idx) =>
      h('div', { class: 'donut-row' },
        h('span', { class: 'dot', style: 'background:' + colors[idx % colors.length] }),
        h('span', { class: 'donut-row-name', title: e.label }, e.label),
        h('span', { class: 'donut-row-val' }, brl(e.value)),
        h('span', { class: 'donut-row-pct' }, pct(total ? e.value / total : 0, 1)))));
    const el = h('div', { class: 'donut-layout' }, stage, legend);
    const draw = () => {
      chart(canvas, {
        type: 'doughnut',
        money: true,
        data: {
          labels: valid.map((e) => e.label),
          datasets: [{ data: valid.map((e) => e.value), backgroundColor: valid.map((_, i) => colors[i % colors.length]), hoverOffset: 4 }]
        },
        options: { cutout: '68%', plugins: { legend: { display: false } } }
      });
    };
    return { el, draw };
  }

  D.boot(async (u) => {
    user = u;
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Caixa'), h('p', { class: 'muted' }, 'Entradas, saídas, rateio do lucro e repasses entre sócios.'))),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, list] = await Promise.all([D.settings.get('dungeon'), S.list()]);
    st = DC.withDefaults(s);
    rows = list;
    document.addEventListener('themechange', () => render());
    render();
  });

  function render() {
    const meses = Array.from(new Set(rows.map((r) => ym(r.data)).concat([ym(today())]))).sort().reverse();
    const sel = mes === 'todos' ? rows : DC.doMes(rows, mes);
    const r = DC.resultado(sel, st);
    const saidasCat = Object.entries(groupBy(sel.filter((x) => x.tipo === 'Saída' && x.categoria !== 'Repasse'), (x) => x.categoria || 'Outros')).map(([label, v]) => ({ label, value: sum(v, (x) => x.valor) }));
    const entCanal = Object.entries(groupBy(sel.filter((x) => x.tipo === 'Entrada'), (x) => x.canal || x.categoria || 'Outros')).map(([k, v]) => [k, sum(v, (x) => x.valor)]).sort((a, b) => b[1] - a[1]);

    const donutSaidas = buildDonutWidget(saidasCat, 'Saídas', brl(r.saidas));
    const c2 = chartBox(230);
    const colors = paletteColors();
    const rateioSegs = [
      { label: 'Insumos (' + st.rateio.insumos + '%)', pct: st.rateio.insumos, val: r.reinvest[0][1], color: colors[1] },
      { label: 'Equipamentos (' + st.rateio.equipamentos + '%)', pct: st.rateio.equipamentos, val: r.reinvest[1][1], color: colors[2] },
      { label: 'Caixa marca (' + st.rateio.caixa + '%)', pct: st.rateio.caixa, val: r.reinvest[2][1], color: colors[3] },
      { label: 'Sócios (' + st.rateio.lucro + '%)', pct: st.rateio.lucro, val: r.partilha, color: colors[0] }
    ];

    const pessoaRow = (nome, p) => {
      const falta = Math.max(0, p.direito - p.repassado);
      return h('div', { class: 'list-item' },
        h('b', {}, nome),
        h('span', { class: 'spacer' }),
        h('span', { class: 'muted small' }, 'direito ' + brl(p.direito) + ' · repassado ' + brl(p.repassado) + ' · '),
        h('span', { class: 'tag ' + (falta > 0 ? 'warn' : 'ok') }, falta > 0 ? 'a repassar ' + brl(falta) : 'quitado'));
    };

    const tbodyWrap = h('div');
    const countLabel = h('span', { class: 'muted small' });
    function drawLanc() {
      const q = normStr(filtroBusca);
      const list = sel.filter((x) => {
        if (filtroTipo !== 'all' && x.tipo !== filtroTipo) return false;
        if (q && !normStr((x.descricao || '') + ' ' + (x.categoria || '') + ' ' + (x.canal || '') + ' ' + (x.para || '')).includes(q)) return false;
        return true;
      }).sort((a, b) => String(b.data).localeCompare(String(a.data)));
      countLabel.textContent = list.length + ' de ' + sel.length + ' lançamentos';
      mount(tbodyWrap, table([
        { key: 'data', label: 'Data', fmt: fmtDate },
        { key: 'tipo', label: 'Tipo', render: (x) => h('span', { class: 'tag ' + (x.tipo === 'Entrada' ? 'ok' : 'err') }, x.tipo) },
        { key: 'categoria', label: 'Categoria', render: (x) => x.categoria + (x.para ? ' → ' + x.para : '') },
        { key: 'canal', label: 'Canal', render: (x) => x.canal || '—' },
        { key: 'descricao', label: 'Descrição' },
        { key: 'responsavel', label: 'Quem lançou' },
        { key: 'valor', label: 'Valor', align: 'right', fmt: brl }
      ], list, { onEdit: edit, empty: 'Nenhum lançamento encontrado neste filtro.' }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', { type: 'search', placeholder: 'Buscar descrição, categoria ou canal…', value: filtroBusca, oninput: (e) => { filtroBusca = e.target.value; drawLanc(); } }),
      h('select', { onchange: (e) => { filtroTipo = e.target.value; drawLanc(); } },
        [['all', 'Entradas e Saídas'], ['Entrada', 'Somente Entradas'], ['Saída', 'Somente Saídas']].map(([v, l]) => h('option', { value: v, selected: v === filtroTipo }, l))),
      h('span', { class: 'spacer' }),
      countLabel);

    mount(view,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:200px' },
          h('span', {}, 'Período'),
          h('select', { onchange: (e) => { mes = e.target.value; render(); } },
            [h('option', { value: 'todos', selected: mes === 'todos' }, 'Todo o período')].concat(meses.map((m) => h('option', { value: m, selected: m === mes }, monthLabel(m)))))),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: () => edit({ tipo: 'Saída', categoria: 'Repasse' }) }, 'Registrar repasse'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => edit() }, '+ Novo lançamento')),
      h('div', { class: 'grid g4' },
        kpi('Entradas', brl(r.entradas), 'vendas e encomendas (sem aportes)', 'accent'),
        kpi('Saídas', brl(r.saidas), 'custos operacionais (sem repasses)'),
        kpi('Lucro operacional', brl(r.lucro), r.entradas > 0 ? 'margem ' + pct(r.lucro / r.entradas) : '', r.lucro >= 0 ? 'ok' : 'err'),
        kpi('Para os sócios', brl(r.partilha), st.rateio.lucro + '% do lucro líquido', 'ok')),
      h('div', { class: 'grid g2' },
        section('Rateio do lucro', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editRateio }, 'Ajustar percentuais')],
          h('div', { class: 'seg-bar', style: 'margin-bottom:10px' }, rateioSegs.map((s) => h('span', { style: 'width:' + s.pct + '%;background:' + s.color }))),
          h('div', { class: 'seg-legend', style: 'margin-bottom:12px' }, rateioSegs.map((s) =>
            h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:' + s.color }), s.label + ': ', h('b', {}, brl(s.val))))),
          pessoaRow('Julia (' + st.cotaJulia + '%)', r.julia),
          pessoaRow('Vinicius (' + (100 - st.cotaJulia) + '%)', r.vinicius),
          st.obsSocios ? h('div', { class: 'banner', style: 'margin-top:12px' }, st.obsSocios) : null),
        section('Saídas por categoria', null, donutSaidas.el)),
      entCanal.length ? section('Entradas por canal', null, c2) : null,
      section('Lançamentos', null, filterBar, tbodyWrap));

    drawLanc();
    donutSaidas.draw();
    if (entCanal.length) {
      chart(c2.querySelector('canvas'), {
        type: 'bar',
        money: true,
        data: { labels: entCanal.map((x) => x[0]), datasets: [{ label: 'Entradas', data: entCanal.map((x) => x[1]), borderRadius: 6 }] },
        options: { plugins: { legend: { display: false } } }
      });
    }
  }

  async function edit(row) {
    row = row || {};
    const tipo = row.tipo || 'Entrada';
    await form({
      title: row.id ? 'Editar lançamento' : (row.categoria === 'Repasse' ? 'Registrar repasse' : 'Novo lançamento'),
      fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Entrada', 'Saída'], value: tipo },
        { name: 'categoria', label: 'Categoria', type: 'select', options: DC.CATEGORIAS.Entrada.concat(DC.CATEGORIAS['Saída']).filter((v, i, a) => a.indexOf(v) === i), value: row.categoria },
        { name: 'para', label: 'Repasse para (se for repasse)', type: 'select', options: ['', 'Julia', 'Vinicius'], value: row.para || '' },
        { name: 'canal', label: 'Canal', type: 'select', options: ['', 'Pix', 'Instagram', 'Shopee', 'Mercado Livre', 'Feira', 'Site', 'Outro'], value: row.canal || '' },
        { name: 'valor', label: 'Valor (R$)', type: 'number', value: row.valor, required: true },
        { name: 'descricao', label: 'Descrição', value: row.descricao, full: true }
      ],
      onSubmit: async (v) => {
        if (v.categoria === 'Repasse' && !v.para) throw new Error('Diga para quem foi o repasse.');
        if (v.categoria !== 'Repasse') v.para = '';
        const saved = await S.save(Object.assign({}, row, v, { responsavel: row.responsavel || (user.name || user.email).split(' ')[0] }));
        const i = rows.findIndex((x) => x.id === saved.id);
        if (i >= 0) rows[i] = saved; else rows.push(saved);
        toast('Lançamento salvo.');
        render();
      },
      onDelete: row.id ? async () => { await S.remove(row.id); rows = rows.filter((x) => x.id !== row.id); toast('Lançamento excluído.'); render(); } : null
    });
  }

  async function editRateio() {
    await form({
      title: 'Rateio do lucro e acordo dos sócios',
      fields: [
        { name: 'insumos', label: 'Insumos (%)', type: 'number', value: st.rateio.insumos },
        { name: 'equipamentos', label: 'Equipamentos (%)', type: 'number', value: st.rateio.equipamentos },
        { name: 'caixa', label: 'Caixa da marca (%)', type: 'number', value: st.rateio.caixa },
        { name: 'lucro', label: 'Lucro dos sócios (%)', type: 'number', value: st.rateio.lucro },
        { name: 'cotaJulia', label: 'Parte da Julia no lucro dos sócios (%)', type: 'number', value: st.cotaJulia },
        { name: 'obsSocios', label: 'Nota / Acordo inicial dos sócios', type: 'textarea', value: st.obsSocios || '', full: true }
      ],
      onSubmit: async (v) => {
        const tot = v.insumos + v.equipamentos + v.caixa + v.lucro;
        if (Math.round(tot) !== 100) throw new Error('Os quatro percentuais precisam somar 100% (agora ' + tot + '%).');
        st = DC.withDefaults(await D.settings.set('dungeon', {
          rateio: { insumos: v.insumos, equipamentos: v.equipamentos, caixa: v.caixa, lucro: v.lucro },
          cotaJulia: v.cotaJulia,
          obsSocios: v.obsSocios
        }));
        toast('Rateio atualizado.');
        render();
      }
    });
  }
})();
