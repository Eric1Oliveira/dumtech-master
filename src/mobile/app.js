// DUM Celular (m/): o DUM Master no bolso. Fluxo:
//   sem aparelho → "ainda não ligado"   ·   #/parear/<código> → nome + PIN + digital
//   aparelho sem sessão → bloqueio (digital ou PIN)   ·   sessão → telas (Hoje, No ar, Dinheiro, Projetos, Clientes, Hub)
//   As telas leem pelo retrato; editar usa o login da pessoa só desta aba (mesmas regras do site), e
//   #/completo/<tela do site> abre o sistema inteiro aqui dentro.
// Bloqueia sozinho depois de 5 min fora da tela. Atualiza a cada minuto com a tela aberta.

import './boot.js';
import { html, setHtml, $, $$ } from '../shared/utils/dom.js';
import { formatRelative } from '../shared/utils/format.js';
import { icon } from '../shared/components/icons.js';
import { api, isConfigured } from './api.js';
import {
  loadDevice, forgetDevice, getSession, pushSupported, pushIntent, setPushIntent,
  currentSubscription, subscribe, unsubscribe, subscriptionPayload,
} from './device.js';
import { buildModel, health, phoneRoute } from './model.js';
import { welcomeScreen, pairScreen, lockScreen } from './entry.js';
import { openCentral, barTabs } from './central.js';
import { keepUpdated, updateIfSafe } from '../shared/utils/sw-update.js';
import { end, rememberOrg, ensureEdit, warmEdit, renewEdit } from './session.js';
import today from './views/today.js';
import live from './views/live.js';
import money from './views/money.js';
import projects, { proposals } from './views/projects.js';
import customers from './views/customers.js';
import inbox from './views/inbox.js';
import settings, { ready } from './views/settings.js';
import hub from './views/hub.js';
import full, { siteRoute } from './views/full.js';

const LOCK_AFTER = 5 * 60e3;
const REFRESH_EVERY = 60e3;

/** @type {Record<string, any>} */
const VIEWS = { hoje: today, 'no-ar': live, dinheiro: money, projetos: projects, propostas: proposals, clientes: customers, produtos: hub, avisos: inbox, ajustes: settings, pronto: ready, completo: full };

const TAB_OF = /** @type {Record<string, string>} */ ({ propostas: 'projetos' });

const root = /** @type {HTMLElement} */ (document.getElementById('app'));
/** @type {import('./model.js').Model | null} */
let model = null;
let loadedAt = 0;
let hiddenAt = 0;
let timer = 0;
let lastHash = '';
/** @type {any} */
let installPrompt = null;
/** O botão Atualizar busca o Hub de novo (a tela Hub usa o retrato dela por 1 minuto). */
let forceHub = false;
/** Bloqueio por tempo fora: a tela fica por baixo, intacta, até desbloquear. */
let covered = /** @type {HTMLDialogElement | null} */ (null);
let coveredAt = 0;

/**
 * Tem trabalho na tela? Digitando, com janela aberta, a Central aberta ou dentro do sistema completo.
 * Nesses casos nada redesenha a tela sozinho: os dados novos esperam a próxima troca de tela.
 */
function busy() {
  if (covered) return true;
  if (VIEWS[parse().path]?.full) return true;
  if (document.querySelector('dialog[open]')) return true;
  const a = document.activeElement;
  return Boolean(a && root.contains(a) && (a.matches('input, textarea, select') || /** @type {HTMLElement} */ (a).isContentEditable));
}

const parse = () => {
  const [path, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { path: path || 'hoje', id: rest.length ? decodeURIComponent(rest.join('/')) : null };
};

// Recados rápidos ---------------------------------------------------------------------------------
/** @param {string} text @param {'ok' | 'error'} [kind] */
function toast(text, kind = 'ok') {
  document.querySelector('.m-toast')?.remove();
  const el = document.createElement('div');
  el.className = `m-toast m-toast--${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 3600);
}

/** Confirmação no padrão do sistema (dialog nativo, sem biblioteca). @param {string} title @param {string} text */
function confirmBox(title, text, ok = 'Desligar', danger = true) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'm-dialog';
    setHtml(d, html`<form method="dialog"><h2>${title}</h2><p>${text}</p>
      <div class="m-dialog__actions"><button class="m-btn" value="no">Cancelar</button><button class="m-btn ${danger ? 'm-btn--danger' : 'm-btn--primary'}" value="yes">${ok}</button></div></form>`);
    d.addEventListener('close', () => {
      resolve(d.returnValue === 'yes');
      d.remove();
    });
    document.body.append(d);
    d.showModal();
  });
}

// Avisos (push) -----------------------------------------------------------------------------------
const pushCtx = {
  async enablePush() {
    if (!model?.vapid) throw new Error('O servidor ainda não tem as chaves dos avisos. Tente de novo em instantes.');
    const sub = await subscribe(model.vapid);
    const r = await api('push-set', { session: getSession(), push: subscriptionPayload(sub), prefs: model.device?.prefs ?? {} });
    setPushIntent('on');
    model.device = { ...model.device, push: true, endpoint: sub.endpoint, prefs: r.prefs };
  },
  async disablePush() {
    await unsubscribe().catch(() => null);
    const r = await api('push-set', { session: getSession(), push: null, prefs: model?.device?.prefs ?? {} });
    setPushIntent('off');
    if (model) model.device = { ...model.device, push: false, endpoint: null, prefs: r.prefs };
  },
  /** @param {Record<string, unknown>} prefs */
  async savePrefs(prefs) {
    const sub = model?.device?.push ? await currentSubscription() : null;
    const r = await api('push-set', { session: getSession(), push: sub ? subscriptionPayload(sub) : null, prefs });
    if (model) model.device = { ...model.device, prefs: r.prefs, push: Boolean(sub) };
  },
  async testPush() {
    const sub = await currentSubscription();
    if (!sub) throw new Error('Ligue os avisos antes de testar.');
    await api('push-test', { session: getSession(), push: subscriptionPayload(sub) });
  },
};

/** Quem escolheu receber avisos continua recebendo, mesmo se o Chrome trocou a inscrição. */
async function syncPush() {
  if (!model?.vapid || !pushSupported() || pushIntent() !== 'on' || Notification.permission !== 'granted') return;
  try {
    const sub = await currentSubscription();
    if (sub && model.device?.endpoint === sub.endpoint) return;
    await pushCtx.enablePush();
  } catch {
    /* tenta de novo na próxima atualização */
  }
}

// Ciclo de vida -----------------------------------------------------------------------------------
const ctx = {
  ...pushCtx,
  toast,
  /** @param {string} title @param {string} text @param {string} [ok] */
  confirm: (title, text, ok) => confirmBox(title, text, ok ?? 'Desligar', !ok),
  route: () => parse(),
  forceHub: () => {
    const f = forceHub;
    forceHub = false;
    return f;
  },
  /** Edição pelo celular: login da pessoa, faz, avisa e atualiza. @param {() => Promise<unknown>} work @param {string} done */
  async edit(work, done) {
    try {
      await ensureEdit();
      await work();
      toast(done);
      await refresh(true);
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Não deu certo.', 'error');
      return false;
    }
  },
  rerender: () => drawApp(true),
  lock: () => lockNow(),
  async forget() {
    await api('forget', { session: getSession() }).catch(() => null);
    await unsubscribe().catch(() => null);
    await end();
    forgetDevice();
    model = null;
    welcomeScreen(root, 'forgot');
  },
  canInstall: () => Boolean(installPrompt),
  standalone: () => matchMedia('(display-mode: standalone)').matches,
  async install() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
  },
};

/** Bloquear agora (botão): encerra a sessão e o login de edição; a tela some. */
async function lockNow() {
  uncover();
  const s = getSession();
  if (s) api('lock', { session: s }).catch(() => null);
  await end();
  model = null;
  start();
}

/** O retrato vira as telas (vem do desbloqueio ou da atualização). @param {any} raw */
function adopt(raw) {
  model = buildModel(raw);
  rememberOrg(model.org.id);
  loadedAt = Date.now();
  syncPush();
}

async function load() {
  try {
    adopt(await api('snapshot', { session: getSession() }));
    return true;
  } catch (e) {
    const code = /** @type {any} */ (e).code;
    if (code === 'locked') {
      await end();
      model = null;
      start();
      return false;
    }
    if (code === 'revoked') {
      await end();
      forgetDevice();
      model = null;
      welcomeScreen(root, 'revoked');
      return false;
    }
    if (!model) {
      setHtml(root, html`<main class="m-entry"><h1 class="m-entry__title">Não abriu agora</h1>
        <p class="m-entry__text">${e instanceof Error ? e.message : 'O servidor não respondeu.'}</p>
        <button type="button" class="m-btn m-btn--primary m-btn--block" data-retry>Tentar de novo</button></main>`);
      $('[data-retry]', root)?.addEventListener('click', () => start());
    } else {
      toast(e instanceof Error ? e.message : 'Não atualizou.', 'error');
    }
    return false;
  }
}

/** @param {boolean} [manual] tocou em Atualizar ou acabou de editar */
async function refresh(manual = false) {
  if (!model || !getSession() || covered) return;
  forceHub = true;
  if (!(await load())) return;
  // Sistema completo: nunca redesenha (o trabalho está lá dentro). Com trabalho na tela, espera a próxima troca.
  if (VIEWS[parse().path]?.full || (!manual && busy())) return;
  drawApp(true);
}

/** Depois de 5 min fora: cobre a tela com o bloqueio. Nada por baixo é apagado nem recarregado. */
function cover() {
  const device = loadDevice();
  if (!device || !model || covered) return lockNow();
  clearInterval(timer);
  coveredAt = Date.now();
  const sheet = /** @type {HTMLDialogElement} */ (document.createElement('dialog'));
  sheet.className = 'm-cover';
  sheet.addEventListener('cancel', (event) => event.preventDefault()); // o voltar não fecha o bloqueio
  document.body.append(sheet);
  sheet.showModal(); // acima de tudo, inclusive de uma janela que estava aberta
  covered = sheet;
  root.inert = true;
  lockScreen(/** @type {any} */ (sheet), device, {
    unlocked: (snapshot) => {
      const away = Date.now() - coveredAt;
      uncover();
      if (snapshot) adopt(snapshot);
      schedule();
      // Muito tempo fora: a sessão de edição pode ter vencido; abre outra sem mexer na tela.
      if (away > 25 * 60e3) renewEdit();
      if (!busy()) drawApp(true);
    },
    revoked: () => {
      uncover();
      end();
      forgetDevice();
      model = null;
      welcomeScreen(root, 'revoked');
    },
  }, { resume: getSession() });
}

function uncover() {
  covered?.close();
  covered?.remove();
  covered = null;
  root.inert = false;
}

function schedule() {
  clearInterval(timer);
  timer = window.setInterval(() => {
    if (!document.hidden) refresh();
  }, REFRESH_EVERY);
}

/** A barra do status do Android acompanha o fundo do app (claro ou escuro). */
function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  for (const meta of $$('meta[name="theme-color"]')) meta.setAttribute('content', bg || '#0a1014');
}

/** @param {boolean} [keepScroll] */
function drawApp(keepScroll = false) {
  if (!model) return;
  const m = model;
  const route = parse();
  const view = VIEWS[route.path] ?? VIEWS.hoje;
  const back = view.back?.(m, route) ?? null;
  const unread = m.notifications.filter((n) => !n.readAt).length;
  const tab = TAB_OF[route.path] ?? route.path;
  const tabs = barTabs(m);
  const tabLink = (/** @type {any} */ t) => html`<a class="m-tab ${t.id === tab ? 'is-active' : ''}" href="#/${t.id}" ${t.id === tab ? html`aria-current="page"` : ''}>${icon(t.icon)}<span>${t.short ?? t.label}</span></a>`;
  const y = window.scrollY;
  setHtml(root, html`<div class="m-app ${view.full ? 'is-full' : ''}" data-health="${health(m)}">
    <header class="m-bar">
      ${back ? html`<a class="m-bar__btn m-bar__back" href="${back}" aria-label="Voltar">${icon('arrowLeft')}</a>` : ''}
      <div class="m-bar__titles"><span class="m-bar__org">${m.org.name}</span><h1 class="m-bar__title">${view.title(m, route)}</h1></div>
      <button type="button" class="m-bar__btn" data-refresh aria-label="Atualizar">${icon('refresh')}</button>
      <a class="m-bar__btn" href="#/avisos" aria-label="Avisos${unread ? `: ${unread} não lidos` : ''}">${icon('bell')}${unread ? html`<span class="m-bar__badge">${unread > 9 ? '9+' : unread}</span>` : ''}</a>
      <a class="m-bar__btn" href="#/ajustes" aria-label="Ajustes deste celular">${icon('settings')}</a>
    </header>
    <main class="m-main">${view.render(m, route, ctx)}
      ${view.full ? '' : html`<a class="m-fullink" href="#/completo/${siteRoute(route.path, route.id)}">${icon('panel')}<span>Fazer mais no sistema completo</span></a>
      <p class="m-updated">Atualizado ${formatRelative(m.generatedAt)}</p>`}</main>
    <nav class="m-tabs" aria-label="Telas">${tabs.slice(0, 2).map(tabLink)}
      <button type="button" class="m-tabs__central ${tabs.some((t) => t.id === tab) ? '' : 'is-active'}" data-central aria-haspopup="dialog" aria-label="Abrir a central: tudo do DUM">
        <span class="m-tabs__orb" aria-hidden="true">${icon('grid')}</span><span>Central</span></button>
      ${tabs.slice(2).map(tabLink)}</nav>
  </div>`);
  for (const el of $$('[data-w]', root)) el.style.setProperty('--w', `${Math.max(0, Math.min(100, Number(el.dataset.w) || 0))}%`);
  const main = /** @type {HTMLElement} */ ($('.m-main', root));
  view.mount?.(main, m, ctx);
  $('[data-central]', root)?.addEventListener('click', () => openCentral(m, ctx));
  $('[data-refresh]', root)?.addEventListener('click', async (event) => {
    const button = /** @type {HTMLButtonElement} */ (event.currentTarget);
    button.classList.add('is-spinning');
    await refresh(true);
    button.classList.remove('is-spinning');
  });
  window.scrollTo(0, keepScroll && lastHash === location.hash ? y : 0);
  lastHash = location.hash;
  syncThemeColor();
}

async function start() {
  if (!isConfigured()) return welcomeScreen(root, 'config');
  const route = parse();
  if (route.path === 'ir') {
    location.replace(phoneRoute(route.id));
    return;
  }
  if (route.path === 'parear' && route.id) {
    return pairScreen(root, route.id, () => {
      history.replaceState(null, '', '#/pronto');
      start();
    });
  }
  const device = loadDevice();
  if (!device) return welcomeScreen(root, 'new');
  if (!getSession()) {
    model = null;
    // Tela de bloqueio sem nada por baixo: momento seguro para passar para a versão nova, se já baixou.
    if (await updateIfSafe()) return;
    return lockScreen(root, device, {
      unlocked: (snapshot) => {
        if (snapshot) adopt(snapshot);
        start();
      },
      revoked: () => (forgetDevice(), welcomeScreen(root, 'revoked')) });
  }
  if (!model && !(await load())) return;
  drawApp();
  schedule();
  warmEdit(); // a edição fica pronta em segundo plano
}

// Liga tudo ---------------------------------------------------------------------------------------
window.addEventListener('hashchange', () => {
  if (covered) return; // bloqueado: a tela de baixo só muda depois de desbloquear
  if (model && getSession() && parse().path !== 'parear' && parse().path !== 'ir') drawApp();
  else start();
});
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  if (getSession() && model && !covered && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER) return cover();
  if (model && !covered && Date.now() - loadedAt > 30e3) refresh();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (!localStorage.getItem('dum.theme')) document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  syncThemeColor();
});

if ('serviceWorker' in navigator) {
  keepUpdated('./sw.js', { scope: './' });
  // Toque num aviso com o app aberto: o sw.js manda a tela certa.
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'open') location.hash = phoneRoute(event.data.link);
  });
}

start();
