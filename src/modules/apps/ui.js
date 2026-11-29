// Peças das telas de Produtos (pílulas, módulos com a cor do Hub, faixas de uso, barras).

import { html, $$ } from '../../shared/utils/dom.js';
import { icon } from '../../shared/components/icons.js';
import { whatsappLink } from '../../core/customers.js';
import { modulo, ESTADOS_DE_USO, SITUACAO, LICENCA, TIPOS, TOM, PLAN_STATE, relativo, dinheiro } from '../../apps/hub/model.js';

const KNOWN = ['ESTOQUE', 'VENDAS', 'FINANCEIRO', 'ORCAMENTOS', 'ORDENS', 'CLIENTES', 'AGENDA'];
const modClass = (/** @type {string} */ code) => (KNOWN.includes(String(code).toUpperCase()) ? `mod--${String(code).toLowerCase()}` : 'mod--other');

export const pill = (/** @type {string} */ text, /** @type {string} */ tone) => html`<span class="status-pill status-pill--${tone}">${text}</span>`;
export const usePill = (/** @type {string | null} */ uso) => (uso ? pill(ESTADOS_DE_USO[uso].texto, TOM[ESTADOS_DE_USO[uso].tom]) : '');
export const subPill = (/** @type {string} */ s) => (SITUACAO[s] ? pill(SITUACAO[s].texto, TOM[SITUACAO[s].tom]) : '');
export const licensePill = (/** @type {any} */ c) =>
  c.licenca_id ? pill(LICENCA[c.situacao]?.texto ?? c.situacao, LICENCA[c.situacao]?.tom ?? 'muted') : pill('Sem licença', 'muted');
export const typeLabel = (/** @type {string} */ t) => TIPOS[t] ?? '—';
export const planPill = (/** @type {string} */ s) => pill(PLAN_STATE[s].texto, PLAN_STATE[s].tom);

/** Módulos com a cor e o nome do Hub. @param {string[]} codes */
export const modChips = (codes, { muted = [] } = {}) =>
  codes?.length
    ? html`<span class="mods">${codes.map((c) => html`<span class="mod ${modClass(c)} ${muted.includes(c) ? 'is-muted' : ''}">${modulo(c).nome}</span>`)}</span>`
    : html`<span class="muted">—</span>`;

/** Bolinha de conexão: online agora / visto há… */
export const presence = (/** @type {any} */ l) =>
  l.online
    ? html`<span class="presence is-on"><span class="presence__dot"></span>Online${l.online > 1 ? ` · ${l.online} PCs` : ''}</span>`
    : html`<span class="presence"><span class="presence__dot"></span>${l.visto ? relativo(l.visto) : 'nunca conectou'}</span>`;

/** Faixa de 30 dias (um traço por dia; a altura é o uso). @param {{ dia: string, valor: number }[]} serie */
export function strip(serie, { tall = false } = {}) {
  const top = Math.max(1, ...serie.map((d) => d.valor));
  return html`<span class="use-strip ${tall ? 'use-strip--tall' : ''}" role="img" aria-label="Uso nos últimos 30 dias: ${serie.reduce((s, d) => s + d.valor, 0)} aberturas">${serie.map(
    (d) => html`<span class="use-strip__day ${d.valor ? 'is-used' : ''}" data-h="${d.valor ? Math.max(12, Math.round((d.valor / top) * 100)) : 6}" title="${d.dia.split('-').reverse().join('/')}: ${d.valor} aberturas"></span>`,
  )}</span>`;
}

/** Aplica as alturas e larguras (o CSP não deixa style= no HTML). @param {HTMLElement} root */
export function applySizes(root) {
  for (const el of $$('[data-h]', root)) el.style.setProperty('--h', `${el.dataset.h}%`);
  for (const el of $$('[data-w]', root)) el.style.setProperty('--w', `${el.dataset.w}%`);
}

/** Botão do WhatsApp com a mensagem pronta. */
export function whatsButton(/** @type {{ phone: string, text: string } | null} */ wa, label = 'WhatsApp') {
  const base = wa ? whatsappLink(wa.phone) : null;
  return base
    ? html`<a class="btn btn--secondary btn--sm" href="${base}?text=${encodeURIComponent(wa.text)}" target="_blank" rel="noopener noreferrer">${icon('message')}<span>${label}</span></a>`
    : '';
}

/** Botão de uma ação do Hub (o runner da tela pergunta, chama e recarrega). */
export const actionButton = (/** @type {{ op: string, args: Record<string, unknown>, label: string, primary?: boolean, confirm?: string, done: string }} */ a, manage = true) =>
  manage
    ? html`<button type="button" class="btn ${a.primary ? 'btn--primary' : 'btn--quiet'} btn--sm" data-action="hub-act" data-op="${a.op}"
        data-args="${JSON.stringify(a.args)}" data-done="${a.done}" ${a.confirm ? html`data-confirm="${a.confirm}"` : ''}>${a.label}</button>`
    : '';

/** Planos que dá para vender ou assinar hoje (no site ou por cupom), na ordem da vitrine. */
export const activePlans = (/** @type {any} */ model) => (model?.precos?.planos ?? []).filter((/** @type {any} */ p) => p.situacao !== 'desligado');

/** As opções de um select de plano: nome e preço de hoje. */
export const planOptions = (/** @type {any[]} */ plans, /** @type {string} */ selected = '') =>
  html`${plans.map((p) => html`<option value="${p.id}" ${p.id === selected ? html`selected` : ''}>${p.nome} · ${dinheiro(p.vigente)}/mês</option>`)}`;
