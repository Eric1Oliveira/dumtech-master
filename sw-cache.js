// Peças do app guardadas no aparelho, por versão (usado por sw.js e m/sw.js). Abrir o DUM e trocar de tela não
// esperam a rede: JS, CSS, fontes e ícones saem daqui. A lista vem de sw-manifest.js (gerada no deploy).
//
// Atualizar NUNCA atrapalha quem está usando: cada tela aberta fica "presa" à versão com que abriu (pins) e
// continua recebendo as peças dela até ser fechada ou recarregada; só telas abertas depois recebem a versão
// nova. Assim não existe troca no meio do uso nem mistura de peça velha com peça nova.
// Sem sw-manifest.js (no computador de desenvolvimento) não faz nada.

(() => {
  const manifest = self.DUM_MANIFEST;
  const root = self.DUM_ROOT;
  if (!manifest || !root) {
    self.dumCache = null;
    return;
  }
  const current = manifest.version;
  const CREATED = `${root}__dum_created`;
  const MANIFEST = `${root}__dum_manifest`;
  const PINS = `${self.registration?.scope ?? root}__dum_pins`; // cada worker (raiz e celular) tem os seus
  const cacheName = (v) => `dum-app-${v}`;
  const hex = (buf) => [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
  const CODE = /^(env\.js|src\/.+|assets\/.+)$/;

  // Versão de cada tela aberta -------------------------------------------------------------------------
  let pins = new Map();
  let pinsReady = null;
  const loadPins = () => (pinsReady ??= (async () => {
    const saved = await (await caches.open('dum-pins')).match(PINS);
    if (saved) pins = new Map(Object.entries(await saved.json()));
  })().catch(() => null));
  const savePins = async () => (await caches.open('dum-pins')).put(PINS, new Response(JSON.stringify(Object.fromEntries(pins))));

  const manifests = new Map([[current, manifest]]);
  const manifestOf = async (v) => {
    if (!manifests.has(v)) {
      const saved = await (await caches.open(cacheName(v))).match(MANIFEST);
      manifests.set(v, saved ? await saved.json() : null);
    }
    return manifests.get(v);
  };

  async function install() {
    const cache = await caches.open(cacheName(current));
    await cache.put(CREATED, new Response(String(Date.now())));
    await cache.put(MANIFEST, new Response(JSON.stringify(manifest)));
    const paths = Object.keys(manifest.files);
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const path = paths[next++];
        const key = `${root}${path}?v=${manifest.files[path]}`;
        if (await cache.match(key)) continue;
        const old = await caches.match(key); // mesma impressão numa versão anterior: não baixa de novo
        if (old) {
          await cache.put(key, old);
          continue;
        }
        try {
          const res = await fetch(`${root}${path}`, { cache: 'no-cache' });
          if (!res.ok) continue;
          if (hex(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer())) !== manifest.files[path]) continue;
          await cache.put(key, res);
        } catch {
          /* fica sem: esse arquivo vai à rede */
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
  }

  /** A versão anterior mais nova (a que as telas já abertas estavam usando). */
  async function previousVersion() {
    let best = null;
    for (const name of await caches.keys()) {
      if (!name.startsWith('dum-app-') || name === cacheName(current)) continue;
      const at = Number(await (await (await caches.open(name)).match(CREATED))?.text()) || 0;
      if (!best || at > best.at) best = { v: name.slice('dum-app-'.length), at };
    }
    return best?.v ?? null;
  }

  /** Ao assumir: as telas que já estavam abertas continuam na versão delas; telas fechadas são esquecidas. */
  async function activate() {
    await loadPins();
    const live = await self.clients.matchAll({ includeUncontrolled: true });
    const alive = new Set(live.map((c) => c.id));
    const previous = await previousVersion();
    for (const c of live) if (!pins.has(c.id) && previous) pins.set(c.id, previous);
    for (const id of [...pins.keys()]) if (!alive.has(id)) pins.delete(id);
    await savePins();
    // Versões que nenhuma tela usa mais saem (com 2 dias de folga para as telas do outro worker).
    const used = new Set([current, ...pins.values()]);
    for (const name of await caches.keys()) {
      if (!name.startsWith('dum-app-') || used.has(name.slice('dum-app-'.length))) continue;
      const at = Number(await (await (await caches.open(name)).match(CREATED))?.text()) || 0;
      if (Date.now() - at > 2 * 86_400_000) await caches.delete(name);
    }
  }

  /** A versão que esta tela usa. @param {string} clientId */
  const versionOf = async (clientId) => {
    await loadPins();
    return (clientId && pins.get(clientId)) || current;
  };

  /** @param {Request} request @param {string} clientId */
  function match(request, clientId) {
    if (request.method !== 'GET') return null;
    const url = new URL(request.url);
    if (url.search || !url.href.startsWith(root)) return null;
    const path = url.href.slice(root.length);
    if (!CODE.test(path)) return null;
    return (async () => {
      const m = await manifestOf(await versionOf(clientId));
      const hash = m?.files[path];
      return (hash && (await caches.match(`${root}${path}?v=${hash}`))) || fetch(request);
    })();
  }

  self.dumCache = { install, activate, match, versionOf, version: current };
})();
