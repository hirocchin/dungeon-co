/* Dungeon Co. • Fiscal (MEI): notas emitidas, teto anual e modelos de descrição */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, today, ym, monthLabel, fmtDate, busy, toast } = D;
  const S = { notas: D.store('fiscal_notas'), modelos: D.store('fiscal_modelos') };
  let st = {}, data = {}, view, ano = today().slice(0, 4), current = 'notas';

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    document.getElementById('app').replaceChildren(
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Fiscal'), h('p', { class: 'muted' }, 'Notas do MEI, teto anual e modelos prontos para o Emissor Nacional.')),
        h('a', { class: 'btn ghost', href: 'https://www.nfse.gov.br/EmissorNacional', target: '_blank', rel: 'noopener' }, 'Abrir Emissor Nacional')),
      D.tabs([['notas', 'Notas e teto'], ['modelos', 'Modelos']], (k) => { current = k; render(); }),
      view);
    view.replaceChildren(h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('fiscal'), D.api('listMany', { cols: ['fiscal_notas', 'fiscal_modelos'] })]);
    st = s; data = many.data;
    render();
  });

  function render() {
    if (!data.fiscal_notas) return;
    (current === 'notas' ? renderNotas : renderModelos)();
  }

  // Teto por ano: LC 238/2026 (R$ 110 mil em 2027, R$ 140 mil em 2028). Ajustável em "Teto do MEI".
  const TETOS = { 2026: 81000, 2027: 110000, 2028: 140000 };
  const tetoDe = (a) => Number((st.tetos || {})[a]) || TETOS[a] || Number(st.tetoAnual) || 81000;

  function renderNotas() {
    const teto = tetoDe(ano);
    const anos = Array.from(new Set(data.fiscal_notas.map((n) => String(n.emissao || '').slice(0, 4)).concat([today().slice(0, 4)]))).filter(Boolean).sort().reverse();
    const doAno = data.fiscal_notas.filter((n) => String(n.emissao || '').slice(0, 4) === ano).sort((a, b) => String(b.emissao).localeCompare(String(a.emissao)));
    const total = sum(doAno, (n) => n.valor);
    const mesesPassados = ano === today().slice(0, 4) ? Number(today().slice(5, 7)) : 12;
    const projecao = mesesPassados ? total / mesesPassados * 12 : 0;
    const ratio = total / teto;
    const meses = Array.from({ length: 12 }, (_, i) => ano + '-' + String(i + 1).padStart(2, '0'));
    const box = chartBox(240);
    view.replaceChildren(
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:140px' }, h('span', {}, 'Ano'), h('select', { onchange: (e) => { ano = e.target.value; render(); } }, anos.map((a) => h('option', { value: a, selected: a === ano }, a)))),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost', type: 'button', onclick: editTeto }, 'Teto do MEI'),
        h('button', { class: 'btn', type: 'button', onclick: () => editNota() }, 'Registrar nota')),
      h('div', { class: 'grid g4' },
        kpi('Faturado em ' + ano, brl(total), doAno.length + ' notas'),
        kpi('Uso do teto', pct(ratio, 1), 'teto ' + brl(teto), ratio >= 1 ? 'err' : ratio >= 0.8 ? 'warn' : 'ok'),
        kpi('Projeção anual', brl(projecao), 'no ritmo atual', projecao > teto ? 'err' : projecao > teto * 0.8 ? 'warn' : 'ok'),
        kpi('Margem até o teto', brl(Math.max(0, teto - total)), projecao > teto ? 'atenção ao desenquadramento' : '')),
      section('Termômetro do teto', null, progress(ratio, ratio >= 1 ? 'err' : ratio >= 0.8 ? 'warn' : 'ok'), h('div', { style: 'margin-top:12px' }, box),
        h('p', { class: 'muted small' }, 'Confira o teto vigente no Portal do Empreendedor e ajuste em "Teto do MEI" se mudar.')),
      section('Notas de ' + ano, null, table([
        { key: 'numero', label: 'Nº' }, { key: 'emissao', label: 'Emissão', fmt: fmtDate }, { key: 'modelo', label: 'Modelo' },
        { key: 'descricao', label: 'Descrição' }, { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
        { key: 'pdf', label: 'PDF', render: (n) => (n.pdfId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(n.pdfId)) }, 'Abrir') : '—') }
      ], doAno, { onEdit: editNota })));
    let acc = 0;
    chart(box.querySelector('canvas'), { type: 'bar', money: true, data: { labels: meses.map(monthLabel), datasets: [
      { label: 'No mês', data: meses.map((m) => sum(doAno.filter((n) => ym(n.emissao) === m), (n) => n.valor)) },
      { label: 'Acumulado', type: 'line', data: meses.map((m) => (acc += sum(doAno.filter((n) => ym(n.emissao) === m), (n) => n.valor))) },
      { label: 'Teto', type: 'line', data: meses.map(() => teto), pointRadius: 0, borderDash: [4, 4] }] } });
  }

  async function editTeto() {
    await form({ title: 'Teto anual do MEI em ' + ano, fields: [{ name: 'teto', label: 'Teto de ' + ano + ' (R$)', type: 'number', value: tetoDe(ano), hint: 'Proporcional se o MEI abriu no meio do ano.' }],
      onSubmit: async (v) => { st = await D.settings.set('fiscal', { tetos: Object.assign({}, st.tetos || {}, { [ano]: Number(v.teto) }) }); render(); } });
  }

  async function editNota(row, preset) {
    row = row || {};
    const m = Object.assign({}, preset || {});
    await form({
      title: row.id ? 'Editar nota' : 'Registrar nota emitida', fields: [
        { name: 'numero', label: 'Número', value: row.numero },
        { name: 'emissao', label: 'Emissão', type: 'date', value: row.emissao || today(), required: true },
        { name: 'modelo', label: 'Modelo', type: 'select', options: [''].concat((data.fiscal_modelos || []).map((x) => x.nome)), value: row.modelo || m.nome || '' },
        { name: 'tomador', label: 'Tomador', value: row.tomador || m.tomador },
        { name: 'valor', label: 'Valor', type: 'number', value: row.valor ?? m.valor, required: true },
        { name: 'descricao', label: 'Descrição do serviço', type: 'textarea', value: row.descricao || m.texto, full: true },
        { name: 'pdf', label: row.pdfId ? 'Trocar PDF' : 'PDF da nota (opcional)', type: 'file', accept: 'application/pdf', full: true, hint: 'Fica salvo na pasta Notas Fiscais, junto das outras NFS-e.' }],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v); delete out.pdf;
        if (v.pdf) out.pdfId = (await D.upload('notas', v.pdf, { compress: false, name: 'NF_' + (v.numero || 'sem-numero') + '_' + v.emissao + '.pdf' })).id;
        upsert('fiscal_notas', await S.notas.save(out)); render();
      },
      onDelete: row.id ? async () => { await S.notas.remove(row.id); data.fiscal_notas = data.fiscal_notas.filter((x) => x.id !== row.id); render(); } : null
    });
  }

  function renderModelos() {
    const per = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const preencher = (t) => String(t || '').replace(/\{PERIODO\}/g, per);
    view.replaceChildren(section('Modelos de nota', [h('button', { class: 'btn sm', type: 'button', onclick: () => editModelo() }, 'Novo modelo')],
      h('p', { class: 'muted small' }, 'Use {PERIODO} no texto para entrar o mês atual. Os dados do tomador ficam só no seu banco privado.'),
      (data.fiscal_modelos || []).length ? (data.fiscal_modelos || []).map((m) => h('div', { class: 'card', style: 'margin-top:10px' },
        h('div', { class: 'card-head' }, h('h3', {}, m.nome), h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editModelo(m) }, 'Editar'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => editNota(null, Object.assign({}, m, { texto: preencher(m.texto) })) }, 'Registrar nota com este modelo'))),
        [['Tomador', m.tomador], ['Documento do tomador', m.documento], ['Código de tributação', m.codigo], ['Valor padrão', m.valor ? brl(m.valor) : ''], ['Descrição', preencher(m.texto)]]
          .filter((x) => x[1]).map(([k, v]) => h('div', { class: 'list-item' }, h('span', { class: 'muted', style: 'min-width:170px' }, k), h('span', { style: 'flex:1' }, v),
            h('button', { class: 'icon-btn sm', type: 'button', title: 'Copiar', onclick: () => D.copy(String(v)) }, '⧉')))))
        : h('p', { class: 'muted' }, 'Nenhum modelo ainda. Crie os de Inteli mensal, EXEC e Dungeon Co.')));
  }

  async function editModelo(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar modelo' : 'Novo modelo', fields: [
        { name: 'nome', label: 'Nome do modelo', value: row.nome, required: true },
        { name: 'tomador', label: 'Tomador (razão social)', value: row.tomador },
        { name: 'documento', label: 'CNPJ/CPF do tomador', value: row.documento },
        { name: 'codigo', label: 'Código de tributação / NBS', value: row.codigo },
        { name: 'valor', label: 'Valor padrão', type: 'number', value: row.valor },
        { name: 'texto', label: 'Descrição do serviço', type: 'textarea', value: row.texto, full: true }],
      onSubmit: async (v) => { upsert('fiscal_modelos', await S.modelos.save(Object.assign({}, row, v))); toast('Modelo salvo.'); render(); },
      onDelete: row.id ? async () => { await S.modelos.remove(row.id); data.fiscal_modelos = data.fiscal_modelos.filter((x) => x.id !== row.id); render(); } : null
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
})();
