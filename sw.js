// Service worker do DUMTech Master. Faz uma coisa diferente conforme o endereço:
//
// 1) Na máquina (localhost / 127.0.0.1): desliga o worker de OUTRO projeto. No Live Server todos os
//    projetos dividem o mesmo endereço (http://127.0.0.1:5500), e um worker antigo registrado lá
//    (ex.: CMV Pro) seguia respondendo no lugar deste app — "abre outro sistema". O navegador busca
//    /sw.js a cada visita; ao receber este, ele assume, apaga os caches desse endereço, se desregistra
//    e recarrega a aba. Não apaga localStorage nem IndexedDB. O app não registra o worker na máquina.
//
// 2) No site publicado (https): deixa instalar como app no celular e no computador. Guarda as PEÇAS do app
//    (sw-cache.js: JS, CSS, fontes, ícones, por versão) para abrir sem esperar a rede; nunca guarda dados,
//    que moram no Supabase e precisam estar sempre ao vivo.
//    Sem internet, a abertura mostra offline.html em vez da página de erro do navegador.

const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);
const CACHE = 'dum-offline-v1';
const OFFLINE = new URL('offline.html', self.registration.scope).href;

// Peças do app guardadas no aparelho (sw-cache.js + a lista do deploy). O deploy troca 'dev' pela versão.
const DUM_BUILD = '5e2c3bc71005';
self.DUM_ROOT = new URL('./', self.location).href;
if (!LOCAL) {
  try {
    importScripts(`sw-manifest.js?v=${DUM_BUILD}`, `sw-cache.js?v=${DUM_BUILD}`);
  } catch {
    self.dumCache = null;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (!LOCAL) await (await caches.open(CACHE)).add(new Request(OFFLINE, { cache: 'reload' }));
      await self.dumCache?.install();
      // Versão nova espera a página pedir (num momento seguro); a primeira com peças guardadas entra já.
      if (LOCAL || !self.dumCache || (await self.dumCache.firstVersion())) await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => LOCAL || (key !== CACHE && !key.startsWith('dum-app-'))).map((key) => caches.delete(key)));
      await self.clients.claim();
      if (!LOCAL) return self.dumCache?.cleanup();
      await self.registration.unregister();
      const tabs = await self.clients.matchAll({ type: 'window' });
      await Promise.all(tabs.map((tab) => tab.navigate(tab.url).catch(() => null)));
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  if (LOCAL) return;
  const hit = self.dumCache?.match(event.request);
  if (hit) return event.respondWith(hit);
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()),
  );
});
