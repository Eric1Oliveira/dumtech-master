// Mercado Livre: as contas da tela a partir do retrato que a função `mercadolivre` devolve.
// Tudo puro — testado em tests/ml.test.js.

const round2 = (/** @type {number} */ n) => Math.round(n * 100) / 100;
const sum = (/** @type {any[]} */ list, /** @type {(x: any) => number} */ of) => round2(list.reduce((t, x) => t + of(x), 0));

/** Estoque que já pede reposição. */
export const LOW_STOCK = 3;

export const ORDER_STATUS = /** @type {Record<string, { label: string, tone: string }>} */ ({
  paid: { label: 'Paga', tone: 'ok' },
  confirmed: { label: 'Aguardando pagamento', tone: 'warn' },
  payment_required: { label: 'Aguardando pagamento', tone: 'warn' },
  payment_in_process: { label: 'Pagamento em análise', tone: 'warn' },
  partially_paid: { label: 'Paga em parte', tone: 'warn' },
  partially_refunded: { label: 'Devolvida em parte', tone: 'warn' },
  pending_cancel: { label: 'Cancelando', tone: 'warn' },
  cancelled: { label: 'Cancelada', tone: 'danger' },
  invalid: { label: 'Inválida', tone: 'danger' },
});

/** @param {any} snap */
export function mlModel(snap) {
  const orders = (snap.sales?.orders ?? []).map((/** @type {any} */ o) => ({ ...o, net: round2(o.total - o.fee) }));
  const paid = orders.filter((/** @type {any} */ o) => o.status === 'paid');
  const waiting = paid.filter((/** @type {any} */ o) => o.released === false).sort((/** @type {any} */ a, /** @type {any} */ b) => a.releaseOn.localeCompare(b.releaseOn));
  const items = snap.listings?.items ?? [];
  const byId = new Map(items.map((/** @type {any} */ i) => [i.id, i]));
  const unknownRelease = paid.filter((/** @type {any} */ o) => o.released === null).length;
  return {
    orders,
    sold: { count: paid.length, total: sum(paid, (o) => o.total), net: sum(paid, (o) => o.net) },
    /** null = o Mercado Livre não informou a liberação de nenhuma venda */
    receivable: !snap.sales || snap.problems.includes('releases') || (paid.length > 0 && unknownRelease === paid.length)
      ? null : { count: waiting.length, total: sum(waiting, (o) => o.net), next: waiting[0]?.releaseOn ?? null },
    unknownRelease,
    items,
    lowStock: items.filter((/** @type {any} */ i) => i.stock <= LOW_STOCK).length,
    questions: (snap.asks?.questions ?? []).map((/** @type {any} */ q) => ({ ...q, title: byId.get(q.item)?.title ?? q.item, link: byId.get(q.item)?.link ?? null })),
    /** a conta tem mais vendas que as lidas */
    partial: Boolean(snap.sales && snap.sales.total > orders.length),
  };
}
