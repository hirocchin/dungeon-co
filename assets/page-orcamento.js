/* Dungeon Co. • Orçamento, Registro de Impressões e Estoque (fiel à planilha Projetos) */
(function () {
  const D = Dash;
  const { h, brl, pct, kpi, table, form, section, chart, chartBox, sum, today, ym, monthLabel, fmtDate, toast, busy } = D;

  const S = { orc: D.store('orcamentos'), est: D.store('estoque'), caixa: D.store('caixa') };

  const DEF_IMPRESSORAS = [
    { nome: 'CR10S', tipo: 'FDM', potenciaW: 350, depreciacaoH: 0.5, setupFixo: 5, manutencaoH: 0.4, outrosH: 0.3 },
    { nome: 'Bambu Lab A1', tipo: 'FDM', potenciaW: 300, depreciacaoH: 0.7, setupFixo: 5, manutencaoH: 0.5, outrosH: 0.3 },
    { nome: 'Mars 4 Ultra', tipo: 'Resina', potenciaW: 80, depreciacaoH: 1.2, setupFixo: 10, manutencaoH: 0.9, outrosH: 0.6 }
  ];

  const DEF_CALC = {
    energiaKwh: 1.0,
    horaIdealizacao: 60,
    horaModelagem: 65,
    horaAcabamento: 30,
    horaPintura: 45,
    horaPinturaDisplay: 80,
    minCorteLaser: 1.5,
    taxaFalha: 10,
    margem: 30,
    taxaMarketplace: 20,
    frete: 15
  };

  let st = {}, data = {}, userObj = null, view = null, current = 'calc';
  let filtroOrcStatus = 'all';
  let filtroImpMes = 'todos';
  let filtroEstBusca = '';
  let filtroEstTipo = 'all';

  let calc = {
    cliente: '',
    peca: '',
    qtdPecas: 1,
    mesmaMesa: false,
    impressora: 'CR10S',
    incluirSetup: true,
    estoqueId: '',
    material: '',
    peso: 0,
    precoUnid: 0,
    horasIdealizacao: 0,
    horasModelagem: 0,
    horasImpressao: 0,
    horasAcabamento: 0,
    horasPintura: 0,
    nivelPintura: 'Tabletop',
    minLaser: 0,
    embalagem: 0,
    outros: 0
  };

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  const P = () => Object.assign({}, DEF_CALC, st.calc || {});
  const impressoras = () => (st.calc && Array.isArray(st.calc.impressoras) && st.calc.impressoras.length ? st.calc.impressoras : DEF_IMPRESSORAS);
  const impByName = (nome) => impressoras().find((x) => x.nome === nome) || impressoras()[0];
  const impressoes = () => (Array.isArray(st.impressoes) ? st.impressoes : []);

  function resolveTab(k) {
    const valid = ['calc', 'orcamentos', 'impressoes', 'estoque'];
    return valid.includes(k) ? k : 'calc';
  }

  D.boot(async (user) => {
    userObj = user;
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {},
          h('h1', {}, 'Orçamento & Estoque'),
          h('p', { class: 'muted' }, 'Precificação 3D por impressora e serviço, registro de impressões/perdas e controle de materiais.'))),
      D.tabs([
        ['calc', 'Calculadora'],
        ['orcamentos', 'Orçamentos'],
        ['impressoes', 'Impressões & Perdas'],
        ['estoque', 'Estoque']
      ], (k) => { current = resolveTab(k); render(); }),
      view);
    mount(view, h('p', { class: 'muted' }, 'Carregando…'));

    const [s, many] = await Promise.all([
      D.settings.get('dungeon'),
      D.api('listMany', { cols: ['orcamentos', 'estoque'] })
    ]);
    st = s;
    data = many.data || {};
    if (!impressoras().some((x) => x.nome === calc.impressora)) {
      calc.impressora = impressoras()[0].nome;
    }
    document.addEventListener('themechange', () => render());
    current = resolveTab(location.hash.slice(1));
    render();
  });

  function render() {
    if (!data.estoque) return;
    ({ calc: renderCalc, orcamentos: renderOrcamentos, impressoes: renderImpressoes, estoque: renderEstoque })[current]();
  }

  /* ==================== 1. CALCULADORA (CALIBRADA PRO MERCADO BR + LOTE POR MESA) ==================== */
  function compute() {
    const p = P();
    const imp = impByName(calc.impressora);
    const qtd = Math.max(1, Number(calc.qtdPecas) || 1);
    const rateiaMesa = Boolean(calc.mesmaMesa && qtd > 1);
    const isResina = /resina/i.test(imp.tipo || '');
    const peso = Math.max(0, Number(calc.peso) || 0);
    const precoKg = Math.max(0, Number(calc.precoUnid) || 0);
    const hImpInput = Math.max(0, Number(calc.horasImpressao) || 0);
    // Em resina, várias peças na mesma mesa levam o mesmo tempo de impressão (rateado por unidade)
    const hImp = rateiaMesa && isResina ? hImpInput / qtd : hImpInput;

    const material = (peso / 1000) * precoKg;
    const energia = ((Number(imp.potenciaW) || 0) * hImp / 1000) * (Number(p.energiaKwh) || 0);
    const taxaMaqH = (Number(imp.depreciacaoH) || 0) + (Number(imp.manutencaoH) || 0) + (Number(imp.outrosH) || 0);
    const setupBase = calc.incluirSetup ? (Number(imp.setupFixo) || 0) : 0;
    // Setup é por mesa quando rateiaMesa está ativo
    const setup = rateiaMesa ? setupBase / qtd : setupBase;
    const custoImpressao = setup + hImp * taxaMaqH + energia;

    // Idealização e modelagem são por projeto (rateadas no lote se qtd > 1)
    const custoIdealizacao = (Math.max(0, Number(calc.horasIdealizacao) || 0) * (Number(p.horaIdealizacao) || 0)) / qtd;
    const custoModelagem = (Math.max(0, Number(calc.horasModelagem) || 0) * (Number(p.horaModelagem) || 0)) / qtd;
    const custoAcabamento = Math.max(0, Number(calc.horasAcabamento) || 0) * (Number(p.horaAcabamento) || 0);
    const taxaPintura = calc.nivelPintura === 'Display' ? (Number(p.horaPinturaDisplay) || 80) : (Number(p.horaPintura) || 45);
    const custoPintura = Math.max(0, Number(calc.horasPintura) || 0) * taxaPintura;
    const custoLaser = Math.max(0, Number(calc.minLaser) || 0) * (Number(p.minCorteLaser) || 0);
    const custoServicos = custoIdealizacao + custoModelagem + custoAcabamento + custoPintura + custoLaser;

    // Taxa de falha sobre Material + Impressão
    const falha = (material + custoImpressao) * ((Number(p.taxaFalha) || 0) / 100);
    const extras = (Number(calc.embalagem) || 0) + (Number(calc.outros) || 0);

    const custoUnit = material + custoImpressao + custoServicos + falha + extras;
    const margemValUnit = custoUnit * ((Number(p.margem) || 0) / 100);
    const diretoUnit = custoUnit + margemValUnit;

    const custoTotal = custoUnit * qtd;
    const diretoTotal = diretoUnit * qtd;
    const lucroTotal = margemValUnit * qtd;
    // Frete do marketplace é por pedido (não multiplicado por cada unidade do kit)
    const mktTotal = (diretoTotal + (Number(p.frete) || 0)) / Math.max(0.01, 1 - (Number(p.taxaMarketplace) || 0) / 100);
    const mktUnit = mktTotal / qtd;

    return {
      imp, qtd, rateiaMesa, isResina, taxaPintura, material, energia, setup, custoImpressao,
      custoIdealizacao, custoModelagem, custoAcabamento, custoPintura, custoLaser, custoServicos,
      falha, extras,
      custoUnit, margemValUnit, diretoUnit, mktUnit,
      custoTotal, diretoTotal, mktTotal, lucroTotal
    };
  }

  function renderCalc() {
    const p = P();
    const dcSt = window.DC ? DC.withDefaults(st) : { rateio: { insumos: 30, equipamentos: 20, caixa: 15, lucro: 35 }, cotaJulia: 50 };
    const out = h('div', { class: 'grid' });

    const paint = () => {
      const r = compute();
      const lucroPartilha = r.lucroTotal * ((Number(dcSt.rateio.lucro) || 0) / 100);
      const pj = (Number(dcSt.cotaJulia) || 50) / 100;

      mount(out,
        h('div', { class: 'grid g4' },
          kpi('Custo total' + (r.qtd > 1 ? ' (' + r.qtd + ' un.)' : ''), brl(r.custoTotal),
            'material ' + brl(r.material * r.qtd) + ' · impressão ' + brl(r.custoImpressao * r.qtd) + ' · falha ' + brl(r.falha * r.qtd)),
          kpi('Preço venda direta', brl(r.diretoTotal),
            (r.qtd > 1 ? brl(r.diretoUnit) + '/un. · ' : '') + 'margem ' + p.margem + '% (+' + brl(r.lucroTotal) + ')', 'ok'),
          kpi('Preço marketplace', brl(r.mktTotal),
            (r.qtd > 1 ? brl(r.mktUnit) + '/un. · ' : '') + 'taxa ' + p.taxaMarketplace + '% + envio ' + brl(p.frete), 'accent'),
          kpi('Margem / Lucro líquido', brl(r.lucroTotal),
            'sócios (' + dcSt.rateio.lucro + '%): ' + brl(lucroPartilha) + ' · Julia ' + brl(lucroPartilha * pj) + ' / Vini ' + brl(lucroPartilha * (1 - pj)), 'ok')),
        section('Composição detalhada do custo (por peça)', [
          h('span', { class: 'tag info' }, r.imp.nome + ' · ' + r.imp.potenciaW + 'W'),
          h('span', { class: 'tag' }, 'Setup ' + (calc.incluirSetup ? brl(r.setup) : 'desligado'))
        ],
          h('div', { class: 'kv-grid' },
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Material (' + (calc.peso || 0) + 'g)'), h('div', { class: 'v' }, brl(r.material)), h('div', { class: 'sub-cell' }, brl(calc.precoUnid || 0) + '/kg ou L')),
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Impressão + Energia'), h('div', { class: 'v' }, brl(r.custoImpressao)), h('div', { class: 'sub-cell' }, 'setup ' + brl(r.setup) + ' · energia ' + brl(r.energia) + ' · máq/h ' + brl(r.custoImpressao - r.setup - r.energia))),
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Serviços (mão de obra)'), h('div', { class: 'v' }, brl(r.custoServicos)), h('div', { class: 'sub-cell' }, [
              r.custoIdealizacao ? 'Ideal. ' + brl(r.custoIdealizacao) : null,
              r.custoModelagem ? 'Model. ' + brl(r.custoModelagem) : null,
              r.custoAcabamento ? 'Acab. ' + brl(r.custoAcabamento) : null,
              r.custoPintura ? 'Pint. ' + brl(r.custoPintura) : null,
              r.custoLaser ? 'Laser ' + brl(r.custoLaser) : null
            ].filter(Boolean).join(' · ') || 'nenhuma hora lançada')),
            h('div', { class: 'kv-box' }, h('div', { class: 'k' }, 'Taxa de falha (' + p.taxaFalha + '%) + Extras'), h('div', { class: 'v' }, brl(r.falha + r.extras)), h('div', { class: 'sub-cell' }, 'falha ' + brl(r.falha) + (r.extras ? ' · emb./outros ' + brl(r.extras) : ''))))));
    };

    const inp = (k, label, type, extra) => {
      if (type === 'checkbox') {
        return h('label', { class: 'field' },
          h('span', {}, label),
          h('div', { class: 'row', style: 'height:38px' },
            h('input', { type: 'checkbox', checked: !!calc[k], onchange: (e) => { calc[k] = e.target.checked; paint(); } }),
            h('span', { class: 'small muted' }, extra || '')));
      }
      if (type === 'select') {
        return h('label', { class: 'field' },
          h('span', {}, label),
          h('select', { onchange: (e) => {
            calc[k] = e.target.value;
            if (k === 'estoqueId') {
              const it = (data.estoque || []).find((x) => x.id === calc.estoqueId);
              if (it) { calc.precoUnid = Number(it.preco) || 0; calc.material = it.item; }
              renderCalc();
            } else if (k === 'impressora') {
              renderCalc();
            } else {
              paint();
            }
          } }, extra));
      }
      return h('label', { class: 'field' },
        h('span', {}, label),
        h('input', {
          type: type || 'number',
          step: type ? null : 'any',
          value: calc[k],
          oninput: (e) => { calc[k] = type ? e.target.value : Number(e.target.value); paint(); }
        }));
    };

    const materiaisOpts = [h('option', { value: '' }, 'Preço manual')].concat(
      (data.estoque || []).map((e) => h('option', { value: e.id, selected: e.id === calc.estoqueId },
        e.item + ' (' + brl(e.preco) + '/' + (e.unidade === 'L' || e.unidade === 'ml' ? 'L' : 'kg') + ')'))
    );
    const impOpts = impressoras().map((x) => h('option', { value: x.nome, selected: x.nome === calc.impressora }, x.nome + ' (' + x.tipo + ')'));

    const impAtual = impByName(calc.impressora);
    const isResAtual = /resina/i.test(impAtual.tipo || '');
    const pintOpts = [
      h('option', { value: 'Tabletop', selected: calc.nivelPintura !== 'Display' }, 'Tabletop (' + brl(p.horaPintura) + '/h)'),
      h('option', { value: 'Display', selected: calc.nivelPintura === 'Display' }, 'Display/Vitrine (' + brl(p.horaPinturaDisplay) + '/h)')
    ];

    mount(view,
      section('Dados da peça e produção', [
        h('button', { class: 'btn ghost sm', type: 'button', onclick: editImpressoras }, 'Impressoras'),
        h('button', { class: 'btn ghost sm', type: 'button', onclick: editParams }, 'Tarifas e margens')
      ],
        h('div', { class: 'inline-fields', style: 'margin-bottom:14px' },
          inp('cliente', 'Cliente', 'text'),
          inp('peca', 'Peça / Projeto', 'text'),
          inp('qtdPecas', 'Quantidade'),
          inp('impressora', 'Impressora', 'select', impOpts),
          inp('incluirSetup', 'Setup fixo', 'checkbox', 'Incluir setup (' + brl(impAtual.setupFixo) + ')'),
          inp('mesmaMesa', 'Lote na mesma mesa', 'checkbox', isResAtual ? 'Rateia setup e tempo de impressão' : 'Rateia setup no lote'),
          inp('estoqueId', 'Material do estoque', 'select', materiaisOpts),
          inp('peso', 'Peso / Volume unit. (g ou ml)'),
          inp('precoUnid', 'Preço por kg ou L (R$)'),
          inp('horasImpressao', isResAtual && calc.mesmaMesa && calc.qtdPecas > 1 ? 'Tempo da mesa (h)' : 'Tempo impressão (h)')),
        h('div', { class: 'split-heading' },
          h('h3', {}, 'Tempos de serviço e custos adicionais'),
          h('span', { class: 'muted small' }, 'Ideal. ' + brl(p.horaIdealizacao) + '/h · Model. ' + brl(p.horaModelagem) + '/h · Acab. ' + brl(p.horaAcabamento) + '/h · Pint. ' + brl(p.horaPintura) + '/' + brl(p.horaPinturaDisplay) + '/h · Laser ' + brl(p.minCorteLaser) + '/min')),
        h('div', { class: 'inline-fields' },
          inp('horasIdealizacao', 'Idealização proj. (h)'),
          inp('horasModelagem', 'Modelagem 3D proj. (h)'),
          inp('horasAcabamento', 'Acabamento un. (h)'),
          inp('horasPintura', 'Pintura un. (h)'),
          inp('nivelPintura', 'Nível de pintura', 'select', pintOpts),
          inp('minLaser', 'Corte laser un. (min)'),
          inp('embalagem', 'Embalagem un. (R$)'),
          inp('outros', 'Outros custos un. (R$)'))),
      out,
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', type: 'button', onclick: (e) => busy(e.target, () => salvarOrcamento('Orçado')) }, 'Salvar orçamento'),
        h('button', { class: 'btn', type: 'button', onclick: (e) => busy(e.target, () => salvarOrcamento('Aprovado')) }, 'Salvar como aprovado')));
    paint();
  }

  async function salvarOrcamento(status) {
    if (!calc.peca) throw new Error('Dê um nome à peça.');
    const r = compute();
    const row = await S.orc.save(Object.assign({}, calc, {
      data: today(),
      status,
      custo: Math.round(r.custoTotal * 100) / 100,
      precoDireto: Math.round(r.diretoTotal * 100) / 100,
      precoMarketplace: Math.round(r.mktTotal * 100) / 100
    }));
    upsert('orcamentos', row);

    if (status === 'Aprovado') {
      try {
        const q = await D.api('notionQuery', { db: 'bancada' });
        const etapas = (q.schema && q.schema['Etapa Atual'] && q.schema['Etapa Atual'].options) || [];
        const payload = {
          'Peça': calc.peca,
          'Preço': Math.round(r.diretoTotal * 100) / 100
        };
        if (etapas[0]) payload['Etapa Atual'] = etapas[0];
        if (calc.cliente) payload['Cliente'] = calc.cliente;
        const created = await D.api('notionSave', { db: 'bancada', pageId: null, values: payload });
        const pageId = created && created.page && created.page.id;
        if (pageId) {
          const allMeta = Object.assign({}, (st && st.trelloMeta) || {});
          allMeta[pageId] = {
            rascunho: true,
            cover: '#f0b44c',
            descLocal: 'Rascunho criado automaticamente do orçamento aprovado (' + (calc.impressora || '') + ', ' + (calc.peso || 0) + 'g, ' + r.qtd + ' un., custo ' + brl(r.custoTotal) + ', venda direta ' + brl(r.diretoTotal) + '). Defina prazo, responsável e detalhes.'
          };
          st = await D.settings.set('dungeon', { trelloMeta: allMeta });
        }
        toast('Orçamento aprovado e card de rascunho criado na Bancada!');
      } catch (err) {
        toast('Orçamento aprovado salvo (não foi possível criar na Bancada: ' + (err.message || 'Notion') + ').', 'warn');
      }
    } else {
      toast('Orçamento salvo (' + status + ').');
    }
  }

  async function editParams() {
    const p = P();
    await form({
      title: 'Tarifas de serviços, energia e margens',
      fields: [
        { name: 'energiaKwh', label: 'Energia (R$/kWh)', type: 'number', value: p.energiaKwh },
        { name: 'taxaFalha', label: 'Taxa de falha (%)', type: 'number', value: p.taxaFalha, hint: 'Aplicada sobre Material + Impressão.' },
        { name: 'horaIdealizacao', label: 'Idealização (R$/h)', type: 'number', value: p.horaIdealizacao },
        { name: 'horaModelagem', label: 'Modelagem 3D (R$/h)', type: 'number', value: p.horaModelagem },
        { name: 'horaAcabamento', label: 'Acabamento (R$/h)', type: 'number', value: p.horaAcabamento },
        { name: 'horaPintura', label: 'Pintura Tabletop (R$/h)', type: 'number', value: p.horaPintura },
        { name: 'horaPinturaDisplay', label: 'Pintura Display/Vitrine (R$/h)', type: 'number', value: p.horaPinturaDisplay },
        { name: 'minCorteLaser', label: 'Corte laser (R$/min)', type: 'number', value: p.minCorteLaser },
        { name: 'margem', label: 'Margem de lucro (%)', type: 'number', value: p.margem },
        { name: 'taxaMarketplace', label: 'Taxa marketplace (%)', type: 'number', value: p.taxaMarketplace },
        { name: 'frete', label: 'Envio / Frete (R$)', type: 'number', value: p.frete }
      ],
      onSubmit: async (v) => {
        const nextCalc = Object.assign({}, st.calc || {}, v);
        st = await D.settings.set('dungeon', { calc: nextCalc });
        toast('Tarifas salvas.');
        render();
      }
    });
  }

  async function editImpressoras() {
    const list = impressoras().slice();
    const fields = [];
    list.forEach((imp, i) => {
      fields.push({ name: 'nome_' + i, label: 'Impressora #' + (i + 1), value: imp.nome, required: true });
      fields.push({ name: 'pot_' + i, label: imp.nome + ' · Potência (W)', type: 'number', value: imp.potenciaW });
      fields.push({ name: 'dep_' + i, label: imp.nome + ' · Depreciação (R$/h)', type: 'number', value: imp.depreciacaoH });
      fields.push({ name: 'set_' + i, label: imp.nome + ' · Setup fixo (R$)', type: 'number', value: imp.setupFixo });
      fields.push({ name: 'man_' + i, label: imp.nome + ' · Manutenção (R$/h)', type: 'number', value: imp.manutencaoH });
      fields.push({ name: 'out_' + i, label: imp.nome + ' · Outros insumos (R$/h)', type: 'number', value: imp.outrosH });
    });
    await form({
      title: 'Configurar impressoras (parâmetros da planilha Projetos)',
      fields,
      onSubmit: async (v) => {
        const nextList = list.map((imp, i) => ({
          nome: v['nome_' + i] || imp.nome,
          tipo: imp.tipo || 'FDM',
          potenciaW: Number(v['pot_' + i]) || 0,
          depreciacaoH: Number(v['dep_' + i]) || 0,
          setupFixo: Number(v['set_' + i]) || 0,
          manutencaoH: Number(v['man_' + i]) || 0,
          outrosH: Number(v['out_' + i]) || 0
        }));
        st = await D.settings.set('dungeon', { calc: Object.assign({}, st.calc || {}, { impressoras: nextList }) });
        toast('Parâmetros das impressoras salvos.');
        render();
      }
    });
  }

  /* ==================== 2. ORÇAMENTOS SALVOS ==================== */
  function renderOrcamentos() {
    const all = (data.orcamentos || []).slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const rows = filtroOrcStatus === 'all' ? all : all.filter((r) => r.status === filtroOrcStatus);
    const aprovados = all.filter((r) => r.status === 'Aprovado');
    const entregues = all.filter((r) => r.status === 'Entregue');

    const statusSwitch = h('div', { class: 'seg-switch' },
      [['all', 'Todos (' + all.length + ')'], ['Orçado', 'Orçado'], ['Aprovado', 'Aprovado'], ['Entregue', 'Entregue'], ['Recusado', 'Recusado']].map(([k, lab]) =>
        h('button', { type: 'button', class: filtroOrcStatus === k ? 'active' : '', onclick: () => { filtroOrcStatus = k; render(); } }, lab)));

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Total de orçamentos', String(all.length), rows.length + ' exibidos'),
        kpi('Aprovados (em fila)', brl(sum(aprovados, (r) => r.precoFinal || r.precoDireto)), aprovados.length + ' pedidos', aprovados.length ? 'warn' : ''),
        kpi('Entregues', brl(sum(entregues, (r) => r.precoFinal || r.precoDireto)), entregues.length + ' concluídos', 'ok'),
        kpi('Ticket médio direto', all.length ? brl(sum(all, (r) => r.precoDireto) / all.length) : '—', 'média dos orçamentos')),
      section('Orçamentos salvos', [statusSwitch],
        table([
          { key: 'data', label: 'Data', fmt: fmtDate },
          { key: 'cliente', label: 'Cliente', render: (r) => r.cliente || '—' },
          { key: 'peca', label: 'Peça', render: (r) => h('div', {}, h('b', {}, r.peca), r.impressora ? h('span', { class: 'sub-cell' }, r.impressora + (r.qtdPecas > 1 ? ' · ' + r.qtdPecas + ' un.' : '')) : null) },
          { key: 'status', label: 'Status', render: (r) => h('span', { class: 'tag ' + ({ Aprovado: 'warn', Entregue: 'ok', Recusado: 'err' }[r.status] || '') }, r.status) },
          { key: 'custo', label: 'Custo', align: 'right', fmt: brl },
          { key: 'precoDireto', label: 'Direto', align: 'right', fmt: brl },
          { key: 'precoMarketplace', label: 'Marketplace', align: 'right', fmt: brl },
          { key: 'precoFinal', label: 'Fechado', align: 'right', render: (r) => r.precoFinal ? h('b', {}, brl(r.precoFinal)) : '—' }
        ], rows, { onEdit: editOrc, empty: 'Nenhum orçamento salvo nesta categoria.' })));
  }

  async function editOrc(row) {
    await form({
      title: 'Orçamento • ' + row.peca,
      fields: [
        { name: 'status', label: 'Status', type: 'select', options: ['Orçado', 'Aprovado', 'Entregue', 'Recusado'], value: row.status },
        { name: 'precoFinal', label: 'Preço fechado (R$)', type: 'number', value: row.precoFinal || Math.round(row.precoDireto || 0) },
        { name: 'lancar', label: 'Lançar o preço fechado como entrada no caixa hoje', type: 'checkbox', value: false, full: true }
      ],
      onSubmit: async (v) => {
        const saved = await S.orc.save(Object.assign({}, row, { status: v.status, precoFinal: v.precoFinal }));
        upsert('orcamentos', saved);
        if (v.lancar) {
          const resp = ((userObj && (userObj.name || userObj.email)) || 'Dungeon').split(' ')[0];
          await S.caixa.save({
            data: today(),
            tipo: 'Entrada',
            categoria: 'Encomenda',
            canal: '',
            valor: Number(v.precoFinal) || 0,
            descricao: row.peca + (row.cliente ? ' • ' + row.cliente : ''),
            responsavel: resp
          });
          toast('Entrada lançada no caixa.');
        } else {
          toast('Orçamento atualizado.');
        }
        render();
      },
      onDelete: async () => { await S.orc.remove(row.id); data.orcamentos = data.orcamentos.filter((x) => x.id !== row.id); toast('Orçamento excluído.'); render(); }
    });
  }

  /* ==================== 3. IMPRESSÕES & PERDAS (ABAS REGISTRO + IMPRESSÕES) ==================== */
  function renderImpressoes() {
    const all = impressoes().slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const meses = Array.from(new Set(all.map((x) => ym(x.data)).concat([ym(today())]))).sort().reverse();
    const list = filtroImpMes === 'todos' ? all : all.filter((x) => ym(x.data) === filtroImpMes);

    const okList = list.filter((x) => x.status !== 'PERDIDO');
    const perdList = list.filter((x) => x.status === 'PERDIDO');
    const horasOk = sum(okList, (x) => x.horasImpressao);
    const horasPerd = sum(perdList, (x) => x.horasImpressao);
    const matOkG = sum(okList, (x) => x.peso);
    const matPerdG = sum(perdList, (x) => x.peso);
    const matOkR = sum(okList, (x) => x.custoMaterial);
    const matPerdR = sum(perdList, (x) => x.custoMaterial);
    const taxaFalhaReal = (matOkG + matPerdG) > 0 ? matPerdG / (matOkG + matPerdG) : 0;

    // Consolidação por material (igual à aba Impressões de Projetos)
    const porMat = {};
    list.forEach((x) => {
      const k = x.material || 'Não informado';
      if (!porMat[k]) porMat[k] = { material: k, hOk: 0, hPerd: 0, gOk: 0, rOk: 0, gPerd: 0, rPerd: 0 };
      if (x.status === 'PERDIDO') {
        porMat[k].hPerd += Number(x.horasImpressao) || 0;
        porMat[k].gPerd += Number(x.peso) || 0;
        porMat[k].rPerd += Number(x.custoMaterial) || 0;
      } else {
        porMat[k].hOk += Number(x.horasImpressao) || 0;
        porMat[k].gOk += Number(x.peso) || 0;
        porMat[k].rOk += Number(x.custoMaterial) || 0;
      }
    });
    const resumoMat = Object.values(porMat).sort((a, b) => (b.gOk + b.gPerd) - (a.gOk + a.gPerd));

    const cBar = chartBox(230);
    const fmtH = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'h';
    const fmtG = (v) => Math.round(Number(v) || 0).toLocaleString('pt-BR') + 'g';

    mount(view,
      h('div', { class: 'row' },
        h('label', { class: 'field', style: 'max-width:200px' },
          h('span', {}, 'Período'),
          h('select', { onchange: (e) => { filtroImpMes = e.target.value; render(); } },
            [h('option', { value: 'todos', selected: filtroImpMes === 'todos' }, 'Todo o histórico')].concat(
              meses.map((m) => h('option', { value: m, selected: m === filtroImpMes }, monthLabel(m)))))),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', type: 'button', onclick: () => novaImpressao() }, '+ Registrar impressão')),
      h('div', { class: 'grid g4' },
        kpi('Tempo impresso (OK)', fmtH(horasOk), 'perdido: ' + fmtH(horasPerd), 'accent'),
        kpi('Material usado (OK)', fmtG(matOkG), brl(matOkR) + ' em insumos', 'ok'),
        kpi('Material perdido', fmtG(matPerdG), brl(matPerdR) + ' em falhas (' + perdList.length + ' prints)', matPerdG > 0 ? 'warn' : 'ok'),
        kpi('Taxa de falha real', pct(taxaFalhaReal, 1), 'referência na calculadora: ' + P().taxaFalha + '%', taxaFalhaReal * 100 > P().taxaFalha ? 'err' : 'ok')),
      resumoMat.length ? h('div', { class: 'grid g2' },
        section('Consolidado por material', null, table([
          { key: 'material', label: 'Material' },
          { key: 'hOk', label: 'Horas OK', align: 'right', fmt: fmtH },
          { key: 'gOk', label: 'Usado', align: 'right', render: (r) => fmtG(r.gOk) + ' (' + brl(r.rOk) + ')' },
          { key: 'gPerd', label: 'Perdido', align: 'right', render: (r) => r.gPerd ? h('span', { class: 'tag warn' }, fmtG(r.gPerd) + ' · ' + brl(r.rPerd)) : '—' }
        ], resumoMat)),
        section('Usado × Perdido (g por mês)', null, cBar)) : null,
      section('Registro de impressões (baixa automática no estoque)', [h('span', { class: 'tag' }, list.length + ' registros')],
        table([
          { key: 'data', label: 'Data', fmt: fmtDate },
          { key: 'impressora', label: 'Impressora', render: (r) => h('span', { class: 'tag info' }, r.impressora || '—') },
          { key: 'projeto', label: 'Projeto' },
          { key: 'material', label: 'Material' },
          { key: 'horasImpressao', label: 'Impressão', align: 'right', fmt: fmtH },
          { key: 'peso', label: 'Peso', align: 'right', fmt: fmtG },
          { key: 'custoMaterial', label: 'Custo mat.', align: 'right', fmt: brl },
          { key: 'status', label: 'Status', render: (r) => h('span', { class: 'tag ' + (r.status === 'PERDIDO' ? 'err' : 'ok') }, r.status || 'OK') }
        ], list, {
          onEdit: novaImpressao,
          empty: 'Nenhuma impressão registrada ainda. Clique em "+ Registrar impressão" para acompanhar consumo real, perdas e baixar o estoque automaticamente.'
        })));

    if (resumoMat.length) {
      const mKeys = Array.from(new Set(all.map((x) => ym(x.data)))).sort().slice(-6);
      chart(cBar.querySelector('canvas'), {
        type: 'bar',
        stacked: true,
        data: {
          labels: mKeys.map(monthLabel),
          datasets: [
            { label: 'Usado OK (g)', data: mKeys.map((m) => Math.round(sum(all.filter((x) => ym(x.data) === m && x.status !== 'PERDIDO'), (x) => x.peso))) },
            { label: 'Perdido (g)', data: mKeys.map((m) => Math.round(sum(all.filter((x) => ym(x.data) === m && x.status === 'PERDIDO'), (x) => x.peso))) }
          ]
        }
      });
    }
  }

  async function novaImpressao(row) {
    const isEdit = Boolean(row && row.id);
    row = row || {};
    const estOpts = [['', 'Outro (sem baixar estoque)']].concat((data.estoque || []).map((e) => [e.id, e.item + ' (' + (e.quantidade ?? 0) + ' ' + (e.unidade || 'g') + ')']));
    await form({
      title: isEdit ? 'Editar registro de impressão' : 'Registrar impressão',
      fields: [
        { name: 'data', label: 'Data', type: 'date', value: row.data || today(), required: true },
        { name: 'impressora', label: 'Impressora', type: 'select', options: impressoras().map((x) => x.nome), value: row.impressora || impressoras()[0].nome },
        { name: 'projeto', label: 'Projeto / Peça', value: row.projeto || '', required: true },
        { name: 'status', label: 'Status', type: 'select', options: ['OK', 'PERDIDO'], value: row.status || 'OK' },
        { name: 'estoqueId', label: 'Material do estoque', type: 'select', options: estOpts, value: row.estoqueId || '' },
        { name: 'peso', label: 'Peso / Volume gasto (g ou ml)', type: 'number', value: row.peso ?? '', required: true },
        { name: 'horasImpressao', label: 'Tempo de impressão (h)', type: 'number', value: row.horasImpressao ?? '' },
        { name: 'horasPintura', label: 'Tempo pintura/acab. (h)', type: 'number', value: row.horasPintura ?? '' },
        { name: 'baixarEstoque', label: 'Descontar automaticamente do estoque agora', type: 'checkbox', value: !isEdit, full: true }
      ],
      onSubmit: async (v) => {
        const estItem = (data.estoque || []).find((e) => e.id === v.estoqueId);
        const peso = Number(v.peso) || 0;
        const precoKg = estItem ? (Number(estItem.preco) || 0) : 0;
        const custoMaterial = Math.round(((peso / 1000) * precoKg) * 100) / 100;
        const item = {
          id: row.id || D.uid(),
          data: v.data,
          impressora: v.impressora,
          projeto: v.projeto,
          status: v.status,
          estoqueId: v.estoqueId || '',
          material: estItem ? estItem.item : (row.material || 'Manual'),
          peso,
          horasImpressao: Number(v.horasImpressao) || 0,
          horasPintura: Number(v.horasPintura) || 0,
          custoMaterial
        };
        const next = impressoes().slice();
        const idx = next.findIndex((x) => x.id === item.id);
        if (idx >= 0) next[idx] = item; else next.push(item);

        if (v.baixarEstoque && estItem && peso > 0) {
          const fator = (estItem.unidade === 'kg' || estItem.unidade === 'L') ? peso / 1000 : peso;
          const novaQtd = Math.max(0, Math.round(((Number(estItem.quantidade) || 0) - fator) * 1000) / 1000);
          upsert('estoque', await S.est.save(Object.assign({}, estItem, { quantidade: novaQtd })));
        }
        st = await D.settings.set('dungeon', { impressoes: next });
        toast(v.baixarEstoque && estItem ? 'Impressão salva e estoque atualizado.' : 'Impressão salva.');
        render();
      },
      onDelete: isEdit ? async () => {
        const next = impressoes().filter((x) => x.id !== row.id);
        st = await D.settings.set('dungeon', { impressoes: next });
        toast('Registro removido.');
        render();
      } : null
    });
  }

  /* ==================== 4. ESTOQUE ==================== */
  function renderEstoque() {
    const all = (data.estoque || []).slice().sort((a, b) => String(a.item).localeCompare(String(b.item)));
    const baixo = all.filter((e) => Number(e.minimo) && Number(e.quantidade) <= Number(e.minimo));
    const valorTotal = sum(all, (e) => (Number(e.quantidade) || 0) * (Number(e.preco) || 0) / (e.unidade === 'g' || e.unidade === 'ml' ? 1000 : 1));
    const tipos = Array.from(new Set(all.map((e) => e.tipo).filter(Boolean))).sort();

    const tbodyWrap = h('div');
    function drawTable() {
      const q = normStr(filtroEstBusca);
      const list = all.filter((e) => {
        if (filtroEstTipo !== 'all' && e.tipo !== filtroEstTipo) return false;
        if (q && !normStr((e.item || '') + ' ' + (e.tipo || '') + ' ' + (e.obs || '')).includes(q)) return false;
        return true;
      });
      mount(tbodyWrap, table([
        { key: 'item', label: 'Item', render: (e) => h('div', {}, h('b', {}, e.item), e.obs ? h('span', { class: 'sub-cell' }, e.obs) : null) },
        { key: 'tipo', label: 'Tipo', render: (e) => h('span', { class: 'tag info' }, e.tipo || 'Outro') },
        { key: 'quantidade', label: 'Disponível', align: 'right', render: (e) => h('span', { class: baixo.includes(e) ? 'tag warn' : '' }, (e.quantidade ?? 0) + ' ' + (e.unidade || '')) },
        { key: 'minimo', label: 'Mínimo', align: 'right', render: (e) => (e.minimo ? e.minimo + ' ' + (e.unidade || '') : '—') },
        { key: 'preco', label: 'Preço kg/L', align: 'right', fmt: brl },
        { key: 'repor', label: '', align: 'right', render: (e) => h('button', { class: 'btn ghost sm', type: 'button', onclick: () => reporEst(e) }, '+ Repor') }
      ], list, { onEdit: editEst, rowClass: (e) => (baixo.includes(e) ? 'alert' : ''), empty: 'Nenhum material encontrado.' }));
    }

    const filterBar = h('div', { class: 'filter-bar' },
      h('input', { type: 'search', placeholder: 'Buscar filamento, resina ou cor…', value: filtroEstBusca, oninput: (e) => { filtroEstBusca = e.target.value; drawTable(); } }),
      h('select', { onchange: (e) => { filtroEstTipo = e.target.value; drawTable(); } },
        [['all', 'Todos os tipos']].concat(tipos.map((t) => [t, t])).map(([v, l]) => h('option', { value: v, selected: v === filtroEstTipo }, l))));

    mount(view,
      h('div', { class: 'grid g3' },
        kpi('Materiais cadastrados', String(all.length), tipos.length + ' categorias'),
        kpi('Abaixo do mínimo', String(baixo.length), baixo.length ? 'precisa repor' : 'estoque saudável', baixo.length ? 'warn' : 'ok'),
        kpi('Valor em estoque', brl(valorTotal), 'calculado pelo preço atual kg/L', 'accent')),
      section('Materiais', [h('button', { class: 'btn sm', type: 'button', onclick: () => editEst() }, '+ Novo material')],
        filterBar,
        tbodyWrap));
    drawTable();
  }

  async function reporEst(e) {
    await form({
      title: 'Repor estoque • ' + e.item,
      submitLabel: 'Somar ao estoque',
      fields: [
        { name: 'add', label: 'Quantidade comprada (' + (e.unidade || 'g') + ')', type: 'number', value: e.unidade === 'g' || e.unidade === 'ml' ? 1000 : 1, required: true },
        { name: 'preco', label: 'Novo preço por kg/L (opcional)', type: 'number', value: e.preco }
      ],
      onSubmit: async (v) => {
        const novaQtd = Math.round(((Number(e.quantidade) || 0) + (Number(v.add) || 0)) * 1000) / 1000;
        upsert('estoque', await S.est.save(Object.assign({}, e, { quantidade: novaQtd, preco: Number(v.preco) || e.preco })));
        toast('Estoque reposto: ' + novaQtd + ' ' + (e.unidade || ''));
        render();
      }
    });
  }

  async function editEst(row) {
    row = row || {};
    await form({
      title: row.id ? 'Editar material' : 'Novo material',
      fields: [
        { name: 'item', label: 'Item (ex.: PETG Preto - MasterPrint)', value: row.item, required: true },
        { name: 'tipo', label: 'Tipo', type: 'select', options: ['Filamento', 'Resina', 'Tinta', 'Peça/insumo', 'Embalagem', 'Outro'], value: row.tipo || 'Filamento' },
        { name: 'quantidade', label: 'Quantidade em estoque', type: 'number', value: row.quantidade },
        { name: 'unidade', label: 'Unidade', type: 'select', options: ['g', 'ml', 'kg', 'L', 'un'], value: row.unidade || 'g' },
        { name: 'minimo', label: 'Avisar abaixo de', type: 'number', value: row.minimo },
        { name: 'preco', label: 'Preço por kg ou L (R$)', type: 'number', value: row.preco },
        { name: 'obs', label: 'Observação', value: row.obs, full: true }
      ],
      onSubmit: async (v) => { upsert('estoque', await S.est.save(Object.assign({}, row, v))); toast('Material salvo.'); render(); },
      onDelete: row.id ? async () => { await S.est.remove(row.id); data.estoque = data.estoque.filter((x) => x.id !== row.id); toast('Material removido.'); render(); } : null
    });
  }

  function upsert(col, row) { const arr = data[col] || (data[col] = []); const i = arr.findIndex((x) => x.id === row.id); if (i >= 0) arr[i] = row; else arr.push(row); }
})();
