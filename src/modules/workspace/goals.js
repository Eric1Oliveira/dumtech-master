// Caderno › Metas (DUMTech Path): a lista das metas e a criação de uma meta nova.
// Uma meta é uma página do Caderno com props.goal; o quadro de cada meta (o mapa) está em goal-page.js.

import { html, setHtml } from '../../shared/utils/dom.js';
import { data } from '../../services/data.js';
import { today } from '../../core/validate.js';
import { icon } from '../../shared/components/icons.js';
import { openDialog } from '../../shared/components/dialog.js';
import { toastError } from '../../shared/components/feedback.js';
import { summarizeGoals, isGoalPage } from '../../core/goals.js';
import { goalRows } from './goal-rows.js';

/** @typedef {import('./views.js').ViewCtx} ViewCtx */

/** @param {{ kind?: string, props?: Record<string, any> } | null | undefined} p */
export const isGoal = isGoalPage;

const tasksOf = (/** @type {ViewCtx} */ ctx) => new Map(ctx.tasks.map((t) => [t.id, t]));

// Lista ---------------------------------------------------------------------------------------

/** Nome do projeto da meta: de cliente (productId) ou interno (a meta mora dentro dele). @param {ViewCtx} ctx @param {any} page */
export function projectLabel(ctx, page) {
  if (page.productId) return ctx.products.find((x) => x.id === page.productId)?.name ?? '';
  const parent = page.parentId ? ctx.byId.get(page.parentId) : null;
  return parent?.kind === 'project' ? parent.title.trim() || 'Projeto interno' : '';
}

/** Opções de projeto (nenhum, de cliente, interno). @param {ViewCtx} ctx @param {string} value */
export const projectOptions = (ctx, value) => html`<option value="">Sem projeto</option>${projectGroups(ctx, value)}`;
/** @param {ViewCtx} ctx @param {string} value */
function projectGroups(ctx, value) {
  const internal = ctx.pages.filter((p) => p.kind === 'project' && !p.archivedAt);
  return html`${ctx.products.length ? html`<optgroup label="Projetos de clientes">${ctx.products.map((p) => html`<option value="c:${p.id}" ${value === `c:${p.id}` ? html`selected` : ''}>${p.name}</option>`)}</optgroup>` : ''}
    ${internal.length ? html`<optgroup label="Projetos internos">${internal.map((p) => html`<option value="i:${p.id}" ${value === `i:${p.id}` ? html`selected` : ''}>${p.title.trim() || 'Sem título'}</option>`)}</optgroup>` : ''}`;
}
export const projectValue = (/** @type {ViewCtx} */ ctx, /** @type {any} */ page) =>
  page.productId ? `c:${page.productId}` : page.parentId && ctx.byId.get(page.parentId)?.kind === 'project' ? `i:${page.parentId}` : '';
/** @param {string} value @returns {{ productId: string | null, parentId: string | null }} */
export const fromProjectValue = (value) => ({ productId: value.startsWith('c:') ? value.slice(2) : null, parentId: value.startsWith('i:') ? value.slice(2) : null });
export const memberOptions = (/** @type {ViewCtx} */ ctx, /** @type {string | null | undefined} */ value, empty = 'Sem responsável') =>
  html`<option value="">${empty}</option>${ctx.members.map((m) => html`<option value="${m.userId}" ${value === m.userId ? html`selected` : ''}>${m.name}</option>`)}`;

/** @param {HTMLElement} main @param {ViewCtx} ctx @returns {() => void} redesenha com os dados de agora (tempo real) */
export function renderGoals(main, ctx) {
  let all = summarizeGoals(ctx.pages, tasksOf(ctx), today());
  const nameOf = (/** @type {string | null} */ id) => ctx.members.find((m) => m.userId === id)?.name ?? '';
  let filter = '';
  const frame = () => setHtml(
    main,
    html`<header class="page-head">
        <div><p class="eyebrow">${icon('book')}Caderno</p><h1 class="page-title nt-title">${icon('target')}<span>Metas</span></h1>
          <p class="page-sub">Cada meta é um caminho até a chegada: atividades, decisões e dúvidas, com quem resolve cada uma.</p></div>
        ${ctx.manage ? html`<div class="page-actions"><button type="button" class="btn btn--primary" data-g="new-goal">${icon('plus')}<span>Nova meta</span></button></div>` : ''}
      </header>
      ${all.length ? html`<div class="nt-bar"><select class="input input--sm" data-g="filter" aria-label="Filtrar por projeto"><option value="">Todos os projetos</option><option value="none" ${filter === 'none' ? html`selected` : ''}>Sem projeto</option>${projectGroups(ctx, filter)}</select><span class="nt-count muted" data-g-count></span></div>` : ''}
      <div data-g-list></div>`,
  );
  frame();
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
  return () => {
    all = summarizeGoals(ctx.pages, tasksOf(ctx), today());
    frame();
    draw();
  };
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
