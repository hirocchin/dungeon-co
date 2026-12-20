/* Dungeon Co. • Produção (Kanban estilo Trello com drag-and-drop de cards + pan no fundo + Calendário 1-clique) */
(function () {
  const D = Dash;
  const { h, brl, form, section, today, fmtDate, toast, busy } = D;

  const NOTION_URL = 'https://app.notion.com/p/3a54f30bcc2b8096972cc84931590332';
  const BASES = {
    bancada: { nome: 'Bancada de Pintura', title: 'Peça', group: 'Etapa Atual', date: 'Prazo', meta: ['Cliente', 'Destino', 'Preço'], done: 'Finalizado' },
    calendario: { nome: 'Calendário de Conteúdo', title: 'Título / Gancho do Vídeo', group: 'Status do Vídeo', date: 'Data de Postagem', meta: ['Formato', 'Quem Edita'] },
    tarefas: { nome: 'Tarefas Gerais', title: 'Name', group: 'Status', date: 'Date', meta: ['Person'], done: 'Feito' },
    ideias: { nome: 'Ideias soltas', title: 'Ideia', date: 'Data adicionada', meta: ['Tipo', 'Notas'] }
  };
  const cache = {};
  let view, current = 'bancada', calMonth = today().slice(0, 7);
  let dragState = null; // { key, pageId, fromCol }
  let openComposerCol = null; // 'bancada|Etapa'
  let detachPan = null;

  function mount(el, ...items) {
    if (!el) return;
    el.replaceChildren(...items.flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false));
  }

  /** Pan horizontal/vertical ao clicar e arrastar no fundo ou cabeçalho do quadro (sem interferir no drag de cards!) */
  function enableBoardPan(boardEl) {
    if (detachPan) { detachPan(); detachPan = null; }
    let down = false, startX = 0, startY = 0, scrollL = 0, scrollT = 0;

    boardEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // Só ativa pan se clicar no fundo do board, espaço vazio da coluna ou cabeçalho — NUNCA sobre um card ou controle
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

    // Auto-scroll horizontal nas bordas enquanto arrasta um card
    boardEl.addEventListener('dragover', (e) => {
      if (!dragState) return;
      const rect = boardEl.getBoundingClientRect();
      const edge = 70;
      if (e.clientX < rect.left + edge) boardEl.scrollLeft -= 14;
      else if (e.clientX > rect.right - edge) boardEl.scrollLeft += 14;
    });
  }

  D.boot(async () => {
    view = h('div', { class: 'grid' });
    mount(document.getElementById('app'),
      h('div', { class: 'page-head' },
        h('div', {}, h('h1', {}, 'Produção'), h('p', { class: 'muted' }, 'Quadro estilo Trello sincronizado em tempo real com o Notion da Dungeon Co.')),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost sm', type: 'button', onclick: () => load(true) }, 'Atualizar Notion'),
          h('a', { class: 'btn ghost sm', href: NOTION_URL, target: '_blank', rel: 'noopener' }, 'Abrir no Notion ↗'))),
      D.tabs([['bancada', 'Bancada'], ['calendario', 'Calendário'], ['tarefas', 'Tarefas'], ['ideias', 'Ideias']], (k) => { current = k; openComposerCol = null; load(); }),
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
    ({ bancada: () => renderTrello('bancada'), calendario: renderCalendario, tarefas: () => renderTrello('tarefas'), ideias: renderIdeias })[key]();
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
    const tituloModal = page
      ? (page.values[b.title] || 'Editar em ' + b.nome)
      : (preset && preset[b.date] ? 'Novo evento em ' + fmtDate(preset[b.date]) : 'Novo cartão em ' + b.nome);
    await form({
      title: tituloModal,
      fields,
      onSubmit: async (v) => { await D.api('notionSave', { db: key, pageId: page ? page.id : null, values: v }); toast('Salvo no Notion.'); refresh(); },
      onDelete: page ? async () => { await D.api('notionArchive', { db: key, pageId: page.id }); toast('Arquivado no Notion.'); refresh(); } : null
    });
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

  /** Move cartão via drag-and-drop (com atualização otimista imediata + persistência no Notion) */
  async function dropCard(key, pageId, targetCol, beforePageId) {
    const b = BASES[key];
    const pages = cache[key].pages;
    const idx = pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    const page = pages[idx];
    const oldCol = page.values[b.group];

    // Reordena localmente na lista (suporta reordenar na mesma coluna ou posicionar em outra)
    pages.splice(idx, 1);
    page.values[b.group] = targetCol;
    if (beforePageId && beforePageId !== pageId) {
      const bIdx = pages.findIndex((p) => p.id === beforePageId);
      if (bIdx >= 0) pages.splice(bIdx, 0, page);
      else pages.push(page);
    } else {
      pages.push(page);
    }
    renderTrello(key);

    if (oldCol !== targetCol) {
      try {
        await D.api('notionSave', { db: key, pageId: page.id, values: { [b.group]: targetCol } });
        toast('Movido para "' + targetCol + '".');
      } catch (err) {
        page.values[b.group] = oldCol;
        renderTrello(key);
        toast(err.message || 'Erro ao mover cartão no Notion.', 'err');
      }
    }
  }

  function dateBadge(iso, isDone) {
    if (!iso) return null;
    const d = String(iso).slice(0, 10);
    const hoje = today();
    const em2d = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    const tone = isDone ? 'ok' : (d < hoje ? 'err' : (d <= em2d ? 'warn' : ''));
    return h('span', { class: 'tag ' + tone }, '📅 ' + fmtDate(d));
  }

  /* ==================== KANBAN ESTILO TRELLO (BANCADA & TAREFAS) ==================== */
  function renderTrello(key) {
    const b = BASES[key];
    const cols = opts(key, b.group);
    const pages = cache[key].pages || [];

    const board = h('div', { class: 'trello-board' }, cols.map((colName) => {
      const items = pages.filter((p) => (p.values[b.group] || cols[0]) === colName);
      const colId = key + '|' + colName;
      const isComposerOpen = openComposerCol === colId;

      const bodyEl = h('div', { class: 'kcol-body' });
      const colEl = h('div', { class: 'kcol', 'data-col': colName });

      // Drop zone na coluna inteira
      const onDragOver = (e) => {
        if (!dragState || dragState.key !== key) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        colEl.classList.add('drop-target');
      };
      const onDragLeave = (e) => {
        if (!colEl.contains(e.relatedTarget)) colEl.classList.remove('drop-target');
      };
      const onDrop = (e) => {
        if (!dragState || dragState.key !== key) return;
        e.preventDefault();
        colEl.classList.remove('drop-target');
        const st = dragState;
        dragState = null;
        dropCard(key, st.pageId, colName, null);
      };
      colEl.addEventListener('dragover', onDragOver);
      colEl.addEventListener('dragleave', onDragLeave);
      colEl.addEventListener('drop', onDrop);

      if (!items.length) {
        bodyEl.appendChild(h('div', { class: 'kcol-empty' }, 'Arraste um cartão para cá'));
      } else {
        items.forEach((p) => {
          const isDone = b.done && colName === b.done;
          const badges = [];
          const dt = dateBadge(p.values[b.date], isDone);
          if (dt) badges.push(dt);
          if (p.values['Destino']) badges.push(h('span', { class: 'tag info' }, p.values['Destino']));
          if (p.values['Preço']) badges.push(h('span', { class: 'tag ok' }, brl(p.values['Preço'])));
          if (p.values['Person']) badges.push(h('span', { class: 'tag' }, p.values['Person']));

          const metaTxt = [p.values['Cliente']].filter(Boolean).join(' • ');

          const cardEl = h('div', {
            class: 'kcard',
            draggable: 'true',
            onclick: () => editar(key, p)
          },
          h('div', { class: 'kcard-title' }, p.values[b.title] || '(sem título)'),
          metaTxt ? h('div', { class: 'kcard-meta' }, metaTxt) : null,
          badges.length ? h('div', { class: 'kcard-badges' }, badges) : null);

          cardEl.addEventListener('dragstart', (e) => {
            dragState = { key, pageId: p.id, fromCol: colName };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', p.id);
            setTimeout(() => cardEl.classList.add('is-dragging'), 0);
          });
          cardEl.addEventListener('dragend', () => {
            cardEl.classList.remove('is-dragging');
            document.querySelectorAll('.kcol.drop-target, .kcard.drop-before').forEach((el) => {
              el.classList.remove('drop-target', 'drop-before');
            });
            dragState = null;
          });
          cardEl.addEventListener('dragover', (e) => {
            if (!dragState || dragState.key !== key || dragState.pageId === p.id) return;
            e.preventDefault();
            e.stopPropagation();
            colEl.classList.add('drop-target');
            document.querySelectorAll('.kcard.drop-before').forEach((el) => el.classList.remove('drop-before'));
            cardEl.classList.add('drop-before');
          });
          cardEl.addEventListener('dragleave', () => cardEl.classList.remove('drop-before'));
          cardEl.addEventListener('drop', (e) => {
            if (!dragState || dragState.key !== key) return;
            e.preventDefault();
            e.stopPropagation();
            colEl.classList.remove('drop-target');
            cardEl.classList.remove('drop-before');
            const st = dragState;
            dragState = null;
            dropCard(key, st.pageId, colName, p.id);
          });

          bodyEl.appendChild(cardEl);
        });
      }

      // Rodapé da coluna: "+ Adicionar um cartão" estilo Trello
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
            h('button', { class: 'btn ghost sm', type: 'button', onclick: () => { openComposerCol = null; editar(key, null, { [b.group]: colName, [b.title]: ta.value.trim() }); } }, 'Detalhes'),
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
      h('span', { class: 'muted small' }, 'Arraste cartões entre listas · arraste o fundo p/ rolar o quadro'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key) }, '+ Novo cartão')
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
      h('button', { class: 'btn sm', type: 'button', onclick: () => editar(key, null, { [b.date]: today() }) }, '+ Novo evento')],
      h('div', { class: 'cal' },
        ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => h('div', { class: 'dow' }, d)),
        days.map((d) => {
          const k = iso(d);
          const evs = pages.filter((p) => String(p.values[b.date] || '').slice(0, 10) === k);
          return h('div', {
            class: 'day' + (d.getMonth() !== m - 1 ? ' out' : '') + (k === today() ? ' today' : ''),
            title: 'Clique para adicionar evento em ' + fmtDate(k),
            onclick: () => editar(key, null, { [b.date]: k })
          },
          h('div', { class: 'day-head' },
            h('span', { class: 'n' }, String(d.getDate())),
            h('button', {
              class: 'day-add',
              type: 'button',
              title: 'Adicionar evento em ' + fmtDate(k),
              onclick: (e) => { e.stopPropagation(); editar(key, null, { [b.date]: k }); }
            }, '+')),
          evs.map((p) => {
            const sub = [p.values[b.group], p.values.Formato].filter(Boolean).join(' · ');
            return h('div', {
              class: 'ev',
              title: (p.values[b.title] || '') + (sub ? ' — ' + sub : '') + ' (clique para alterar)',
              onclick: (e) => { e.stopPropagation(); editar(key, p); }
            },
            p.values[b.title] || '(sem título)',
            sub ? h('span', { class: 'ev-meta' }, sub) : null);
          }));
        })),
      h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Clique em qualquer dia (ou no "+") para adicionar quantos eventos quiser no mesmo dia. Clique sobre um evento para alterar ou arquivar.'),
      semData.length ? h('div', { style: 'margin-top:14px' },
        h('div', { class: 'split-heading' }, h('h3', {}, 'Sem data (' + semData.length + ')')),
        semData.map((p) => h('div', { class: 'list-item', style: 'cursor:pointer', onclick: () => editar(key, p) },
          h('span', { class: 'tag' }, p.values[b.group] || '—'),
          h('span', {}, p.values[b.title] || '(sem título)')))) : null));
  }

  /* ==================== IDEIAS ==================== */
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
