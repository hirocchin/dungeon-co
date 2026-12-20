/* Dungeon Co. • Produção (Kanban Trello completo: drag-and-drop com placeholder suave + Modal estilo Trello + Calendário 1-clique) */
(function () {
  const D = Dash;
  const { h, brl, progress, form, section, today, fmtDate, toast, busy } = D;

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
  let openComposerCol = null;
  let detachPan = null;

  // Estado único e sem flicker para drag-and-drop vertical e horizontal
  let drag = null; // { key, pageId, fromCol, cardEl, placeholder }

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  const trelloMetaAll = () => (st && st.trelloMeta && typeof st.trelloMeta === 'object' ? st.trelloMeta : {});
  const cardMeta = (pageId) => trelloMetaAll()[pageId] || {};

  async function saveCardMeta(pageId, patch) {
    const all = Object.assign({}, trelloMetaAll());
    all[pageId] = Object.assign({}, all[pageId] || {}, patch);
    st = await D.settings.set('dungeon', { trelloMeta: all });
    return all[pageId];
  }

  /** Ordem vertical personalizada por coluna (persiste no navegador e funciona suavemente entre sessões) */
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
    return items.slice().sort((a, b) => {
      const pa = pos[a.id] ?? 999999;
      const pb = pos[b.id] ?? 999999;
      return pa - pb;
    });
  }

  /** Pan horizontal/vertical ao arrastar no fundo ou cabeçalho (sem interferir nos cards) */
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

    // Auto-scroll horizontal nas bordas durante drag de card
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
        h('div', {}, h('h1', {}, 'Produção'), h('p', { class: 'muted' }, 'Quadro estilo Trello sincronizado em tempo real com o Notion da Dungeon Co.')),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => load(true) }, 'Atualizar Notion'),
          h('a', { class: 'btn ghost sm', href: NOTION_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Notion ↗'))),
      D.tabs([['bancada', 'Bancada'], ['calendario', 'Calendário'], ['tarefas', 'Tarefas'], ['ideias', 'Ideias']], (k) => { current = k; openComposerCol = null; load(); }),
      view);
    st = await D.settings.get('dungeon').catch(() => ({}));
  });

  async function load(force) {
    const key = current;
    if (!cache[key] || force) {
      mount(view, h('p', { class: 'muted' }, 'Carregando ' + BASES[key].nome + '…'));
      try {
        const [q, s] = await Promise.all([
          D.api('notionQuery', { db: key }),
          force ? D.settings.get('dungeon').catch(() => st) : Promise.resolve(st)
        ]);
        cache[key] = q;
        st = s || st;
      } catch (e) {
        mount(view, h('div', { class: 'card empty' }, h('h2', {}, 'Notion indisponível'), h('p', { class: 'muted' }, e.message)));
        return;
      }
    }
    if (key !== current) return;
    ({ bancada: () => renderTrello('bancada'), calendario: renderCalendario, tarefas: () => renderTrello('tarefas'), ideias: renderIdeias })[key]();
  }

  const opts = (key, prop) => (cache[key].schema[prop] && cache[key].schema[prop].options) || [];
  const refresh = () => load(true);

  /** Formulário genérico (usado para Calendário, Ideias e criação rápida com detalhes) */
  async function editarSimples(key, page, preset) {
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
    const tituloModal = page
      ? (page.values[b.title] || 'Editar em ' + b.nome)
      : (preset && preset[b.date] ? 'Novo evento em ' + fmtDate(preset[b.date]) : 'Novo em ' + b.nome);
    await form({
      title: tituloModal,
      fields,
      onSubmit: async (v) => { await D.api('notionSave', { db: key, pageId: page ? page.id : null, values: v }); toast('Salvo no Notion.'); refresh(); },
      onDelete: page ? async () => { await D.api('notionArchive', { db: key, pageId: page.id }); toast('Arquivado no Notion.'); refresh(); } : null
    });
  }

  /* ==================== MODAL EXATO ESTILO TRELLO (AO CLICAR NO CARTÃO) ==================== */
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

    // Copia editável dos valores do Notion
    const vals = Object.assign({}, page.values);
    const allEditable = Object.keys(schema).filter((n) => ['title', 'rich_text', 'number', 'select', 'status', 'date', 'checkbox', 'url'].includes(schema[n].type));
    const richFields = allEditable.filter((n) => schema[n].type === 'rich_text');
    const propFields = allEditable.filter((n) => n !== b.title && n !== b.group && schema[n].type !== 'rich_text');

    const dlg = h('dialog', { class: 'modal trello-modal' });
    const closeModal = () => { dlg.close(); dlg.remove(); };
    dlg.addEventListener('click', (e) => { if (e.target === dlg) closeModal(); });

    const autorNome = ((userObj && (userObj.name || userObj.email)) || 'Você').split(' ')[0];
    const iniciais = (nome) => String(nome || '?').trim().slice(0, 2).toUpperCase();

    async function salvarTudo(btn) {
      await busy(btn, async () => {
        if (dirtyNotion) {
          const payload = {};
          allEditable.forEach((n) => { payload[n] = vals[n] ?? ''; });
          const res = await D.api('notionSave', { db: key, pageId: page.id, values: payload });
          if (res && res.page) page.values = res.page.values;
          else Object.assign(page.values, payload);
        }
        if (dirtyMeta) {
          await saveCardMeta(page.id, {
            cover: meta.cover || '',
            descLocal: meta.descLocal || '',
            checklist: meta.checklist,
            comments: meta.comments
          });
        }
        toast('Cartão atualizado.');
        closeModal();
        renderTrello(key);
      });
    }

    function drawModal() {
      const curCol = vals[b.group] || cols[0] || '';
      const doneCount = meta.checklist.filter((c) => c.done).length;
      const clPct = meta.checklist.length ? Math.round(doneCount / meta.checklist.length * 100) : 0;

      // Input de título inline
      const titleInput = h('input', {
        class: 'tm-title-input',
        type: 'text',
        value: vals[b.title] || '',
        placeholder: 'Título do cartão',
        oninput: (e) => { vals[b.title] = e.target.value; dirtyNotion = true; }
      });

      // Dropdown da etapa no subtítulo ("na lista X")
      const listSelect = h('select', {
        onchange: (e) => { vals[b.group] = e.target.value; dirtyNotion = true; }
      }, cols.map((c) => h('option', { value: c, selected: c === curCol }, c)));

      // Propriedades do Notion (datas, etiquetas/selects, números, cliente, preço, etc.)
      const propsEls = propFields.map((n) => {
        const s = schema[n];
        let input;
        if (s.type === 'select' || s.type === 'status') {
          const options = (s.type === 'select' ? [''] : []).concat(s.options || []);
          input = h('select', {
            'data-prop': n,
            onchange: (e) => { vals[n] = e.target.value; dirtyNotion = true; }
          }, options.map((o) => h('option', { value: o, selected: String(vals[n] || '') === o }, o || '—')));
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

      // Seção Descrição (usa campos rich_text do Notion se existirem; senão usa meta.descLocal!)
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

      // Seção Checklist estilo Trello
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

      // Seção Atividade / Comentários estilo Trello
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

      // Picker de capa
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

      // Sidebar direita exatamente como no Trello
      const sidebar = h('aside', { class: 'tm-side' },
        h('div', { class: 'tm-side-group' },
          h('div', { class: 'tm-side-label' }, 'Adicionar ao cartão'),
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
                toast('Cartão arquivado no Notion.');
                closeModal();
                renderTrello(key);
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

  /** Cria cartão rapidamente direto do rodapé da coluna (igual "+ Adicionar um cartão" do Trello) */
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
    const hoje = today();
    const em2d = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    const tone = isDone ? 'ok' : (d < hoje ? 'err' : (d <= em2d ? 'warn' : ''));
    return h('span', { class: 'tag ' + tone }, '📅 ' + fmtDate(d));
  }

  /* ==================== KANBAN ESTILO TRELLO (DRAG SUAVE COM PLACEHOLDER ÚNICO) ==================== */
  function renderTrello(key) {
    const b = BASES[key];
    const cols = opts(key, b.group);
    const pages = cache[key].pages || [];

    const getAfterElement = (container, clientY) => {
      const cards = Array.from(container.querySelectorAll('.kcard:not(.is-dragging-hidden)'));
      let closest = { offset: Number.NEGATIVE_INFINITY, el: null };
      cards.forEach((child) => {
        const box = child.getBoundingClientRect();
        const offset = clientY - (box.top + box.height / 2);
        if (offset < 0 && offset > closest.offset) {
          closest = { offset, el: child };
        }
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

    const board = h('div', { class: 'trello-board' }, cols.map((colName) => {
      const rawItems = pages.filter((p) => (p.values[b.group] || cols[0]) === colName);
      const items = sortColumnItems(key, colName, rawItems);
      const colId = key + '|' + colName;
      const isComposerOpen = openComposerCol === colId;

      const bodyEl = h('div', { class: 'kcol-body', 'data-col': colName });
      const colEl = h('div', { class: 'kcol', 'data-col': colName });

      // Único listener de dragover na coluna inteira: posiciona o placeholder suavemente sem flicker!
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

        // Calcula nova ordem exata dos IDs na coluna destino a partir da posição do placeholder!
        const siblings = Array.from(bodyEl.children).filter((el) =>
          el === stDrag.placeholder || (el.classList.contains('kcard') && el.dataset.id !== stDrag.pageId)
        );
        const newIds = siblings.map((el) => (el === stDrag.placeholder ? stDrag.pageId : el.dataset.id));

        cleanupDrag();

        const page = pages.find((p) => p.id === stDrag.pageId);
        if (!page) return;
        const oldCol = page.values[b.group];
        page.values[b.group] = colName;

        // Persiste ordem vertical da coluna destino (e remove da origem se mudou de coluna)
        const ordMap = loadOrder(key);
        if (oldCol !== colName && Array.isArray(ordMap[oldCol])) {
          ordMap[oldCol] = ordMap[oldCol].filter((id) => id !== stDrag.pageId);
        }
        ordMap[colName] = newIds;
        saveOrder(key, ordMap);

        renderTrello(key);

        if (oldCol !== colName) {
          try {
            await D.api('notionSave', { db: key, pageId: page.id, values: { [b.group]: colName } });
            toast('Movido para "' + colName + '".');
          } catch (err) {
            page.values[b.group] = oldCol;
            renderTrello(key);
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
          const dt = dateBadge(p.values[b.date], isDone);
          if (dt) badges.push(dt);
          if (p.values['Destino']) badges.push(h('span', { class: 'tag info' }, p.values['Destino']));
          if (p.values['Preço']) badges.push(h('span', { class: 'tag ok' }, brl(p.values['Preço'])));
          if (p.values['Person']) badges.push(h('span', { class: 'tag' }, p.values['Person']));
          if (Array.isArray(m.checklist) && m.checklist.length) {
            const dn = m.checklist.filter((c) => c.done).length;
            badges.push(h('span', { class: 'tag ' + (dn === m.checklist.length ? 'ok' : '') }, '☑ ' + dn + '/' + m.checklist.length));
          }
          if (Array.isArray(m.comments) && m.comments.length) {
            badges.push(h('span', { class: 'tag' }, '💬 ' + m.comments.length));
          }

          const metaTxt = [p.values['Cliente']].filter(Boolean).join(' • ');

          const cardEl = h('div', {
            class: 'kcard',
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
            // Após capturar a imagem fantasma do navegador, substitui no lugar pelo placeholder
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

      // Rodapé da coluna: "+ Adicionar um cartão"
      let footerEl;
      if (isComposerOpen) {
        const ta = h('textarea', { placeholder: 'Digite um título para este cartão…' });
        const submitQuick = async (btn) => {
          const txt = ta.value.trim();
          if (!txt) return;
          await busy(btn, async () => {
            await criarRapido(key, colName, txt);
            openComposerCol = null;
            renderTrello(key);
          });
        };
        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitQuick(addBtn); }
          else if (e.key === 'Escape') { openComposerCol = null; renderTrello(key); }
        });
        const addBtn = h('button', { class: 'btn sm', type: 'button', onclick: () => submitQuick(addBtn) }, 'Adicionar cartão');
        footerEl = h('div', { class: 'kcol-composer' },
          ta,
          h('div', { class: 'kcol-composer-actions' },
            addBtn,
            h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { openComposerCol = null; editarSimples(key, null, { [b.group]: colName, [b.title]: ta.value.trim() }); } }, 'Detalhes'),
            h('button', { class: 'icon-btn sm', type: 'button', title: 'Cancelar', onclick: () => { openComposerCol = null; renderTrello(key); } }, '✕')));
        setTimeout(() => ta.focus(), 0);
      } else {
        footerEl = h('button', {
          class: 'kcol-add',
          type: 'button',
          onclick: () => { openComposerCol = colId; renderTrello(key); }
        }, '+ Adicionar um cartão');
      }

      colEl.append(
        h('div', { class: 'kcol-head' }, h('h3', {}, colName), h('span', { class: 'tag' }, String(items.length))),
        bodyEl,
        footerEl);
      return colEl;
    }));

    enableBoardPan(board);

    mount(view, section(b.nome, [
      h('span', { class: 'muted small' }, 'Arraste cartões para cima/baixo ou entre listas · clique no cartão p/ abrir detalhes'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => editarSimples(key) }, '+ Novo cartão')
    ], board));
  }

  /* ==================== CALENDÁRIO 1-CLIQUE ==================== */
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
      h('button', { class: 'btn sm', type: 'button', onclick: () => editarSimples(key, null, { [b.date]: today() }) }, '+ Novo evento')],
      h('div', { class: 'cal' },
        ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => h('div', { class: 'dow' }, d)),
        days.map((d) => {
          const k = iso(d);
          const evs = pages.filter((p) => String(p.values[b.date] || '').slice(0, 10) === k);
          return h('div', {
            class: 'day' + (d.getMonth() !== m - 1 ? ' out' : '') + (k === today() ? ' today' : ''),
            title: 'Clique para adicionar evento em ' + fmtDate(k),
            onclick: () => editarSimples(key, null, { [b.date]: k })
          },
          h('div', { class: 'day-head' },
            h('span', { class: 'n' }, String(d.getDate())),
            h('button', {
              class: 'day-add',
              type: 'button',
              title: 'Adicionar evento em ' + fmtDate(k),
              onclick: (e) => { e.stopPropagation(); editarSimples(key, null, { [b.date]: k }); }
            }, '+')),
          evs.map((p) => {
            const sub = [p.values[b.group], p.values.Formato].filter(Boolean).join(' · ');
            return h('div', {
              class: 'ev',
              title: (p.values[b.title] || '') + (sub ? ' — ' + sub : '') + ' (clique para alterar)',
              onclick: (e) => { e.stopPropagation(); editarSimples(key, p); }
            },
            p.values[b.title] || '(sem título)',
            sub ? h('span', { class: 'ev-meta' }, sub) : null);
          }));
        })),
      h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Clique em qualquer dia (ou no "+") para adicionar quantos eventos quiser no mesmo dia. Clique sobre um evento para alterar ou arquivar.'),
      semData.length ? h('div', { style: 'margin-top:14px' },
        h('div', { class: 'split-heading' }, h('h3', {}, 'Sem data (' + semData.length + ')')),
        semData.map((p) => h('div', { class: 'list-item', style: 'cursor:pointer', onclick: () => editarSimples(key, p) },
          h('span', { class: 'tag' }, p.values[b.group] || '—'),
          h('span', {}, p.values[b.title] || '(sem título)')))) : null));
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
