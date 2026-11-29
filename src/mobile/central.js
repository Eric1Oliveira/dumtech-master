// Central do celular: tudo o que o DUM tem, num lugar só. Abre de baixo para cima pelo botão do meio da
// barra: atalhos para criar, as telas do celular, todas as áreas do sistema completo e a busca (que acha
// também as seções de Ajustes). Só aparece o que o papel da pessoa pode. Fecha arrastando para baixo,
// tocando fora ou no voltar do Android.

import { html, setHtml } from '../shared/utils/dom.js';
import { icon } from '../shared/components/icons.js';
import { normalize } from '../shared/utils/format.js';
import { MODULES } from '../modules/index.js';

/** @typedef {import('./model.js').Model} Model */
/** @typedef {{ label: string, short?: string, hint?: string, icon: import('../shared/components/icons.js').IconName, href: string, keywords?: string, badge?: number }} Item */

/** Telas do próprio celular. @type {(Item & { id: string, can: (m: Model) => boolean })[]} */
const PHONE = [
  { id: 'hoje', label: 'Hoje', hint: 'O que precisa de você', icon: 'home', href: '#/hoje', can: (m) => m.can('dashboard.view') },
  { id: 'clientes', label: 'Clientes', hint: 'Carteira e contato', icon: 'users', href: '#/clientes', can: (m) => m.can('customers.view') },
  { id: 'dinheiro', label: 'Dinheiro', hint: 'Mês, lucro e 12 meses', icon: 'wallet', href: '#/dinheiro', can: (m) => Boolean(m.money) },
  { id: 'produtos', label: 'DumTech Hub', short: 'Hub', hint: 'Clientes online e assinaturas', icon: 'layers', href: '#/produtos', can: (m) => m.can('apps.view') },
  { id: 'projetos', label: 'Projetos', hint: 'Sites e sistemas', icon: 'package', href: '#/projetos', can: (m) => m.can('products.view') },
  { id: 'no-ar', label: 'No ar', hint: 'Sites fora do ar e lentos', icon: 'globe', href: '#/no-ar', can: (m) => m.can('infra.view') || m.can('products.view') },
  { id: 'propostas', label: 'Propostas', hint: 'Esperando resposta', icon: 'fileText', href: '#/propostas', can: (m) => m.can('proposals.view') },
  { id: 'avisos', label: 'Avisos', hint: 'Tudo o que chegou', icon: 'bell', href: '#/avisos', can: () => true },
  { id: 'ajustes', label: 'Este celular', hint: 'Avisos, digital e tema', icon: 'settings', href: '#/ajustes', can: () => true },
];

/** As 4 da barra de baixo: as primeiras que o papel pode, nesta ordem. A do meio é a Central. */
export const barTabs = (/** @type {Model} */ m) => PHONE.filter((t) => t.id !== 'avisos' && t.id !== 'ajustes' && t.can(m)).slice(0, 4);

/** Atalhos para criar (abrem no sistema completo, já no formulário). @type {(Item & { can: (m: Model) => boolean })[]} */
const CREATE = [
  { label: 'Registrar venda', hint: 'DumTech Hub', icon: 'star', href: '#/completo/apps/hub/vendas?nova=1', can: (m) => m.can('apps.manage') },
  { label: 'Novo cliente', hint: 'Cadastro', icon: 'userPlus', href: '#/completo/customers?novo=1', can: (m) => m.can('customers.manage') },
  { label: 'Novo projeto', hint: 'Site ou sistema', icon: 'plus', href: '#/completo/projects/novo', can: (m) => m.can('products.manage') },
];

/** Áreas do sistema completo (o mesmo registro do menu do computador) e as seções de Ajustes (só na busca). */
function systemItems(/** @type {Model} */ m) {
  const allowed = (/** @type {string | undefined} */ p) => !p || m.can(p);
  const areas = MODULES.filter((x) => x.id !== 'dashboard' && allowed(x.permission)).map((x) => /** @type {Item} */ ({
    label: x.name, hint: x.summary, icon: x.icon, href: `#/completo/${x.id}`, keywords: `${x.keywords ?? ''} ${x.code}`,
  }));
  const sections = (MODULES.find((x) => x.id === 'settings')?.sections ?? []).filter((s) => allowed(s.permission)).map((s) => /** @type {Item} */ ({
    label: `Ajustes › ${s.name}`, icon: 'settings', href: `#/completo/settings/${s.id}`, keywords: s.keywords ?? '',
  }));
  return { areas, sections };
}

const tile = (/** @type {Item} */ i) => html`<a class="m-central__tile" href="${i.href}">
  <span class="m-central__icon" aria-hidden="true">${icon(i.icon)}${i.badge ? html`<span class="m-central__badge">${i.badge > 9 ? '9+' : i.badge}</span>` : ''}</span>
  <span class="m-central__label">${i.label}</span></a>`;
const line = (/** @type {Item} */ i) => html`<li><a class="m-central__line" href="${i.href}">
  <span class="m-central__icon m-central__icon--sm" aria-hidden="true">${icon(i.icon)}</span>
  <span class="m-central__text"><strong>${i.label}</strong>${i.hint ? html`<small>${i.hint}</small>` : ''}</span>
  ${icon('chevronRight')}</a></li>`;

/**
 * Abre a Central.
 * @param {Model} m
 * @param {{ lock: () => void }} ctx
 */
export function openCentral(m, ctx) {
  const unread = m.notifications.filter((n) => !n.readAt).length;
  const phone = PHONE.filter((t) => t.can(m)).map((t) => (t.id === 'avisos' ? { ...t, badge: unread } : t));
  const create = CREATE.filter((c) => c.can(m));
  const { areas, sections } = systemItems(m);
  const searchable = [...create, ...phone, ...areas, ...sections];

  const sheet = /** @type {HTMLDialogElement} */ (document.createElement('dialog'));
  sheet.className = 'm-sheet m-central';
  sheet.setAttribute('aria-label', 'Central');
  setHtml(sheet, html`
    <div class="m-sheet__grab" data-grab><span aria-hidden="true"></span></div>
    <header class="m-central__head" data-grab>
      <div><p class="m-central__org">${m.org.name}</p><h2 class="m-central__title" tabindex="-1" autofocus>Central</h2></div>
      <button type="button" class="m-bar__btn" data-close aria-label="Fechar a central">${icon('x')}</button>
    </header>
    <label class="m-search m-central__search">${icon('search')}<input type="search" placeholder="Buscar telas, áreas e ajustes" aria-label="Buscar na central" data-find enterkeyhint="go"></label>
    <div class="m-sheet__body" data-body></div>
    <footer class="m-central__foot">
      <button type="button" class="m-btn" data-lock>${icon('lock')}<span>Bloquear agora</span></button>
    </footer>`);

  const body = /** @type {HTMLElement} */ (sheet.querySelector('[data-body]'));
  const find = /** @type {HTMLInputElement} */ (sheet.querySelector('[data-find]'));
  const draw = () => {
    const q = normalize(find.value.trim());
    if (q) {
      const hits = searchable.filter((i) => normalize(`${i.label} ${i.hint ?? ''} ${i.keywords ?? ''}`).includes(q));
      setHtml(body, hits.length
        ? html`<ul class="m-central__lines">${hits.slice(0, 30).map(line)}</ul>`
        : html`<p class="m-central__none">Nada com "${find.value.trim()}".</p>`);
      return;
    }
    setHtml(body, html`
      ${create.length ? html`<section class="m-central__group"><h3>Criar</h3><div class="m-central__create">${create.map((c) => html`<a class="m-central__chip" href="${c.href}">${icon(c.icon)}<span>${c.label}</span></a>`)}</div></section>` : ''}
      <section class="m-central__group"><h3>No celular</h3><div class="m-central__grid">${phone.map(tile)}</div></section>
      <section class="m-central__group"><h3>Sistema completo</h3><p class="m-central__note">Abre aqui dentro, com tudo o que o seu papel faz no computador.</p>
        <ul class="m-central__lines">${areas.map(line)}</ul></section>`);
  };
  draw();
  find.addEventListener('input', draw);

  let closing = false;
  const close = () => {
    if (closing || !sheet.open) return;
    closing = true;
    sheet.classList.add('is-closing');
    const done = () => sheet.close();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
    else setTimeout(done, 200);
  };
  sheet.addEventListener('close', () => sheet.remove());
  sheet.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  sheet.addEventListener('click', (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target === sheet) return close(); // toque no fundo escuro
    if (target.closest('[data-close]')) return close();
    if (target.closest('[data-lock]')) {
      sheet.close();
      return ctx.lock();
    }
    if (target.closest('a[href^="#"]')) sheet.close(); // navega e a folha some junto
  });

  // Arrastar para baixo fecha (puxador e cabeçalho).
  let startY = 0;
  let dy = 0;
  let dragging = false;
  sheet.addEventListener('pointerdown', (event) => {
    if (!(/** @type {HTMLElement} */ (event.target).closest('[data-grab]')) || /** @type {HTMLElement} */ (event.target).closest('button')) return;
    dragging = true;
    startY = event.clientY;
    dy = 0;
    sheet.classList.add('is-dragging');
    sheet.setPointerCapture(event.pointerId);
  });
  sheet.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    dy = Math.max(0, event.clientY - startY);
    sheet.style.setProperty('--drag', `${dy}px`);
  });
  const release = () => {
    if (!dragging) return;
    dragging = false;
    sheet.classList.remove('is-dragging');
    sheet.style.setProperty('--drag', '0px');
    if (dy > 90) close();
  };
  sheet.addEventListener('pointerup', release);
  sheet.addEventListener('pointercancel', release);

  document.body.append(sheet);
  sheet.showModal();
  body.scrollTop = 0;
}
