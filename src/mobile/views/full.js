// Sistema completo dentro do app: o DUM Master inteiro (todas as telas e ações que o papel da pessoa tem
// no site), com o login deste celular — que fica só nesta aba e acaba quando o app bloqueia.
// #/completo/<caminho do site>, ex.: #/completo/customers/123 abre a ficha do cliente.

import { html, setHtml } from '../../shared/utils/dom.js';
import { ensureEdit } from '../session.js';
import { empty } from '../ui.js';

/** Tela do celular → tela do site (para "Abrir o sistema completo" cair no mesmo lugar). */
export function siteRoute(/** @type {string} */ path, /** @type {string | null} */ id) {
  switch (path) {
    case 'no-ar': return 'infrastructure';
    case 'dinheiro': return 'finance';
    case 'projetos': return id ? `projects/${id}` : 'projects';
    case 'propostas': return 'proposals';
    case 'clientes': return id ? `customers/${id}` : 'customers';
    case 'produtos': {
      const [kind, client] = String(id ?? '').split('/');
      return !kind ? 'apps' : client ? `apps/${kind}/clientes/${client}` : `apps/${kind}`;
    }
    case 'ajustes': return 'settings/mobile';
    default: return 'dashboard';
  }
}

export default {
  full: true,
  title: () => 'Sistema completo',
  back: () => '#/hoje',
  render: () => html`<div class="m-full" data-full><div class="m-full__wait"><span class="m-spinner" aria-hidden="true"></span>Abrindo o DUM Master…</div></div>`,
  /** @param {HTMLElement} el @param {import('../model.js').Model} _m @param {any} ctx */
  async mount(el, _m, ctx) {
    const slot = /** @type {HTMLElement} */ (el.querySelector('[data-full]'));
    try {
      await ensureEdit();
    } catch (e) {
      setHtml(slot, empty('Não deu para abrir agora', e instanceof Error ? e.message : 'Tente de novo.'));
      return;
    }
    if (!slot.isConnected) return;
    const target = String(ctx.route().id ?? 'dashboard').replace(/^\/+/, '');
    const frame = document.createElement('iframe');
    frame.className = 'm-full__frame';
    frame.title = 'DUM Master completo';
    frame.src = new URL(`../index.html#/${target}`, location.href).href;
    slot.replaceChildren(frame);
  },
};
