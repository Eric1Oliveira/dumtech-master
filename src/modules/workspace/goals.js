// Caderno › Metas (DUMTech Path): a lista das metas e o caminho de cada uma em 2D.
// Uma meta é uma página do Caderno com props.goal; cada atividade é uma tarefa de verdade
// (pageId = a meta): concluir aqui conclui a tarefa, e concluir em Tarefas/Hoje/celular avança o caminho.

import { html, setHtml, createElement } from '../../shared/utils/dom.js';
import { data } from '../../services/data.js';
import { today } from '../../core/validate.js';
import { icon } from '../../shared/components/icons.js';
import { openDialog, confirmDialog } from '../../shared/components/dialog.js';
import { toast, toastError } from '../../shared/components/feedback.js';
import { taskPanel } from './views.js';
import {
  START, END, KIND_LABEL, normalizeGoal, newId, goalState, layoutGoal, summarizeGoals, isGoalPage,
  insertAfter, addBranch, joinTo, joinTargets, removePoint, updatePoint, childrenOf,
} from '../../core/goals.js';
import { goalRows } from './goal-rows.js';

/** @typedef {import('./views.js').ViewCtx} ViewCtx */
/** @typedef {import('../../core/goals.js').Goal} Goal */
/** @typedef {import('../../core/goals.js').Point} Point */
/** @typedef {import('../../core/goals.js').PointKind} PointKind */

/** @param {{ kind?: string, props?: Record<string, any> } | null | undefined} p */
export const isGoal = isGoalPage;

const ASK = /** @type {const} */ ({ step: 'O que precisa ser feito?', decision: 'O que precisa ser decidido?', question: 'Qual é a dúvida?' });
const short = (/** @type {string} */ s) => (s.length > 22 ? `${s.slice(0, 21).trimEnd()}…` : s);
const tasksOf = (/** @type {ViewCtx} */ ctx) => new Map(ctx.tasks.map((t) => [t.id, t]));

// Lista ---------------------------------------------------------------------------------------

/** Nome do projeto da meta: de cliente (productId) ou interno (a meta mora dentro dele). @param {ViewCtx} ctx @param {any} page */
export function projectLabel(ctx, page) {
  if (page.productId) return ctx.products.find((x) => x.id === page.productId)?.name ?? '';
  const parent = page.parentId ? ctx.byId.get(page.parentId) : null;
  return parent?.kind === 'project' ? parent.title.trim() || 'Projeto interno' : '';
}

/** Opções de projeto (nenhum, de cliente, interno). @param {ViewCtx} ctx @param {string} value */
const projectOptions = (ctx, value) => html`<option value="">Sem projeto</option>${projectGroups(ctx, value)}`;
/** @param {ViewCtx} ctx @param {string} value */
function projectGroups(ctx, value) {
  const internal = ctx.pages.filter((p) => p.kind === 'project' && !p.archivedAt);
  return html`${ctx.products.length ? html`<optgroup label="Projetos de clientes">${ctx.products.map((p) => html`<option value="c:${p.id}" ${value === `c:${p.id}` ? html`selected` : ''}>${p.name}</option>`)}</optgroup>` : ''}
    ${internal.length ? html`<optgroup label="Projetos internos">${internal.map((p) => html`<option value="i:${p.id}" ${value === `i:${p.id}` ? html`selected` : ''}>${p.title.trim() || 'Sem título'}</option>`)}</optgroup>` : ''}`;
}
const projectValue = (/** @type {ViewCtx} */ ctx, /** @type {any} */ page) =>
  page.productId ? `c:${page.productId}` : page.parentId && ctx.byId.get(page.parentId)?.kind === 'project' ? `i:${page.parentId}` : '';
/** @param {string} value @returns {{ productId: string | null, parentId: string | null }} */
const fromProjectValue = (value) => ({ productId: value.startsWith('c:') ? value.slice(2) : null, parentId: value.startsWith('i:') ? value.slice(2) : null });
const memberOptions = (/** @type {ViewCtx} */ ctx, /** @type {string | null | undefined} */ value, empty = 'Sem responsável') =>
  html`<option value="">${empty}</option>${ctx.members.map((m) => html`<option value="${m.userId}" ${value === m.userId ? html`selected` : ''}>${m.name}</option>`)}`;

/** @param {HTMLElement} main @param {ViewCtx} ctx */
export function renderGoals(main, ctx) {
  const all = summarizeGoals(ctx.pages, tasksOf(ctx), today());
  const nameOf = (/** @type {string | null} */ id) => ctx.members.find((m) => m.userId === id)?.name ?? '';
  let filter = '';
  setHtml(
    main,
    html`<header class="page-head">
        <div><p class="eyebrow">${icon('book')}Caderno</p><h1 class="page-title nt-title">${icon('target')}<span>Metas</span></h1>
          <p class="page-sub">Cada meta é um caminho até a chegada: atividades, decisões e dúvidas, com quem resolve cada uma.</p></div>
        ${ctx.manage ? html`<div class="page-actions"><button type="button" class="btn btn--primary" data-g="new-goal">${icon('plus')}<span>Nova meta</span></button></div>` : ''}
      </header>
      ${all.length ? html`<div class="nt-bar"><select class="input input--sm" data-g="filter" aria-label="Filtrar por projeto"><option value="">Todos os projetos</option><option value="none">Sem projeto</option>${projectGroups(ctx, '')}</select><span class="nt-count muted" data-g-count></span></div>` : ''}
      <div data-g-list></div>`,
  );
  const draw = () => {
    const list = all.filter(({ page }) => !filter || (filter === 'none' ? !projectValue(ctx, page) : projectValue(ctx, page) === filter));
    const count = main.querySelector('[data-g-count]');
    if (count) count.textContent = `${list.filter((x) => !x.state.reached).length} em andamento · ${list.filter((x) => x.state.reached).length} alcançada(s)`;
    setHtml(
      /** @type {HTMLElement} */ (main.querySelector('[data-g-list]')),
      list.length
        ? goalRows(list, { me: ctx.user?.id ?? null, nameOf, projectOf: (p) => projectLabel(ctx, p), todayKey: today() })
        : html`<div class="panel"><div class="empty">
            <span class="empty__icon">${icon('target')}</span>
            <p class="empty__title">${all.length ? 'Nenhuma meta neste projeto' : 'Nenhuma meta ainda'}</p>
            <p class="empty__text">Escreva onde quer chegar e monte o caminho: o primeiro passo, as decisões e as dúvidas no meio. As atividades viram tarefas e aparecem no Hoje.</p>
            ${ctx.manage ? html`<button type="button" class="btn btn--primary" data-g="new-goal">${icon('plus')}<span>Nova meta</span></button>` : ''}
          </div></div>`,
    );
  };
  draw();
  main.addEventListener('change', (e) => {
    const el = /** @type {HTMLSelectElement} */ (e.target);
    if (el.dataset.g === 'filter') (filter = el.value, draw());
  }, { signal: ctx.signal });
  main.addEventListener('click', (e) => {
    if ((/** @type {HTMLElement} */ (e.target)).closest('[data-g="new-goal"]')) newGoal(ctx);
  }, { signal: ctx.signal });
}

/** Nova meta: nome, chegada, projeto (opcional) e responsável. @param {ViewCtx} ctx @param {{ project?: string }} [preset] */
export async function newGoal(ctx, preset = {}) {
  let input = /** @type {any} */ (null);
  const ok = await openDialog({
    title: 'Nova meta',
    wide: true,
    body: html`<label class="field"><span class="field__label">Meta</span><input class="input" name="title" maxlength="200" placeholder="Ex.: Lançar o DumTech Hub para 50 clientes" autocomplete="off"></label>
      <label class="field"><span class="field__label">Como você vai saber que chegou?</span><textarea class="input" name="done" rows="2" maxlength="500" placeholder="Ex.: 50 assinaturas ativas pagando"></textarea><span class="field__hint">É a chegada do caminho. Dá para escrever depois.</span></label>
      <div class="form-grid">
        <label class="field"><span class="field__label">Projeto</span><select class="input" name="project">${projectOptions(ctx, preset.project ?? '')}</select></label>
        <label class="field"><span class="field__label">Responsável</span><select class="input" name="owner">${memberOptions(ctx, ctx.user?.id)}</select></label>
      </div>`,
    submitLabel: 'Criar meta',
    onSubmit: (f) => {
      const title = String(f.get('title') ?? '').trim();
      if (!title) throw new Error('Dê um nome para a meta.');
      input = { title, done: String(f.get('done') ?? '').trim(), ownerId: String(f.get('owner') ?? '') || null, ...fromProjectValue(String(f.get('project') ?? '')) };
    },
  }).catch((error) => (toastError(error), false));
  if (!ok || !input) return;
  try {
    const { id } = await data.pages.create(ctx.org.id, {
      kind: 'page', parentId: input.parentId, productId: input.productId, customerId: null, position: Date.now() / 1000,
      title: input.title, icon: 'target', iconColor: '', props: { goal: { done: input.done, ownerId: input.ownerId, points: [], links: [] } }, content: [], meeting: null, searchText: `${input.title}\n${input.done}`,
    });
    location.hash = `#/workspace/${id}`;
  } catch (error) {
    toastError(error);
  }
}

// Uma meta ------------------------------------------------------------------------------------

/** @param {HTMLElement} main @param {ViewCtx} ctx @param {import('../../services/data.js').Page} page */
export function renderGoal(main, ctx, page) {
  const { org, manage, signal } = ctx;
  const canEdit = manage && !page.archivedAt;
  let goal = normalizeGoal(page.props.goal);
  /** @type {string | null} */
  let openId = null;

  const dis = canEdit ? '' : html`disabled`;
  setHtml(
    main,
    html`<div class="goal">
      <div class="goal__bar">
        <a class="back-link" href="#/workspace/metas">${icon('arrowLeft')}<span>Metas</span></a>
        ${canEdit ? html`<button type="button" class="btn btn--ghost btn--sm goal__delete" data-g="delete-goal">${icon('trash')}<span>Excluir meta</span></button>` : ''}
      </div>
      ${page.archivedAt ? html`<p class="notice notice--warn">Esta meta está na Lixeira do Caderno. ${manage ? html`<button type="button" class="link-action" data-g="restore-goal">Restaurar</button>` : ''}</p>` : ''}
      <header class="goal__head">
        <div class="goal__titles">
          <input class="goal__title" name="goal-title" value="${page.title}" maxlength="200" placeholder="Nome da meta" aria-label="Nome da meta" ${canEdit ? '' : html`readonly`}>
          <label class="goal__done"><span>${icon('flag')}Chegada</span>
            <textarea name="goal-done" rows="1" maxlength="500" placeholder="Como você vai saber que chegou?" ${canEdit ? '' : html`readonly`}>${goal.done}</textarea></label>
          <div class="goal__meta">
            <label class="goal__field">${icon('package')}<span>Projeto</span><select class="input input--sm" name="goal-project" ${dis}>${projectOptions(ctx, projectValue(ctx, page))}</select></label>
            <label class="goal__field">${icon('user')}<span>Responsável</span><select class="input input--sm" name="goal-owner" ${dis}>${memberOptions(ctx, goal.ownerId)}</select></label>
          </div>
        </div>
        <div class="goal__score" data-score></div>
      </header>
      <section class="goal__canvas" data-canvas aria-label="Caminho da meta"></section>
      <ul class="goal__hints" data-hints></ul>
    </div>`,
  );
  const canvas = /** @type {HTMLElement} */ (main.querySelector('[data-canvas]'));

  const pointOf = (/** @type {string} */ id) => goal.points.find((p) => p.id === id);
  const taskOf = (/** @type {Point | undefined} */ p) => (p?.kind === 'step' && p.taskId ? ctx.tasks.find((t) => t.id === p.taskId) : undefined);
  const titleOf = (/** @type {Point | undefined} */ p) => taskOf(p)?.title || p?.title || '';

  // Desenho -----------------------------------------------------------------------------------
  function draw() {
    const s = goalState(goal, tasksOf(ctx), today());
    const { pos, cols, rows } = layoutGoal(goal);
    const X = (/** @type {number} */ c) => 56 + c * 150;
    const Y = (/** @type {number} */ r) => 52 + r * 100;
    const at = (/** @type {string} */ id) => pos.get(id) ?? { col: 0, row: 0 };
    const W = X(cols - 1) + 80;
    const H = Y(rows - 1) + 64;
    const edges = [...goal.links];
    for (const id of s.active) if (!childrenOf(goal, id).length) edges.push([id, END]);
    if (!goal.points.length) edges.push([START, END]);
    const edgeClass = (/** @type {string} */ a, /** @type {string} */ b) =>
      b !== END && !s.active.has(b) ? 'is-off' : (a === START || s.done.has(a)) && (b === END ? s.reached : true) && (a === START || s.active.has(a)) ? 'is-done' : '';
    const curve = (/** @type {string} */ a, /** @type {string} */ b) => {
      const [x1, y1, x2, y2] = [X(at(a).col), Y(at(a).row), X(at(b).col), Y(at(b).row)];
      const m = (x1 + x2) / 2;
      return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
    };
    const stateOf = (/** @type {string} */ id) => (!s.active.has(id) ? 'is-off' : s.done.has(id) ? 'is-done' : s.next.has(id) ? 'is-next' : '');
    const statusText = (/** @type {string} */ id) => (!s.active.has(id) ? 'caminho não seguido' : s.done.has(id) ? 'concluído' : s.next.has(id) ? 'próximo passo' : 'mais à frente');
    const glyph = (/** @type {Point} */ p) =>
      s.done.has(p.id) ? html`<path class="gp__glyph" d="M-6,0 l4,4.5 l8,-9"></path>`
      : p.kind === 'decision' ? html`<path class="gp__diamond" d="M0,-6 L6,0 L0,6 L-6,0 Z"></path>`
      : p.kind === 'question' ? html`<text class="gp__q" y="5" text-anchor="middle">?</text>` : '';
    const end = at(END);
    setHtml(
      canvas,
      html`<svg class="gpath" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Caminho: ${s.progress.done} de ${s.progress.total} pontos concluídos">
        ${edges.map(([a, b]) => html`<path class="gpath__edge ${edgeClass(a, b)}" d="${curve(a, b)}"></path>`)}
        <g class="gp gp--start" transform="translate(${X(0)} ${Y(at(START).row)})" data-point="${START}" tabindex="0" role="button" aria-label="Início do caminho">
          <circle class="gp__dot" r="8"></circle><text class="gp__label" y="30" text-anchor="middle">Início</text></g>
        ${goal.points.map((p) => html`<g class="gp gp--${p.kind} ${stateOf(p.id)} ${p.id === openId ? 'is-open' : ''}" transform="translate(${X(at(p.id).col)} ${Y(at(p.id).row)})" data-point="${p.id}" tabindex="0" role="button" aria-label="${KIND_LABEL[p.kind]}: ${titleOf(p)}, ${statusText(p.id)}">
            <title>${KIND_LABEL[p.kind]}: ${titleOf(p)}</title>
            <circle class="gp__halo" r="24"></circle><circle class="gp__dot" r="16"></circle>${glyph(p)}
            <text class="gp__label" y="38" text-anchor="middle">${short(titleOf(p))}</text></g>`)}
        <g class="gp gp--end ${s.reached ? 'is-done' : ''}" transform="translate(${X(end.col)} ${Y(end.row)})" data-point="${END}" tabindex="0" role="button" aria-label="Chegada${s.reached ? ': meta alcançada' : ''}">
          <title>Chegada: ${goal.done || 'ainda sem definição'}</title>
          <circle class="gp__ring" r="22"></circle><circle class="gp__dot" r="14"></circle>
          ${s.reached ? html`<path class="gp__glyph" d="M-6,0 l4,4.5 l8,-9"></path>` : html`<circle class="gp__core" r="4"></circle>`}
          <text class="gp__label" y="44" text-anchor="middle">Chegada</text></g>
      </svg>`,
    );
    setHtml(
      /** @type {HTMLElement} */ (main.querySelector('[data-score]')),
      html`<strong class="mono">${s.progress.pct}%</strong><small>${s.reached ? 'meta alcançada' : `${s.progress.done} de ${s.progress.total} no caminho`}</small>
        <progress class="meter ${s.reached ? 'is-full' : ''}" value="${s.progress.done}" max="${Math.max(1, s.progress.total)}" aria-label="Progresso da meta"></progress>`,
    );
    setHtml(
      /** @type {HTMLElement} */ (main.querySelector('[data-hints]')),
      s.hints.length
        ? html`<li class="goal__hints-title">${icon('lightbulb')}<span>Vale pensar</span></li>${s.hints.map((h) => html`<li>${h.pointId ? html`<button type="button" class="link-strong" data-point="${h.pointId}">${h.text}</button>` : h.text}</li>`)}`
        : html``,
    );
    if (openId && (openId === START || pointOf(openId))) {
      panel(openId, s);
      // Leva o ponto aberto para o meio da área visível (o caminho encolhe ao lado do painel).
      const x = X(at(openId).col);
      setTimeout(() => canvas.scrollTo({ left: Math.max(0, x - canvas.clientWidth / 2), behavior: 'smooth' }), 260);
    }
  }

  // Salvar (em fila: cada gravação espera a anterior e usa a versão que ela devolveu) ----------------------
  let queue = Promise.resolve();
  /** @param {() => Record<string, any>} changes  calculado na hora de gravar (pega a meta mais recente) */
  function savePage(changes) {
    const run = queue.then(async () => {
      const c = changes();
      try {
        const r = await data.pages.save(org.id, page.id, c, page.updatedAt);
        Object.assign(page, c, { updatedAt: r.updatedAt });
        const meta = ctx.byId.get(page.id);
        if (meta) Object.assign(meta, c, { updatedAt: r.updatedAt });
        return true;
      } catch (error) {
        if (/** @type {any} */ (error)?.code === 'conflict') {
          toast('Outra pessoa mudou esta meta agora. Abrindo a versão nova.', 'danger');
          setTimeout(() => window.dispatchEvent(new HashChangeEvent('hashchange')), 600);
        } else toastError(error);
        return false;
      }
    });
    queue = run.then(() => undefined);
    return run;
  }
  /** @param {Goal} next */
  function commit(next) {
    goal = next;
    draw();
    savePage(() => ({ props: { ...page.props, goal }, searchText: `${page.title}\n${goal.done}\n${goal.points.map((p) => p.title).join('\n')}` }));
  }

  /** @param {Record<string, any>} t @param {Record<string, any>} changes */
  async function saveTask(t, changes) {
    const next = { ...t, ...changes };
    await data.tasks.save(org.id, /** @type {any} */ (next), t.id);
    const member = ctx.members.find((m) => m.userId === next.assigneeId);
    Object.assign(t, changes, { assigneeName: member?.name ?? '', doneAt: next.status === 'done' ? t.doneAt ?? new Date().toISOString() : null });
  }

  /** Cria a tarefa da atividade (pageId = a meta). @param {string} title */
  async function createTask(title) {
    const input = { pageId: page.id, productId: page.productId ?? null, title, status: 'todo', priority: null, description: '', assigneeId: null, dueDate: null, position: Date.now() / 1000 };
    const id = await data.tasks.save(org.id, /** @type {any} */ (input));
    ctx.tasks.push(/** @type {any} */ ({ ...input, id, assigneeName: '', projectName: '', pageTitle: page.title, doneAt: null, createdAt: new Date().toISOString() }));
    return id;
  }

  /** Ponto novo depois de `fromId` (de uma decisão ou do início: um caminho novo). @param {string} fromId @param {PointKind} kind */
  async function addPoint(fromId, kind) {
    let title = '';
    const ok = await openDialog({
      title: `Nova ${KIND_LABEL[kind].toLowerCase()}`,
      body: html`<label class="field"><span class="field__label">${ASK[kind]}</span><input class="input" name="title" maxlength="200" autocomplete="off"></label>
        ${kind === 'step' ? html`<p class="field__hint">Vira uma tarefa do Caderno: aparece em Tarefas e no Hoje.</p>` : ''}`,
      submitLabel: 'Adicionar',
      onSubmit: (f) => {
        title = String(f.get('title') ?? '').trim();
        if (!title) throw new Error('Escreva o título.');
      },
    }).catch((error) => (toastError(error), false));
    if (!ok) return;
    try {
      /** @type {Point} */
      const point = { id: newId(), kind, title, at: new Date().toISOString() };
      if (kind === 'step') point.taskId = await createTask(title);
      if (kind === 'decision') point.chosen = null;
      if (kind === 'question') point.answer = '';
      const from = pointOf(fromId);
      const branch = from?.kind === 'decision' || (fromId === START && childrenOf(goal, START).length > 0);
      openId = point.id;
      commit(branch ? addBranch(goal, fromId, point) : insertAfter(goal, fromId, point));
    } catch (error) {
      toastError(error);
    }
  }

  // Painel do ponto (o mesmo painel lateral das tarefas) -------------------------------------------
  /** @param {string} id @param {ReturnType<typeof goalState>} s */
  function panel(id, s) {
    const p = pointOf(id);
    const t = taskOf(p);
    const isStart = id === START;
    const kind = p?.kind;
    const options = p ? childrenOf(goal, p.id).map(pointOf).filter(Boolean) : [];
    const targets = p && canEdit ? joinTargets(goal, p.id) : [];
    const dis = canEdit ? '' : html`disabled`;
    const status = isStart ? '' : !s.active.has(id) ? 'Caminho não seguido' : s.done.has(id) ? 'Concluído' : s.next.has(id) ? 'Próximo passo' : 'Mais à frente';
    const el = createElement(html`<aside class="tp gpanel" role="dialog" aria-label="${isStart ? 'Início do caminho' : `${KIND_LABEL[/** @type {PointKind} */ (kind)]}: ${titleOf(p)}`}" tabindex="-1">
      <header class="tp__head">
        <span class="gpanel__kind gpanel__kind--${isStart ? 'start' : kind}">${isStart ? 'Início' : KIND_LABEL[/** @type {PointKind} */ (kind)]}${status ? html`<small>${status}</small>` : ''}</span>
        <span class="tp__tools">
          ${canEdit && !isStart ? html`<button type="button" class="icon-btn" data-g="delete" aria-label="Tirar do caminho" title="Tirar do caminho">${icon('trash')}</button>` : ''}
          <button type="button" class="icon-btn" data-g="close" aria-label="Fechar">${icon('x')}</button>
        </span>
      </header>
      ${isStart
        ? html`<p class="gpanel__lead">O começo do caminho. Daqui saem os primeiros passos; um caminho novo daqui corre em paralelo.</p>`
        : html`<textarea class="tp__title" name="title" rows="1" maxlength="200" ${dis}>${titleOf(p)}</textarea>`}
      ${kind === 'step'
        ? t
          ? html`<div class="gpanel__section">
              <label class="gpanel__check"><input type="checkbox" name="done" ${t.status === 'done' ? html`checked` : ''} ${dis}><span>${t.status === 'done' ? 'Concluída' : 'Marcar como concluída'}</span></label>
              <dl class="props">
                <div><dt>${icon('user')}Responsável</dt><dd><select class="input input--sm" name="assigneeId" ${dis}><option value="">—</option>${ctx.members.map((m) => html`<option value="${m.userId}" ${t.assigneeId === m.userId ? html`selected` : ''}>${m.name}</option>`)}</select></dd></div>
                <div><dt>${icon('calendar')}Prazo</dt><dd><input class="input input--sm" type="date" name="dueDate" value="${t.dueDate ?? ''}" ${dis}></dd></div>
              </dl>
              <button type="button" class="btn btn--ghost btn--sm" data-g="open-task">${icon('panelRight')}<span>Abrir a tarefa completa</span></button>
            </div>`
          : html`<div class="notice notice--warn">A tarefa desta atividade foi apagada.${canEdit ? html` <button type="button" class="link-action" data-g="recreate">Recriar a tarefa</button>` : ''}</div>`
        : ''}
      ${kind === 'decision'
        ? html`<div class="gpanel__section">
            <p class="gpanel__label">Caminhos possíveis</p>
            ${options.length
              ? html`<div class="gpanel__options">${options.map((o) => html`<label class="choice"><input type="radio" name="chosen" value="${/** @type {Point} */ (o).id}" ${p?.chosen === /** @type {Point} */ (o).id ? html`checked` : ''} ${dis}><span>${titleOf(o)}<small>${p?.chosen === /** @type {Point} */ (o).id ? 'O caminho escolhido' : 'Escolher este caminho'}</small></span></label>`)}</div>
                ${p?.chosen && canEdit ? html`<button type="button" class="btn btn--ghost btn--sm" data-g="reopen">${icon('refresh')}<span>Reabrir a decisão</span></button>` : ''}`
              : html`<p class="muted">Adicione as opções abaixo: cada uma vira um caminho.</p>`}
          </div>`
        : ''}
      ${kind === 'question'
        ? html`<label class="field gpanel__section"><span class="field__label">Conclusão</span>
            <textarea class="input" name="answer" rows="4" maxlength="2000" placeholder="O que você concluiu? Com a conclusão escrita, a dúvida fica resolvida." ${dis}>${p?.answer ?? ''}</textarea></label>`
        : ''}
      ${kind === 'decision' || kind === 'question'
        ? html`<dl class="props gpanel__section"><div><dt>${icon('user')}Quem resolve</dt><dd><select class="input input--sm" name="ownerId" ${dis}>${memberOptions(ctx, p?.ownerId, '—')}</select></dd></div></dl>`
        : ''}
      ${canEdit
        ? html`<div class="gpanel__section">
            <p class="gpanel__label">${kind === 'decision' ? 'Nova opção' : isStart && childrenOf(goal, START).length ? 'Novo caminho a partir do início' : 'Depois daqui'}</p>
            <div class="gpanel__add">
              <button type="button" class="btn btn--secondary btn--sm" data-g-add="step">${icon('checkCircle')}<span>Atividade</span></button>
              <button type="button" class="btn btn--secondary btn--sm" data-g-add="decision">${icon('compass')}<span>Decisão</span></button>
              <button type="button" class="btn btn--secondary btn--sm" data-g-add="question">${icon('info')}<span>Dúvida</span></button>
            </div>
            ${targets.length
              ? html`<label class="field"><span class="field__label">Ou juntar com um ponto à frente</span>
                  <select class="input input--sm" name="join"><option value="">Escolha…</option>${targets.map((x) => html`<option value="${x.id}">${KIND_LABEL[x.kind]}: ${short(titleOf(x))}</option>`)}</select></label>`
              : ''}
          </div>`
        : ''}
    </aside>`);
    const old = document.querySelector('.tp');
    const wasOpen = old?.classList.contains('gpanel') && old.classList.contains('is-open');
    old?.remove();
    document.body.append(el);
    if (wasOpen) el.classList.add('is-open');
    else requestAnimationFrame(() => el.classList.add('is-open'));

    const close = () => {
      openId = null;
      el.classList.remove('is-open');
      setTimeout(() => el.remove(), 200);
      canvas.querySelector('.gp.is-open')?.classList.remove('is-open');
    };
    el.addEventListener('keydown', (e) => e.key === 'Escape' && close());
    el.addEventListener('click', async (e) => {
      const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest('[data-g], [data-g-add]'));
      if (!b) return;
      const what = b.dataset.g;
      if (b.dataset.gAdd) return addPoint(id, /** @type {PointKind} */ (b.dataset.gAdd));
      if (what === 'close') return close();
      if (what === 'open-task' && t) {
        openId = null; // o painel da tarefa toma o lugar; redesenhar não pode trocá-lo de volta
        return taskPanel(t, ctx, { save: saveTask, onChange: draw, projectOfTask: () => null });
      }
      if (what === 'reopen' && p) return commit(updatePoint(goal, p.id, { chosen: null }));
      if (what === 'recreate' && p) {
        try {
          commit(updatePoint(goal, p.id, { taskId: await createTask(p.title) }));
        } catch (error) {
          toastError(error);
        }
        return;
      }
      if (what === 'delete' && p) {
        const ok = await confirmDialog({
          title: 'Tirar este ponto do caminho?',
          message: p.kind === 'step' && t ? 'A tarefa ligada a ele também é apagada. Quem vinha antes passa a seguir direto para o que vinha depois.' : 'Quem vinha antes passa a seguir direto para o que vinha depois.',
          confirmLabel: 'Tirar do caminho',
          danger: true,
        });
        if (!ok) return;
        try {
          if (t) {
            await data.tasks.remove(org.id, t.id);
            ctx.tasks.splice(ctx.tasks.indexOf(t), 1);
          }
          close();
          commit(removePoint(goal, p.id));
        } catch (error) {
          toastError(error);
        }
      }
    });
    el.addEventListener('change', async (e) => {
      const f = /** @type {HTMLInputElement} */ (e.target);
      try {
        if (f.name === 'title' && p) {
          const title = f.value.trim().slice(0, 200);
          if (!title) return;
          if (t) await saveTask(t, { title });
          commit(updatePoint(goal, p.id, { title }));
        } else if (f.name === 'done' && t) {
          await saveTask(t, { status: f.checked ? 'done' : 'todo' });
          if (f.checked) toast('Atividade concluída. O caminho andou.', 'success');
          draw();
        } else if ((f.name === 'assigneeId' || f.name === 'dueDate') && t) {
          await saveTask(t, { [f.name]: f.value || null });
          draw();
        } else if (f.name === 'ownerId' && p) {
          commit(updatePoint(goal, p.id, { ownerId: f.value || null }));
        } else if (f.name === 'chosen' && p) {
          commit(updatePoint(goal, p.id, { chosen: f.value }));
        } else if (f.name === 'answer' && p) {
          commit(updatePoint(goal, p.id, { answer: f.value.trim() }));
          if (f.value.trim()) toast('Conclusão registrada. A dúvida está resolvida.', 'success');
        } else if (f.name === 'join' && p && f.value) {
          commit(joinTo(goal, p.id, f.value));
        }
      } catch (error) {
        toastError(error);
      }
    });
  }

  // Interação no caminho, no título e na chegada -----------------------------------------------------
  const open = (/** @type {string} */ id) => {
    if (id === END) return /** @type {HTMLTextAreaElement} */ (main.querySelector('[name="goal-done"]'))?.focus();
    openId = id;
    draw();
  };
  main.addEventListener('click', (e) => {
    const g = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest('[data-point]'));
    if (g?.dataset.point) open(g.dataset.point);
  }, { signal });
  main.addEventListener('keydown', (e) => {
    const g = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest('.gp[data-point]'));
    if (g && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      open(/** @type {string} */ (g.dataset.point));
    }
  }, { signal });
  main.addEventListener('change', async (e) => {
    const f = /** @type {HTMLInputElement} */ (e.target);
    if (f.name === 'goal-done') commit({ ...goal, done: f.value.trim() });
    if (f.name === 'goal-owner') commit({ ...goal, ownerId: f.value || null });
    if (f.name === 'goal-title') {
      const title = f.value.trim().slice(0, 200) || 'Meta sem nome';
      if (await savePage(() => ({ title }))) document.title = `${title} · Metas — DUMTech Master`;
    }
    if (f.name === 'goal-project') {
      const changes = fromProjectValue(f.value);
      if (!(await savePage(() => changes))) return;
      // As tarefas da meta seguem o projeto de cliente: Tarefas, Projetos e Hoje mostram o projeto certo.
      try {
        for (const t of ctx.tasks.filter((x) => x.pageId === page.id && (x.productId ?? null) !== changes.productId)) await saveTask(t, { productId: changes.productId });
        toast(changes.productId || changes.parentId ? 'Meta ligada ao projeto.' : 'A meta ficou sem projeto.', 'success');
      } catch (error) {
        toastError(error);
      }
    }
  }, { signal });
  main.addEventListener('click', async (e) => {
    const b = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest('[data-g="delete-goal"], [data-g="restore-goal"]'));
    if (!b) return;
    if (b.dataset.g === 'restore-goal') {
      try {
        await data.pages.archive(org.id, page.id, false);
        toast('Meta restaurada.', 'success');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (error) {
        toastError(error);
      }
      return;
    }
    const open = ctx.tasks.filter((t) => t.pageId === page.id && t.status !== 'done');
    let alsoTasks = false;
    const ok = await openDialog({
      title: 'Excluir esta meta?',
      body: html`<p class="dialog__text">A meta vai para a Lixeira do Caderno e dá para restaurar de lá.</p>
        ${open.length ? html`<label class="checkbox"><input type="checkbox" name="tasks" checked><span>Apagar também ${open.length === 1 ? 'a tarefa em aberto' : `as ${open.length} tarefas em aberto`} desta meta</span></label>` : ''}`,
      submitLabel: 'Excluir meta',
      danger: true,
      onSubmit: (f) => {
        alsoTasks = f.get('tasks') === 'on';
      },
    }).catch((error) => (toastError(error), false));
    if (!ok) return;
    try {
      if (alsoTasks) for (const t of open) await data.tasks.remove(org.id, t.id);
      await data.pages.archive(org.id, page.id, true);
      document.querySelector('.gpanel')?.remove();
      toast('Meta excluída. Ela fica na Lixeira do Caderno.', 'success');
      location.hash = '#/workspace/metas';
    } catch (error) {
      toastError(error);
    }
  }, { signal });
  signal.addEventListener('abort', () => document.querySelector('.gpanel')?.remove());

  document.title = `${page.title || 'Meta'} · Metas — DUMTech Master`;
  draw();
  if (!goal.points.length && canEdit) open(START);
}

