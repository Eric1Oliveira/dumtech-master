// Produtos DumTech (#/apps): a lista dos produtos da DumTech (src/apps/catalog.js); cada um abre o detalhe.
// O DumTech Hub (#/apps/hub):
//   #/apps/hub                 visão geral (online agora, precisa de você, uso, acontecimentos)
//   #/apps/hub/clientes[/id]   clientes e a ficha
//   #/apps/hub/vendas          vendas e pedidos da loja
//   #/apps/hub/precos          preço vitalício, mensalidade e planos
//   #/apps/hub/conexao         a conta conectada
// O Mercado Livre (#/apps/mercadolivre), só consulta, mora em mercadolivre.js.
// Ver: apps.view. Mexer e conectar: apps.manage (só o proprietário). Quem confere de verdade é o Hub (2 fatores)
// e a função `apps`. Dinheiro do Hub fica só aqui: nunca entra no Dinheiro nem no FinanceSolux.

import { html, setHtml, $, bindActions } from '../../shared/utils/dom.js';
import { formatRelative, formatDateTime } from '../../shared/utils/format.js';
import { getState } from '../../core/state.js';
import { navigate } from '../../core/router.js';
import { data } from '../../services/data.js';
import { canDo } from '../../services/auth.js';
import { confirmDialog } from '../../shared/components/dialog.js';
import { emptyState, loadError, toast, toastError, errorMessage } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { HUB_API } from '../../apps/hub/config.js';
import { hubModel, dinheiro } from '../../apps/hub/model.js';
import { PRODUCTS } from '../../apps/catalog.js';
import { applySizes } from './ui.js';
import { drawOverview } from './overview.js';
import { drawClients, drawClient } from './clients.js';
import { drawSales } from './sales.js';
import { drawPrices } from './prices.js';
import { renderMercadoLivre } from './mercadolivre.js';

const TABS = [
  { id: '', label: 'Visão geral' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'vendas', label: 'Vendas' },
  { id: 'precos', label: 'Preços' },
  { id: 'conexao', label: 'Conexão' },
];
const REFRESH_MS = 60_000;

/** O último retrato do Hub (trocar de aba ou voltar da lista não espera a rede). */
let cache = /** @type {{ org: string, snap: any, model: any, at: number } | null} */ (null);

/** O retrato do Hub (o da memória, se tem menos de 1 minuto). @param {string} orgId */
async function hubData(orgId, force = false) {
  if (!force && cache?.org === orgId && Date.now() - cache.at < REFRESH_MS) return cache;
  const snap = await data.apps.snapshot(orgId, 'hub');
  cache = { org: orgId, snap, model: hubModel(snap), at: Date.now() };
  return cache;
}

/**
 * @typedef {Object} HubView
 * @property {HTMLElement} root
 * @property {any} snap
 * @property {any} model
 * @property {boolean} manage
 * @property {string} org
 * @property {AbortSignal} signal
 * @property {(op: string, args: Record<string, unknown>, done: string, confirm?: string) => Promise<any>} act
 * @property {() => Promise<void>} reload
 */

/** @param {import('../index.js').ModuleContext} ctx */
export async function render({ root, route, signal }) {
  const { org } = getState();
  const parts = route.path.split('/').filter(Boolean);
  if (!parts[1]) return renderList({ root, signal });
  if (parts[1] === 'mercadolivre') return renderMercadoLivre({ root, route, signal });
  if (parts[1] !== 'hub') {
    setHtml(root, emptyState({ title: 'Produto não encontrado', text: 'Ele não está na lista de produtos da DumTech.', action: { label: 'Ver os produtos', href: '#/apps' } }));
    return;
  }
  const tab = TABS.some((t) => t.id === parts[2]) ? parts[2] : '';
  const clientId = tab === 'clientes' ? parts[3] ?? null : null;
  const manage = canDo('apps.manage');
  document.title = 'DumTech Hub · Produtos — DUMTech Master';

  setHtml(
    root,
    html`<header class="page-head">
        <div>
          <p class="eyebrow">${clientId ? html`<a class="back-link" href="#/apps/hub/clientes">${icon('arrowLeft')}Clientes do Hub</a>` : html`<a class="back-link" href="#/apps">${icon('arrowLeft')}Produtos</a>`}</p>
          <h1 class="page-title hub-title"><span class="hub-mark" aria-hidden="true">H</span>DumTech Hub</h1>
          <p class="page-sub page-sub--row" data-sub><span class="muted">Carregando…</span></p>
        </div>
        <div class="page-actions" data-head></div>
      </header>
      <nav class="tabs" aria-label="DumTech Hub">${TABS.map(
        (t) => html`<a class="tabs__item" href="#/apps/hub${t.id ? `/${t.id}` : ''}" ${t.id === tab ? html`aria-current="page"` : ''}>${t.label}</a>`,
      )}</nav>
      <div class="hub-view" data-view><div class="skeleton"></div></div>`,
  );
  const sub = /** @type {HTMLElement} */ ($('[data-sub]', root));
  const head = /** @type {HTMLElement} */ ($('[data-head]', root));
  const slot = /** @type {HTMLElement} */ ($('[data-view]', root));

  /** @type {import('../../services/data.js').AppLinks} */
  let links;
  try {
    links = await data.apps.list(org.id);
  } catch (error) {
    if (!signal.aborted) setHtml(slot, loadError(error));
    return;
  }
  if (signal.aborted) return;
  const link = links.links.find((l) => l.kind === 'hub') ?? null;

  const drawSub = () => {
    if (!link) return setHtml(sub, html`<span class="muted">Ainda não conectado</span>`);
    const when = cache?.org === org.id ? formatRelative(new Date(cache.at).toISOString()) : null;
    setHtml(sub, link.status === 'expired'
      ? html`<span class="status-pill status-pill--danger">Desconectado</span> <span class="muted">O Hub recusou a sessão. Conecte de novo.</span>`
      : html`<span class="status-pill status-pill--ok">Conectado</span> <span class="muted">${link.accountEmail}${when ? ` · atualizado ${when}` : ''}</span>`);
  };
  drawSub();

  if (!link || link.status === 'expired' || tab === 'conexao') {
    head.replaceChildren();
    return drawConnection(slot, { link, manage, org: org.id, signal });
  }

  setHtml(head, html`${manage ? html`<a class="btn btn--primary" href="#/apps/hub/vendas?nova=1">${icon('plus')}<span>Registrar venda</span></a>` : ''}
    <button type="button" class="btn btn--secondary" data-action="refresh">${icon('refresh')}<span>Atualizar</span></button>`);

  const load = (force = false) => hubData(org.id, force);

  // Cada desenho tem o próprio sinal: redesenhar solta os ouvintes do desenho anterior.
  let drawCtl = new AbortController();
  signal.addEventListener('abort', () => drawCtl.abort());
  let openSale = route.params.get('nova') === '1';
  const saleFor = route.params.get('cliente');

  /** @type {HubView} */
  const view = {
    root: slot,
    get snap() { return cache?.snap; },
    get model() { return cache?.model; },
    manage,
    org: org.id,
    get signal() { return drawCtl.signal; },
    reload: async () => {
      await load(true);
      if (!signal.aborted) draw();
    },
    act: async (op, args, done, confirm) => {
      if (confirm && !(await confirmDialog({ title: 'Confirmar', message: confirm, confirmLabel: 'Confirmar' }))) return null;
      const result = await data.apps.act(org.id, 'hub', op, args);
      if (done) toast(done, 'success');
      await view.reload().catch(toastError);
      return result;
    },
  };

  const draw = async () => {
    drawCtl.abort();
    drawCtl = new AbortController();
    drawSub();
    if (clientId) await drawClient(view, clientId);
    else if (tab === 'clientes') drawClients(view);
    else if (tab === 'vendas') drawSales(view, { openSale, saleFor });
    else if (tab === 'precos') drawPrices(view);
    else drawOverview(view);
    openSale = false;
    applySizes(slot);
  };

  const fail = (/** @type {any} */ error) => {
    if (signal.aborted) return;
    if (error?.code === 'expired' || error?.code === 'not_connected') {
      cache = null;
      return drawConnection(slot, { link: { ...link, status: 'expired' }, manage, org: org.id, signal });
    }
    setHtml(slot, loadError(error));
  };

  bindActions(root, {
    refresh: async (el) => {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      try {
        await view.reload();
      } catch (error) {
        fail(error);
      } finally {
        /** @type {HTMLButtonElement} */ (el).disabled = false;
      }
    },
    'hub-act': async (el) => {
      const button = /** @type {HTMLButtonElement} */ (el);
      button.disabled = true;
      try {
        await view.act(String(el.dataset.op), JSON.parse(el.dataset.args || '{}'), el.dataset.done ?? '', el.dataset.confirm);
      } catch (error) {
        toastError(error);
      } finally {
        if (button.isConnected) button.disabled = false;
      }
    },
  }, signal);

  try {
    await load();
    if (!signal.aborted) await draw();
  } catch (error) {
    fail(error);
    return;
  }

  // "Online agora" muda sozinho: atualiza a Visão geral enquanto está visível — nunca no meio de um trabalho
  // (digitando ou com janela aberta) e nunca nas outras abas, que têm formulário.
  const working = () => {
    const a = document.activeElement;
    return Boolean(document.querySelector('dialog[open]') || (a && root.contains(a) && a.matches('input, textarea, select')));
  };
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible' || clientId || tab !== '' || working()) return;
    view.reload().catch(() => {});
  }, REFRESH_MS);
  signal.addEventListener('abort', () => clearInterval(timer));
}

/**
 * A lista dos produtos da DumTech: cada um com a situação da conexão e os números do dia; tocar abre o detalhe.
 * @param {{ root: HTMLElement, signal: AbortSignal }} o
 */
async function renderList({ root, signal }) {
  const { org } = getState();
  document.title = 'Produtos — DUMTech Master';
  setHtml(root, html`<header class="page-head"><div>
      <h1 class="page-title">Produtos</h1>
      <p class="page-sub">Os produtos da DumTech: quem usa, quanto entra e o que precisa de você em cada um</p>
    </div></header>
    <div class="product-list" data-list><div class="skeleton"></div></div>
    <h2 class="panel__title product-channels">Canais de venda</h2>
    <div class="product-list"><a class="product-card" href="#/apps/mercadolivre">
      <span class="product-card__mark" aria-hidden="true">ML</span>
      <span class="product-card__body">
        <span class="product-card__head"><span class="product-card__name">Mercado Livre</span><span data-ml-state></span></span>
        <span class="product-card__tagline">Vendas, valores a receber, anúncios e perguntas pendentes.</span>
      </span>
      <span class="product-card__go" aria-hidden="true">${icon('chevronRight')}</span>
    </a></div>`);
  data.ml.status(org.id).then((l) => {
    if (signal.aborted) return;
    const [tone, text] = !l ? ['muted', 'Não conectado'] : l.status === 'expired' ? ['danger', 'Desconectado'] : ['ok', 'Conectado'];
    setHtml(/** @type {HTMLElement} */ ($('[data-ml-state]', root)), html`<span class="status-pill status-pill--${tone}">${text}</span>`);
  }).catch(() => {}); // sem a situação, o cartão continua abrindo a tela, que mostra o erro
  const list = /** @type {HTMLElement} */ ($('[data-list]', root));
  let links;
  try {
    links = await data.apps.list(org.id);
  } catch (error) {
    if (!signal.aborted) setHtml(list, loadError(error));
    return;
  }
  if (signal.aborted) return;
  const linkOf = (/** @type {string} */ kind) => links.links.find((l) => l.kind === kind) ?? null;
  setHtml(list, html`${PRODUCTS.map((p) => {
    const l = linkOf(p.kind);
    const state = !l ? html`<span class="status-pill status-pill--muted">Não conectado</span>`
      : l.status === 'expired' ? html`<span class="status-pill status-pill--danger">Desconectado</span>`
      : html`<span class="status-pill status-pill--ok">Conectado</span>`;
    return html`<a class="product-card" href="#/apps/${p.kind}">
      <span class="product-card__mark" aria-hidden="true">${p.mark}</span>
      <span class="product-card__body">
        <span class="product-card__head"><span class="product-card__name">${p.name}</span>${state}</span>
        <span class="product-card__tagline">${p.tagline}</span>
        <span class="product-card__nums" data-nums="${p.kind}">${l?.status === 'connected'
          ? html`<span class="product-card__wait">Buscando os números…</span>`
          : html`<span class="product-card__wait">${l ? 'O produto recusou a sessão: conecte de novo.' : 'Conecte com a conta de administrador para ver clientes, uso e vendas.'}</span>`}</span>
      </span>
      <span class="product-card__go" aria-hidden="true">${icon('chevronRight')}</span>
    </a>`;
  })}`);
  // Números de cada produto conectado (o do Hub fica guardado: abrir o detalhe em seguida é instantâneo).
  if (linkOf('hub')?.status === 'connected') {
    const slot = /** @type {HTMLElement} */ ($('[data-nums="hub"]', list));
    hubData(org.id).then(({ model: m }) => {
      if (signal.aborted) return;
      const num = (/** @type {string} */ label, /** @type {unknown} */ value, warn = false) =>
        html`<span class="product-card__num ${warn ? 'is-warn' : ''}"><strong class="mono">${value}</strong><small>${label}</small></span>`;
      setHtml(slot, html`${num('online agora', m.online.length)}${num('usando o Hub', `${m.usando} de ${m.ativos}`)}${num('assinaturas por mês', dinheiro(m.mes.receita))}${num('precisa de você', m.fila.length, m.urgentes > 0)}`);
    }).catch((error) => {
      if (!signal.aborted) setHtml(slot, html`<span class="product-card__wait">${errorMessage(error)}</span>`);
    });
  }
}

/**
 * Conectar (ou ver a conexão). O Master entra no Hub como o Painel DumTech entra: e-mail, senha e o código
 * do autenticador. Guarda só a sessão renovável, nunca a senha.
 * @param {HTMLElement} slot
 * @param {{ link: any, manage: boolean, org: string, signal: AbortSignal }} o
 */
function drawConnection(slot, { link, manage, org, signal }) {
  const connected = link?.status === 'connected';
  setHtml(
    slot,
    html`<div class="hub-connect">
      <section class="panel">
        <header class="panel__head"><div>
          <h2 class="panel__title">${connected ? 'Conexão com o DumTech Hub' : link ? 'Conectar de novo' : 'Conectar o DumTech Hub'}</h2>
          <p class="panel__hint">${connected
            ? 'O Master usa esta conta de administrador do Hub para ler e fazer o que o Painel DumTech faz.'
            : 'Use a mesma conta de administrador do Painel DumTech: e-mail, senha e o código do autenticador.'}</p>
        </div></header>
        ${link
          ? html`<dl class="facts facts--stack">
              <div><dt>Conta</dt><dd>${link.accountEmail || '—'}</dd></div>
              <div><dt>Conectado por</dt><dd>${link.connectedBy ?? '—'} · ${formatDateTime(link.connectedAt)}</dd></div>
              <div><dt>Última rotina de avisos</dt><dd>${link.syncedAt ? formatRelative(link.syncedAt) : 'ainda não rodou'}${link.syncError ? html` · <span class="is-overdue">${link.syncError}</span>` : ''}</dd></div>
            </dl>`
          : ''}
        ${manage && !connected
          ? html`<form class="hub-connect__form" data-connect novalidate>
              <label class="field"><span class="field__label">E-mail do administrador</span><input class="input" type="email" name="email" autocomplete="username" required value="${link?.accountEmail ?? ''}"></label>
              <label class="field"><span class="field__label">Senha</span><input class="input" type="password" name="password" autocomplete="current-password" required></label>
              <label class="field"><span class="field__label">Código do autenticador</span><input class="input mono hub-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" required></label>
              <p class="form-error" role="alert" hidden></p>
              <button type="submit" class="btn btn--primary">${icon('lock')}<span>Conectar</span></button>
            </form>`
          : ''}
        ${!manage && !connected ? html`<p class="muted">Só o proprietário conecta o Hub.</p>` : ''}
        ${manage && connected
          ? html`<div class="hub-connect__actions"><button type="button" class="btn btn--ghost" data-action="disconnect">${icon('logout')}<span>Desconectar</span></button></div>`
          : ''}
      </section>
      <aside class="panel hub-connect__why">
        <h2 class="panel__title">O que fica guardado</h2>
        <ul class="hub-points">
          <li>${icon('lock')}<span><strong>Nunca a senha.</strong> Só a sessão que o Hub entrega depois do código, guardada no servidor do Master, longe do navegador.</span></li>
          <li>${icon('shield')}<span><strong>As regras do Hub valem.</strong> Tudo passa pelas mesmas portas do Painel DumTech, e a auditoria do Hub registra o seu nome.</span></li>
          <li>${icon('wallet')}<span><strong>Dinheiro não duplica.</strong> Vendas e mensalidades do Hub ficam só em Produtos: nada entra no Dinheiro nem no FinanceSolux.</span></li>
          <li>${icon('bell')}<span><strong>Avisos de tudo.</strong> A cada 5 minutos o Master confere o Hub: cliente novo, venda, assinatura, quem parou de usar.</span></li>
        </ul>
      </aside>
    </div>`,
  );
  const form = /** @type {HTMLFormElement | null} */ ($('[data-connect]', slot));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const box = /** @type {HTMLElement} */ ($('.form-error', form));
    const button = /** @type {HTMLButtonElement} */ ($('[type=submit]', form));
    const f = new FormData(form);
    button.disabled = true;
    box.hidden = true;
    try {
      const r = await data.apps.connect(org, 'hub', {
        url: HUB_API.url, anon: HUB_API.anonKey, email: String(f.get('email') ?? ''), password: String(f.get('password') ?? ''), code: String(f.get('code') ?? ''),
      });
      cache = null;
      const n = r.first?.customers ? r.first.customers.created + r.first.customers.linked : 0;
      toast(`DumTech Hub conectado${n ? ` · ${n} cliente${n === 1 ? '' : 's'} em Clientes` : ''}.`, 'success');
      navigate('/apps/hub');
    } catch (error) {
      box.textContent = errorMessage(error);
      box.hidden = false;
      button.disabled = false;
    }
  }, { signal });
  bindActions(slot, {
    disconnect: async () => {
      if (!(await confirmDialog({ title: 'Desconectar o DumTech Hub?', message: 'O Master apaga a sessão guardada e para de ler o Hub e de mandar avisos. Os clientes que já vieram continuam em Clientes. Nada muda no Hub.', confirmLabel: 'Desconectar', danger: true }))) return;
      try {
        await data.apps.disconnect(org, 'hub');
        cache = null;
        toast('DumTech Hub desconectado.', 'success');
        navigate('/apps/hub/conexao');
      } catch (error) {
        toastError(error);
      }
    },
  }, signal);
  if (!link && !manage) setHtml(slot, emptyState({ title: 'O DumTech Hub ainda não está conectado', text: 'O proprietário conecta em Produtos.' }));
}
