// Mercado Livre (#/apps/mercadolivre), só consulta: vendas de 30 dias, a receber, anúncios e perguntas sem
// resposta. A conta é ligada pela autorização oficial (OAuth) e a sessão fica no servidor (função `mercadolivre`).
// Ver: apps.view. Conectar: apps.manage. Nada daqui entra no Dinheiro.

import { html, setHtml, $, bindActions } from '../../shared/utils/dom.js';
import { formatDate, formatDateTime, formatMoney, formatRelative } from '../../shared/utils/format.js';
import { getState } from '../../core/state.js';
import { data } from '../../services/data.js';
import { canDo } from '../../services/auth.js';
import { dataTable } from '../../shared/components/table.js';
import { confirmDialog } from '../../shared/components/dialog.js';
import { emptyState, loadError, toast, toastError } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { mlModel, LOW_STOCK, ORDER_STATUS } from '../../apps/ml/model.js';

const PROBLEMS = /** @type {Record<string, string>} */ ({ sales: 'vendas', items: 'anúncios', questions: 'perguntas', releases: 'datas de liberação' });
/** Só endereço do próprio Mercado Livre vira link. @param {string | null} url */
const isMl = (url) => /^https:\/\/([a-z0-9-]+\.)*mercadoli[vb]re\.com(\.br)?\//i.test(url ?? '');

/** @param {{ root: HTMLElement, route: import('../../core/router.js').Route, signal: AbortSignal }} ctx */
export async function renderMercadoLivre({ root, route, signal }) {
  const { org } = getState();
  const manage = canDo('apps.manage');
  document.title = 'Mercado Livre · Produtos — DUMTech Master';
  setHtml(root, html`<header class="page-head">
      <div>
        <p class="eyebrow"><a class="back-link" href="#/apps">${icon('arrowLeft')}Produtos</a></p>
        <h1 class="page-title">Mercado Livre</h1>
        <p class="page-sub page-sub--row" data-sub><span class="muted">Carregando…</span></p>
      </div>
      <div class="page-actions" data-head></div>
    </header>
    <div class="hub-view" data-view><div class="skeleton"></div></div>`);
  const sub = /** @type {HTMLElement} */ ($('[data-sub]', root));
  const head = /** @type {HTMLElement} */ ($('[data-head]', root));
  const slot = /** @type {HTMLElement} */ ($('[data-view]', root));

  // Volta da autorização: o código vale uma vez, então sai do endereço antes de usar.
  const code = route.params.get('code');
  const state = route.params.get('state');
  const denied = route.params.get('negado');
  if (code || denied) history.replaceState(null, '', '#/apps/mercadolivre');
  if (denied) toast('A autorização no Mercado Livre foi cancelada.', 'info');
  if (code && state) {
    try {
      const r = await data.ml.finish(org.id, { code, state });
      toast(`Mercado Livre conectado: ${r.nickname}.`, 'success');
    } catch (error) {
      toastError(error);
    }
    if (signal.aborted) return;
  }

  const connectPanel = (/** @type {boolean} */ again) => {
    setHtml(sub, html`<span class="muted">${again ? 'A sessão terminou. Conecte de novo.' : 'Ainda não conectado'}</span>`);
    head.replaceChildren();
    setHtml(slot, manage
      ? html`<section class="panel">
          <header class="panel__head"><div><h2 class="panel__title">${again ? 'Conectar de novo' : 'Conectar o Mercado Livre'}</h2>
            <p class="panel__hint">Você entra na sua conta no site do Mercado Livre e autoriza o Master.</p></div></header>
          <ul class="hub-points">
            <li>${icon('eye')}<span><strong>Só consulta.</strong> O Master lê vendas, anúncios e perguntas. Não responde, não muda preço e não mexe no estoque.</span></li>
            <li>${icon('lock')}<span><strong>Sua senha não passa por aqui.</strong> A autorização fica guardada no servidor, longe do navegador.</span></li>
          </ul>
          <div class="hub-connect__actions"><button type="button" class="btn btn--primary" data-action="ml-connect">${icon('external')}<span>Autorizar no Mercado Livre</span></button></div>
        </section>`
      : emptyState({ title: 'O Mercado Livre não está conectado', text: 'O proprietário conecta em Produtos.' }));
  };

  const load = async () => {
    try {
      const link = await data.ml.status(org.id);
      if (signal.aborted) return;
      if (link?.status !== 'connected') return connectPanel(Boolean(link));
      const snap = await data.ml.snapshot(org.id);
      if (signal.aborted) return;
      setHtml(sub, html`<span class="status-pill status-pill--ok">Conectado</span> <span class="muted">${link.nickname} · atualizado ${formatRelative(snap.at)}</span>`);
      setHtml(head, html`<button type="button" class="btn btn--secondary" data-action="ml-refresh">${icon('refresh')}<span>Atualizar</span></button>
        ${manage ? html`<button type="button" class="btn btn--ghost" data-action="ml-disconnect">${icon('logout')}<span>Desconectar</span></button>` : ''}`);
      draw(slot, snap);
    } catch (error) {
      if (signal.aborted) return;
      const reason = /** @type {any} */ (error)?.code;
      if (['expired', 'not_connected', 'unauthorized'].includes(reason)) return connectPanel(reason !== 'not_connected');
      setHtml(sub, html`<span class="muted">Sem resposta agora</span>`);
      setHtml(slot, loadError(error));
    }
  };

  bindActions(root, {
    'ml-connect': async (el) => {
      const button = /** @type {HTMLButtonElement} */ (el);
      button.disabled = true;
      try {
        const { url } = await data.ml.start(org.id, location.origin + location.pathname);
        location.assign(url);
      } catch (error) {
        toastError(error);
        button.disabled = false;
      }
    },
    'ml-refresh': async (el) => {
      /** @type {HTMLButtonElement} */ (el).disabled = true;
      await load();
      /** @type {HTMLButtonElement} */ (el).disabled = false;
    },
    'ml-disconnect': async () => {
      if (!(await confirmDialog({ title: 'Desconectar o Mercado Livre?', message: 'O Master apaga a sessão guardada e para de ler a conta. Nada muda no Mercado Livre.', confirmLabel: 'Desconectar', danger: true }))) return;
      try {
        await data.ml.disconnect(org.id);
        toast('Mercado Livre desconectado.', 'success');
        await load();
      } catch (error) {
        toastError(error);
      }
    },
  }, signal);
  await load();
}

/** @param {HTMLElement} slot @param {any} snap */
function draw(slot, snap) {
  const m = mlModel(snap);
  const failed = (/** @type {string} */ part) => snap.problems.includes(part);
  const later = 'Atualize daqui a pouco.';
  setHtml(slot, html`
    ${snap.problems.length ? html`<p class="hub-note">${icon('alert')}<span>O Mercado Livre não entregou: ${snap.problems.map((/** @type {string} */ p) => PROBLEMS[p]).join(', ')}. O resto está atualizado.</span></p>` : ''}
    <dl class="stat-strip">
      <div><dt>Vendido em ${snap.days} dias</dt><dd class="mono">${failed('sales') ? '—' : formatMoney(m.sold.total)}</dd><span class="stat-note">${failed('sales') ? 'sem resposta' : `${m.sold.count} venda${m.sold.count === 1 ? '' : 's'} · ${formatMoney(m.sold.net)} sem a tarifa`}</span></div>
      <div><dt>A receber</dt><dd class="mono">${m.receivable ? formatMoney(m.receivable.total) : '—'}</dd><span class="stat-note">${!m.receivable ? 'sem data de liberação agora' : m.receivable.next ? `estimado · próximo em ${formatDate(m.receivable.next)}` : 'nada esperando liberação'}</span></div>
      <div><dt>Anúncios ativos</dt><dd class="mono">${failed('items') ? '—' : snap.listings.active}</dd><span class="stat-note">${failed('items') ? 'sem resposta' : `${snap.listings.paused} pausado${snap.listings.paused === 1 ? '' : 's'} · ${m.lowStock} com até ${LOW_STOCK} em estoque`}</span></div>
      <div><dt>Perguntas sem resposta</dt><dd class="mono ${snap.asks?.total ? 'is-overdue' : ''}">${failed('questions') ? '—' : snap.asks.total}</dd><span class="stat-note">responda no Mercado Livre</span></div>
    </dl>
    <p class="hub-note">${icon('info')}<span>Vendas dos últimos ${snap.days} dias${m.partial ? ` (as ${m.orders.length} mais recentes)` : ''}. "A receber" é o valor da venda menos a tarifa, sem descontar frete nem impostos${m.receivable && m.unknownRelease ? `; ${m.unknownRelease} venda(s) ainda sem data de liberação ficaram de fora` : ''}. Nada daqui entra no Dinheiro.</span></p>
    <section class="panel" aria-labelledby="ml-q"><header class="panel__head"><h2 class="panel__title" id="ml-q">Perguntas pendentes</h2></header>
      ${m.questions.length
        ? html`<ul class="todo-list">${m.questions.map((/** @type {any} */ q) => html`<li class="todo todo--warn"><span class="todo__icon" aria-hidden="true">${icon('message')}</span>
            <div class="todo__body"><span class="todo__title">${q.text}</span><small>${q.title} · ${formatRelative(q.at)}</small></div>
            <div class="todo__actions">${isMl(q.link) ? html`<a class="btn btn--ghost btn--sm" href="${q.link}" target="_blank" rel="noopener noreferrer">Ver anúncio</a>` : ''}</div></li>`)}</ul>`
        : emptyState(failed('questions') ? { title: 'Perguntas indisponíveis agora', text: later, compact: true } : { title: 'Nenhuma pergunta esperando', text: 'Todas foram respondidas.', compact: true })}
    </section>
    <section class="panel" aria-labelledby="ml-s"><header class="panel__head"><h2 class="panel__title" id="ml-s">Vendas</h2></header><div data-sales></div></section>
    <section class="panel" aria-labelledby="ml-i"><header class="panel__head"><div><h2 class="panel__title" id="ml-i">Anúncios ativos</h2>
      ${snap.listings && snap.listings.active > m.items.length ? html`<p class="panel__hint">Mostrando ${m.items.length} de ${snap.listings.active}</p>` : ''}</div></header><div data-items></div></section>`);
  /** @type {HTMLElement} */ ($('[data-sales]', slot)).replaceChildren(dataTable({
    label: 'Vendas no Mercado Livre',
    rows: m.orders,
    sort: { key: 'at', dir: 'desc' },
    empty: emptyState(failed('sales') ? { title: 'Vendas indisponíveis agora', text: later, compact: true } : { title: 'Nenhuma venda no período', text: `Nada vendido nos últimos ${snap.days} dias.`, compact: true }),
    columns: [
      { key: 'at', label: 'Quando', sortValue: (o) => Date.parse(o.at), render: (o) => formatDateTime(o.at) },
      { key: 'title', label: 'O que vendeu', sortValue: (o) => o.title, render: (o) => html`<span class="cell-title">${o.title}</span><small class="cell-sub">${o.buyer}</small>` },
      { key: 'status', label: 'Situação', sortValue: (o) => o.status, render: (o) => html`<span class="status-pill status-pill--${ORDER_STATUS[o.status]?.tone ?? 'muted'}">${ORDER_STATUS[o.status]?.label ?? o.status}</span>` },
      { key: 'release', label: 'Libera em', hideOnMobile: true, sortValue: (o) => o.releaseOn ?? '', render: (o) => (o.released ? 'Liberado' : o.releaseOn ? formatDate(o.releaseOn) : html`<span class="muted">—</span>`) },
      { key: 'total', label: 'Valor', align: 'end', sortValue: (o) => o.total, render: (o) => html`<span class="mono">${formatMoney(o.total)}</span><small class="cell-sub">tarifa ${formatMoney(o.fee)}</small>` },
    ],
  }));
  /** @type {HTMLElement} */ ($('[data-items]', slot)).replaceChildren(dataTable({
    label: 'Anúncios ativos',
    rows: m.items,
    sort: { key: 'stock', dir: 'asc' },
    empty: emptyState(failed('items') ? { title: 'Anúncios indisponíveis agora', text: later, compact: true } : { title: 'Nenhum anúncio ativo', text: 'Os anúncios publicados aparecem aqui.', compact: true }),
    columns: [
      { key: 'title', label: 'Anúncio', sortValue: (i) => i.title, render: (i) => (isMl(i.link) ? html`<a class="cell-title" href="${i.link}" target="_blank" rel="noopener noreferrer">${i.title}</a>` : i.title) },
      { key: 'stock', label: 'Estoque', align: 'end', sortValue: (i) => i.stock, render: (i) => html`<span class="mono ${i.stock <= LOW_STOCK ? 'is-overdue' : ''}">${i.stock}</span>` },
      { key: 'sold', label: 'Vendidos', align: 'end', hideOnMobile: true, sortValue: (i) => i.sold, render: (i) => html`<span class="mono">${i.sold}</span>` },
      { key: 'price', label: 'Preço', align: 'end', sortValue: (i) => i.price, render: (i) => html`<span class="mono">${formatMoney(i.price)}</span>` },
    ],
  }));
}
