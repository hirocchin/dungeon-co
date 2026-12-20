/* Dungeon Co. • Produção (Kanban Trello + Calendário unificado + Priorização de tarefas + Sync Google Calendar) */
(function () {
  const D = Dash;
  const { h, brl, kpi, progress, form, section, today, fmtDate, toast, busy } = D;

  const NOTION_URL = 'https://app.notion.com/p/3a54f30bcc2b8096972cc84931590332';
  const COVER_COLORS = ['#3ecf9e', '#68a5ff', '#f0b44c', '#b287f5', '#f06a6a', '#4fd1e5'];
  const BASES = {
    bancada: { nome: 'Bancada de Pintura', title: 'Peça', group: 'Etapa Atual', date: 'Prazo', meta: ['Cliente', 'Destino', 'Preço'], done: 'Finalizado' },
    calendario: { nome: 'Calendário de Conteúdo', title: 'Título / Gancho do Vídeo', group: 'Status do Vídeo', date: 'Data de Postagem', meta: ['Formato', 'Quem Edita'] },
    tarefas: { nome: 'Tarefas Gerais', title: 'Name', group: 'Status', date: 'Date', meta: ['Person'], done: 'Feito' },
    ideias: { nome: 'Ideias soltas', title: 'Ideia', date: 'Data adicionada', meta: ['Tipo', 'Notas'] }
  };

  const cache = {};
  let st = {}, userObj = null, view, current = 'bancada', calMonth = today().slice(0, 7);
  let calFiltro = 'all'; // 'all' | 'calendario' | 'bancada' | 'tarefas'
  let tarefaFiltroPessoa = 'all'; // 'all' | 'mine'
  let openComposerCol = null;
  let detachPan = null;
  let drag = null; // { key, pageId, fromCol, cardEl, placeholder }

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  function normStr(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function daysDiff(iso) {
    if (!iso) return null;
    const d1 = new Date(today() + 'T12:00:00');
    const d2 = new Date(String(iso).slice(0, 10) + 'T12:00:00');
    if (isNaN(d2)) return null;
    return Math.round((d2 - d1) / 864e5);
  }

  function daysBadgeText(diff) {
    if (diff === null) return 'Sem prazo';
    if (diff < 0) return Math.abs(diff) + (Math.abs(diff) === 1 ? ' dia atrasado' : ' dias atrasados');
    if (diff === 0) return 'Vence hoje';
    if (diff === 1) return 'Amanhã';
    return 'Em ' + diff + ' dias';
  }

  function isAssignedToMe(personStr) {
    if (!personStr) return false;
    const first = normStr(((userObj && (userObj.name || userObj.email)) || '').split(/[\s@]/)[0]);
    if (!first) return false;
    const p = normStr(personStr);
    return p.includes(first) || (first.startsWith('vin') && p.includes('vin')) || (first.startsWith('jul') && p.includes('jul'));
  }

  const trelloMetaAll = () => (st && st.trelloMeta && typeof st.trelloMeta === 'object' ? st.trelloMeta : {});
  const cardMeta = (pageId) => trelloMetaAll()[pageId] || {};

  async function saveCardMeta(pageId, patch) {
    const all = Object.assign({}, trelloMetaAll());
    all[pageId] = Object.assign({}, all[pageId] || {}, patch);
    st = await D.settings.set('dungeon', { trelloMeta: all });
    return all[pageId];
  }

  function orderKey(key) { return 'dc.trello.order.' + key; }
  function loadOrder(key) {
    try { return JSON.parse(localStorage.getItem(orderKey(key)) || '{}'); } catch (e) { return {}; }
  }
  function saveOrder(key, map) {
    try { localStorage.setItem(orderKey(key), JSON.stringify(map)); } catch (e) {}
  }
  function sortColumnItems(key, colName, items) {
    const ord = loadOrder(key)[colName];
    if (!Array.isArray(ord) || !ord.length) return items;
    const pos = {};
    ord.forEach((id, i) => { pos[id] = i; });
    return items.slice().sort((a, b) => (pos[a.id] ?? 999999) - (pos[b.id] ?? 999999));
  }

  const RESPONSAVEIS_DEF = ['Vinicius', 'Julia', 'Vinicius, Julia'];

  function captureBoardScroll() {
    const board = view && view.querySelector('.trello-board');
    if (!board) return null;
    const cols = {};
    board.querySelectorAll('.kcol-body[data-col]').forEach((el) => { cols[el.dataset.col] = el.scrollTop; });
    return { left: board.scrollLeft, top: board.scrollTop, cols };
  }

  function restoreBoardScroll(snap) {
    if (!snap) return;
    const board = view && view.querySelector('.trello-board');
    if (!board) return;
    board.scrollLeft = snap.left || 0;
    board.scrollTop = snap.top || 0;
    board.querySelectorAll('.kcol-body[data-col]').forEach((el) => {
      if (snap.cols && snap.cols[el.dataset.col] != null) el.scrollTop = snap.cols[el.dataset.col];
    });
  }

  /** Dispara sync silencioso para o Google Calendar se a ação já estiver instalada no Apps Script */
  function pingCalendarSyncSilent() {
    D.api('syncTasksCalendar').catch(() => {});
  }

  function enableBoardPan(boardEl) {
    if (detachPan) { detachPan(); detachPan = null; }
    let down = false, startX = 0, startY = 0, scrollL = 0, scrollT = 0;

    boardEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.kcard, button, input, textarea, select, a, .kcol-composer')) return;
      down = true;
      startX = e.clientX;
      startY = e.clientY;
      scrollL = boardEl.scrollLeft;
      scrollT = boardEl.scrollTop;
      boardEl.classList.add('panning');
    });

    const onMove = (e) => {
      if (!down) return;
      e.preventDefault();
      boardEl.scrollLeft = scrollL - (e.clientX - startX);
      boardEl.scrollTop = scrollT - (e.clientY - startY);
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      boardEl.classList.remove('panning');
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    detachPan = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    boardEl.addEventListener('dragover', (e) => {
      if (!drag) return;
      const rect = boardEl.getBoundingClientRect();
      const edge = 76;
      if (e.clientX < rect.left + edge) boardEl.scrollLeft -= 16;
      else if (e.clientX > rect.right - edge) boardEl.scrollLeft += 16;
    });
  }

  D.boot(async (user) => {
    userObj = user;
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, 'Produção'), h('p', { class: 'muted' }, 'Quadro estilo Trello, calendário unificado e priorização inteligente sincronizados com o Notion.')),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => load(true) }, 'Atualizar Notion'),
          h('a', { class: 'btn ghost sm', href: NOTION_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Notion ↗'))),
      D.tabs([['bancada', 'Bancada'], ['calendario', 'Calendário'], ['tarefas', 'Tarefas'], ['ideias', 'Ideias']], (k) => { current = k; openComposerCol = null; load(); }),
      view);
    st = await D.settings.get('dungeon').catch(() => ({}));
  });

  async function ensureBases(keys, force) {
    const need = keys.filter((k) => force || !cache[k]);
    if (!need.length) return;
    await Promise.all(need.map(async (k) => {
      cache[k] = await D.api('notionQuery', { db: k });
    }));
  }

  async function load(force) {
    const key = current;
    const needed = key === 'calendario'
      ? ['calendario', 'bancada', 'tarefas']
      : key === 'tarefas'
        ? ['tarefas', 'bancada']
        : [key];
    const missing = needed.some((k) => force || !cache[k]);
    if (missing) {
      mount(view, h('p', { class: 'muted' }, 'Carregando ' + BASES[key].nome + '…'));
      try {
        await Promise.all([
          ensureBases(needed, force),
          force ? D.settings.get('dungeon').then((s) => { if (s) st = s; }).catch(() => {}) : Promise.resolve()
        ]);
      } catch (e) {
        mount(view, h('div', { class: 'card empty' }, h('h2', {}, 'Notion indisponível'), h('p', { class: 'muted' }, e.message)));
        return;
      }
    }
    if (key !== current) return;
    ({ bancada: () => renderTrello('bancada'), calendario: renderCalendario, tarefas: () => renderTarefas(), ideias: renderIdeias })[key]();
  }

  const opts = (key, prop) => (cache[key] && cache[key].schema[prop] && cache[key].schema[prop].options) || [];
  const refresh = () => load(true);

  async function editarSimples(key, page, preset) {
    await ensureBases([key], false);
    const { schema } = cache[key];
    const b = BASES[key];
    const vals = Object.assign({}, page ? page.values : {}, preset || {});
    const metaPrev = page ? cardMeta(page.id) : {};
    const editaveis = Object.keys(schema).filter((n) => ['title', 'rich_text', 'number', 'select', 'status', 'date', 'checkbox', 'url', 'people'].includes(schema[n].type));
    editaveis.sort((a, c) => (a === b.title ? -1 : c === b.title ? 1 : 0));
    const hasPeopleField = editaveis.some((n) => schema[n].type === 'people');
    const fields = editaveis.map((n) => {
      const s = schema[n];
      const f = { name: n, label: n, value: vals[n] ?? '' };
      if (s.type === 'select' || s.type === 'status') { f.type = 'select'; f.options = (s.type === 'select' ? [''] : []).concat(s.options); }
      else if (s.type === 'people') {
        const peopleOpts = (s.options && s.options.length) ? s.options : ['Vinicius', 'Julia'];
        f.type = 'select';
        f.options = [''].concat(peopleOpts).concat(peopleOpts.length >= 2 ? [peopleOpts.slice(0, 2).join(', ')] : []);
      }
      else if (s.type === 'number') f.type = 'number';
      else if (s.type === 'date') { f.type = 'date'; f.value = String(vals[n] || '').slice(0, 10); }
      else if (s.type === 'checkbox') f.type = 'checkbox';
      else if (s.type === 'rich_text') { f.type = 'textarea'; f.full = true; }
      if (s.type === 'title') { f.required = true; f.full = true; }
      return f;
    });
    if (!hasPeopleField) {
      fields.push({
        name: '__responsavel',
        label: 'Responsável (Membro)',
        type: 'select',
        options: [''].concat(RESPONSAVEIS_DEF),
        value: metaPrev.responsavel || ''
      });
    }
    const tituloModal = page
      ? (page.values[b.title] || 'Editar em ' + b.nome)
      : (preset && preset[b.date] ? 'Novo em ' + b.nome + ' (' + fmtDate(preset[b.date]) + ')' : 'Novo em ' + b.nome);
    await form({
      title: tituloModal,
      fields,
      onSubmit: async (v) => {
        const respLocal = v.__responsavel;
        const payload = Object.assign({}, v);
        delete payload.__responsavel;
        const saved = await D.api('notionSave', { db: key, pageId: page ? page.id : null, values: payload });
        const savedId = (saved && saved.page && saved.page.id) || (page && page.id);
        if (!hasPeopleField && savedId && respLocal !== undefined) {
          await saveCardMeta(savedId, { responsavel: respLocal });
        }
        if (key === 'tarefas') pingCalendarSyncSilent();
        toast('Salvo no Notion.');
        refresh();
      },
      onDelete: page ? async () => {
        await D.api('notionArchive', { db: key, pageId: page.id });
        if (key === 'tarefas') pingCalendarSyncSilent();
        toast('Arquivado no Notion.');
        refresh();
      } : null
    });
  }

  /* ==================== MODAL EXATO ESTILO TRELLO ==================== */
  function abrirCardTrello(key, page) {
    const { schema } = cache[key];
    const b = BASES[key];
    const cols = opts(key, b.group);
    const meta = JSON.parse(JSON.stringify(cardMeta(page.id)));
    if (!Array.isArray(meta.checklist)) meta.checklist = [];
    if (!Array.isArray(meta.comments)) meta.comments = [];
    let showCoverPicker = false;
    let showChecklistSec = meta.checklist.length > 0;
    let dirtyNotion = false;
    let dirtyMeta = false;

    const vals = Object.assign({}, page.values);
    const allEditable = Object.keys(schema).filter((n) => ['title', 'rich_text', 'number', 'select', 'status', 'date', 'checkbox', 'url', 'people'].includes(schema[n].type));
    const richFields = allEditable.filter((n) => schema[n].type === 'rich_text');
    const propFields = allEditable.filter((n) => n !== b.title && n !== b.group && schema[n].type !== 'rich_text');

    const dlg = h('dialog', { class: 'modal trello-modal' });
    const closeModal = () => { dlg.close(); dlg.remove(); };
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeModal(); });

    const autorNome = ((userObj && (userObj.name || userObj.email)) || 'Você').split(' ')[0];
    const iniciais = (nome) => String(nome || '?').trim().slice(0, 2).toUpperCase();

    const rerenderView = () => {
      if (current === 'calendario') renderCalendario();
      else if (current === 'tarefas') renderTarefas();
      else renderTrello(key);
    };

    async function salvarTudo(btn) {
      await busy(btn, async () => {
        if (dirtyNotion) {
          const payload = {};
          allEditable.forEach((n) => { payload[n] = vals[n] ?? ''; });
          const res = await D.api('notionSave', { db: key, pageId: page.id, values: payload });
          if (res && res.page) page.values = res.page.values;
          else Object.assign(page.values, payload);
          if (key === 'tarefas') pingCalendarSyncSilent();
        }
        if (dirtyMeta) {
          await saveCardMeta(page.id, {
            cover: meta.cover || '',
            descLocal: meta.descLocal || '',
            responsavel: meta.responsavel || '',
            rascunho: !!meta.rascunho,
            checklist: meta.checklist,
            comments: meta.comments
          });
        }
        toast('Cartão atualizado.');
        closeModal();
        rerenderView();
      });
    }

    function drawModal() {
      const curCol = vals[b.group] || cols[0] || '';
      const doneCount = meta.checklist.filter((c) => c.done).length;
      const clPct = meta.checklist.length ? Math.round(doneCount / meta.checklist.length * 100) : 0;

      const titleInput = h('input', {
        class: 'tm-title-input',
        type: 'text',
        value: vals[b.title] || '',
        placeholder: 'Título do cartão',
        oninput: (e) => { vals[b.title] = e.target.value; dirtyNotion = true; }
      });

      const listSelect = h('select', {
        onchange: (e) => { vals[b.group] = e.target.value; dirtyNotion = true; }
      }, cols.map((c) => h('option', { value: c, selected: c === curCol }, c)));

      const hasNativePeople = propFields.some((n) => schema[n].type === 'people');
      const propsEls = propFields.map((n) => {
        const s = schema[n];
        let input;
        if (s.type === 'select' || s.type === 'status') {
          const options = (s.type === 'select' ? [''] : []).concat(s.options || []);
          input = h('select', {
            'data-prop': n,
            onchange: (e) => { vals[n] = e.target.value; dirtyNotion = true; }
          }, options.map((o) => h('option', { value: o, selected: String(vals[n] || '') === o }, o || '—')));
        } else if (s.type === 'people') {
          const peopleOpts = (s.options && s.options.length) ? s.options : ['Vinicius', 'Julia'];
          const combo = peopleOpts.length >= 2 ? [peopleOpts.slice(0, 2).join(', ')] : [];
          const curVal = String(vals[n] || '');
          const options = [''].concat(peopleOpts).concat(combo);
          if (curVal && !options.includes(curVal)) options.push(curVal);
          input = h('select', {
            'data-prop': n,
            onchange: (e) => { vals[n] = e.target.value; meta.responsavel = e.target.value; dirtyNotion = true; dirtyMeta = true; }
          }, options.map((o) => h('option', { value: o, selected: curVal === o }, o || 'Sem responsável')));
        } else if (s.type === 'date') {
          input = h('input', {
            type: 'date',
            'data-prop': n,
            value: String(vals[n] || '').slice(0, 10),
            onchange: (e) => { vals[n] = e.target.value; dirtyNotion = true; }
          });
        } else if (s.type === 'number') {
          input = h('input', {
            type: 'number',
            step: 'any',
            'data-prop': n,
            value: vals[n] ?? '',
            oninput: (e) => { vals[n] = e.target.value === '' ? '' : Number(e.target.value); dirtyNotion = true; }
          });
        } else if (s.type === 'checkbox') {
          input = h('input', {
            type: 'checkbox',
            'data-prop': n,
            checked: !!vals[n],
            onchange: (e) => { vals[n] = e.target.checked; dirtyNotion = true; }
          });
        } else {
          input = h('input', {
            type: s.type === 'url' ? 'url' : 'text',
            'data-prop': n,
            value: vals[n] ?? '',
            oninput: (e) => { vals[n] = e.target.value; dirtyNotion = true; }
          });
        }
        return h('label', { class: 'field' }, h('span', {}, n), input);
      });

      // Sempre permite assignar a Vinicius / Julia / Ambos mesmo em bases sem coluna `people` no Notion (ex.: Bancada)
      if (!hasNativePeople) {
        const curResp = String(meta.responsavel || '');
        const respOpts = [''].concat(RESPONSAVEIS_DEF);
        if (curResp && !respOpts.includes(curResp)) respOpts.push(curResp);
        propsEls.unshift(h('label', { class: 'field' },
          h('span', {}, 'Responsável (Membro)'),
          h('select', {
            'data-prop': '__responsavel',
            onchange: (e) => { meta.responsavel = e.target.value; dirtyMeta = true; }
          }, respOpts.map((o) => h('option', { value: o, selected: curResp === o }, o || 'Sem responsável')))));
      }

      const descSection = h('div', { class: 'tm-section' },
        h('div', { class: 'tm-sec-head' }, h('span', { class: 'tm-sec-title' }, '☰ Descrição')),
        richFields.length
          ? richFields.map((n) => h('label', { class: 'field' },
            richFields.length > 1 ? h('span', { class: 'muted small' }, n) : null,
            h('textarea', {
              rows: 3,
              placeholder: 'Adicione uma descrição mais detalhada…',
              value: vals[n] || '',
              oninput: (e) => { vals[n] = e.target.value; dirtyNotion = true; }
            })))
          : h('textarea', {
            rows: 3,
            placeholder: 'Adicione uma descrição mais detalhada…',
            value: meta.descLocal || '',
            oninput: (e) => { meta.descLocal = e.target.value; dirtyMeta = true; }
          }));

      const newCheckIn = h('input', { type: 'text', placeholder: 'Adicionar um item…' });
      const addCheckItem = () => {
        const txt = newCheckIn.value.trim();
        if (!txt) return;
        meta.checklist.push({ id: D.uid(), text: txt, done: false });
        dirtyMeta = true;
        drawModal();
      };
      newCheckIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCheckItem(); } });

      const checklistSection = showChecklistSec ? h('div', { class: 'tm-section' },
        h('div', { class: 'tm-sec-head' },
          h('span', { class: 'tm-sec-title' }, '☑ Checklist', h('span', { class: 'tag ' + (clPct === 100 && meta.checklist.length ? 'ok' : '') }, clPct + '%')),
          meta.checklist.length ? h('button', {
            class: 'btn ghost sm',
            type: 'button',
            onclick: () => { meta.checklist = []; showChecklistSec = false; dirtyMeta = true; drawModal(); }
          }, 'Excluir') : null),
        progress(meta.checklist.length ? doneCount / meta.checklist.length : 0, clPct === 100 && meta.checklist.length ? 'ok' : ''),
        h('div', { class: 'tm-checklist-items' }, meta.checklist.map((it, idx) =>
          h('div', { class: 'tm-check-row' + (it.done ? ' done' : '') },
            h('input', { type: 'checkbox', checked: !!it.done, onchange: (e) => { it.done = e.target.checked; dirtyMeta = true; drawModal(); } }),
            h('span', {}, it.text),
            h('button', { class: 'icon-btn sm', type: 'button', title: 'Remover item', onclick: () => { meta.checklist.splice(idx, 1); dirtyMeta = true; drawModal(); } }, '×')))),
        h('div', { class: 'row', style: 'gap:6px' },
          h('div', { style: 'flex:1' }, newCheckIn),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: addCheckItem }, 'Adicionar'))) : null;

      const newCommIn = h('input', { type: 'text', placeholder: 'Escrever um comentário…' });
      const addComment = () => {
        const txt = newCommIn.value.trim();
        if (!txt) return;
        meta.comments.unshift({ id: D.uid(), autor: autorNome, at: new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), text: txt });
        dirtyMeta = true;
        drawModal();
      };
      newCommIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addComment(); } });

      const commentsSection = h('div', { class: 'tm-section' },
        h('div', { class: 'tm-sec-head' }, h('span', { class: 'tm-sec-title' }, '💬 Atividade')),
        h('div', { class: 'row', style: 'gap:8px' },
          h('span', { class: 'tm-avatar' }, iniciais(autorNome)),
          h('div', { style: 'flex:1' }, newCommIn),
          h('button', { class: 'btn ghost sm', type: 'button', onclick: addComment }, 'Comentar')),
        h('div', { class: 'tm-comments' }, meta.comments.map((cm, idx) =>
          h('div', { class: 'tm-comment' },
            h('span', { class: 'tm-avatar' }, iniciais(cm.autor)),
            h('div', { class: 'tm-comment-body' },
              h('div', { class: 'tm-comment-meta' },
                h('span', {}, h('b', {}, cm.autor), ' · ', cm.at),
                h('button', { class: 'icon-btn sm', type: 'button', title: 'Apagar', onclick: () => { meta.comments.splice(idx, 1); dirtyMeta = true; drawModal(); } }, '×')),
              h('div', {}, cm.text))))));

      const coverPicker = showCoverPicker ? h('div', { class: 'tm-cover-swatches' },
        COVER_COLORS.map((cor) => h('button', {
          type: 'button',
          class: 'tm-swatch' + (meta.cover === cor ? ' active' : ''),
          style: 'background:' + cor,
          title: 'Escolher cor de capa',
          onclick: () => { meta.cover = cor; dirtyMeta = true; drawModal(); }
        })),
        h('button', {
          type: 'button',
          class: 'btn ghost sm',
          style: 'width:100%;margin-top:4px',
          onclick: () => { meta.cover = ''; dirtyMeta = true; showCoverPicker = false; drawModal(); }
        }, 'Remover capa')) : null;

      const peoplePropName = propFields.find((n) => schema[n].type === 'people') || '__responsavel';
      const draftBanner = meta.rascunho ? h('div', { class: 'banner warn', style: 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap' },
        h('span', {}, h('b', {}, '⚠ Rascunho vindo de Orçamento aprovado: '), 'revise prazo, responsável e detalhes da peça.'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { meta.rascunho = false; if (meta.cover === '#f0b44c') meta.cover = ''; dirtyMeta = true; drawModal(); } }, '✓ Marcar como ajustado')) : null;

      const sidebar = h('aside', { class: 'tm-side' },
        h('div', { class: 'tm-side-group' },
          h('div', { class: 'tm-side-label' }, 'Adicionar ao cartão'),
          h('button', { class: 'tm-side-btn', type: 'button', onclick: () => { const el = dlg.querySelector('[data-prop="' + peoplePropName + '"]'); if (el) el.focus(); } }, '👤 Membros'),
          h('button', { class: 'tm-side-btn', type: 'button', onclick: () => { showChecklistSec = true; drawModal(); setTimeout(() => { const el = dlg.querySelector('.tm-section input[placeholder*="Adicionar um item"]'); if (el) el.focus(); }, 20); } }, '☑ Checklist'),
          h('button', { class: 'tm-side-btn', type: 'button', onclick: () => { const el = dlg.querySelector('[data-prop="' + b.date + '"]'); if (el) el.focus(); } }, '📅 Datas / Prazo'),
          h('button', { class: 'tm-side-btn', type: 'button', onclick: () => { showCoverPicker = !showCoverPicker; drawModal(); } }, '🎨 Capa'),
          coverPicker),
        h('div', { class: 'tm-side-group' },
          h('div', { class: 'tm-side-label' }, 'Ações'),
          h('button', { class: 'tm-side-btn', type: 'button', onclick: () => listSelect.focus() }, '→ Mover lista'),
          page.url ? h('a', { class: 'tm-side-btn', href: page.url, target: '_blank', rel: 'noopener' }, '⧉ Abrir no Notion ↗') : null,
          h('button', {
            class: 'tm-side-btn danger',
            type: 'button',
            onclick: async (e) => {
              if (!confirm('Arquivar este cartão no Notion?')) return;
              await busy(e.target, async () => {
                await D.api('notionArchive', { db: key, pageId: page.id });
                cache[key].pages = cache[key].pages.filter((x) => x.id !== page.id);
                if (key === 'tarefas') pingCalendarSyncSilent();
                toast('Cartão arquivado no Notion.');
                closeModal();
                rerenderView();
              });
            }
          }, '🗄 Arquivar')));

      mount(dlg,
        meta.cover ? h('div', { class: 'tm-cover', style: 'background:' + meta.cover },
          h('button', { class: 'icon-btn sm', type: 'button', style: 'background:rgba(0,0,0,0.35);color:#fff;border:0', title: 'Fechar', onclick: closeModal }, '✕')) : null,
        h('div', { class: 'tm-wrap' },
          h('div', { class: 'tm-header' },
            h('span', { class: 'tm-header-icon' }, '▭'),
            h('div', { class: 'tm-header-main' },
              titleInput,
              h('div', { class: 'tm-subtitle' }, 'na lista', listSelect)),
            !meta.cover ? h('button', { class: 'icon-btn sm', type: 'button', title: 'Fechar', onclick: closeModal }, '✕') : null),
          h('div', { class: 'tm-layout' },
            h('div', { class: 'tm-main' },
              draftBanner,
              propsEls.length ? h('div', { class: 'tm-props-grid' }, propsEls) : null,
              descSection,
              checklistSection,
              commentsSection),
            sidebar)),
        h('div', { class: 'tm-foot' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: closeModal }, 'Fechar'),
          h('button', { class: 'btn sm', type: 'button', onclick: (e) => salvarTudo(e.target) }, 'Salvar alterações')));
    }

    drawModal();
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  async function criarRapido(key, colName, titulo) {
    const b = BASES[key];
    const values = { [b.title]: titulo.trim(), [b.group]: colName };
    const res = await D.api('notionSave', { db: key, pageId: null, values });
    if (res && res.page) cache[key].pages.push(res.page);
    else await load(true);
    toast('Cartão adicionado em ' + colName + '.');
  }

  function dateBadge(iso, isDone) {
    if (!iso) return null;
    const d = String(iso).slice(0, 10);
    const diff = daysDiff(d);
    const tone = isDone ? 'ok' : (diff < 0 ? 'err' : (diff <= 2 ? 'warn' : ''));
    return h('span', { class: 'tag ' + tone }, '📅 ' + fmtDate(d));
  }

  /* ==================== COMPONENTE DE QUADRO TRELLO ==================== */
  function buildTrelloBoard(key, filterFn) {
    const b = BASES[key];
    const cols = opts(key, b.group);
    const allPages = cache[key].pages || [];
    const pages = filterFn ? allPages.filter(filterFn) : allPages;

    const getAfterElement = (container, clientY) => {
      const cards = Array.from(container.querySelectorAll('.kcard:not(.is-dragging-hidden)'));
      let closest = { offset: Number.NEGATIVE_INFINITY, el: null };
      cards.forEach((child) => {
        const box = child.getBoundingClientRect();
        const offset = clientY - (box.top + box.height / 2);
        if (offset < 0 && offset > closest.offset) closest = { offset, el: child };
      });
      return closest.el;
    };

    const cleanupDrag = () => {
      if (drag) {
        if (drag.cardEl) drag.cardEl.classList.remove('is-dragging-hidden');
        if (drag.placeholder && drag.placeholder.parentNode) drag.placeholder.remove();
        drag = null;
      }
      document.querySelectorAll('.kcol.drop-target').forEach((el) => el.classList.remove('drop-target'));
    };

    const rerenderSelf = () => (key === 'tarefas' ? renderTarefas() : renderTrello(key));

    const board = h('div', { class: 'trello-board' }, cols.map((colName) => {
      const rawItems = pages.filter((p) => (p.values[b.group] || cols[0]) === colName);
      const items = sortColumnItems(key, colName, rawItems);
      const colId = key + '|' + colName;
      const isComposerOpen = openComposerCol === colId;

      const bodyEl = h('div', { class: 'kcol-body', 'data-col': colName });
      const colEl = h('div', { class: 'kcol', 'data-col': colName });

      colEl.addEventListener('dragover', (e) => {
        if (!drag || drag.key !== key) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        document.querySelectorAll('.kcol.drop-target').forEach((el) => { if (el !== colEl) el.classList.remove('drop-target'); });
        colEl.classList.add('drop-target');

        const afterEl = getAfterElement(bodyEl, e.clientY);
        const emptyHint = bodyEl.querySelector('.kcol-empty');
        if (emptyHint) emptyHint.style.display = 'none';

        if (!afterEl) {
          if (bodyEl.lastElementChild !== drag.placeholder) bodyEl.appendChild(drag.placeholder);
        } else if (afterEl.previousElementSibling !== drag.placeholder) {
          bodyEl.insertBefore(drag.placeholder, afterEl);
        }
      });

      colEl.addEventListener('drop', async (e) => {
        if (!drag || drag.key !== key) return;
        e.preventDefault();
        const stDrag = drag;
        const siblings = Array.from(bodyEl.children).filter((el) =>
          el === stDrag.placeholder || (el.classList.contains('kcard') && el.dataset.id !== stDrag.pageId)
        );
        const newIds = siblings.map((el) => (el === stDrag.placeholder ? stDrag.pageId : el.dataset.id));
        cleanupDrag();

        const page = allPages.find((p) => p.id === stDrag.pageId);
        if (!page) return;
        const oldCol = page.values[b.group];
        page.values[b.group] = colName;

        const ordMap = loadOrder(key);
        if (oldCol !== colName && Array.isArray(ordMap[oldCol])) {
          ordMap[oldCol] = ordMap[oldCol].filter((id) => id !== stDrag.pageId);
        }
        ordMap[colName] = newIds;
        saveOrder(key, ordMap);

        rerenderSelf();

        if (oldCol !== colName) {
          try {
            await D.api('notionSave', { db: key, pageId: page.id, values: { [b.group]: colName } });
            if (key === 'tarefas') pingCalendarSyncSilent();
            toast('Movido para "' + colName + '".');
          } catch (err) {
            page.values[b.group] = oldCol;
            rerenderSelf();
            toast(err.message || 'Erro ao mover cartão no Notion.', 'err');
          }
        }
      });

      if (!items.length) {
        bodyEl.appendChild(h('div', { class: 'kcol-empty' }, 'Arraste um cartão para cá'));
      } else {
        items.forEach((p) => {
          const isDone = b.done && colName === b.done;
          const m = cardMeta(p.id);
          const badges = [];
          if (m.rascunho) badges.push(h('span', { class: 'tag warn' }, '⚠ Rascunho · ajustar'));
          const dt = dateBadge(p.values[b.date], isDone);
          if (dt) badges.push(dt);
          const respTxt = p.values['Person'] || m.responsavel || '';
          if (respTxt) badges.push(h('span', { class: 'tag info' }, '👤 ' + respTxt));
          if (p.values['Destino']) badges.push(h('span', { class: 'tag' }, p.values['Destino']));
          if (p.values['Preço']) badges.push(h('span', { class: 'tag ok' }, brl(p.values['Preço'])));
          if (Array.isArray(m.checklist) && m.checklist.length) {
            const dn = m.checklist.filter((c) => c.done).length;
            badges.push(h('span', { class: 'tag ' + (dn === m.checklist.length ? 'ok' : '') }, '☑ ' + dn + '/' + m.checklist.length));
          }
          if (Array.isArray(m.comments) && m.comments.length) {
            badges.push(h('span', { class: 'tag' }, '💬 ' + m.comments.length));
          }
          const metaTxt = [p.values['Cliente']].filter(Boolean).join(' • ');

          const cardEl = h('div', {
            class: 'kcard' + (m.rascunho ? ' is-draft' : ''),
            'data-id': p.id,
            draggable: 'true',
            onclick: () => abrirCardTrello(key, p)
          },
          m.cover ? h('div', { class: 'kcard-cover', style: 'background:' + m.cover }) : null,
          h('div', { class: 'kcard-title' }, p.values[b.title] || '(sem título)'),
          metaTxt ? h('div', { class: 'kcard-meta' }, metaTxt) : null,
          badges.length ? h('div', { class: 'kcard-badges' }, badges) : null);

          cardEl.addEventListener('dragstart', (e) => {
            const rect = cardEl.getBoundingClientRect();
            const ph = h('div', { class: 'kcard-placeholder', style: 'height:' + Math.max(54, Math.round(rect.height)) + 'px' });
            drag = { key, pageId: p.id, fromCol: colName, cardEl, placeholder: ph };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', p.id);
            setTimeout(() => {
              if (!drag || drag.cardEl !== cardEl) return;
              bodyEl.insertBefore(ph, cardEl);
              cardEl.classList.add('is-dragging-hidden');
            }, 0);
          });

          cardEl.addEventListener('dragend', () => {
            cleanupDrag();
            document.querySelectorAll('.kcol-empty').forEach((el) => { el.style.display = ''; });
          });

          bodyEl.appendChild(cardEl);
        });
      }

      let footerEl;
      if (isComposerOpen) {
        const ta = h('textarea', { placeholder: 'Digite um título para este cartão…' });
        const submitQuick = async (btn) => {
          const txt = ta.value.trim();
          if (!txt) return;
          await busy(btn, async () => {
            await criarRapido(key, colName, txt);
            openComposerCol = null;
            rerenderSelf();
          });
        };
        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitQuick(addBtn); }
          else if (e.key === 'Escape') { openComposerCol = null; rerenderSelf(); }
        });
        const addBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => submitQuick(addBtn) }, 'Adicionar cartão');
        footerEl = h('div', { class: 'kcol-composer' },
          ta,
          h('div', { class: 'kcol-composer-actions' },
            addBtn,
            h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { openComposerCol = null; editarSimples(key, null, { [b.group]: colName, [b.title]: ta.value.trim() }); } }, 'Detalhes'),
            h('button', { class: 'icon-btn sm', type: 'button', title: 'Cancelar', onclick: () => { openComposerCol = null; rerenderSelf(); } }, '✕')));
        setTimeout(() => ta.focus(), 0);
      } else {
        footerEl = h('button', {
          class: 'kcol-add',
          type: 'button',
          onclick: () => { openComposerCol = colId; rerenderSelf(); }
        }, '+ Adicionar um cartão');
      }

      colEl.append(
        h('div', { class: 'kcol-head' }, h('h3', {}, colName), h('span', { class: 'tag' }, String(items.length))),
        bodyEl,
        footerEl);
      return colEl;
    }));

    enableBoardPan(board);
    return board;
  }

  function renderTrello(key) {
    const snap = captureBoardScroll();
    const b = BASES[key];
    mount(view, section(b.nome, [
      h('span', { class: 'muted small' }, 'Cartões com prazo aparecem no Calendário · itens criados no Calendário entram aqui'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => editarSimples(key) }, '+ Novo cartão')
    ], buildTrelloBoard(key)));
    restoreBoardScroll(snap);
  }

  /* ==================== TAREFAS: PRIORIZAÇÃO POR DIAS + GOOGLE CALENDAR + TRELLO ==================== */
  function renderTarefas() {
    const snap = captureBoardScroll();
    const key = 'tarefas', b = BASES[key];
    const allTarefas = (cache.tarefas && cache.tarefas.pages) || [];
    const bancPages = (cache.bancada && cache.bancada.pages) || [];

    const filtradas = tarefaFiltroPessoa === 'mine'
      ? allTarefas.filter((p) => isAssignedToMe(p.values.Person))
      : allTarefas;

    const abertas = filtradas.filter((p) => p.values[b.group] !== b.done);
    const ordenadas = abertas.map((p) => ({
      page: p,
      diff: daysDiff(p.values[b.date]),
      title: p.values[b.title] || '(sem título)',
      status: p.values[b.group] || '',
      person: p.values.Person || '',
      date: p.values[b.date] || ''
    })).sort((a, c) => {
      if (a.diff === null && c.diff === null) return 0;
      if (a.diff === null) return 1;
      if (c.diff === null) return -1;
      return a.diff - c.diff;
    });

    const atrasadas = ordenadas.filter((x) => x.diff !== null && x.diff < 0);
    const urgentes = ordenadas.filter((x) => x.diff !== null && x.diff >= 0 && x.diff <= 3);
    const semana = ordenadas.filter((x) => x.diff !== null && x.diff > 3 && x.diff <= 7);
    const semPrazo = ordenadas.filter((x) => x.diff === null);

    const pessoaSwitch = h('div', { class: 'seg-switch' },
      [['all', 'Todas (' + allTarefas.length + ')'], ['mine', 'Minhas tarefas']].map(([k, lab]) =>
        h('button', { type: 'button', class: tarefaFiltroPessoa === k ? 'active' : '', onclick: () => { tarefaFiltroPessoa = k; renderTarefas(); } }, lab)));

    const aiBox = h('div', { class: 'ai-box', style: 'margin-top:12px' },
      h('p', { class: 'muted', style: 'margin:0' }, 'Clique em "Priorizar com IA" para receber uma ordem de execução dia a dia (próximos 7 dias) cruzando suas tarefas e prazos da bancada.'));

    const prioTop = ordenadas.slice(0, 8);

    const syncBtn = h('button', {
      class: 'btn ghost sm',
      type: 'button',
      onclick: (e) => busy(e.target, async () => {
        const r = await D.api('syncTasksCalendar');
        const v = r.vinicius || r;
        const j = r.julia;
        const msgV = 'Vinicius: +' + (v.criados || 0) + ' / ~' + (v.atualizados || 0) + ' / -' + (v.removidos || 0);
        const msgJ = j ? (j.skipped ? ' · Julia: compartilhe a agenda p/ ativar' : ' · Julia: +' + (j.criados || 0) + ' / ~' + (j.atualizados || 0) + ' / -' + (j.removidos || 0)) : '';
        toast('Google Calendar sincronizado (' + msgV + msgJ + ').');
      })
    }, '📅 Sincronizar Google Calendar');

    mount(view,
      h('div', { class: 'grid g4' },
        kpi('Atrasadas', String(atrasadas.length), atrasadas.length ? 'resolver primeiro!' : 'nenhuma atrasada', atrasadas.length ? 'err' : 'ok'),
        kpi('Urgentes (0–3 dias)', String(urgentes.length), urgentes.length ? 'foco imediato' : 'tranquilo nos próximos 3d', urgentes.length ? 'warn' : 'ok'),
        kpi('Próxima semana (4–7d)', String(semana.length), 'planejar na sequência', 'accent'),
        kpi('Sem data definida', String(semPrazo.length), semPrazo.length ? 'defina prazos p/ priorizar' : 'todas com prazo')),
      section('Priorização por prazo (ordem recomendada)', [
        pessoaSwitch,
        syncBtn,
        h('button', { class: 'btn sm', type: 'button', onclick: () => priorizarComIA(aiBox, ordenadas, bancPages) }, 'Priorizar com IA')
      ],
        prioTop.length
          ? h('div', { class: 'prio-list' }, prioTop.map((x) => {
            const tone = x.diff === null ? '' : (x.diff < 0 ? 'err' : (x.diff <= 3 ? 'warn' : 'info'));
            return h('div', { class: 'prio-row', onclick: () => abrirCardTrello('tarefas', x.page) },
              h('span', { class: 'tag ' + tone }, daysBadgeText(x.diff)),
              h('div', { class: 'prio-row-main' },
                h('b', {}, x.title),
                h('span', {}, [x.date ? fmtDate(x.date) : 'Sem data', x.status, x.person].filter(Boolean).join(' · '))),
              h('span', { class: 'muted small' }, 'Abrir →'));
          }))
          : h('p', { class: 'muted small', style: 'margin:0' }, 'Nenhuma tarefa aberta neste filtro.'),
        aiBox),
      section('Quadro de tarefas (Trello)', [
        h('span', { class: 'muted small' }, 'Tarefas com data aparecem no Calendário e sincronizam com seu Google Calendar'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => editarSimples('tarefas') }, '+ Nova tarefa')
      ], buildTrelloBoard('tarefas', tarefaFiltroPessoa === 'mine' ? (p) => isAssignedToMe(p.values.Person) : null)));
    restoreBoardScroll(snap);
  }

  function priorizarComIA(box, tarefasOrd, bancPages) {
    const bancAbertas = bancPages
      .filter((p) => p.values['Etapa Atual'] !== 'Finalizado')
      .map((p) => p.values['Peça'] + ' | etapa=' + (p.values['Etapa Atual'] || '?') + ' | prazo=' + (p.values['Prazo'] || 'sem prazo') + (p.values['Cliente'] ? ' | cliente=' + p.values['Cliente'] : ''));

    const tarLinhas = tarefasOrd.map((x) =>
      x.title + ' | prazo=' + (x.date || 'sem data') + ' (' + daysBadgeText(x.diff) + ') | status=' + x.status + (x.person ? ' | resp=' + x.person : '')
    );

    const prompt = [
      'Você é um gerente de produção ágil da Dungeon Co. Hoje é ' + fmtDate(today()) + '.',
      'Responda em português do Brasil, de forma bem direta e prática, sem inventar tarefas.',
      '',
      'TAREFAS ABERTAS:',
      tarLinhas.join('\n') || 'Nenhuma tarefa aberta.',
      '',
      'PEÇAS NA BANCADA (NOTION):',
      bancAbertas.join('\n') || 'Nenhuma peça ativa.',
      '',
      'MONTE UMA ANÁLISE DE PRIORIZAÇÃO EM 3 BLOCOS:',
      '1. Top 3 prioridades imediatas (hoje e amanhã) explicando o porquê com base nos dias restantes e gargalos.',
      '2. Plano dia a dia para os próximos 7 dias (distribuindo tarefas e prazos da bancada sem sobrecarregar).',
      '3. Tarefas sem prazo ou com risco de atraso que precisam de data/renegociação agora.'
    ].join('\n');
    D.askAI(prompt, box);
  }

  /* ==================== CALENDÁRIO UNIFICADO (POSTS + BANCADA + TAREFAS) ==================== */
  function renderCalendario() {
    const [y, m] = calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const shift = (n) => { const d = new Date(y, m - 1 + n, 1); calMonth = iso(d).slice(0, 7); renderCalendario(); };

    // Reúne eventos das 3 bases do Notion!
    const eventos = [];
    const pushFrom = (dbKey, prefix, cls) => {
      const b = BASES[dbKey];
      ((cache[dbKey] && cache[dbKey].pages) || []).forEach((p) => {
        const dt = String(p.values[b.date] || '').slice(0, 10);
        const isDone = b.done && p.values[b.group] === b.done;
        eventos.push({
          dbKey,
          page: p,
          date: dt,
          title: p.values[b.title] || '(sem título)',
          sub: [prefix, p.values[b.group], p.values.Formato || p.values.Person || p.values.Cliente].filter(Boolean).join(' · '),
          cls: cls + (isDone ? ' ev-done' : '')
        });
      });
    };

    if (calFiltro === 'all' || calFiltro === 'calendario') pushFrom('calendario', 'Post', 'ev-post');
    if (calFiltro === 'all' || calFiltro === 'bancada') pushFrom('bancada', 'Bancada', 'ev-bancada');
    if (calFiltro === 'all' || calFiltro === 'tarefas') pushFrom('tarefas', 'Tarefa', 'ev-tarefas');

    const semData = eventos.filter((e) => !e.date && e.dbKey === 'calendario');
    const openEv = (ev) => {
      if (ev.dbKey === 'calendario') editarSimples('calendario', ev.page);
      else abrirCardTrello(ev.dbKey, ev.page);
    };

    const filtroSwitch = h('div', { class: 'seg-switch' },
      [['all', 'Tudo'], ['calendario', 'Posts'], ['bancada', 'Bancada'], ['tarefas', 'Tarefas']].map(([k, lab]) =>
        h('button', { type: 'button', class: calFiltro === k ? 'active' : '', onclick: () => { calFiltro = k; renderCalendario(); } }, lab)));

    const novoNoDia = async (k) => {
      // Tudo criado pelo calendário vai para Bancada por padrão (assim aparece nos dois!), com opção de escolher Tarefa ou Post
      if (calFiltro === 'tarefas') return editarSimples('tarefas', null, { [BASES.tarefas.date]: k });
      if (calFiltro === 'calendario') return editarSimples('calendario', null, { [BASES.calendario.date]: k });
      await ensureBases(['bancada', 'tarefas', 'calendario'], false);
      const etapasBanc = opts('bancada', 'Etapa Atual');
      await form({
        title: 'Novo evento em ' + fmtDate(k),
        fields: [
          { name: 'destinoDb', label: 'Onde criar', type: 'select', options: [['bancada', 'Bancada (aparece no Kanban + Calendário)'], ['tarefas', 'Tarefa (aparece em Tarefas + Calendário + Google Calendar)'], ['calendario', 'Post / Conteúdo (Calendário editorial)']], value: 'bancada', full: true },
          { name: 'titulo', label: 'Título / Peça / Tarefa', required: true, full: true },
          { name: 'data', label: 'Data / Prazo', type: 'date', value: k, required: true },
          { name: 'responsavel', label: 'Responsável (Membro)', type: 'select', options: [''].concat(RESPONSAVEIS_DEF), value: '' },
          { name: 'etapa', label: 'Etapa inicial (se Bancada)', type: 'select', options: etapasBanc.length ? etapasBanc : [''], value: etapasBanc[0] || '' },
          { name: 'cliente', label: 'Cliente (opcional)', value: '' },
          { name: 'preco', label: 'Preço (R$, opcional)', type: 'number', value: '' }
        ],
        onSubmit: async (v) => {
          const db = v.destinoDb || 'bancada';
          const b = BASES[db];
          const payload = { [b.title]: v.titulo, [b.date]: v.data };
          if (db === 'bancada') {
            if (v.etapa) payload['Etapa Atual'] = v.etapa;
            if (v.cliente) payload['Cliente'] = v.cliente;
            if (v.preco !== '' && v.preco != null) payload['Preço'] = Number(v.preco);
          } else if (db === 'tarefas') {
            const stOpts = opts('tarefas', 'Status');
            if (stOpts[0]) payload['Status'] = stOpts[0];
            if (v.responsavel) payload['Person'] = v.responsavel;
          }
          const saved = await D.api('notionSave', { db, pageId: null, values: payload });
          const savedId = saved && saved.page && saved.page.id;
          if (savedId && v.responsavel) {
            await saveCardMeta(savedId, { responsavel: v.responsavel });
          }
          if (db === 'tarefas') pingCalendarSyncSilent();
          toast('Criado em ' + b.nome + ' e exibido no Calendário.');
          refresh();
        }
      });
    };

    mount(view, section(first.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), [
      filtroSwitch,
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => shift(-1) }, '‹'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { calMonth = today().slice(0, 7); renderCalendario(); } }, 'Hoje'),
      h('button', { class: 'btn ghost sm', type: 'button', onclick: () => shift(1) }, '›'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => novoNoDia(today()) }, '+ Novo evento')],
      h('div', { class: 'seg-legend', style: 'margin:0 0 10px' },
        h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:var(--accent)' }), 'Post / Conteúdo'),
        h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:var(--warn)' }), 'Prazo Bancada'),
        h('span', { class: 'seg-legend-item' }, h('span', { class: 'dot', style: 'background:var(--info)' }), 'Tarefa')),
      h('div', { class: 'cal' },
        ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => h('div', { class: 'dow' }, d)),
        days.map((d) => {
          const k = iso(d);
          const evs = eventos.filter((ev) => ev.date === k);
          return h('div', {
            class: 'day' + (d.getMonth() !== m - 1 ? ' out' : '') + (k === today() ? ' today' : ''),
            title: 'Clique para adicionar evento em ' + fmtDate(k),
            onclick: () => novoNoDia(k)
          },
          h('div', { class: 'day-head' },
            h('span', { class: 'n' }, String(d.getDate())),
            h('button', {
              class: 'day-add',
              type: 'button',
              title: 'Adicionar evento em ' + fmtDate(k),
              onclick: (e) => { e.stopPropagation(); novoNoDia(k); }
            }, '+')),
          evs.map((ev) => h('div', {
            class: 'ev ' + ev.cls,
            title: ev.title + ' — ' + ev.sub + ' (clique para abrir)',
            onclick: (e) => { e.stopPropagation(); openEv(ev); }
          },
          ev.title,
          h('span', { class: 'ev-meta' }, ev.sub))));
        })),
      h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Qualquer cartão criado com data na Bancada ou em Tarefas entra aqui automaticamente. Clique num dia para criar ou em qualquer evento para editar.'),
      semData.length ? h('div', { style: 'margin-top:14px' },
        h('div', { class: 'split-heading' }, h('h3', {}, 'Posts sem data (' + semData.length + ')')),
        semData.map((ev) => h('div', { class: 'list-item', style: 'cursor:pointer', onclick: () => openEv(ev) },
          h('span', { class: 'tag' }, ev.page.values['Status do Vídeo'] || '—'),
          h('span', {}, ev.title)))) : null));
  }

  /* ==================== IDEIAS ==================== */
  function renderIdeias() {
    const key = 'ideias', b = BASES[key];
    const pages = cache[key].pages.slice().sort((a, c) => String(c.values[b.date] || '').localeCompare(String(a.values[b.date] || '')));
    mount(view, section(b.nome, [h('button', { class: 'btn sm', type: 'button', onclick: () => editarSimples(key, null, { [b.date]: today() }) }, '+ Nova ideia')],
      D.table([
        { key: 'd', label: 'Data', render: (p) => fmtDate(p.values[b.date]) },
        { key: 't', label: 'Ideia', render: (p) => h('b', {}, p.values[b.title]) },
        { key: 'tipo', label: 'Tipo', render: (p) => p.values.Tipo ? h('span', { class: 'tag info' }, p.values.Tipo) : '—' },
        { key: 'n', label: 'Notas', render: (p) => p.values.Notas || '' }
      ], pages, { onEdit: (p) => editarSimples(key, p), empty: 'Nenhuma ideia registrada.' })));
  }
})();
