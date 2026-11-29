// Registra o service worker. Versão nova NUNCA troca a tela no meio do uso: o worker deixa cada tela aberta na
// versão com que ela abriu (sw-cache.js). A tela só passa para a nova quando abre de novo — ou quando o app diz
// que é um momento sem trabalho na tela (updateIfSafe: abrindo o app, tela de bloqueio depois de bloquear).

/** @param {string} url @param {RegistrationOptions} [options] */
export function keepUpdated(url, options) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register(url, options)
    .then((reg) => {
      // Voltou para o app: confere se saiu versão nova (só baixa; não troca nada na tela).
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => null);
      });
    })
    .catch(() => null);
}

/** A versão desta tela e a mais nova já baixada. @returns {Promise<{ mine: string | null, current: string | null } | null>} */
function versions() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(null);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 1500);
    channel.port1.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.postMessage({ type: 'version' }, [channel.port2]);
  });
}

/**
 * Há versão nova já baixada? Recarrega nela. Chamar SÓ quando não há trabalho na tela.
 * @returns {Promise<boolean>} true = vai recarregar
 */
export async function updateIfSafe() {
  const v = await versions();
  if (!v?.mine || !v.current || v.mine === v.current) return false;
  location.reload();
  return true;
}
