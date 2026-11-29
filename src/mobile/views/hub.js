// Produtos (DumTech Hub) no celular. Esta casca é leve; a tela de verdade (hub-screen.js, com as regras do
// painel e a camada de dados) só carrega quando a pessoa abre o Hub — o desbloqueio não espera por ela.

import { html } from '../../shared/utils/dom.js';

export default {
  title: (/** @type {any} */ _m, /** @type {{ id: string | null }} */ route) => (route.id ? 'Cliente do Hub' : 'DumTech Hub'),
  back: (/** @type {any} */ _m, /** @type {{ id: string | null }} */ route) => (route.id ? '#/produtos' : null),
  render: () => html`<div data-hub><div class="m-skeleton"></div><div class="m-skeleton"></div></div>`,
  /** @param {HTMLElement} el @param {import('../model.js').Model} m @param {any} ctx */
  async mount(el, m, ctx) {
    (await import('./hub-screen.js')).mountHub(el, m, ctx);
  },
};
