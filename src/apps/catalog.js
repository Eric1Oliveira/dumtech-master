// Os produtos da DumTech (a empresa é a DumTech; cada um destes é um produto dela). A tela Produtos lista
// estes; um produto novo entra aqui com o `kind` dele (o mesmo de app_links e da função apps).

import { HUB_API } from './hub/config.js';

/**
 * @typedef {Object} Product
 * @property {string} kind      'hub' (app_links.kind)
 * @property {string} name
 * @property {string} tagline   o que é, numa linha
 * @property {string} mark      letra do selo
 * @property {{ url: string, anonKey: string }} api   Supabase do produto (só a chave pública)
 */

/** @type {Product[]} */
export const PRODUCTS = [
  {
    kind: 'hub',
    name: 'DumTech Hub',
    tagline: 'Plataforma de aplicativos para Windows: Estoque, Vendas, Financeiro, Agenda e mais.',
    mark: 'H',
    api: HUB_API,
  },
];

export const productOf = (/** @type {string} */ kind) => PRODUCTS.find((p) => p.kind === kind) ?? null;
