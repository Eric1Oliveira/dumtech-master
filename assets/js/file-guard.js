// Aberto direto do arquivo (file://), o navegador bloqueia os módulos ES e as fontes (CORS, origem "null"):
// o app não sobe. Em vez de "Carregando…" para sempre, a tela explica como abrir. Script clássico (CSP).
if (location.protocol === 'file:') {
  document.addEventListener('DOMContentLoaded', () => {
    const box = document.querySelector('#app .boot');
    if (!box) return;
    const link = document.createElement('a');
    link.href = 'http://127.0.0.1:5500/';
    link.textContent = 'http://127.0.0.1:5500';
    box.replaceChildren(
      'O DUMTech Master não abre direto do arquivo. No VS Code, clique em "Go Live" (Live Server) e use ',
      link,
      ' — ou rode "npm start" e abra http://127.0.0.1:5510.',
    );
  });
}

// Dentro de outra página só abre se for o próprio sistema (o app do celular mostra o completo dentro dele).
// Outro site emoldurando o Master para enganar cliques vê a tela vazia: o GitHub Pages não manda X-Frame-Options.
if (window.top !== window.self) {
  let sameSite = false;
  try {
    sameSite = window.top.location.origin === location.origin;
  } catch {
    sameSite = false;
  }
  if (!sameSite) document.documentElement.style.display = 'none';
}
