/* Dungeon Co. • Fiscal (apenas notas e modelos da Dungeon Co.; Inteli/EXEC ficam em Pessoal › Finanças › Notas fiscais) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, progress, table, form, section, chart, chartBox, sum, today, ym, monthLabel, fmtDate, busy, toast } = D;
  const S = { notas: D.store('fiscal_notas'), modelos: D.store('fiscal_modelos') };
  let st = {}, data = {}, view, ano = today().slice(0, 4), current = 'notas';

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  /** Identifica notas/modelos pessoais (Inteli, EXEC, IBTCC) para não misturar na Dungeon Co. */
  function isNotaPessoal(n) {
    if (!n) return false;
    if (n.escopo === 'dungeon') return false;
    if (n.escopo === 'pessoal') return true;
    const txt = [n.modelo, n.nome, n.tomador, n.descricao, n.texto].filter(Boolean).join(' ');
    return /\binteli\b|\bexec\b|\bibtcc\b|assist[êe]ncia de doc[êe]ncia|professor assistente/i.test(txt);
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, 'Fiscal · Dungeon Co.'), h('p', { class: 'muted' }, 'Notas e modelos exclusivos da Dungeon Co. (notas do Inteli/EXEC ficam em Pessoal › Finanças › Notas fiscais).')),
        h('a', { class: 'btn ghost sm', href: 'https://www.nfse.gov.br/EmissorNacional', target: '_blank', rel: 'noopener' }, 'Emissor Nacional ↗')),
      D.tabs([['notas', 'Notas da Dungeon Co.'], ['modelos', 'Modelos Dungeon Co.']], (k) => { current = k; render(); }),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));
    const [s, many] = await Promise.all([D.settings.get('fiscal'), D.api('listMany', { cols: ['fiscal_notas', 'fiscal_modelos'] })]);
    st = s;
    data = many.data || {};
    document.addEventListener('themechange', () => render());
    render();
  });

  function render() {
    if (!data.fiscal_notas) return;
    (current === 'notas' ? renderNotas : renderModelos)();
  }

  const TETOS = { 2026: 81000, 2027: 110000, 2028: 140000 };
  const tetoDe = (a) => Number((st.tetos || {})[a]) || TETOS[a] || Number(st.tetoAnual) || 81000;

  function renderNotas() {
    const teto = tetoDe(ano);
    const todasNotas = data.fiscal_notas || [];
    const notasDungeon = todasNotas.filter((n) => !isNotaPessoal(n));
    const notasPessoaisAno = todasNotas.filter((n) => isNotaPessoal(n) && String(n.emissao || '').slice(0, 4) === ano);

    const anos = Array.from(new Set(notasDungeon.map((n) => String(n.emissao || '').slice(0, 4)).concat([today().slice(0, 4)]))).filter(Boolean).sort().reverse();
    const doAno = notasDungeon.filter((n) => String(n.emissao || '').slice(0, 4) === ano).sort((a, b) => String(b.emissao).localeCompare(String(a.emissao)));

    const totalDungeon = sum(doAno, (n) => n.valor);
    const totalPessoal = sum(notasPessoaisAno, (n) => n.valor);
    const totalCnpj = totalDungeon + totalPessoal;
    const ratioCnpj = teto > 0 ? totalCnpj / teto : 0;
    const meses = Array.from({ length: 12 }, (_, i) => ano + '-' + String(i + 1).padStart(2, '0'));
    const box = chartBox(230);

    mount(view,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:140px' }, h('span', {}, 'Ano'),
          h('select', { onchange: (e) => { ano = e.target.value; render(); } },
            anos.map((a) => h('option', { value: a, selected: a === ano }, a)))),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: editTeto }, 'Teto do MEI'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => editNota() }, '+ Registrar nota Dungeon Co.')),
      h('div', { class: 'grid g4' },
        kpi('Faturado Dungeon Co. (' + ano + ')', brl(totalDungeon), doAno.length + (doAno.length === 1 ? ' nota' : ' notas'), 'accent'),
        kpi('Ticket médio (Dungeon)', doAno.length ? brl(totalDungeon / doAno.length) : '—', 'somente notas da marca'),
        kpi('Uso consolidado do MEI', pct(ratioCnpj, 1), 'teto ' + brl(teto) + ' (soma todo o CNPJ)', ratioCnpj >= 1 ? 'err' : ratioCnpj >= 0.8 ? 'warn' : 'ok'),
        kpi('Margem restante no MEI', brl(Math.max(0, teto - totalCnpj)), totalPessoal > 0 ? 'outras notas do CNPJ (Inteli/EXEC): ' + brl(totalPessoal) : 'folga até o teto', ratioCnpj >= 0.85 ? 'warn' : 'ok')),
      section('Faturamento mensal de notas (Dungeon Co. · ' + ano + ')', [
        h('span', { class: 'tag ' + (ratioCnpj >= 1 ? 'err' : ratioCnpj >= 0.8 ? 'warn' : 'ok') }, 'CNPJ consolidado: ' + pct(ratioCnpj, 1))
      ],
        progress(ratioCnpj, ratioCnpj >= 1 ? 'err' : ratioCnpj >= 0.8 ? 'warn' : 'ok'),
        h('div', { style: 'margin-top:14px' }, box),
        h('p', { class: 'muted small', style: 'margin:10px 0 0' },
          'A tabela abaixo mostra apenas notas fiscais da Dungeon Co. Para gerenciar suas notas do Inteli e EXEC, acesse ',
          h('a', { href: '/personal/financas/#notas' }, 'Pessoal › Finanças › Notas fiscais'), '.')),
      section('Notas fiscais da Dungeon Co. (' + ano + ')', null, table([
        { key: 'numero', label: 'Nº' },
        { key: 'emissao', label: 'Emissão', fmt: fmtDate },
        { key: 'tomador', label: 'Cliente / Tomador', render: (n) => n.tomador || '—' },
        { key: 'descricao', label: 'Descrição' },
        { key: 'valor', label: 'Valor', align: 'right', fmt: brl },
        { key: 'pdf', label: 'PDF', render: (n) => (n.pdfId ? h('button', { class: 'btn ghost sm', type: 'button', onclick: (e) => busy(e.target, () => D.openFile(n.pdfId)) }, 'Abrir') : '—') }
      ], doAno, {
        onEdit: editNota,
        empty: 'Nenhuma nota fiscal emitida pela Dungeon Co. em ' + ano + '.',
        foot: doAno.length ? h('tr', {},
          h('td', { colspan: 4 }, 'Total Dungeon Co. (' + doAno.length + ' notas)'),
          h('td', { class: 'right' }, brl(totalDungeon)),
          h('td', { colspan: 2 })) : null
      })));

    chart(box.querySelector('canvas'), {
      type: 'bar',
      money: true,
      data: {
        labels: meses.map(monthLabel),
        datasets: [
          { label: 'Dungeon Co. (mês)', data: meses.map((m) => sum(doAno.filter((n) => ym(n.emissao) === m), (n) => n.valor)), borderRadius: 5 }
        ]
      }
    });
  }

  async function editTeto() {
    await form({
      title: 'Teto anual do MEI em ' + ano,
      fields: [{ name: 'teto', label: 'Teto de ' + ano + ' (R$)', type: 'number', value: tetoDe(ano) }],
      onSubmit: async (v) => {
        st = await D.settings.set('fiscal', { tetos: Object.assign({}, st.tetos || {}, { [ano]: Number(v.teto) }) });
        toast('Teto atualizado.');
        render();
      }
    });
  }

  async function editNota(row, preset) {
    row = row || {};
    const m = Object.assign({}, preset || {});
    const modelosDungeon = (data.fiscal_modelos || []).filter((x) => !isNotaPessoal(x));
    await form({
      title: row.id ? 'Editar nota (Dungeon Co.)' : 'Registrar nota emitida (Dungeon Co.)',
      fields: [
        { name: 'numero', label: 'Número', value: row.numero },
        { name: 'emissao', label: 'Emissão', type: 'date', value: row.emissao || today(), required: true },
        { name: 'modelo', label: 'Modelo', type: 'select', options: ['Dungeon Co.'].concat(modelosDungeon.map((x) => x.nome)), value: row.modelo || m.nome || 'Dungeon Co.' },
        { name: 'tomador', label: 'Cliente / Tomador', value: row.tomador || m.tomador },
        { name: 'valor', label: 'Valor (R$)', type: 'number', value: row.valor ?? m.valor, required: true },
        { name: 'descricao', label: 'Descrição do serviço / peça', type: 'textarea', value: row.descricao || m.texto, full: true },
        { name: 'pdf', label: row.pdfId ? 'Trocar PDF' : 'PDF da nota (opcional)', type: 'file', accept: 'application/pdf', full: true, hint: 'Salvo na pasta Notas Fiscais.' }
      ],
      onSubmit: async (v) => {
        const out = Object.assign({}, row, v, { escopo: 'dungeon' });
        delete out.pdf;
        if (v.pdf) out.pdfId = (await D.upload('notas', v.pdf, { compress: false, name: 'NF_DungeonCo_' + (v.numero || 'sn') + '_' + v.emissao + '.pdf' })).id;
        upsert('fiscal_notas', await S.notas.save(out));
        toast('Nota da Dungeon Co. salva.');
        render();
      },
      onDelete: row.id ? async () => { await S.notas.remove(row.id); data.fiscal_notas = data.fiscal_notas.filter((x) => x.id !== row.id); toast('Nota excluída.'); render(); } : null
    });
  }

  function renderModelos() {
    const per = new Date().toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const preencher = (t) => String(t || '').replace(/\{PERIODO\}/g, per);
    const modelosDungeon = (data.fiscal_modelos || []).filter((m) => !isNotaPessoal(m));
    mount(view, section('Modelos de nota da Dungeon Co.', [h('button', { class: 'btn sm', type: 'button', onclick: () => editModelo() }, '+ Novo modelo')],
      h('p', { class: 'muted small', style: 'margin-top:0' }, 'Modelos exclusivos de venda/serviço da Dungeon Co. (os modelos de Inteli e EXEC ficam em Pessoal › Finanças › Notas fiscais).'),
      modelosDungeon.length ? modelosDungeon.map((m) => h('div', { class: 'card', style: 'margin-top:12px' },
        h('div', { class: 'card-head' }, h('h3', {}, m.nome), h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => editModelo(m) }, 'Editar'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => editNota(null, Object.assign({}, m, { texto: preencher(m.texto) })) }, 'Registrar nota com este modelo'))),
        [['Tomador', m.tomador], ['Documento do tomador', m.documento], ['Código de tributação', m.codigo], ['Valor padrão', m.valor ? brl(m.valor) : ''], ['Descrição', preencher(m.texto)]]
          .filter((x) => x[1]).map(([k, v]) => h('div', { class: 'list-item' }, h('span', { class: 'muted', style: 'min-width:170px' }, k), h('span', { style: 'flex:1' }, v),
            h('button', { class: 'icon-btn sm', type: 'button', title: 'Copiar', onclick: () => D.copy(String(v)) }, '⧉')))))
        : h('p', { class: 'muted' }, 'Nenhum modelo exclusivo da Dungeon Co. cadastrado ainda.')));
  }

  async function editModelo(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar modelo (Dungeon Co.)' : 'Novo modelo (Dungeon Co.)',
      fields: [
        { name: 'nome', label: 'Nome do modelo', value: row.nome, required: true, placeholder: 'Ex.: Encomenda Impressão 3D' },
        { name: 'tomador', label: 'Tomador padrão (opcional)', value: row.tomador },
        { name: 'documento', label: 'CNPJ/CPF padrão (opcional)', value: row.documento },
        { name: 'codigo', label: 'Código de tributação / NBS', value: row.codigo },
        { name: 'valor', label: 'Valor padrão (R$)', type: 'number', value: row.valor },
        { name: 'texto', label: 'Descrição do serviço', type: 'textarea', value: row.texto, full: true }
      ],
      onSubmit: async (v) => { upsert('fiscal_modelos', await S.modelos.save(Object.assign({}, row, v, { escopo: 'dungeon' }))); toast('Modelo salvo.'); render(); },
      onDelete: row.id ? async () => { await S.modelos.remove(row.id); data.fiscal_modelos = data.fiscal_modelos.filter((x) => x.id !== row.id); toast('Modelo excluído.'); render(); } : null
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
})();
