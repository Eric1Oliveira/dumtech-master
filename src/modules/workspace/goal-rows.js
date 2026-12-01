// Linhas de meta (lista de Metas, Início do Caderno e Hoje): leve de propósito — só html, ícones e a
// lógica pura das metas — para o Hoje poder usar sem carregar o Caderno inteiro.

import { html } from '../../shared/utils/dom.js';
import { formatDate } from '../../shared/utils/format.js';
import { icon } from '../../shared/components/icons.js';

export const KIND_ICON = /** @type {const} */ ({ step: 'checkCircle', decision: 'compass', question: 'info' });

/**
 * @param {ReturnType<typeof import('../../core/goals.js').summarizeGoals>} list
 * @param {{ me?: string | null, nameOf: (id: string | null) => string, projectOf: (page: any) => string, compact?: boolean, todayKey: string }} o
 */
export function goalRows(list, o) {
  return html`<ul class="goal-list ${o.compact ? 'goal-list--compact' : ''}">${list.map(({ page, goal, state, next }) => {
    const project = o.projectOf(page);
    const owner = o.nameOf(goal.ownerId);
    return html`<li><a class="goal-row ${state.reached ? 'is-reached' : ''}" href="#/workspace/${page.id}">
      <span class="goal-row__mark" aria-hidden="true">${icon(state.reached ? 'checkCircle' : 'target')}</span>
      <span class="goal-row__body">
        <strong>${page.title.trim() || 'Meta sem nome'}</strong>
        <span class="goal-row__chips">
          ${project ? html`<span class="goal-chip">${icon('package')}${project}</span>` : ''}
          ${owner ? html`<span class="goal-chip">${icon('user')}${goal.ownerId === o.me ? 'Você' : owner}</span>` : ''}
          ${!o.compact ? html`<span class="goal-chip goal-chip--quiet">${icon('flag')}${goal.done.trim() || 'Sem chegada definida'}</span>` : ''}
        </span>
        ${state.reached
          ? html`<span class="goal-row__next is-done">Meta alcançada</span>`
          : next.length
            ? html`<span class="goal-row__steps">${next.slice(0, o.compact ? 2 : 3).map((n) => html`<span class="goal-step ${n.ownerId && n.ownerId === o.me ? 'is-mine' : ''}">
                ${icon(KIND_ICON[n.kind])}<span class="goal-step__title">${n.title}</span>
                ${n.ownerId ? html`<small>${n.ownerId === o.me ? 'você' : o.nameOf(n.ownerId)}</small>` : ''}
                ${n.dueDate ? html`<small class="${n.dueDate < o.todayKey ? 'is-late' : ''}">${n.dueDate === o.todayKey ? 'hoje' : formatDate(n.dueDate)}</small>` : ''}
              </span>`)}</span>`
            : html`<span class="goal-row__next">Sem próximo passo: abra a meta e adicione o primeiro</span>`}
      </span>
      <span class="goal-row__nums"><strong class="mono">${state.progress.pct}%</strong><small>${state.progress.done} de ${state.progress.total}</small>
        <progress class="meter ${state.reached ? 'is-full' : ''}" value="${state.progress.done}" max="${Math.max(1, state.progress.total)}" aria-label="Progresso da meta"></progress></span>
    </a></li>`;
  })}</ul>`;
}
