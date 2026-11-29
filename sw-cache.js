// Peças do app guardadas no aparelho, por versão (usado por sw.js e m/sw.js). Abrir o DUM e trocar de tela não
// esperam a rede: JS, CSS, fontes e ícones saem daqui. A lista vem de sw-manifest.js (gerada no deploy):
// - instalar: baixa só o que mudou (o resto copia da versão anterior) e confere a impressão de cada arquivo;
// - servir: arquivo da lista sai da memória; o que não está nela vai à rede como sempre;
// - versão nova só entra quando a página pede (SKIP_WAITING), num momento seguro: nunca mistura versões.
// Sem sw-manifest.js (no computador de desenvolvimento) não faz nada.

(() => {
  const manifest = self.DUM_MANIFEST;
  const root = self.DUM_ROOT;
  if (!manifest || !root) {
    self.dumCache = null;
    return;
  }
  const name = `dum-app-${manifest.version}`;
  const created = `${root}__dum_created`;
  const keyOf = (path) => `${root}${path}?v=${manifest.files[path]}`;
  const hex = (buf) => [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');

  async function install() {
    const cache = await caches.open(name);
    await cache.put(created, new Response(String(Date.now())));
    const paths = Object.keys(manifest.files);
    let next = 0;
    const worker = async () => {
      while (next < paths.length) {
        const path = paths[next++];
        const key = keyOf(path);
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

  /** Versões antigas saem depois de 2 dias (uma aba velha aberta ainda acha as peças dela). */
  async function cleanup() {
    for (const other of await caches.keys()) {
      if (!other.startsWith('dum-app-') || other === name) continue;
      const cache = await caches.open(other);
      const at = Number(await (await cache.match(created))?.text()) || 0;
      if (Date.now() - at > 2 * 86_400_000) await caches.delete(other);
    }
  }

  /** É a primeira versão com peças guardadas? (o worker de antes não guardava nada: pode assumir já) */
  const firstVersion = async () => !(await caches.keys()).some((k) => k.startsWith('dum-app-') && k !== name);

  /** @param {Request} request */
  function match(request) {
    if (request.method !== 'GET') return null;
    const url = new URL(request.url);
    if (url.search || !url.href.startsWith(root)) return null;
    const path = url.href.slice(root.length);
    if (!manifest.files[path]) return null;
    return (async () => (await caches.match(keyOf(path))) ?? fetch(request))();
  }

  self.dumCache = { install, cleanup, match, firstVersion, version: manifest.version };
})();
