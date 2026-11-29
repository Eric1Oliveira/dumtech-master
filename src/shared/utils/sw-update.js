// Registra o service worker e aplica a versão nova num momento seguro: quando a pessoa troca de tela ou volta
// para o app. O worker novo já baixou as peças; a página recarrega uma vez e segue inteira na versão nova
// (nunca metade velha, metade nova).

/** @param {string} url @param {RegistrationOptions} [options] */
export function keepUpdated(url, options) {
  if (!('serviceWorker' in navigator)) return;
  let swapping = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swapping) location.reload();
  });
  navigator.serviceWorker
    .register(url, options)
    .then((reg) => {
      const swap = () => {
        if (!reg.waiting || swapping) return;
        swapping = true;
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      };
      window.addEventListener('hashchange', swap);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        swap();
        reg.update().catch(() => null); // voltou para o app: confere se saiu versão nova
      });
    })
    .catch(() => null);
}
