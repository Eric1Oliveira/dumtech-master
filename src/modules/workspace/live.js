// Caderno em tempo real: as bolinhas de quem está vendo a mesma página ou meta agora.
// A assinatura das mudanças e a presença ficam no backend (data.pages.live / data.pages.presence);
// aqui só desenhamos os avatares. Reusado pela página de texto e pelo quadro das metas.

import { html, setHtml } from '../../shared/utils/dom.js';

const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#ec4899', '#14b8a6'];
const colorOf = (/** @type {string} */ id) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (/** @type {string} */ name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

/**
 * Desenha quem está vendo agora (menos você). Some quando está sozinho.
 * @param {HTMLElement | null} el  @param {{ id: string, name: string }[]} viewers  @param {string} meId
 */
export function drawViewers(el, viewers, meId) {
  if (!el) return;
  const seen = new Map();
  for (const v of viewers) if (v.id && v.id !== meId && !seen.has(v.id)) seen.set(v.id, v.name || 'Alguém');
  const others = [...seen.entries()].map(([id, name]) => ({ id, name }));
  if (!others.length) {
    el.hidden = true;
    setHtml(el, html``);
    return;
  }
  el.hidden = false;
  const show = others.slice(0, 4);
  const names = others.map((v) => v.name).join(', ');
  setHtml(
    el,
    html`<span class="cad-live" title="${names} ${others.length === 1 ? 'está vendo' : 'estão vendo'} agora">
      ${show.map((v) => html`<span class="cad-live__dot" style="--live-c:${colorOf(v.id)}" aria-label="${v.name}">${initials(v.name)}</span>`)}
      ${others.length > show.length ? html`<span class="cad-live__more">+${others.length - show.length}</span>` : ''}
    </span>`,
  );
}
