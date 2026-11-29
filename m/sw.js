// Service worker do DUM Celular (escopo m/). Guarda as peças do app (nunca dados da empresa): abrir não espera
// a rede. Sem internet, mostra o offline.html. Recebe os avisos (Web Push) e, no toque, abre a tela certa.

const CACHE = 'dum-offline-v1';
const OFFLINE = new URL('../offline.html', self.registration.scope).href;
const ICON = new URL('../assets/images/icon-192.png', self.registration.scope).href;
const BADGE = new URL('../assets/images/badge-96.png', self.registration.scope).href;

// Peças do app guardadas no aparelho (sw-cache.js + a lista do deploy). O deploy troca 'dev' pela versão.
const DUM_BUILD = '2b87f31705ad';
self.DUM_ROOT = new URL('../', self.location).href;
try {
  importScripts(`../sw-manifest.js?v=${DUM_BUILD}`, `../sw-cache.js?v=${DUM_BUILD}`);
} catch {
  self.dumCache = null; // desenvolvimento: sem lista, tudo vem da rede
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        await (await caches.open(CACHE)).add(new Request(OFFLINE, { cache: 'reload' }));
      } catch {
        /* sem a página de offline: segue sem ela */
      }
      await self.dumCache?.install();
      // Assume já: as telas abertas continuam na versão delas (sw-cache.js), então ninguém é interrompido.
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  await self.dumCache?.activate();
  await self.clients.claim();
})()));

// A tela pergunta a versão dela (para saber se há versão nova esperando um momento seguro).
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'version' || !event.ports[0]) return;
  const port = event.ports[0];
  const current = self.dumCache?.version ?? null;
  (self.dumCache ? self.dumCache.versionOf(event.source?.id ?? '') : Promise.resolve(null))
    .then((mine) => port.postMessage({ mine, current }))
    .catch(() => port.postMessage({ mine: null, current }));
});

self.addEventListener('fetch', (event) => {
  const hit = self.dumCache?.match(event.request, event.clientId);
  if (hit) return event.respondWith(hit);
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'DUM', body: event.data?.text() ?? '' };
  }
  const title = data.title || 'DUM';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      icon: ICON,
      badge: BADGE,
      lang: 'pt-BR',
      timestamp: Date.now(),
      requireInteraction: data.kind === 'danger',
      data: { link: data.link || '' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data?.link || '';
  const target = new URL(`./#/ir/${encodeURIComponent(link)}`, self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      if (open) {
        open.postMessage({ type: 'open', link });
        return open.focus();
      }
      return self.clients.openWindow(target);
    })(),
  );
});
