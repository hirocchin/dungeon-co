/* Dungeon Co. • Orçamento & Estoque */
(function () {
  const D = Dash;
  const { h, brl, kpi, table, form, section, today, fmtDate, toast, busy } = D;
  const S = { orc: D.store('orcamentos'), est: D.store('estoque'), caixa: D.store('caixa') };
  const DEF = { custoHoraMaquina: 1.5, valorHoraMao: 30, taxaMarketplace: 20, margem: 60, frete: 0 };
  let st = {}, data = {}, view, current = 'calc';
  let calc = { cliente: '', peca: '', material: 'Filamento', estoqueId: '', qtd: 0, precoUnid: 0, horasMaquina: 0, horasMao: 0, outros: 0, embalagem: 0 };

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Orçamento & Estoque'), h('p', { class: 'muted' }, 'Precificação de peças, orçamentos salvos e materiais.'))),
      D.tabs([['calc', 'Calculadora'], ['orcamentos', 'Orçamentos'], ['estoque', 'Estoque']], (k) => { current = k; render(); }),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('dungeon'), D.api('listMany', { cols: ['orcamentos', 'estoque'] })]);
    st = s; data = many.data;
    render();
  });

  const P = () => Object.assign({}, DEF, st.calc || {});
  function render() {
    if (!data.estoque) return;
    ({ calc: renderCalc, orcamentos: renderOrcamentos, estoque: renderEstoque })[current]();
  }

  function compute() {
    const p = P();
    const material = (Number(calc.qtd) || 0) / 1000 * (Number(calc.precoUnid) || 0);
    const maquina = (Number(calc.horasMaquina) || 0) * p.custoHoraMaquina;
    const mao = (Number(calc.horasMao) || 0) * p.valorHoraMao;
    const custo = material + maquina + mao + (Number(calc.outros) || 0) + (Number(calc.embalagem) || 0);
    const direto = custo * (1 + p.margem / 100);
    const mkt = (direto + p.frete) / Math.max(0.01, 1 - p.taxaMarketplace / 100);
    return { material, maquina, mao, custo, direto, mkt, lucroDireto: direto - custo };
  }

  function renderCalc() {
    const p = P();
    const inp = (k, label, type, extra) => h('label', { class: 'field' }, h('span', {}, label),
      type === 'select' ? h('select', { onchange: (e) => { calc[k] = e.target.value; onMaterial(k); } }, extra)
        : h('input', { type: type || 'number', step: 'any', value: calc[k], oninput: (e) => { calc[k] = type ? e.target.value : Number(e.target.value); paint(); } }));
    const out = h('div');
    const paint = () => {
      const r = compute();
      out.replaceChildren(h('div', { class: 'grid g4' },
        kpi('Custo total', brl(r.custo), 'material ' + brl(r.material) + ' • máquina ' + brl(r.maquina)),
        kpi('Preço venda direta', brl(r.direto), 'margem ' + p.margem + '%', 'ok'),
        kpi('Preço marketplace', brl(r.mkt), 'taxa ' + p.taxaMarketplace + '% e frete ' + brl(p.frete)),
        kpi('Lucro na venda direta', brl(r.lucroDireto), 'cada sócio ' + brl(r.lucroDireto / 2))));
    };
    const onMaterial = (k) => {
      if (k === 'estoqueId') { const it = (data.estoque || []).find((e) => e.id === calc.estoqueId); if (it) { calc.precoUnid = Number(it.preco) || 0; calc.material = it.tipo || calc.material; } render(); }
      else paint();
    };
    const materiais = [h('option', { value: '' }, 'Preço manual')].concat((data.estoque || []).map((e) => h('option', { value: e.id, selected: e.id === calc.estoqueId }, e.item + ' (' + brl(e.preco) + '/' + (e.unidade === 'L' ? 'L' : 'kg') + ')')));
    view.replaceChildren(
      section('Peça', [h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Custos padrão')],
        h('div', { class: 'inline-fields' },
          inp('cliente', 'Cliente', 'text'), inp('peca', 'Peça', 'text'),
          inp('estoqueId', 'Material do estoque', 'select', materiais),
          inp('qtd', 'Material usado (g ou ml)'), inp('precoUnid', 'Preço por kg ou L'),
          inp('horasMaquina', 'Horas de impressão'), inp('horasMao', 'Horas de pintura e acabamento'),
          inp('embalagem', 'Embalagem'), inp('outros', 'Outros custos')),
        h('p', { class: 'muted small' }, 'Máquina ' + brl(p.custoHoraMaquina) + '/h (energia e desgaste) • mão de obra ' + brl(p.valorHoraMao) + '/h.')),
      out,
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', type: 'button', onclick: (e) => busy(e.target, () => salvarOrcamento('Orçado')) }, 'Salvar orçamento'),
        h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.target, () => salvarOrcamento('Aprovado')) }, 'Salvar como aprovado')));
    paint();
  }

  async function salvarOrcamento(status) {
    if (!calc.peca) throw new Error('Dê um nome à peça.');
    const r = compute();
    const row = await S.orc.save(Object.assign({}, calc, { data: today(), status, custo: r.custo, precoDireto: r.direto, precoMarketplace: r.mkt }));
    upsert('orcamentos', row); toast('Orçamento salvo.');
  }

  async function editParams() {
    const p = P();
    await form({
      title: 'Custos padrão', fields: [
        { name: 'custoHoraMaquina', label: 'Custo por hora de máquina', type: 'number', value: p.custoHoraMaquina },
        { name: 'valorHoraMao', label: 'Valor da hora de mão de obra', type: 'number', value: p.valorHoraMao },
        { name: 'margem', label: 'Margem sobre o custo (%)', type: 'number', value: p.margem },
        { name: 'taxaMarketplace', label: 'Taxa do marketplace (%)', type: 'number', value: p.taxaMarketplace },
        { name: 'frete', label: 'Frete embutido no marketplace', type: 'number', value: p.frete }],
      onSubmit: async (v) => { st = await D.settings.set('dungeon', { calc: v }); render(); }
    });
  }

  function renderOrcamentos() {
    const rows = (data.orcamentos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    view.replaceChildren(section('Orçamentos salvos', null, table([
      { key: 'data', label: 'Data', fmt: fmtDate }, { key: 'cliente', label: 'Cliente' }, { key: 'peca', label: 'Peça' },
      { key: 'status', label: 'Status', render: (r) => h('span', { class: 'tag ' + ({ Aprovado: 'warn', Entregue: 'ok', Recusado: 'err' }[r.status] || '') }, r.status) },
      { key: 'custo', label: 'Custo', align: 'right', fmt: brl }, { key: 'precoDireto', label: 'Direto', align: 'right', fmt: brl },
      { key: 'precoMarketplace', label: 'Marketplace', align: 'right', fmt: brl }
    ], rows, { onEdit: editOrc })));
  }

  async function editOrc(row) {
    await form({
      title: 'Orçamento • ' + row.peca, fields: [
        { name: 'status', label: 'Status', type: 'select', options: ['Orçado', 'Aprovado', 'Entregue', 'Recusado'], value: row.status },
        { name: 'precoFinal', label: 'Preço fechado', type: 'number', value: row.precoFinal || Math.round(row.precoDireto) },
        { name: 'lancar', label: 'Lançar o preço fechado como entrada no caixa hoje', type: 'checkbox', value: false, full: true }],
      onSubmit: async (v) => {
        const saved = await S.orc.save(Object.assign({}, row, { status: v.status, precoFinal: v.precoFinal }));
        upsert('orcamentos', saved);
        if (v.lancar) { await S.caixa.save({ data: today(), tipo: 'Entrada', categoria: 'Encomenda', canal: '', valor: v.precoFinal, descricao: row.peca + (row.cliente ? ' • ' + row.cliente : ''), responsavel: (D.user.name || '').split(' ')[0] }); toast('Entrada lançada no caixa.'); }
        render();
      },
      onDelete: async () => { await S.orc.remove(row.id); data.orcamentos = data.orcamentos.filter((x) => x.id !== row.id); render(); }
    });
  }

  function renderEstoque() {
    const rows = (data.estoque || []).slice().sort((a, b) => String(a.item).localeCompare(String(b.item)));
    const baixo = rows.filter((e) => Number(e.minimo) && Number(e.quantidade) <= Number(e.minimo));
    view.replaceChildren(
      h('div', { class: 'grid g3' }, kpi('Itens', String(rows.length)), kpi('Abaixo do mínimo', String(baixo.length), '', baixo.length ? 'warn' : 'ok'),
        kpi('Valor em estoque', brl(D.sum(rows, (e) => (Number(e.quantidade) || 0) * (Number(e.preco) || 0) / (e.unidade === 'g' || e.unidade === 'ml' ? 1000 : 1))))),
      section('Materiais', [h('button', { class: 'btn sm', type: 'button', onclick: () => editEst() }, 'Novo material')], table([
        { key: 'item', label: 'Item' }, { key: 'tipo', label: 'Tipo' },
        { key: 'quantidade', label: 'Quantidade', align: 'right', render: (e) => (e.quantidade ?? 0) + ' ' + (e.unidade || '') },
        { key: 'minimo', label: 'Mínimo', align: 'right', render: (e) => (e.minimo ? e.minimo + ' ' + (e.unidade || '') : '—') },
        { key: 'preco', label: 'Preço por kg/L', align: 'right', fmt: brl }
      ], rows, { onEdit: editEst, rowClass: (e) => (baixo.includes(e) ? 'alert' : '') })));
  }

  async function editEst(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar material' : 'Novo material', fields: [
        { name: 'item', label: 'Item', value: row.item, required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Filamento', 'Resina', 'Tinta', 'Peça/insumo', 'Embalagem', 'Outro'], value: row.tipo },
        { name: 'quantidade', label: 'Quantidade em estoque', type: 'number', value: row.quantidade },
        { name: 'unidade', label: 'Unidade', type: 'select', options: ['g', 'ml', 'kg', 'L', 'un'], value: row.unidade || 'g' },
        { name: 'minimo', label: 'Avisar abaixo de', type: 'number', value: row.minimo },
        { name: 'preco', label: 'Preço por kg ou L', type: 'number', value: row.preco }],
      onSubmit: async (v) => { upsert('estoque', await S.est.save(Object.assign({}, row, v))); render(); },
      onDelete: row.id ? async () => { await S.est.remove(row.id); data.estoque = data.estoque.filter((x) => x.id !== row.id); render(); } : null
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
})();
