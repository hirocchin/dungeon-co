/* Dungeon Co. • Produção (bases do Notion lidas e editadas pelo servidor) */
(function () {
  const D = Dash;
  const { h, form, section, today, fmtDate, toast, busy } = D;

  const NOTION_URL = 'https://app.notion.com/p/3a54f30bcc2b8096972cc84931590332';
  const BASES = {
    bancada: { nome: 'Bancada de Pintura', title: 'Peça', group: 'Etapa Atual', date: 'Prazo', meta: ['Cliente', 'Destino', 'Preço'] },
    calendario: { nome: 'Calendário de Conteúdo', title: 'Título / Gancho do Vídeo', group: 'Status do Vídeo', date: 'Data de Postagem', meta: ['Formato', 'Quem Edita'] },
    tarefas: { nome: 'Tarefas Gerais', title: 'Name', group: 'Status', date: 'Date', meta: ['Person'] },
    ideias: { nome: 'Ideias soltas', title: 'Ideia', date: 'Data adicionada', meta: ['Tipo', 'Notas'] }
  };
  const cache = {};
  let view, current = 'bancada', calMonth = today().slice(0, 7);

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, 'Produção'), h('p', { class: 'muted' }, 'Mesmos dados do Notion da Dungeon Co. O que mudar aqui muda lá.')),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => load(true) }, 'Atualizar Notion'),
          h('a', { class: 'btn ghost sm', href: NOTION_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Notion ↗'))),
      D.tabs([['bancada', 'Bancada'], ['calendario', 'Calendário'], ['tarefas', 'Tarefas'], ['ideias', 'Ideias']], (k) => { current = k; load(); }),
      view);
  });

  async function load(force) {
    const key = current;
    if (!cache[key] || force) {
      mount(view, h('p', { class: 'muted' }, 'Carregando ' + BASES[key].nome + '…'));
      try { cache[key] = await D.api('notionQuery', { db: key }); }
      catch (e) { mount(view, h('div', { class: 'card empty' }, h('h2', {}, 'Notion indisponível'), h('p', { class: 'muted' }, e.message))); return; }
    }
    if (key !== current) return;
    ({ bancada: renderBancada, calendario: renderCalendario, tarefas: renderTarefas, ideias: renderIdeias })[key]();
  }

  const opts = (key, prop) => (cache[key].schema[prop] && cache[key].schema[prop].options) || [];
  const refresh = () => load(true);

  async function editar(key, page, preset) {
    const { schema } = cache[key];
    const b = BASES[key];
    const vals = Object.assign({}, page ? page.values : {}, preset || {});
    const editaveis = Object.keys(schema).filter((n) => ['title', 'rich_text', 'number', 'select', 'status', 'date', 'checkbox', 'url'].includes(schema[n].type));
    editaveis.sort((a, c) => (a === b.title ? -1 : c === b.title ? 1 : 0));
    const fields = editaveis.map((n) => {
      const s = schema[n];
      const f = { name: n, label: n, value: vals[n] ?? '' };
      if (s.type === 'select' || s.type === 'status') { f.type = 'select'; f.options = (s.type === 'select' ? [''] : []).concat(s.options); }
      else if (s.type === 'number') f.type = 'number';
      else if (s.type === 'date') { f.type = 'date'; f.value = String(vals[n] || '').slice(0, 10); }
      else if (s.type === 'checkbox') f.type = 'checkbox';
      else if (s.type === 'rich_text') { f.type = 'textarea'; f.full = true; }
      if (s.type === 'title') { f.required = true; f.full = true; }
      return f;
    });
    await form({
      title: page ? 'Editar em ' + b.nome : 'Novo em ' + b.nome,
      fields,
      onSubmit: async (v) => { await D.api('notionSave', { db: key, pageId: page ? page.id : null, values: v }); toast('Salvo no Notion.'); refresh(); },
      onDelete: page ? async () => { await D.api('notionArchive', { db: key, pageId: page.id }); toast('Arquivado no Notion.'); refresh(); } : null
    });
  }

  function metaLine(key, p) {
    return BASES[key].meta.map((m) => {
      const v = p.values[m];
      if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
      return m === 'Preço' ? D.brl(v) : String(v);
    }).filter(Boolean).join(' • ');
  }

  function renderBancada() {
    const key = 'bancada', b = BASES[key];
    const cols = opts(key, b.group);
    const pages = cache[key].pages;
    mount(view, section(b.nome, [h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key) }, '+ Nova peça')],
      h('div', { class: 'kanban' }, cols.map((c) => {
        const items = pages.filter((p) => (p.values[b.group] || cols[0]) === c);
        return h('div', { class: 'kcol' },
          h('h3', {}, h('span', {}, c), h('span', { class: 'tag' }, String(items.length))),
          items.map((p) => h('div', { class: 'kcard', onclick: () => editar(key, p) },
            h('b', {}, p.values[b.title] || '(sem nome)'),
            p.values[b.date] ? h('span', { class: 'meta' + (p.values[b.date] < today() && c !== 'Finalizado' ? ' tag err' : '') }, 'prazo ' + fmtDate(p.values[b.date])) : null,
            metaLine(key, p) ? h('span', { class: 'meta' }, metaLine(key, p)) : null,
            h('select', { onclick: (e) => e.stopPropagation(), onchange: (e) => mover(key, p, e.target.value) },
              cols.map((o) => h('option', { value: o, selected: o === c }, o))))));
      }))));
  }

  async function mover(key, p, valor) {
    await busy(null, async () => {
      await D.api('notionSave', { db: key, pageId: p.id, values: { [BASES[key].group]: valor } });
      p.values[BASES[key].group] = valor;
      toast('Movido para ' + valor + '.');
      load();
    });
  }

  function renderCalendario() {
    const key = 'calendario', b = BASES[key];
    const [y, m] = calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const pages = cache[key].pages;
    const shift = (n) => { const d = new Date(y, m - 1 + n, 1); calMonth = iso(d).slice(0, 7); renderCalendario(); };
    const semData = pages.filter((p) => !p.values[b.date]);
    mount(view, section(first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), [
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => shift(-1) }, '‹'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { calMonth = today().slice(0, 7); renderCalendario(); } }, 'Hoje'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => shift(1) }, '›'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key, null, { [b.date]: today() }) }, '+ Novo post')],
      h('div', { class: 'cal' },
        ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => h('div', { class: 'dow' }, d)),
        days.map((d) => {
          const k = iso(d);
          const evs = pages.filter((p) => String(p.values[b.date] || '').slice(0, 10) === k);
          return h('div', { class: 'day' + (d.getMonth() !== m - 1 ? ' out' : '') + (k === today() ? ' today' : ''), ondblclick: () => editar(key, null, { [b.date]: k }) },
            h('span', { class: 'n' }, String(d.getDate())),
            evs.map((p) => h('div', { class: 'ev', title: (p.values[b.group] || '') + ' • ' + (p.values.Formato || ''), onclick: () => editar(key, p) }, p.values[b.title] || '(sem título)')));
        })),
      h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Clique num post para editar, duplo clique num dia para criar.'),
      semData.length ? h('div', { style: 'margin-top:14px' },
        h('div', { class: 'split-heading' }, h('h3', {}, 'Sem data (' + semData.length + ')')),
        semData.map((p) => h('div', { class: 'list-item', style: 'cursor:pointer', onclick: () => editar(key, p) },
          h('span', { class: 'tag' }, p.values[b.group] || '—'),
          h('span', {}, p.values[b.title] || '(sem título)')))) : null));
  }

  function renderTarefas() {
    const key = 'tarefas', b = BASES[key];
    const sts = opts(key, b.group);
    const pages = cache[key].pages.slice().sort((a, c) => String(a.values[b.date] || '9').localeCompare(String(c.values[b.date] || '9')));
    mount(view, section(b.nome, [h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key) }, '+ Nova tarefa')],
      h('div', { class: 'grid g3' }, sts.map((s) => {
        const items = pages.filter((p) => p.values[b.group] === s);
        return h('div', { class: 'kcol' },
          h('h3', {}, h('span', {}, s), h('span', { class: 'tag' }, String(items.length))),
          items.map((p) => h('div', { class: 'kcard', onclick: () => editar(key, p) },
            h('b', {}, p.values[b.title] || '(sem nome)'),
            h('span', { class: 'meta' }, [p.values[b.date] ? fmtDate(p.values[b.date]) : '', p.values.Person || ''].filter(Boolean).join(' • ')),
            h('select', { onclick: (e) => e.stopPropagation(), onchange: (e) => mover(key, p, e.target.value) },
              sts.map((o) => h('option', { value: o, selected: o === s }, o))))));
      }))));
  }

  function renderIdeias() {
    const key = 'ideias', b = BASES[key];
    const pages = cache[key].pages.slice().sort((a, c) => String(c.values[b.date] || '').localeCompare(String(a.values[b.date] || '')));
    mount(view, section(b.nome, [h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key, null, { [b.date]: today() }) }, '+ Nova ideia')],
      D.table([
        { key: 'd', label: 'Data', render: (p) => fmtDate(p.values[b.date]) },
        { key: 't', label: 'Ideia', render: (p) => h('b', {}, p.values[b.title]) },
        { key: 'tipo', label: 'Tipo', render: (p) => p.values.Tipo ? h('span', { class: 'tag info' }, p.values.Tipo) : '—' },
        { key: 'n', label: 'Notas', render: (p) => p.values.Notas || '' }
      ], pages, { onEdit: (p) => editar(key, p), empty: 'Nenhuma ideia registrada.' })));
  }
})();
