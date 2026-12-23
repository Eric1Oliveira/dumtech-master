// Caderno (#/workspace) — o "Notion" da DUMTech: Projetos, Tarefas, Reuniões e Documentos, páginas em
// árvore com editor de blocos, reuniões com transcrição e ata pela IA (Groq, grátis), tarefas de verdade,
// favoritos, lixeira, histórico e arquivos. Ícones de linha com cor, nada de emoji.
// Rotas: #/workspace · /projetos · /tarefas · /reunioes · /documentos · /<id> · /arquivos · /lixeira

import { html, setHtml, $, bindActions, createElement } from '../../shared/utils/dom.js';
import { formatRelative, formatDateTime, formatDate, normalize } from '../../shared/utils/format.js';
import { getState } from '../../core/state.js';
import { FILE_MAX_BYTES, formatBytes } from '../../core/workspace.js';
import { TEMPLATES, TEXT_TYPES, blocksToText, blocksToMarkdown, runsText } from '../../core/blocks.js';
import { transcriptText } from '../../core/minutes.js';
import { today } from '../../core/validate.js';
import { data } from '../../services/data.js';
import { canDo } from '../../services/auth.js';
import { openDialog, confirmDialog } from '../../shared/components/dialog.js';
import { dataTable } from '../../shared/components/table.js';
import { emptyState, loadError, toast, toastError, errorMessage } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { togglePopover } from '../../shared/components/popover.js';
import { createEditor } from './editor.js';
import { mountMeeting } from './meeting.js';
import { newPage } from './new-page.js';
import { AI_LEVELS, aiLevel, setAiLevel, aiStatus, clearModels, storageUsed, minutesModel } from './ai.js';
import { renderProjects, renderTasks, renderMeetings, renderDocs, pageIconHtml, redrawKeeping, syncTaskPanel } from './views.js';
import { aiWrite, aiRun } from '../../shared/components/ai-write.js';
import { REWRITE, rewriteMessages, draftMessages, pageMessages, scorePages, askMessages } from '../../core/ai-prompts.js';
import { textToBlocks, normalizeBlocks } from '../../core/blocks.js';
import { diffBlocks, applyBlockPatch, stableKey, sameValue, mergeById } from '../../core/live-merge.js';
import { PAGE_ICONS, ICON_COLORS, COLOR_LABEL, PROJECT_STATUS, DOC_TYPES, normalizeProps, pageIconName, progressOf } from '../../core/notebook.js';
import { renderGoals, isGoal, newGoal, projectLabel } from './goals.js';
import { renderGoal } from './goal-page.js';
import { drawViewers } from './live.js';
import { goalRows } from './goal-rows.js';
import { summarizeGoals } from '../../core/goals.js';

/** @typedef {import('../../modules/index.js').ModuleContext} Ctx */
/** @typedef {import('../../services/data.js').PageMeta} PageMeta */
/** @typedef {import('../../services/data.js').Page} Page */
/** @typedef {import('../../services/data.js').Task} Task */
/** @typedef {import('../../services/data.js').WorkspaceFile} WorkspaceFile */

const EXPANDED_KEY = 'dum.caderno.expanded';
const FAV_KEY = 'caderno.favorites';
const LOCK_MS = 70_000;
/** Tempo real: quando a lista/árvore foi lida pela última vez. Com alguém digitando (grava a cada segundo), as
 *  outras telas acompanham a cada ~1,5 s, sem ler o servidor a cada letra. */
let liveRefreshedAt = 0;
/** Busca pelo sentido: parecença mínima (0 a 1) para a página entrar como fonte da resposta. */
const SENSE_MIN = 0.33;
/** Seções do Caderno (como o menu lateral do Notion). */
const SECTIONS = /** @type {const} */ ([
  { key: 'metas', label: 'Metas', icon: 'target' },
  { key: 'projetos', label: 'Projetos', icon: 'folder' },
  { key: 'tarefas', label: 'Tarefas', icon: 'listChecks' },
  { key: 'reunioes', label: 'Reuniões', icon: 'mic' },
  { key: 'documentos', label: 'Documentos', icon: 'book' },
]);

const pageIcon = (/** @type {{ icon?: string, kind?: string, iconColor?: string }} */ p) => pageIconHtml(p);
const pageTitle = (/** @type {{ title: string, kind?: string }} */ p) => p.title.trim() || 'Sem título';
const readExpanded = () => {
  try {
    return new Set(/** @type {string[]} */ (JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '[]')));
  } catch {
    return new Set();
  }
};

/** @param {Ctx} ctx */
export async function render(ctx) {
  const { root, route, signal } = ctx;
  const { org, user } = getState();
  const manage = canDo('workspace.manage');
  const section = route.section ?? '';
  const view = section === 'arquivos' ? 'files' : section === 'lixeira' ? 'trash' : SECTIONS.some((s) => s.key === section) ? section : section ? 'page' : 'home';

  setHtml(
    root,
    html`<div class="cad">
      <aside class="cad-nav" aria-label="Páginas do Caderno">
        <div class="cad-nav__top">
          <label class="search-field cad-search">${icon('search')}<span class="sr-only">Buscar no Caderno</span>
            <input class="input input--bare" type="search" placeholder="Buscar no Caderno" data-search autocomplete="off"></label>
          ${manage
            ? html`<div class="cad-nav__new">
                <button type="button" class="btn btn--secondary btn--sm" data-action="new-page">${icon('plus')}<span>Página</span></button>
                <button type="button" class="btn btn--secondary btn--sm" data-action="new-meeting">${icon('mic')}<span>Reunião</span></button>
              </div>`
            : ''}
        </div>
        <nav class="cad-tree" data-tree><div class="skeleton"></div></nav>
        <div class="cad-nav__foot">
          <a class="cad-link ${view === 'files' ? 'is-active' : ''}" href="#/workspace/arquivos">${icon('paperclip')}<span>Arquivos</span></a>
          <a class="cad-link ${view === 'trash' ? 'is-active' : ''}" href="#/workspace/lixeira">${icon('trash')}<span>Lixeira</span><small data-trash-count></small></a>
          <button type="button" class="cad-link" data-action="ai-settings">${icon('zap')}<span>IA</span><small>${AI_LEVELS.find((l) => l.key === aiLevel())?.label ?? ''}</small></button>
        </div>
      </aside>
      <div class="cad-main" data-main><div class="skeleton"></div></div>
    </div>`,
  );
  const tree = /** @type {HTMLElement} */ ($('[data-tree]', root));
  const main = /** @type {HTMLElement} */ ($('[data-main]', root));

  /** @type {PageMeta[]} */
  let pages = [];
  /** @type {Task[]} */
  let tasks = [];
  /** @type {{ userId: string, name: string, email: string }[]} */
  let members = [];
  /** @type {import('../../services/data.js').Product[]} */
  let products = [];
  /** @type {{ id: string, name: string }[]} */
  let customers = [];
  /** @type {string[]} */
  let favorites = [];
  const expanded = readExpanded();
  const currentId = view === 'page' ? section : null;

  try {
    [pages, tasks, members, products, customers, favorites] = await Promise.all([
      data.pages.list(org.id),
      canDo('projects.view') ? data.tasks.list(org.id).catch(() => []) : Promise.resolve([]),
      data.members.list(org.id).then((list) => list.map((m) => ({ userId: m.userId, name: m.name || m.email, email: m.email }))).catch(() => []),
      canDo('products.view') ? data.products.list(org.id).catch(() => []) : Promise.resolve([]),
      canDo('customers.view') ? data.customers.list(org.id).then((l) => l.map((c) => ({ id: c.id, name: c.name, phone: c.phone ?? '' }))).catch(() => []) : Promise.resolve([]),
      data.prefs.get(org.id, FAV_KEY).then((v) => (Array.isArray(v) ? v : [])).catch(() => []),
    ]);
  } catch (error) {
    if (!signal.aborted) {
      setHtml(main, loadError(error));
      setHtml(tree, html``);
    }
    return;
  }
  if (signal.aborted) return;

  const byId = new Map(pages.map((p) => [p.id, p]));
  const alive = () => pages.filter((p) => !p.archivedAt);
  const childrenOf = (/** @type {string | null} */ id) => alive().filter((p) => p.parentId === id).sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
  const ancestors = (/** @type {string} */ id) => {
    const list = [];
    let cur = byId.get(id);
    const seen = new Set();
    while (cur?.parentId && !seen.has(cur.parentId)) {
      seen.add(cur.parentId);
      cur = byId.get(cur.parentId);
      if (cur) list.unshift(cur);
    }
    return list;
  };
  if (currentId) for (const a of ancestors(currentId)) expanded.add(a.id);
  const saveExpanded = () => localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded].slice(-300)));

  // Árvore ------------------------------------------------------------------------------------
  /** @param {PageMeta} p @param {number} depth @returns {any} */
  const item = (p, depth) => {
    const kids = childrenOf(p.id);
    const open = expanded.has(p.id);
    return html`<div class="cad-item ${p.id === currentId ? 'is-active' : ''}" data-depth="${Math.min(depth, 6)}">
        ${kids.length
          ? html`<button type="button" class="cad-caret ${open ? 'is-open' : ''}" data-action="expand" data-id="${p.id}" aria-expanded="${open}" aria-label="${open ? 'Fechar' : 'Abrir'} ${pageTitle(p)}"></button>`
          : html`<span class="cad-caret cad-caret--none" aria-hidden="true"></span>`}
        <a class="cad-item__link" href="#/workspace/${p.id}" ${p.id === currentId ? html`aria-current="page"` : ''}>${pageIcon(p)}<span class="cad-item__title">${pageTitle(p)}</span></a>
        ${manage ? html`<button type="button" class="cad-item__add" data-action="new-child" data-id="${p.id}" aria-label="Nova página dentro de ${pageTitle(p)}" title="Nova página dentro">+</button>` : ''}
      </div>
      ${open ? kids.map((k) => item(k, depth + 1)) : ''}`;
  };

  function drawTree() {
    const roots = childrenOf(null);
    const docs = roots.filter((p) => p.kind === 'page' && !isGoal(p));
    const inGoal = Boolean(currentId && isGoal(byId.get(currentId)));
    const goalsCount = alive().filter(isGoal).length;
    const projects = roots.filter((p) => p.kind === 'project');
    const favs = favorites.map((id) => byId.get(id)).filter((p) => p && !p.archivedAt);
    const open = tasks.filter((t) => t.status !== 'done' && t.assigneeId === user?.id).length;
    setHtml(
      tree,
      html`<a class="cad-link ${view === 'home' ? 'is-active' : ''}" href="#/workspace">${icon('home')}<span>Início</span></a>
        ${SECTIONS.map((s) => html`<a class="cad-link ${view === s.key || (s.key === 'metas' && inGoal) ? 'is-active' : ''}" href="#/workspace/${s.key}">${icon(s.icon)}<span>${s.label}</span>${s.key === 'tarefas' && open ? html`<small>${open}</small>` : ''}${s.key === 'metas' && goalsCount ? html`<small>${goalsCount}</small>` : ''}</a>`)}
        ${favs.length ? html`<p class="cad-group">Favoritos</p>${favs.map((p) => item(/** @type {PageMeta} */ (p), 0))}` : ''}
        ${projects.length ? html`<p class="cad-group">Projetos internos</p>${projects.map((p) => item(p, 0))}` : ''}
        <p class="cad-group">Páginas</p>
        ${docs.length ? docs.map((p) => item(p, 0)) : html`<p class="cad-none">Nenhuma página ainda</p>`}`,
    );
    const trash = pages.filter((p) => p.archivedAt).length;
    const count = $('[data-trash-count]', root);
    if (count) count.textContent = trash ? String(trash) : '';
  }
  drawTree();

  // Busca
  let searchTimer = 0;
  $('[data-search]', root)?.addEventListener('input', (event) => {
    const q = /** @type {HTMLInputElement} */ (event.target).value.trim();
    clearTimeout(searchTimer);
    if (q.length < 2) return drawTree();
    searchTimer = window.setTimeout(async () => {
      const local = alive().filter((p) => normalize(p.title).includes(normalize(q)));
      const remote = await data.pages.search(org.id, q).catch(() => []);
      if (signal.aborted) return;
      const ids = new Set(local.map((p) => p.id));
      const found = [...local, ...remote.filter((r) => !ids.has(r.id)).map((r) => byId.get(r.id)).filter(Boolean)];
      setHtml(
        tree,
        html`<p class="cad-group">Resultados para “${q}”</p>
          ${found.length
            ? found.map((p) => html`<div class="cad-item" data-depth="0"><span class="cad-caret cad-caret--none"></span><a class="cad-item__link" href="#/workspace/${/** @type {PageMeta} */ (p).id}">${pageIcon(/** @type {PageMeta} */ (p))}<span class="cad-item__title">${pageTitle(/** @type {PageMeta} */ (p))}</span></a></div>`)
            : html`<p class="cad-none">Nada encontrado</p>`}
          ${q.length >= 3 ? html`<button type="button" class="cad-sense" data-action="sense-search" title="Acha páginas pelo assunto, mesmo sem a palavra exata">${icon('sparkles')}<span>Buscar pelo sentido</span></button><div data-sense></div>` : ''}`,
      );
    }, 250);
  }, { signal });

  // Criação -----------------------------------------------------------------------------------
  /** @param {Parameters<typeof newPage>[1]} options */
  async function create(options) {
    try {
      const id = await newPage(org.id, options);
      if (options?.parentId) {
        expanded.add(options.parentId);
        saveExpanded();
      }
      location.hash = `#/workspace/${id}`;
    } catch (error) {
      toastError(error);
    }
  }

  const memberName = (/** @type {string | null} */ id) => members.find((m) => m.userId === id)?.name ?? '';

  bindActions(root, {
    'new-page': () => create({ templateId: 'blank' }),
    'new-meeting': () => create({ templateId: 'meeting' }),
    'new-goal': () => newGoal(viewCtx),
    'new-child': (el) => create({ templateId: 'blank', parentId: el.dataset.id ?? null }),
    template: (el) => create({ templateId: el.dataset.id }),
    expand: (el) => {
      const id = String(el.dataset.id);
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      saveExpanded();
      drawTree();
    },
    'ai-settings': () => aiSettings(),
    'ask-notebook': () => askNotebook(),
    'sense-search': async (el) => {
      const q = /** @type {HTMLInputElement | null} */ ($('[data-search]', root))?.value.trim() ?? '';
      if (q.length < 3) return;
      const sem = await import('./semantic.js');
      if (!(await sem.semanticAllowed())) return;
      const btn = /** @type {HTMLButtonElement} */ (el);
      const label = /** @type {HTMLElement} */ (btn.querySelector('span'));
      btn.disabled = true;
      try {
        const ranked = (await sem.semanticRank(q, await sem.pageTexts(org.id, alive()), (t) => (label.textContent = t))).slice(0, 8);
        const box = $('[data-sense]', root);
        if (signal.aborted || !box) return;
        btn.hidden = true;
        setHtml(
          box,
          html`<p class="cad-group">Pelo sentido</p>
            ${ranked.map((d) => {
              const pm = byId.get(d.id);
              return pm ? html`<div class="cad-item" data-depth="0"><span class="cad-caret cad-caret--none"></span><a class="cad-item__link" href="#/workspace/${pm.id}">${pageIcon(pm)}<span class="cad-item__title">${pageTitle(pm)}</span></a></div>` : '';
            })}`,
        );
      } catch (error) {
        toastError(error);
        label.textContent = 'Buscar pelo sentido';
        btn.disabled = false;
      }
    },
    'task-done': async (el) => {
      const t = tasks.find((x) => x.id === el.dataset.id);
      if (!t) return;
      try {
        await data.tasks.save(org.id, /** @type {any} */ ({ ...t, status: 'done' }), t.id);
        t.status = 'done';
        toast('Tarefa concluída.', 'success');
        if (view === 'home') drawHome();
      } catch (error) {
        toastError(error);
      }
    },
  }, signal);

  // Perguntar ao Caderno: acha as páginas ligadas, a IA responde citando [1], [2] -----------------------
  async function askNotebook() {
    /** @type {{ id: string, title: string, text: string }[]} */
    let sources = [];
    let question = '';
    /** @type {string | null} */
    let answer = null;
    await openDialog({
      title: 'Perguntar ao Caderno',
      description: 'A IA acha as páginas e atas ligadas à pergunta, mesmo escritas com outras palavras, e responde com as fontes.',
      body: html`<label class="field"><span class="field__label">Pergunta</span><input class="input" name="q" required maxlength="300" placeholder="Ex.: o que ficou combinado com a Padaria Sol?" autocomplete="off"></label>
        <p class="field__hint" data-ask-status aria-live="polite"></p>`,
      submitLabel: 'Perguntar',
      onSubmit: async (form) => {
        question = String(form.get('q') ?? '').trim();
        if (question.length < 4) throw new Error('Escreva a pergunta.');
        const status = /** @type {HTMLElement | null} */ (document.querySelector('dialog[open] [data-ask-status]'));
        const sem = await import('./semantic.js');
        const docs = await sem.pageTexts(org.id, alive());
        // Pelo sentido (se a pessoa liberou o modelo de busca) + pelas palavras; sem repetir.
        /** @type {typeof docs} */
        let bySense = [];
        if (await sem.semanticAllowed()) {
          bySense = (await sem.semanticRank(question, docs, (t) => status && (status.textContent = t))).filter((d) => d.score >= SENSE_MIN).slice(0, 3);
        }
        const seen = new Set();
        sources = [...bySense, ...scorePages(question, docs)].filter((d) => !seen.has(d.id) && Boolean(seen.add(d.id))).slice(0, 4);
        if (!sources.length) throw new Error('Não achei páginas sobre isso no Caderno.');
      },
    });
    if (!sources.length) return;
    answer = await aiWrite(askMessages(question, sources), {
      title: question, useLabel: 'Fechar', readOnly: true, maxTokens: 600,
      extra: () => html`<p class="field__label aiw__src">Fontes</p><ol class="aiw__sources">${sources.map((s) => html`<li><a class="nt-link" href="#/workspace/${s.id}">${s.title}</a></li>`)}</ol>`,
    });
    return answer;
  }

  // Início ------------------------------------------------------------------------------------
  function drawHome() {
    const todayKey = today();
    const recent = alive().filter((p) => !isGoal(p)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8);
    const meetings = alive().filter((p) => p.kind === 'meeting').sort((a, b) => (b.meetingDate ?? b.createdAt).localeCompare(a.meetingDate ?? a.createdAt)).slice(0, 5);
    const open = tasks.filter((t) => t.status !== 'done');
    const mineAll = open.filter((t) => t.assigneeId === user?.id).sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
    const mine = mineAll.slice(0, 12);
    const late = open.filter((t) => t.dueDate && t.dueDate < todayKey).length;
    const goals = summarizeGoals(pages, new Map(tasks.map((t) => [t.id, t])), todayKey);
    const going = goals.filter((g) => !g.state.reached);
    const month = todayKey.slice(0, 7);
    const meetMonth = alive().filter((p) => p.kind === 'meeting' && (p.meetingDate ?? p.createdAt).startsWith(month)).length;
    setHtml(
      main,
      html`<header class="page-head">
          <div><p class="eyebrow">${icon('book')}${org.name}</p><h1 class="page-title">Caderno</h1>
            <p class="page-sub">Metas, projetos, tarefas, reuniões e documentos da equipe num lugar só.</p></div>
          ${manage
            ? html`<div class="page-actions">
                <button type="button" class="btn btn--secondary" data-action="ask-notebook">${icon('sparkles')}<span>Perguntar ao Caderno</span></button>
                <button type="button" class="btn btn--secondary" data-action="new-meeting">${icon('mic')}<span>Nova reunião</span></button>
                <button type="button" class="btn btn--secondary" data-action="new-goal">${icon('target')}<span>Nova meta</span></button>
                <button type="button" class="btn btn--primary" data-action="new-page">${icon('plus')}<span>Nova página</span></button>
              </div>`
            : ''}
        </header>
        <dl class="stat-strip">
          <div><span class="stat-icon" aria-hidden="true">${icon('target')}</span><dt>Metas em andamento</dt><dd class="mono">${going.length}</dd><span class="stat-note">${goals.length - going.length} alcançada${goals.length - going.length === 1 ? '' : 's'}</span></div>
          <div><span class="stat-icon" aria-hidden="true">${icon('listChecks')}</span><dt>Tarefas abertas</dt><dd class="mono">${open.length}</dd><span class="stat-note">${mineAll.length} com você</span></div>
          <div><span class="stat-icon" aria-hidden="true">${icon('clock')}</span><dt>Atrasadas</dt><dd class="mono ${late ? 'is-overdue' : ''}">${late}</dd><span class="stat-note">tarefas com prazo vencido</span></div>
          <div><span class="stat-icon" aria-hidden="true">${icon('mic')}</span><dt>Reuniões no mês</dt><dd class="mono">${meetMonth}</dd><span class="stat-note">com ata e tarefas</span></div>
        </dl>
        <div class="cad-home">
          <div class="cad-home__col">
            <section class="panel" aria-labelledby="goals-title">
              <header class="panel__head"><div><h2 class="panel__title" id="goals-title">Metas em andamento</h2><p class="panel__hint">O próximo passo de cada caminho e quem resolve</p></div><a class="link-action" href="#/workspace/metas">Todas as metas →</a></header>
              ${going.length
                ? goalRows(going.slice(0, 4), { me: user?.id ?? null, nameOf: memberName, projectOf: (p) => projectLabel(viewCtx, p), compact: true, todayKey })
                : html`<div class="empty empty--compact"><p class="empty__title">Nenhuma meta em andamento</p><p class="empty__text">Uma meta vira um caminho: atividades, decisões e dúvidas até a chegada.</p>${manage ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="new-goal">${icon('target')}<span>Criar uma meta</span></button>` : ''}</div>`}
            </section>
            <section class="panel" aria-labelledby="mine-title">
              <header class="panel__head"><div><h2 class="panel__title" id="mine-title">Minhas pendências</h2><p class="panel__hint">Tarefas abertas com você como responsável</p></div><a class="link-action" href="#/workspace/tarefas">Ver todas →</a></header>
              ${mine.length
                ? html`<ul class="cad-tasks">${mine.map((t) => html`<li class="cad-task">
                    <button type="button" class="ed-check" data-action="task-done" data-id="${t.id}" aria-label="Concluir ${t.title}"></button>
                    <a href="${t.pageId ? `#/workspace/${t.pageId}` : t.productId ? `#/projects/${t.productId}` : '#/workspace/tarefas'}"><strong>${t.title}</strong><small>${[t.pageTitle, t.projectName].filter(Boolean).join(' · ') || 'Tarefa'}</small></a>
                    ${t.dueDate ? html`<span class="cad-due ${t.dueDate < todayKey ? 'is-late' : t.dueDate === todayKey ? 'is-today' : ''}">${t.dueDate === todayKey ? 'hoje' : formatDate(t.dueDate)}</span>` : ''}
                  </li>`)}</ul>`
                : emptyState({ title: 'Nada pendente com você', text: 'Tarefas com você como responsável aparecem aqui e no Hoje.', compact: true })}
            </section>
          </div>
          <div class="cad-home__col">
            <section class="panel" aria-labelledby="recent-title">
              <header class="panel__head"><h2 class="panel__title" id="recent-title">Editadas por último</h2></header>
              ${recent.length
                ? html`<ul class="nb-list">${recent.map((p) => html`<li><a class="nb-list__link" href="#/workspace/${p.id}">${pageIcon(p)}<span class="nb-list__title">${pageTitle(p)}</span><small title="${formatDateTime(p.updatedAt)}">${formatRelative(p.updatedAt)}${p.editorName ? ` · ${p.editorName}` : ''}</small></a></li>`)}</ul>`
                : emptyState({ title: 'Caderno vazio', text: manage ? 'Comece com um modelo abaixo ou crie uma página.' : 'Quando a equipe criar páginas, elas aparecem aqui.', compact: true })}
            </section>
            ${meetings.length
              ? html`<section class="panel" aria-labelledby="meet-title">
                  <header class="panel__head"><h2 class="panel__title" id="meet-title">Reuniões recentes</h2><a class="link-action" href="#/workspace/reunioes">Todas →</a></header>
                  <ul class="nb-list">${meetings.map((p) => html`<li><a class="nb-list__link" href="#/workspace/${p.id}">${pageIcon(p)}<span class="nb-list__title">${pageTitle(p)}</span><small>${p.meetingDate ? formatDate(p.meetingDate) : formatRelative(p.createdAt)}</small></a></li>`)}</ul>
                </section>`
              : ''}
          </div>
        </div>
        ${manage
          ? html`<section class="cad-start" aria-labelledby="tpl-title">
              <h2 class="cad-start__title" id="tpl-title">Começar com um modelo</h2>
              <div class="cad-templates">
                ${TEMPLATES.map((t) => html`<button type="button" class="cad-tpl" data-action="template" data-id="${t.id}"><span class="cad-tpl__icon" aria-hidden="true">${icon(/** @type {any} */ (t.icon))}</span><span class="cad-tpl__text"><strong>${t.title}</strong><small>${t.hint}</small></span></button>`)}
              </div>
            </section>`
          : ''}`,
    );
  }

  // Lixeira -----------------------------------------------------------------------------------
  function drawTrash() {
    const archived = pages.filter((p) => p.archivedAt).sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
    setHtml(
      main,
      html`<header class="page-head"><div><h1 class="page-title">Lixeira</h1><p class="page-sub">Páginas tiradas do Caderno. Restaure ou apague de vez.</p></div></header>
        <section class="panel">${archived.length
          ? html`<ul class="nb-list">${archived.map((p) => html`<li class="nb-list__row">${pageIcon(p)}<span class="nb-list__title">${pageTitle(p)}</span><small>na lixeira ${formatRelative(String(p.archivedAt))}</small>
              ${manage ? html`<span class="row-actions"><button type="button" class="btn btn--ghost btn--sm" data-trash="restore" data-id="${p.id}">Restaurar</button><button type="button" class="btn btn--ghost btn--sm" data-trash="delete" data-id="${p.id}">Apagar de vez</button></span>` : ''}</li>`)}</ul>`
          : emptyState({ title: 'Lixeira vazia', compact: true })}</section>`,
    );
  }
  main.addEventListener('click', async (e) => {
    const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-trash]'));
    if (!btn) return;
    const p = byId.get(String(btn.dataset.id));
    if (!p) return;
    try {
      if (btn.dataset.trash === 'restore') {
        await data.pages.archive(org.id, p.id, false);
        p.archivedAt = null;
        toast('Página restaurada.', 'success');
      } else {
        const kids = pages.filter((x) => x.parentId === p.id).length;
        const ok = await confirmDialog({ title: 'Apagar de vez?', message: `“${pageTitle(p)}”${kids ? ' e as páginas dentro dela' : ''} saem para sempre (com o histórico). Tarefas só desta página também.`, confirmLabel: 'Apagar de vez', danger: true });
        if (!ok) return;
        await data.pages.remove(org.id, p.id);
        pages = pages.filter((x) => x.id !== p.id && x.parentId !== p.id);
        toast('Página apagada.', 'success');
      }
      drawTree();
      drawTrash();
    } catch (error) {
      toastError(error);
    }
  }, { signal });

  // Arquivos ----------------------------------------------------------------------------------
  async function drawFiles() {
    const info = await data.health.info().catch(() => ({ storage: false }));
    if (signal.aborted) return;
    setHtml(
      main,
      html`<header class="page-head"><div><h1 class="page-title">Arquivos</h1><p class="page-sub">Contratos, logos e anexos da equipe. Até 10 MB cada, em pasta privada.</p></div>
          ${manage && info.storage ? html`<div class="page-actions"><label class="btn btn--primary file-pick">${icon('plus')}<span>Enviar arquivo</span><input type="file" data-upload class="sr-only" multiple></label></div>` : ''}
        </header>
        <section class="panel">${info.storage ? html`<div data-files><div class="skeleton"></div></div>` : html`<p class="notice notice--warn">Arquivos ficam no Supabase Storage, que não respondeu neste projeto.</p>`}</section>`,
    );
    if (!info.storage) return;
    /** @type {WorkspaceFile[]} */
    let files = [];
    const slot = /** @type {HTMLElement} */ ($('[data-files]', main));
    const draw = () =>
      slot.replaceChildren(
        dataTable({
          label: 'Arquivos',
          rows: files,
          sort: { key: 'date', dir: 'desc' },
          empty: emptyState({ title: 'Nenhum arquivo enviado', compact: true }),
          columns: [
            { key: 'name', label: 'Arquivo', sortValue: (f) => f.name, render: (f) => html`<button type="button" class="link-strong" data-file="download" data-id="${f.id}">${f.name}</button>` },
            { key: 'size', label: 'Tamanho', sortValue: (f) => f.size, render: (f) => html`<span class="mono">${formatBytes(f.size)}</span>` },
            { key: 'by', label: 'Enviado por', hideOnMobile: true, sortValue: (f) => f.uploaderName, render: (f) => f.uploaderName || '—' },
            { key: 'date', label: 'Quando', hideOnMobile: true, sortValue: (f) => f.createdAt, render: (f) => html`<span class="mono" title="${formatDateTime(f.createdAt)}">${formatRelative(f.createdAt)}</span>` },
            ...(manage
              ? [{ key: 'actions', label: 'Ações', align: /** @type {const} */ ('end'), render: (/** @type {WorkspaceFile} */ f) => html`<button type="button" class="icon-btn icon-btn--sm" data-file="remove" data-id="${f.id}" aria-label="Excluir ${f.name}" title="Excluir">${icon('trash')}</button>` }]
              : []),
          ],
        }),
      );
    const load = async () => {
      try {
        files = await data.files.list(org.id);
        if (!signal.aborted) draw();
      } catch (error) {
        if (!signal.aborted) setHtml(slot, loadError(error));
      }
    };
    await load();
    $('[data-upload]', main)?.addEventListener('change', async (event) => {
      const input = /** @type {HTMLInputElement} */ (event.target);
      const list = [...(input.files ?? [])];
      input.value = '';
      for (const file of list) {
        if (file.size > FILE_MAX_BYTES) {
          toast(`${file.name}: maior que 10 MB.`, 'danger');
          continue;
        }
        try {
          toast(`Enviando ${file.name}…`, 'info');
          await data.files.upload(org.id, file);
        } catch (error) {
          toastError(error);
        }
      }
      load();
    }, { signal });
    main.addEventListener('click', async (e) => {
      const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-file]'));
      if (!btn) return;
      const f = files.find((x) => x.id === btn.dataset.id);
      if (!f) return;
      try {
        if (btn.dataset.file === 'download') window.open(await data.files.link(org.id, f), '_blank', 'noopener');
        else if (await confirmDialog({ title: 'Excluir arquivo?', message: `“${f.name}” sai do Storage e não pode ser recuperado.`, confirmLabel: 'Excluir', danger: true })) {
          await data.files.remove(org.id, f);
          toast('Arquivo excluído.', 'success');
          load();
        }
      } catch (error) {
        toastError(error);
      }
    }, { signal });
  }

  // IA (ligar/desligar, testar, apagar modelos antigos) --------------------------------------------------------
  async function aiSettings() {
    const used = await storageUsed();
    const current = aiLevel();
    const st = current === 'off' ? null : await aiStatus(true);
    await openDialog({
      title: 'IA do Master',
      description: 'Transcreve reuniões e ditados, monta a ata e escreve textos. Roda na nuvem pelo Groq (plano grátis): nada para baixar e nada pesado no seu computador. O Groq não guarda nem treina com o que recebe.',
      body: html`<div class="choice-row" role="radiogroup" aria-label="IA">
          ${AI_LEVELS.map((l) => html`<label class="choice"><input type="radio" name="level" value="${l.key}" ${l.key === current ? html`checked` : ''}><span><strong>${l.label}</strong><small>${l.hint}</small></span></label>`)}
        </div>
        ${st
          ? html`<p class="notice ${st.ok ? 'notice--ok' : 'notice--warn'}">${st.ok
              ? html`<strong>IA pronta.</strong> Transcrição: ${st.audio} · escrita: ${st.chat}.`
              : html`<strong>A IA não está respondendo.</strong> ${st.message}`}</p>`
          : ''}
        <dl class="facts facts--stack">
          <div><dt>Espaço usado pelo site</dt><dd>${used ? formatBytes(used) : '—'}</dd></div>
        </dl>
        <div class="ai-dl-row">
          <button type="button" class="btn btn--ghost btn--sm" data-ai-test>${icon('zap')}<span>Testar a IA</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-ai-clear>${icon('trash')}<span>Apagar modelos antigos</span></button>
        </div>
        <p class="ai-dl-status" data-ai-dl-status hidden></p>`,
      submitLabel: 'Salvar',
      onSubmit: (form) => {
        setAiLevel(String(form.get('level') ?? 'on') === 'off' ? 'off' : 'on');
        toast('IA ajustada.', 'success');
        drawTree();
      },
    });
  }
  document.addEventListener('click', async (e) => {
    if (!/** @type {HTMLElement} */ (e.target).closest?.('[data-ai-clear]')) return;
    try {
      await clearModels();
      toast('Modelos antigos apagados. A IA nova não precisa deles.', 'success');
    } catch (error) {
      toastError(error);
    }
  }, { signal });

  document.addEventListener('click', async (e) => {
    const btn = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('[data-ai-test]'));
    if (!btn) return;
    /** @type {HTMLElement | null} */
    const status = document.querySelector('[data-ai-dl-status]');
    const say = (/** @type {string} */ text) => {
      if (!status) return;
      status.hidden = false;
      status.textContent = text;
    };
    btn.disabled = true;
    say('Testando…');
    const t0 = performance.now();
    try {
      const reply = await minutesModel.chat([{ role: 'user', content: 'Responda só com a palavra: pronto' }], null, 10, null, say);
      say(`A IA respondeu "${reply.trim().slice(0, 40)}" em ${((performance.now() - t0) / 1000).toFixed(1).replace('.', ',')} s.`);
    } catch (error) {
      say(`Não respondeu: ${/** @type {Error} */ (error).message}`);
    } finally {
      btn.disabled = false;
    }
  }, { signal });

  /** Contexto das telas Projetos/Tarefas/Reuniões/Documentos. @type {import('./views.js').ViewCtx} */
  const viewCtx = {
    org, user, manage, canTasks: manage && canDo('projects.manage'), pages, byId, tasks, members, products, signal,
    create: (/** @type {any} */ options) => create(options),
    refreshNav: () => drawTree(),
  };

  // Tempo real: o que a equipe cria, renomeia, conclui, move ou apaga aparece na hora, no lugar. A árvore, a
  // lista aberta e o painel da tarefa se atualizam sem recarregar a tela e sem fechar nada: o que você digita
  // fica como está. Só espera quando um redesenho atrapalharia de verdade: janela aberta, menu, arrasto, botão
  // apertado, escolhendo numa lista/data ou no meio de uma palavra (acento ´ ~ ^ ainda sendo montado).
  // Numa página ou meta, o texto é cuidado pela própria tela (sala ao vivo).
  /** O que redesenhar quando chega mudança: a lista aberta ou as tarefas da página. @type {{ el: HTMLElement, draw: () => void } | null} */
  let liveView = null;
  let picking = 0; // quando a pessoa abriu um select ou uma data (o change fecha)
  let typedAt = 0; // última tecla num campo de texto
  let composing = false; // acento ou caractere sendo montado
  let pressedAt = 0; // botão do mouse/dedo apertado: trocar o elemento agora perderia o clique (no máximo 5 s)
  root.addEventListener('pointerdown', (e) => {
    pressedAt = Date.now();
    if (/** @type {HTMLElement} */ (e.target).closest?.('select, input[type="date"]')) picking = Date.now();
  }, { capture: true, signal });
  window.addEventListener('pointerup', () => (pressedAt = 0), { capture: true, signal });
  window.addEventListener('pointercancel', () => (pressedAt = 0), { capture: true, signal });
  root.addEventListener('keydown', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.closest?.('select, input[type="date"]')) picking = Date.now();
    else typedAt = Date.now();
  }, { capture: true, signal });
  root.addEventListener('compositionstart', () => (composing = true), { capture: true, signal });
  root.addEventListener('compositionend', () => (composing = false), { capture: true, signal });
  root.addEventListener('change', () => (picking = 0), { capture: true, signal });
  const busyIn = (/** @type {HTMLElement} */ el) => {
    if (Date.now() - pressedAt < 5000 || document.querySelector('dialog[open], .popover, .is-dragging')) return true;
    const a = document.activeElement;
    if (!a || !el.contains(a)) return false;
    if (a.matches('select, input[type="date"]')) return Date.now() - picking < 10_000;
    return a.matches('input, textarea') && (composing || Date.now() - typedAt < 1500);
  };
  const searching = () => (/** @type {HTMLInputElement | null} */ ($('[data-search]', root))?.value.trim().length ?? 0) >= 2;
  let liveTimer = 0;
  let paintTimer = 0;
  let stale = 0;
  let readSeq = 0;
  function paint() {
    clearTimeout(paintTimer);
    if (signal.aborted || !liveView) return;
    if (busyIn(liveView.el)) {
      paintTimer = window.setTimeout(paint, 400);
      return;
    }
    redrawKeeping(liveView.el, liveView.draw);
  }
  async function refreshLive() {
    if (signal.aborted) return;
    liveRefreshedAt = Date.now();
    data.cache?.clear?.();
    const seq = ++readSeq;
    const writes = data.cache?.writes?.() ?? 0;
    /** @type {[PageMeta[], Task[] | null]} */
    let fresh;
    try {
      fresh = await Promise.all([data.pages.list(org.id), canDo('projects.view') ? data.tasks.list(org.id).catch(() => null) : Promise.resolve(null)]);
    } catch {
      return; // a próxima mudança tenta de novo
    }
    if (signal.aborted || seq !== readSeq) return; // uma leitura mais nova já saiu: esta chegou atrasada
    // Esta tela gravou enquanto lia: a leitura pode ser de antes da sua mudança. Lê de novo.
    if ((data.cache?.writes?.() ?? 0) !== writes && ++stale < 5) {
      liveTimer = window.setTimeout(refreshLive, 400);
      return;
    }
    stale = 0;
    mergeById(pages, fresh[0]);
    if (fresh[1]) mergeById(tasks, fresh[1]);
    byId.clear();
    for (const pm of pages) byId.set(pm.id, pm);
    if (!searching()) drawTree();
    syncTaskPanel();
    paint();
  }
  const stopLive = data.pages.live(org.id, (ev) => {
    if (ev.beat) return; // só o aviso "está editando"
    if (view === 'page' && ev.table === 'pages' && ev.id === currentId && ev.event === 'UPDATE') return; // a própria página cuida
    clearTimeout(liveTimer);
    liveTimer = window.setTimeout(refreshLive, Math.max(300, liveRefreshedAt + 1500 - Date.now()));
  });
  signal.addEventListener('abort', () => {
    clearTimeout(liveTimer);
    clearTimeout(paintTimer);
    stopLive();
  });

  /** Telas de lista: desenham e devolvem como redesenhar. @type {Record<string, () => (() => void)>} */
  const lists = {
    home: () => (drawHome(), drawHome),
    trash: () => (drawTrash(), drawTrash),
    metas: () => renderGoals(main, viewCtx),
    projetos: () => renderProjects(main, viewCtx),
    tarefas: () => renderTasks(main, viewCtx),
    reunioes: () => renderMeetings(main, viewCtx),
    documentos: () => renderDocs(main, viewCtx, TEMPLATES),
  };
  if (view === 'files') return drawFiles();
  if (lists[view]) {
    liveView = { el: main, draw: lists[view]() };
    return;
  }
  return renderPage();

  // Página ------------------------------------------------------------------------------------
  async function renderPage() {
    const id = /** @type {string} */ (currentId);
    setHtml(main, html`<div class="skeleton"></div>`);
    /** @type {Page | null} */
    let page;
    try {
      page = await data.pages.get(org.id, id);
    } catch (error) {
      if (!signal.aborted) setHtml(main, loadError(error));
      return;
    }
    if (signal.aborted) return;
    if (!page) {
      setHtml(main, emptyState({ title: 'Página não encontrada', text: 'Ela pode ter sido apagada.', action: { label: 'Voltar ao Caderno', href: '#/workspace' } }));
      return;
    }
    const p = /** @type {Page} */ (page);
    if (isGoal(p)) return renderGoal(main, viewCtx, p);
    document.title = `${pageTitle(p)} · Caderno — DUMTech Master`;
    // Outra pessoa editando junto não trava mais: os dois escrevem e cada um vê o do outro na hora.
    const editingNow = (/** @type {{ editingBy?: string | null, editingAt?: string | null, editingName?: string }} */ x) =>
      x.editingBy && x.editingBy !== user?.id && x.editingAt && Date.now() - Date.parse(x.editingAt) < LOCK_MS ? x.editingName || 'Outra pessoa' : null;
    const lockedBy = editingNow(p);
    const readOnly = !manage || Boolean(p.archivedAt);
    let updatedAt = p.updatedAt;
    // Tempo real: `base` = o conteúdo do servidor que esta tela conhece (para juntar quando outra pessoa salva);
    // `sent` = o que as outras telas já têm desta (o que digito vai como remendo só do que mudou).
    /** @type {import('../../core/blocks.js').Block[]} */
    let base = normalizeBlocks(p.content);
    let baseTitle = p.title;
    let baseMeta = stableKey({ icon: p.icon, iconColor: p.iconColor ?? '', props: p.props ?? {}, meeting: p.meeting ?? null });
    /** @type {import('../../core/blocks.js').Block[]} */
    let sent = base;
    let typedAt = 0;
    let conflicts = 0;
    let dirty = false;
    let saving = false;
    let saveTimer = 0;
    /** @type {import('../../services/data.js').Meeting | null} */
    let meeting = p.meeting;
    let title = p.title;
    let iconValue = p.icon;
    let iconColor = p.iconColor ?? '';
    /** @type {Record<string, any>} */
    let props = { ...(p.props ?? {}) };
    const taskMap = new Map(tasks.filter((t) => t.pageId === p.id).map((t) => [t.id, t]));
    const crumbs = ancestors(p.id);
    const isFav = () => favorites.includes(p.id);

    setHtml(
      main,
      html`<article class="pg pg--${p.kind}">
        <div class="pg-bar">
          <nav class="pg-crumbs" aria-label="Caminho"><a href="#/workspace">Caderno</a>${crumbs.map((c) => html`<span aria-hidden="true">/</span><a href="#/workspace/${c.id}">${pageIcon(c)}<span>${pageTitle(c)}</span></a>`)}</nav>
          <div class="pg-bar__tools">
            <span class="pg-viewers" data-viewers hidden></span>
            <span class="pg-status" data-status role="status">${readOnly ? (p.archivedAt ? 'Na lixeira' : 'Só leitura') : 'Salvo'}</span>
            <button type="button" class="icon-btn pg-fav ${isFav() ? 'is-on' : ''}" data-page="fav" aria-pressed="${isFav()}" title="${isFav() ? 'Tirar dos favoritos' : 'Favoritar'}" aria-label="Favoritar">${icon('star')}</button>
            ${manage ? html`<button type="button" class="icon-btn" data-page="dictate" title="Ditar no fim da página" aria-label="Ditar no fim da página">${icon('mic')}</button>` : ''}
            <button type="button" class="icon-btn" data-page="history" title="Histórico de versões" aria-label="Histórico">${icon('clock')}</button>
            <button type="button" class="icon-btn" data-page="more" title="Mais opções" aria-label="Mais opções" aria-expanded="false">${icon('moreH')}</button>
          </div>
        </div>
        ${p.archivedAt ? html`<p class="notice notice--warn pg-notice">Esta página está na lixeira. ${manage ? html`<button type="button" class="link-action" data-page="restore">Restaurar</button>` : ''}</p>` : ''}
        <p class="notice pg-notice" data-live-lock ${lockedBy && !p.archivedAt ? '' : html`hidden`}>${lockedBy ? html`<strong>${lockedBy} também está editando.</strong> Vocês escrevem juntos: o que cada um digita aparece na hora para o outro.` : ''}</p>
        <div class="pg-layout">
        <div class="pg-doc">
        <header class="pg-head">
          <button type="button" class="pg-icon" data-page="icon" ${readOnly ? html`disabled` : ''} aria-label="Escolher ícone e cor" title="Ícone e cor">${pageIcon({ icon: iconValue, kind: p.kind, iconColor })}</button>
          <h1 class="pg-title" data-title contenteditable="${readOnly ? 'false' : 'true'}" spellcheck="true" data-ph="Sem título">${title}</h1>
        </header>
        <div data-meeting></div>
        <div class="pg-body" data-editor></div>
        <div data-project-tasks></div>
        </div>
        <aside class="pg-rail" aria-label="Detalhes da página">
          <section class="pg-card"><h2 class="pg-card__title">Detalhes</h2><div class="pg-meta" data-meta></div><dl class="props pg-props" data-props></dl></section>
          <div data-below></div>
        </aside>
        </div>
      </article>`,
    );
    const status = /** @type {HTMLElement} */ ($('[data-status]', main));
    const titleEl = /** @type {HTMLElement} */ ($('[data-title]', main));
    const meta = /** @type {HTMLElement} */ ($('[data-meta]', main));
    const below = /** @type {HTMLElement} */ ($('[data-below]', main));

    const drawMeta = () => {
      const project = products.find((x) => x.id === p.productId);
      const customer = customers.find((x) => x.id === p.customerId);
      setHtml(
        meta,
        html`${project ? html`<a class="pg-chip" href="#/projects/${project.id}">${icon('package')}<span>${project.name}</span></a>` : ''}
          ${customer ? html`<a class="pg-chip" href="#/customers/${customer.id}">${icon('building')}<span>${customer.name}</span></a>` : ''}
          <span class="pg-edited" title="${formatDateTime(updatedAt)}">editada ${formatRelative(updatedAt)}${p.editorName ? ` por ${p.editorName}` : ''}</span>`,
      );
    };
    drawMeta();

    const propsEl = /** @type {HTMLElement} */ ($('[data-props]', main));
    const dis = readOnly ? html`disabled` : '';
    const drawProps = () => {
      if (p.kind === 'project') {
        const own = tasks.filter((t) => t.pageId && (t.pageId === p.id || ancestors(t.pageId).some((a) => a.id === p.id)));
        const prog = progressOf(own);
        setHtml(propsEl, html`<div><dt>${icon('target')}Status</dt><dd><select class="input input--sm" name="status" ${dis}>${PROJECT_STATUS.map((s) => html`<option value="${s.key}" ${props.status === s.key ? html`selected` : ''}>${s.label}</option>`)}</select></dd></div>
          <div><dt>${icon('user')}Responsável</dt><dd><select class="input input--sm" name="ownerId" ${dis}><option value="">—</option>${members.map((m) => html`<option value="${m.userId}" ${props.ownerId === m.userId ? html`selected` : ''}>${m.name}</option>`)}</select></dd></div>
          <div><dt>${icon('calendar')}Início</dt><dd><input class="input input--sm" type="date" name="startDate" value="${props.startDate ?? ''}" ${dis}></dd></div>
          <div><dt>${icon('flag')}Prazo</dt><dd><input class="input input--sm" type="date" name="dueDate" value="${props.dueDate ?? ''}" ${dis}></dd></div>
          <div><dt>${icon('checkCircle')}Progresso</dt><dd>${prog.total ? html`<span class="nt-progress"><span class="pbar"><span class="pbar__fill" data-pct="${prog.pct}"></span></span><small class="mono">${prog.done} de ${prog.total}</small></span>` : html`<span class="muted">sem tarefas</span>`}</dd></div>`);
        propsEl.querySelectorAll('.pbar__fill').forEach((el) => (/** @type {HTMLElement} */ (el).style.width = `${/** @type {HTMLElement} */ (el).dataset.pct}%`));
      } else if (p.kind === 'page') {
        setHtml(propsEl, html`<div><dt>${icon('bookmark')}Tipo</dt><dd><select class="input input--sm" name="docType" ${dis}>${DOC_TYPES.map((t) => html`<option value="${t.key}" ${(props.docType ?? 'note') === t.key ? html`selected` : ''}>${t.label}</option>`)}</select></dd></div>`);
      } else propsEl.remove();
    };
    drawProps();
    propsEl.addEventListener('change', async (e) => {
      const el = /** @type {HTMLInputElement} */ (e.target);
      if (!el.name) return;
      try {
        const next = normalizeProps(p.kind, { ...props, [el.name]: el.value || null });
        await data.pages.save(org.id, p.id, { props: next });
        props = next;
        const meta_ = byId.get(p.id);
        if (meta_) meta_.props = next;
        setStatus('Salvo');
      } catch (error) {
        toastError(error);
        drawProps();
      }
    }, { signal });

    // Projeto interno: as tarefas dele (tabela) e o que fica dentro (reuniões e documentos)
    const tasksSlot = /** @type {HTMLElement} */ ($('[data-project-tasks]', main));
    /** @type {(() => void) | null} */
    let drawScoped = null;
    if (p.kind === 'project') {
      setHtml(tasksSlot, html`<section class="pg-section"><header class="pg-section__head"><h2 class="pg-section__title">${icon('listChecks')}Tarefas do projeto</h2></header><div data-scoped></div></section>`);
      drawScoped = renderTasks(/** @type {HTMLElement} */ ($('[data-scoped]', tasksSlot)), { org, user, manage, canTasks: manage && canDo('projects.manage'), pages, byId, tasks, members, products, signal, create: (o) => create(o), refreshNav: () => drawTree() }, { projectPageId: p.id });
    }

    const drawBelow = () => {
      const kids = childrenOf(p.id);
      const pageTasks = [...taskMap.values()];
      setHtml(
        below,
        html`${kids.length
            ? html`<section class="pg-section"><h2 class="pg-section__title">${p.kind === 'project' ? 'Reuniões e documentos do projeto' : 'Dentro desta página'}</h2><ul class="nb-list">${kids.map((k) => html`<li><a class="nb-list__link" href="#/workspace/${k.id}">${pageIcon(k)}<span class="nb-list__title">${pageTitle(k)}</span><small>${k.kind === 'meeting' && k.meetingDate ? formatDate(k.meetingDate) : formatRelative(k.updatedAt)}</small></a></li>`)}</ul></section>`
            : ''}
          ${p.kind === 'project' && manage && !readOnly
            ? html`<div class="pg-add"><button type="button" class="btn btn--secondary btn--sm" data-page="child-meeting">${icon('mic')}<span>Nova reunião do projeto</span></button><button type="button" class="btn btn--secondary btn--sm" data-page="child-doc">${icon('fileText')}<span>Novo documento do projeto</span></button></div>`
            : ''}
          ${pageTasks.length && p.kind !== 'project'
            ? html`<section class="pg-section"><h2 class="pg-section__title">Tarefas desta página</h2><ul class="cad-tasks">${pageTasks.map((t) => html`<li class="cad-task ${t.status === 'done' ? 'is-done' : ''}">
                <span class="ed-check ${t.status === 'done' ? 'is-on' : ''}" aria-hidden="true"></span>
                <span><strong>${t.title}</strong><small>${[t.assigneeName || 'sem responsável', t.projectName].filter(Boolean).join(' · ')}</small></span>
                ${t.dueDate ? html`<span class="cad-due ${t.status !== 'done' && t.dueDate < today() ? 'is-late' : ''}">${formatDate(t.dueDate)}</span>` : ''}
              </li>`)}</ul></section>`
            : ''}`,
      );
    };
    drawBelow();
    // Tempo real: as tarefas do projeto, o progresso e as tarefas desta página acompanham a equipe, sem tocar
    // no texto da página (que tem a sala ao vivo dela) nem no campo de Detalhes que você estiver usando.
    liveView = {
      el: tasksSlot,
      draw: () => {
        if (canDo('projects.view')) {
          // Tarefas desta página: as que entraram ou saíram em outra tela também
          taskMap.clear();
          for (const t of tasks) if (t.pageId === p.id) taskMap.set(t.id, t);
        }
        drawScoped?.();
        if (p.kind === 'project' && !propsEl.contains(document.activeElement)) drawProps();
        drawBelow();
      },
    };

    // Salvar ----------------------------------------------------------------------------------
    const setStatus = (/** @type {string} */ text, tone = '') => {
      status.textContent = text;
      status.dataset.tone = tone;
    };
    const searchText = () => `${title}\n${blocksToText(editor.getBlocks())}${meeting?.transcript?.length ? `\n${transcriptText(meeting.transcript)}` : ''}`.slice(0, 300000);
    /** Atualiza o título das tarefas quando o texto do bloco muda. */
    const syncTaskTitles = () => {
      for (const b of editor.getBlocks()) {
        if (b.type !== 'todo' || !b.taskId) continue;
        const t = taskMap.get(b.taskId);
        const text = runsText(b.text).trim().slice(0, 200);
        if (t && text.length >= 2 && text !== t.title) {
          t.title = text;
          data.tasks.save(org.id, /** @type {any} */ ({ ...t }), t.id).catch(() => {});
        }
      }
    };

    async function save(force = false) {
      clearTimeout(saveTimer);
      if (readOnly || (!dirty && !force) || saving) return;
      saving = true;
      dirty = false;
      setStatus('Salvando…');
      const content = editor.getBlocks();
      const savedTitle = title;
      const sentMeta = stableKey({ icon: iconValue, iconColor, props, meeting: meeting ?? null });
      let conflicted = false;
      try {
        const res = await data.pages.save(org.id, p.id, { title, icon: iconValue, iconColor, content, meeting, searchText: searchText() }, updatedAt);
        updatedAt = res.updatedAt;
        base = content;
        baseTitle = savedTitle;
        baseMeta = sentMeta;
        conflicts = 0;
        // Seus agora são só os blocos que você mudou enquanto gravava.
        const saved = new Map(content.map((b) => [b.id, b]));
        myEdits.clear();
        for (const b of editor.getBlocks()) if (!sameValue(b, saved.get(b.id))) myEdits.add(b.id);
        const meta_ = byId.get(p.id);
        const renamed = meta_ && meta_.title !== title;
        if (meta_) Object.assign(meta_, { title, icon: iconValue, iconColor, updatedAt });
        if (renamed) drawTree();
        setStatus(dirty ? 'Editando…' : 'Salvo');
        syncTaskTitles();
      } catch (error) {
        dirty = true;
        if (/** @type {any} */ (error)?.code === 'conflict' && ++conflicts <= 5) conflicted = true;
        else {
          setStatus('Não salvou', 'error');
          toast(`Não salvou: ${errorMessage(error)}`, 'danger');
        }
      } finally {
        saving = false;
      }
      // Outra pessoa salvou no meio: junta a versão dela com a sua (nada se perde) e grava de novo.
      if (conflicted) await resync();
      if (dirty) schedule();
    }
    function schedule() {
      dirty = true;
      setStatus('Editando…');
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => save(), 900);
    }

    // Editor ----------------------------------------------------------------------------------
    const mentionPool = () => [
      ...members.map((m) => ({ k: /** @type {const} */ ('user'), id: m.userId, label: m.name, sub: 'Pessoa' })),
      ...products.map((x) => ({ k: /** @type {const} */ ('project'), id: x.id, label: x.name, sub: 'Projeto' })),
      ...customers.map((x) => ({ k: /** @type {const} */ ('customer'), id: x.id, label: x.name, sub: 'Cliente' })),
      ...alive().filter((x) => x.id !== p.id).map((x) => ({ k: /** @type {const} */ ('page'), id: x.id, label: pageTitle(x), sub: 'Página' })),
    ];
    /** @type {ReturnType<typeof createEditor>} */
    const editor = createEditor(/** @type {HTMLElement} */ ($('[data-editor]', main)), {
      blocks: p.content,
      readOnly,
      onChange: () => {
        typedAt = Date.now();
        schedule();
        queueLive();
      },
      ctx: {
        mentionItems: (q) => {
          const n = normalize(q);
          return mentionPool().filter((x) => !n || normalize(x.label).includes(n)).slice(0, 12);
        },
        fileUrl: (path) => data.files.link(org.id, /** @type {any} */ ({ path, name: path.split('/').pop() ?? 'arquivo' })),
        upload: async (file) => {
          if (file.size > FILE_MAX_BYTES) {
            toast('Arquivo maior que 10 MB.', 'danger');
            return null;
          }
          try {
            toast(`Enviando ${file.name}…`, 'info');
            const f = await data.files.upload(org.id, file, p.productId);
            return { path: f.path, name: f.name, mime: f.mime, size: f.size };
          } catch (error) {
            toastError(error);
            return null;
          }
        },
        openFile: async (f) => {
          try {
            window.open(await data.files.link(org.id, /** @type {any} */ (f)), '_blank', 'noopener');
          } catch (error) {
            toastError(error);
          }
        },
        pageInfo: (pid) => {
          const x = byId.get(pid);
          return x ? { title: pageTitle(x), icon: pageIconName(x) } : null;
        },
        newSubpage: async () => {
          try {
            await save(true);
            const id = await newPage(org.id, { templateId: 'blank', parentId: p.id, productId: p.productId });
            const meta_ = { id, parentId: p.id, kind: /** @type {const} */ ('page'), title: '', icon: '', iconColor: '', props: { docType: 'note' }, productId: p.productId, customerId: null, position: Date.now() / 1000, archivedAt: null, editingBy: null, editingAt: null, editingName: '', meetingDate: null, editorName: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
            pages.push(meta_);
            byId.set(id, meta_);
            expanded.add(p.id);
            saveExpanded();
            drawTree();
            drawBelow();
            return id;
          } catch (error) {
            toastError(error);
            return null;
          }
        },
        taskInfo: (taskId) => {
          const t = taskMap.get(taskId);
          return t ? { status: t.status, assigneeName: t.assigneeName, dueDate: t.dueDate } : null;
        },
        setTaskDone: async (taskId, done) => {
          const t = taskMap.get(taskId);
          if (!t) return;
          await data.tasks.save(org.id, /** @type {any} */ ({ ...t, status: done ? 'done' : 'todo' }), t.id).catch((e) => {
            toastError(e);
            throw e;
          });
          t.status = done ? 'done' : 'todo';
          drawBelow();
        },
        editTask: (block) => editTask(block),
        askLink: async (currentHref) => {
          /** @type {string | null | undefined} */
          let answer;
          const ok = await openDialog({
            title: 'Link',
            body: html`<label class="field"><span class="field__label">Endereço</span><input class="input" name="href" value="${currentHref ?? ''}" placeholder="https://… ou deixe vazio para tirar" autocomplete="off"></label>`,
            submitLabel: 'Aplicar',
            onSubmit: (form) => {
              answer = String(form.get('href') ?? '').trim() || null;
            },
          });
          return ok ? answer : undefined;
        },
        canTasks: manage && canDo('projects.manage'),
        onSave: () => save(true),
        aiRewrite: readOnly ? null : async (text) => {
          let key = '';
          const ok = await openDialog({
            title: 'Escrever com IA',
            description: `“${text.slice(0, 80)}${text.length > 80 ? '…' : ''}”`,
            body: html`<div class="pick-list">${REWRITE.map((r, i) => html`<label class="pick"><input type="radio" name="op" value="${r.key}" ${i === 0 ? html`checked` : ''}><span class="pick__body"><strong>${r.label}</strong></span></label>`)}</div>`,
            submitLabel: 'Gerar',
            onSubmit: (form) => { key = String(form.get('op')); },
          });
          if (!ok) return null;
          return aiWrite(rewriteMessages(key, text), { title: REWRITE.find((r) => r.key === key)?.label ?? 'IA' });
        },
      },
    });

    /** Tarefa de verdade a partir de um bloco "tarefa". @param {import('../../core/blocks.js').Block} block */
    async function editTask(block) {
      const t = block.taskId ? taskMap.get(block.taskId) : null;
      const text = runsText(block.text).trim();
      if (text.length < 2) {
        toast('Escreva a tarefa primeiro.', 'info');
        return null;
      }
      /** @type {string | null} */
      let id = t?.id ?? null;
      await openDialog({
        title: t ? 'Responsável e prazo' : 'Virar tarefa de verdade',
        description: t ? text : 'A tarefa aparece no Hoje de quem vai fazer e, se tiver projeto, no projeto.',
        body: html`<div class="form-grid">
            <label class="field"><span class="field__label">Responsável</span><select class="input" name="assigneeId"><option value="">Sem responsável</option>
              ${members.map((m) => html`<option value="${m.userId}" ${t?.assigneeId === m.userId ? html`selected` : ''}>${m.name}</option>`)}</select></label>
            <label class="field"><span class="field__label">Prazo</span><input class="input" type="date" name="dueDate" value="${t?.dueDate ?? ''}"></label>
            <label class="field form-grid__full"><span class="field__label">Projeto</span><select class="input" name="productId" ${t ? html`disabled` : ''}><option value="">Nenhum</option>
              ${products.map((x) => html`<option value="${x.id}" ${(t ? t.productId : p.productId) === x.id ? html`selected` : ''}>${x.name}</option>`)}</select></label>
          </div>`,
        submitLabel: t ? 'Salvar' : 'Criar tarefa',
        onSubmit: async (form) => {
          const assigneeId = String(form.get('assigneeId') ?? '') || null;
          const dueDate = String(form.get('dueDate') ?? '') || null;
          if (t) {
            await data.tasks.save(org.id, /** @type {any} */ ({ ...t, title: text.slice(0, 200), assigneeId, dueDate }), t.id);
            Object.assign(t, { assigneeId, dueDate, assigneeName: memberName(assigneeId) });
          } else {
            const productId = String(form.get('productId') ?? '') || null;
            id = await data.tasks.save(org.id, /** @type {any} */ ({ pageId: p.id, productId, title: text.slice(0, 200), status: block.checked ? 'done' : 'todo', assigneeId, dueDate, position: 0 }));
            taskMap.set(/** @type {string} */ (id), /** @type {any} */ ({ id, pageId: p.id, productId, title: text.slice(0, 200), status: block.checked ? 'done' : 'todo', assigneeId, dueDate, assigneeName: memberName(assigneeId), projectName: products.find((x) => x.id === productId)?.name ?? '', pageTitle: title, position: 0, doneAt: null, createdAt: new Date().toISOString() }));
          }
        },
      }).catch((e) => (toastError(e), false));
      drawBelow();
      return id;
    }

    // Reunião -------------------------------------------------------------------------------------
    /** @type {ReturnType<typeof mountMeeting> | null} */
    let meetingPanel = null;
    if (p.kind === 'meeting') {
      meeting ??= { date: today(), durationS: 0, participants: [], transcript: [] };
      meetingPanel = mountMeeting(/** @type {HTMLElement} */ ($('[data-meeting]', main)), {
        title: () => pageTitle({ title }),
        manage: !readOnly,
        canTasks: !readOnly && canDo('projects.manage'),
        members,
        me: { id: user?.id ?? '', name: memberName(user?.id ?? null) || user?.name || 'Você' },
        products,
        productId: p.productId,
        pageId: p.id,
        meeting,
        save: (m) => {
          meeting = m;
          schedule();
        },
        hasContent: () => editor.getBlocks().some((b) => !TEXT_TYPES.has(b.type) || runsText(b.text).trim()),
        blocks: () => editor.getBlocks(),
        taskNote: (block) => {
          const t = block.taskId ? taskMap.get(block.taskId) : null;
          const parts = t ? [memberName(t.assigneeId), t.dueDate ? `até ${t.dueDate.slice(8, 10)}/${t.dueDate.slice(5, 7)}` : ''].filter(Boolean) : [];
          return parts.length ? ` — ${parts.join(', ')}` : '';
        },
        contacts: customers.filter((c) => c.phone),
        customerId: p.customerId,
        applyMinutes: (blocks, mode) => {
          if (mode === 'replace') editor.setBlocks(blocks);
          else editor.append(blocks);
          save(true);
        },
        createTask: async ({ title: t, assigneeId, dueDate, productId }) => {
          const id = await data.tasks.save(org.id, /** @type {any} */ ({ pageId: p.id, productId, title: t, status: 'todo', assigneeId, dueDate, position: 0 }));
          taskMap.set(id, /** @type {any} */ ({ id, pageId: p.id, productId, title: t, status: 'todo', assigneeId, dueDate, assigneeName: memberName(assigneeId), projectName: products.find((x) => x.id === productId)?.name ?? '', pageTitle: title, position: 0, doneAt: null, createdAt: new Date().toISOString() }));
          drawBelow();
          return id;
        },
      });
    }

    // Título e ícone ----------------------------------------------------------------------------
    titleEl.addEventListener('input', () => {
      title = (titleEl.textContent ?? '').replace(/\s+/g, ' ').slice(0, 200);
      schedule();
      queueLive();
    }, { signal });
    titleEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        editor.focusStart();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save(true);
      }
    }, { signal });
    titleEl.addEventListener('paste', (e) => {
      e.preventDefault();
      document.execCommand('insertText', false, (e.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' '));
    }, { signal });
    if (!readOnly && !title && !editor.getBlocks().some((b) => runsText(b.text).trim())) titleEl.focus();

    // "Fulano está editando" (aviso leve) ---------------------------------------------------------
    let beat = 0;
    const heartbeat = (/** @type {boolean} */ onFlag) => data.pages.heartbeat(org.id, p.id, onFlag).catch(() => {});
    if (!readOnly) {
      heartbeat(true);
      beat = window.setInterval(() => heartbeat(true), 30_000);
    }

    // Tempo real ---------------------------------------------------------------------------------
    // 1) Sala da página: as bolinhas de quem está vendo e, enquanto alguém digita, só os blocos que mudaram
    //    vão direto para as outras telas (~0,1 s), antes mesmo de salvar. Cada tela junta bloco a bloco.
    // 2) Quando alguém salva, as outras telas leem a versão do servidor e juntam com a delas (resync):
    //    o que você mudou e ainda não salvou fica; o resto vem do servidor. Conflito nunca vira diálogo.
    const viewersEl = /** @type {HTMLElement} */ ($('[data-viewers]', main));
    const liveLock = /** @type {HTMLElement} */ ($('[data-live-lock]', main));
    const meName = memberName(user?.id ?? null) || user?.name || 'Você';
    let editingTimer = 0;
    /** "Fulano também está editando" (some sozinho depois de uns segundos sem ninguém digitar). @param {string | null} name */
    const showEditing = (name) => {
      if (!liveLock || p.archivedAt) return;
      liveLock.hidden = !name;
      setHtml(liveLock, name ? html`<strong>${name} também está editando.</strong> Vocês escrevem juntos: o que cada um digita aparece na hora para o outro.` : html``);
    };
    const room = data.pages.room(org.id, p.id, { id: user?.id ?? '', name: meName }, {
      onViewers: (viewers) => {
        drawViewers(viewersEl, viewers, user?.id ?? '');
        if (!viewers.some((v) => v.id && v.id !== user?.id)) showEditing(null); // ficou só você
      },
      onMessage: (m) => onLive(m),
    });
    /** Blocos que você mudou desde a última gravação (num resync, eles ficam com a sua versão). */
    const myEdits = new Set();
    let liveSendTimer = 0;
    let liveSentAt = 0;
    let sentTitle = title;
    function queueLive() {
      if (readOnly || liveSendTimer) return;
      liveSendTimer = window.setTimeout(sendLive, Math.max(0, 120 - (Date.now() - liveSentAt)));
    }
    function sendLive() {
      liveSendTimer = 0;
      liveSentAt = Date.now();
      if (signal.aborted || readOnly) return;
      const now = editor.getBlocks();
      const patch = diffBlocks(sent, now);
      if (patch) {
        for (const b of patch.upsert) myEdits.add(b.id);
        for (const id of patch.removed) myEdits.add(id);
        room.send({ t: 'blocks', from: meName, ...patch });
        sent = now;
      }
      if (title !== sentTitle) {
        room.send({ t: 'title', from: meName, title });
        sentTitle = title;
      }
    }
    const renameInTree = () => {
      const meta_ = byId.get(p.id);
      if (meta_ && meta_.title !== title) {
        meta_.title = title;
        drawTree();
      }
    };
    /**
     * Aplica um remendo de outra pessoa sem atropelar o que é seu: o bloco em que você está digitando agora e
     * os que `mine` diz que são seus ficam como estão. Devolve se algum ficou com a sua versão.
     * @param {import('../../core/live-merge.js').BlockPatch} patch @param {(b: import('../../core/blocks.js').Block | undefined, id: string) => boolean} mine
     */
    function takeRemote(patch, mine) {
      const local = editor.getBlocks();
      const byLocal = new Map(local.map((b) => [b.id, b]));
      const active = editor.activeId();
      const keep = (/** @type {string} */ id) => (id === active && Date.now() - typedAt < 1500) || mine(byLocal.get(id), id);
      const applied = {
        order: patch.order,
        upsert: patch.upsert.filter((b) => !(byLocal.has(b.id) && keep(b.id))),
        removed: patch.removed.filter((id) => !keep(id)),
      };
      editor.applyRemote(applyBlockPatch(local, applied), applied);
      return applied.upsert.length < patch.upsert.length || applied.removed.length < patch.removed.length;
    }
    /** Chegou o que outra pessoa mexeu agora. @param {any} m */
    function onLive(m) {
      if (signal.aborted || !m || typeof m !== 'object') return;
      const who = typeof m.from === 'string' && m.from ? m.from : 'Outra pessoa';
      showEditing(who);
      clearTimeout(editingTimer);
      editingTimer = window.setTimeout(() => showEditing(null), 6000);
      if (m.t === 'blocks' && Array.isArray(m.order) && Array.isArray(m.upsert) && Array.isArray(m.removed)) {
        const patch = { order: m.order.map(String), upsert: normalizeBlocks(m.upsert), removed: m.removed.map(String) };
        const known = new Map(sent.map((b) => [b.id, b]));
        // O seu vale no que você mudou e ainda não foi para os outros.
        const kept = takeRemote(patch, (b, id) => Boolean(b) && !sameValue(b, known.get(id)));
        sent = applyBlockPatch(sent, patch);
        if (kept) queueLive(); // a sua versão segue para os outros
        return;
      }
      if (m.t === 'title' && typeof m.title === 'string' && document.activeElement !== titleEl) {
        title = m.title.slice(0, 200);
        sentTitle = title;
        titleEl.textContent = title;
        document.title = `${pageTitle({ title })} · Caderno — DUMTech Master`;
        renameInTree();
      }
    }
    /** @type {Promise<void> | null} */
    let resyncing = null;
    /** Alguém salvou: lê a versão do servidor e junta com a desta tela. */
    function resync() {
      resyncing ??= (async () => {
        const fresh = await data.pages.get(org.id, p.id).catch(() => null);
        if (!fresh || signal.aborted || fresh.updatedAt === updatedAt) return;
        const server = normalizeBlocks(fresh.content);
        const patch = diffBlocks(base, server);
        updatedAt = fresh.updatedAt;
        if (patch) {
          const known = new Map(sent.map((b) => [b.id, b]));
          const kept = takeRemote(patch, (b, id) => myEdits.has(id) || (Boolean(b) && !sameValue(b, known.get(id))));
          sent = applyBlockPatch(sent, patch);
          if (kept) queueLive();
        }
        base = server;
        // Título, ícone, propriedades e reunião: vale o do servidor no que você não mexeu.
        if (title === baseTitle && fresh.title !== title && document.activeElement !== titleEl) {
          title = fresh.title;
          sentTitle = title;
          titleEl.textContent = title;
          renameInTree();
        }
        baseTitle = fresh.title;
        const serverMeta = stableKey({ icon: fresh.icon, iconColor: fresh.iconColor ?? '', props: fresh.props ?? {}, meeting: fresh.meeting ?? null });
        const myMeta = stableKey({ icon: iconValue, iconColor, props, meeting: meeting ?? null });
        if (myMeta === baseMeta && serverMeta !== myMeta) {
          iconValue = fresh.icon;
          iconColor = fresh.iconColor ?? '';
          props = { ...(fresh.props ?? {}) };
          meeting = fresh.meeting;
          const iconBtn = $('[data-page="icon"]', main);
          if (iconBtn) setHtml(iconBtn, pageIcon({ icon: iconValue, kind: p.kind, iconColor }));
          drawMeta();
          drawProps();
          drawBelow();
        }
        baseMeta = serverMeta;
      })().finally(() => {
        resyncing = null;
      });
      return resyncing;
    }
    let pageLiveTimer = 0;
    const stopPageLive = data.pages.live(org.id, (ev) => {
      if (ev.table !== 'pages' || ev.id !== p.id || ev.beat) return;
      clearTimeout(pageLiveTimer);
      if (ev.event === 'DELETE') {
        setStatus('Página removida', 'error');
        if (liveLock) {
          liveLock.hidden = false;
          setHtml(liveLock, html`<strong>Esta página foi removida por outra pessoa.</strong> O que você escrever aqui não será salvo.`);
        }
        return;
      }
      const later = () => {
        if (signal.aborted) return;
        if (saving) pageLiveTimer = window.setTimeout(later, 300); // a sua gravação termina primeiro
        else resync();
      };
      pageLiveTimer = window.setTimeout(later, 250);
    });
    signal.addEventListener('abort', () => {
      clearTimeout(pageLiveTimer);
      clearTimeout(liveSendTimer);
      clearTimeout(editingTimer);
      if (liveSendTimer) sendLive();
      stopPageLive();
      room.stop();
    });

    // Barra de cima -------------------------------------------------------------------------------
    main.addEventListener('click', async (e) => {
      const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-page]'));
      if (!btn) return;
      const action = btn.dataset.page;
      try {
        if (action === 'fav') {
          favorites = isFav() ? favorites.filter((x) => x !== p.id) : [...favorites, p.id];
          await data.prefs.set(org.id, FAV_KEY, favorites);
          btn.classList.toggle('is-on', isFav());
          btn.setAttribute('aria-pressed', String(isFav()));
          drawTree();
        }
        if (action === 'dictate') {
          if (readOnly) return toast('A página está só para leitura agora.', 'info');
          const { dictate } = await import('./dictate.js');
          const text = await dictate({ title: 'Ditar na página' });
          if (!text) return;
          editor.append(textToBlocks(text));
          save(true);
          toast('Texto ditado inserido no fim da página.', 'success');
        }
        if (action === 'restore') {
          await data.pages.archive(org.id, p.id, false);
          toast('Página restaurada.', 'success');
          location.reload();
        }
        if (action === 'icon') pickIcon(btn);
        if (action === 'child-meeting') await create({ templateId: 'meeting', parentId: p.id, productId: p.productId });
        if (action === 'child-doc') await create({ templateId: 'blank', parentId: p.id, productId: p.productId });
        if (action === 'history') history();
        if (action === 'more') more(btn);
      } catch (error) {
        toastError(error);
      }
    }, { signal });

    /** @param {HTMLElement} anchor */
    function pickIcon(anchor) {
      const panel = createElement(html`<div class="cad-icons" role="menu" aria-label="Ícone e cor">
        <div class="cad-icons__colors">${ICON_COLORS.map((c) => html`<button type="button" class="cad-color pi--${c || 'default'} ${c === iconColor ? 'is-on' : ''}" data-color="${c}" title="${COLOR_LABEL[c]}" aria-label="Cor ${COLOR_LABEL[c]}"></button>`)}</div>
        <div class="cad-icons__grid">${PAGE_ICONS.map((ic) => html`<button type="button" class="pi--${iconColor || 'default'} ${ic === pageIconName({ icon: iconValue, kind: p.kind }) ? 'is-on' : ''}" data-icon="${ic}" role="menuitem" aria-label="${ic}">${icon(/** @type {any} */ (ic))}</button>`)}</div>
      </div>`);
      const close = togglePopover(anchor, panel);
      const apply = () => {
        setHtml(anchor, pageIcon({ icon: iconValue, kind: p.kind, iconColor }));
        schedule();
        const meta_ = byId.get(p.id);
        if (meta_) Object.assign(meta_, { icon: iconValue, iconColor });
        drawTree();
      };
      panel.addEventListener('click', (e) => {
        const target = /** @type {HTMLElement} */ (e.target);
        const color = /** @type {HTMLElement | null} */ (target.closest('[data-color]'));
        if (color) {
          iconColor = color.dataset.color ?? '';
          panel.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('is-on', b === color));
          panel.querySelectorAll('[data-icon]').forEach((b) => (b.className = `pi--${iconColor || 'default'} ${b.classList.contains('is-on') ? 'is-on' : ''}`));
          return apply();
        }
        const b = /** @type {HTMLElement | null} */ (target.closest('[data-icon]'));
        if (!b) return;
        iconValue = b.dataset.icon ?? '';
        close?.();
        apply();
      });
    }

    /** @param {HTMLElement} anchor */
    function more(anchor) {
      const items = [
        manage && !readOnly ? ['duplicate', 'Duplicar'] : null,
        manage && !readOnly ? ['move', 'Mover para…'] : null,
        manage && !readOnly ? ['link', 'Ligar a projeto ou cliente'] : null,
        manage && !readOnly ? ['ai-summary', 'IA: resumir a página'] : null,
        manage && !readOnly ? ['ai-tasks', 'IA: achar as tarefas'] : null,
        manage && !readOnly ? ['ai-draft', 'IA: escrever rascunho pelo título'] : null,
        manage && !readOnly ? ['read-file', 'Ler texto de imagem ou PDF'] : null,
        ['markdown', 'Baixar como Markdown'],
        ['copy', 'Copiar link'],
        manage && !p.archivedAt ? ['trash', 'Mover para a lixeira'] : null,
      ].filter(Boolean);
      const panel = createElement(html`<div class="menu" role="menu">${items.map((it) => html`<button type="button" class="menu__item" role="menuitem" data-more="${/** @type {string[]} */ (it)[0]}">${/** @type {string[]} */ (it)[1]}</button>`)}</div>`);
      const close = togglePopover(anchor, panel, { align: 'end' });
      panel.addEventListener('click', async (e) => {
        const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-more]'));
        if (!b) return;
        close?.();
        try {
          await moreAction(String(b.dataset.more));
        } catch (error) {
          toastError(error);
        }
      });
    }

    /** @param {string} action */
    async function moreAction(action) {
      if (action === 'ai-summary' || action === 'ai-tasks' || action === 'ai-draft') {
        const body = blocksToText(editor.getBlocks());
        if (action !== 'ai-draft' && body.trim().length < 20) return toast('A página ainda tem pouco texto.', 'info');
        if (action === 'ai-draft' && pageTitle({ title }) === 'Sem título') return toast('Dê um título à página primeiro.', 'info');
        const msgs = action === 'ai-draft' ? draftMessages(pageTitle({ title }), body) : pageMessages(action === 'ai-tasks' ? 'tasks' : 'summary', pageTitle({ title }), body);
        const out = await aiWrite(msgs, { title: action === 'ai-draft' ? 'Rascunho da página' : action === 'ai-tasks' ? 'Tarefas da página' : 'Resumo da página', useLabel: 'Inserir na página', maxTokens: 900 });
        if (!out) return;
        const head = action === 'ai-summary' ? [textToBlocks('## Resumo')[0]] : action === 'ai-tasks' ? [textToBlocks('## Tarefas')[0]] : [];
        editor.append([...head, ...textToBlocks(out)]);
        save(true);
        toast('Texto da IA inserido.', 'success');
      }
      if (action === 'read-file') {
        const { pickFile, extractDialog } = await import('./ocr.js');
        const file = await pickFile();
        if (!file) return;
        const text = await extractDialog(file, file.name);
        if (!text) return;
        editor.append([textToBlocks(`## ${file.name}`)[0], ...textToBlocks(text)]);
        save(true);
        toast('Texto do arquivo inserido.', 'success');
      }
      if (action === 'markdown') {
        const blob = new Blob([blocksToMarkdown(editor.getBlocks(), pageTitle({ title }))], { type: 'text/markdown;charset=utf-8' });
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${normalize(pageTitle({ title })).replace(/[^\w]+/g, '-').slice(0, 60) || 'pagina'}.md` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      }
      if (action === 'copy') {
        await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/workspace/${p.id}`);
        toast('Link copiado.', 'success');
      }
      if (action === 'duplicate') {
        await save(true);
        const { id } = await data.pages.create(org.id, { kind: p.kind, parentId: p.parentId, title: `${pageTitle({ title })} (cópia)`, icon: iconValue, iconColor, props, content: editor.getBlocks().map((b) => ({ ...b, taskId: undefined })), meeting: p.kind === 'meeting' ? meeting : null, productId: p.productId, customerId: p.customerId, position: p.position + 0.001, searchText: searchText() });
        toast('Página duplicada.', 'success');
        location.hash = `#/workspace/${id}`;
      }
      if (action === 'move') {
        const blocked = new Set([p.id]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const x of pages) if (x.parentId && blocked.has(x.parentId) && !blocked.has(x.id)) {
            blocked.add(x.id);
            grew = true;
          }
        }
        const options = alive().filter((x) => !blocked.has(x.id)).sort((a, b) => pageTitle(a).localeCompare(pageTitle(b), 'pt-BR'));
        await openDialog({
          title: 'Mover para…',
          body: html`<label class="field"><span class="field__label">Dentro de</span><select class="input" name="parent"><option value="">Raiz do Caderno</option>
            ${options.map((x) => html`<option value="${x.id}" ${x.id === p.parentId ? html`selected` : ''}>${x.kind === 'project' ? 'Projeto: ' : ''}${pageTitle(x)}</option>`)}</select></label>`,
          submitLabel: 'Mover',
          onSubmit: async (form) => {
            const parentId = String(form.get('parent') ?? '') || null;
            await data.pages.save(org.id, p.id, { parentId, position: Date.now() / 1000 });
            p.parentId = parentId;
            const meta_ = byId.get(p.id);
            if (meta_) meta_.parentId = parentId;
            if (parentId) {
              expanded.add(parentId);
              saveExpanded();
            }
            drawTree();
            toast('Página movida.', 'success');
          },
        });
      }
      if (action === 'link') {
        await openDialog({
          title: 'Ligar a projeto ou cliente',
          description: 'A página aparece no Caderno do projeto e as tarefas novas já vêm com ele.',
          body: html`<div class="form-grid">
              <label class="field"><span class="field__label">Projeto</span><select class="input" name="productId"><option value="">Nenhum</option>${products.map((x) => html`<option value="${x.id}" ${x.id === p.productId ? html`selected` : ''}>${x.name}</option>`)}</select></label>
              <label class="field"><span class="field__label">Cliente</span><select class="input" name="customerId"><option value="">Nenhum</option>${customers.map((x) => html`<option value="${x.id}" ${x.id === p.customerId ? html`selected` : ''}>${x.name}</option>`)}</select></label>
            </div>`,
          submitLabel: 'Salvar',
          onSubmit: async (form) => {
            const productId = String(form.get('productId') ?? '') || null;
            const customerId = String(form.get('customerId') ?? '') || null;
            await data.pages.save(org.id, p.id, { productId, customerId });
            p.productId = productId;
            p.customerId = customerId;
            drawMeta();
          },
        });
      }
      if (action === 'trash') {
        const ok = await confirmDialog({ title: 'Mover para a lixeira?', message: `“${pageTitle({ title })}” sai do Caderno (as páginas dentro dela também). Dá para restaurar na Lixeira.`, confirmLabel: 'Mover para a lixeira', danger: true });
        if (!ok) return;
        await save(true);
        await data.pages.archive(org.id, p.id, true);
        toast('Página na lixeira.', 'success');
        location.hash = p.parentId ? `#/workspace/${p.parentId}` : '#/workspace';
      }
    }

    async function history() {
      const list = await data.pages.versions(org.id, p.id);
      if (!list.length) return toast('Ainda não há versões antigas. Elas são guardadas a cada 10 minutos de edição.', 'info');
      /** @type {string | null} */
      let chosen = null;
      const ok = await openDialog({
        title: 'Histórico de versões',
        description: 'Guardadas a cada 10 min de edição ou quando outra pessoa edita. Voltar uma versão guarda a atual no histórico.',
        body: html`<div class="pick-list">${list.map((v, i) => html`<label class="pick"><input type="radio" name="version" value="${v.id}" ${i === 0 ? html`checked` : ''}><span class="pick__body"><strong>${formatDateTime(v.createdAt)}</strong><small>${v.authorName || '—'} · ${v.title || 'Sem título'}</small></span></label>`)}</div>`,
        submitLabel: readOnly ? null : 'Voltar para esta versão',
        onSubmit: (form) => {
          chosen = String(form.get('version') ?? '') || null;
        },
      });
      if (!ok || !chosen || readOnly) return;
      const v = await data.pages.version(org.id, chosen);
      title = v.title;
      titleEl.textContent = v.title;
      editor.setBlocks(v.content);
      await save(true);
      toast('Versão restaurada.', 'success');
    }

    // Sair da página: salva o que faltou e libera o aviso de edição -------------------------------------
    const beforeUnload = (/** @type {BeforeUnloadEvent} */ e) => {
      if (dirty || meetingPanel?.busy()) e.preventDefault();
    };
    window.addEventListener('beforeunload', beforeUnload);
    signal.addEventListener('abort', () => {
      window.removeEventListener('beforeunload', beforeUnload);
      clearInterval(beat);
      if (dirty && !readOnly) save(true);
      if (!readOnly) heartbeat(false);
      editor.destroy();
      meetingPanel?.destroy();
    });
  }
}
