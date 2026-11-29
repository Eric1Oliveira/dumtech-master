// Produtos no celular: a lista dos produtos da DumTech (#/produtos), o DumTech Hub (#/produtos/hub) e a ficha
// de um cliente dele (#/produtos/hub/<id>). Esta casca é leve; a tela de verdade (hub-screen.js, com as regras
// do painel e a camada de dados) só carrega quando a pessoa abre — o desbloqueio não espera por ela.

import { html } from '../../shared/utils/dom.js';

export default {
  title: (/** @type {any} */ _m, /** @type {{ id: string | null }} */ route) => (!route.id ? 'Produtos' : route.id.includes('/') ? 'Cliente do Hub' : 'DumTech Hub'),
  back: (/** @type {any} */ _m, /** @type {{ id: string | null }} */ route) => (!route.id ? null : route.id.includes('/') ? '#/produtos/hub' : '#/produtos'),
  render: () => html`<div data-hub><div class="m-skeleton"></div><div class="m-skeleton"></div></div>`,
  /** @param {HTMLElement} el @param {import('../model.js').Model} m @param {any} ctx */
  async mount(el, m, ctx) {
    (await import('./hub-screen.js')).mountHub(el, m, ctx);
  },
};
