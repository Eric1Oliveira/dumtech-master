// Hoje no celular: o veredito numa linha, os números do mês, o que precisa de você (com o WhatsApp da
// cobrança pronto, "Recebi" e "Feito") e os sites publicados. Mesma montagem do computador (todayBoard).

import { html, setHtml } from '../../shared/utils/dom.js';
import { formatMoney, formatDate } from '../../shared/utils/format.js';
import { dayLabel, greeting } from '../../core/today.js';
import { whatsappLink } from '../../core/customers.js';
import { billingMessage, monthKey } from '../../core/billing.js';
import { editData } from '../session.js';
import { icon } from '../../shared/components/icons.js';
import { moneyDetail } from '../../core/boards.js';
import { verdict, phoneRoute } from '../model.js';
import { empty, section, list, row, monitorPill } from '../ui.js';

const KIND_ICON = /** @type {const} */ ({ down: 'alert', billing: 'wallet', setup: 'wallet', renewal: 'calendar', unstable: 'zap', task: 'check', proposal: 'fileText', adjust: 'chart' });
const dayFormat = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

/** WhatsApp com a mensagem de cobrança pronta (a mesma do computador). @param {any} item @param {import('../model.js').Model} m */
function chargeLink(item, m) {
  const b = m.today?.billings.find((x) => x.subId === item.id);
  const base = whatsappLink(item.phone);
  if (!b || !base) return null;
  const text = billingMessage(m.billing?.message, {
    cliente: b.customerName, projeto: b.productName, valor: b.amountLabel, vencimento: formatDate(b.due), pix: m.billing?.pixKey,
  });
  return `${base}?text=${encodeURIComponent(text)}`;
}

/** O que entrou na conta de um número (toque no cartão). @param {import('../model.js').Model} m @param {any} kind */
function openMoney(m, kind) {
  const detail = m.today && moneyDetail(m.today, kind);
  if (!detail) return;
  const box = document.createElement('dialog');
  box.className = 'm-dialog m-money';
  setHtml(box, html`<form method="dialog"><h2>${detail.title}</h2><p>${detail.hint}</p>
    <div class="money-detail"><p class="money-detail__total"><span>Total</span><strong>${formatMoney(detail.total)}</strong></p>
      ${detail.groups.filter((g) => g.rows.length).map((g) => html`<section><header class="money-detail__head"><h3>${g.label}</h3><span>${formatMoney(g.total)}</span></header>
        <ul class="money-detail__rows">${g.rows.map((r) => html`<li><span>${r.title}<small>${r.sub}</small></span><span>${formatMoney(r.amount)}</span></li>`)}</ul></section>`)}</div>
    <button class="m-btn">Fechar</button></form>`);
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  box.showModal();
}

export default {
  title: () => 'Hoje',
  /** @param {import('../model.js').Model} m */
  render(m) {
    const t = m.today;
    if (!t) return empty('Sem acesso ao Hoje', 'Seu papel nesta organização não inclui o painel do dia.');
    const v = verdict(t.items);
    const first = String(m.me.name ?? '').trim().split(/\s+/)[0];
    const live = m.products.filter((p) => p.status === 'live');
    const negative = t.cost !== null && t.monthly - t.cost < 0;
    return html`
      <div class="m-verdict m-verdict--${v.tone}">
        <p class="m-verdict__eyebrow">${greeting()}${first ? `, ${first}` : ''} · ${dayFormat.format(new Date(`${m.todayKey}T12:00:00`))}</p>
        <p class="m-verdict__text">${v.text}</p>
      </div>
      <dl class="m-stats">
        <div><dt>Mensalidades</dt><dd>${formatMoney(t.monthly)}</dd><span>por mês</span><button type="button" class="stat-open" data-today="money" data-kind="monthly" aria-label="Ver o que entra em Mensalidades"></button></div>
        <div><dt>Recebido no mês</dt><dd>${t.seesBilling ? formatMoney(t.received) : '—'}</dd><span>${t.seesBilling ? `de ${formatMoney(t.expected)}` : 'sem acesso'}</span>${t.seesBilling ? html`<button type="button" class="stat-open" data-today="money" data-kind="received" aria-label="Ver o que entra em Recebido no mês"></button>` : ''}</div>
        <div><dt>Custo dos serviços</dt><dd>${t.cost === null ? '—' : formatMoney(t.cost)}</dd><span>por mês</span>${t.cost !== null ? html`<button type="button" class="stat-open" data-today="money" data-kind="cost" aria-label="Ver o que entra em Custo dos serviços"></button>` : ''}</div>
        <div><dt>Lucro estimado</dt><dd class="${negative ? 'is-negative' : ''}">${t.cost === null ? '—' : formatMoney(t.monthly - t.cost)}</dd><span>mensalidades − serviços</span>${t.cost !== null ? html`<button type="button" class="stat-open" data-today="money" data-kind="profit" aria-label="Ver o que entra em Lucro estimado"></button>` : ''}</div>
      </dl>
      ${section(
        'Precisa de você',
        t.items.length
          ? html`<ul class="m-items">${t.items.map((i) => {
              const wa = i.kind === 'billing' ? chargeLink(i, m) : null;
              const paid = i.kind === 'billing' && m.can('customers.manage');
              const done = i.kind === 'task' && m.can('projects.manage');
              return html`<li class="m-item m-item--${i.tone}">
                <a class="m-item__main" href="${phoneRoute(i.href)}">
                  <span class="m-item__icon" aria-hidden="true">${icon(KIND_ICON[/** @type {keyof typeof KIND_ICON} */ (i.kind)] ?? 'info')}</span>
                  <span class="m-item__body"><strong>${i.title}</strong><small>${i.context}${i.date ? ` · ${dayLabel(i.date, m.todayKey)}` : ''}</small></span>
                </a>
                ${wa ? html`<a class="m-item__action" href="${wa}" target="_blank" rel="noopener noreferrer">${icon('message')}<span>WhatsApp</span></a>` : ''}
                ${paid ? html`<button type="button" class="m-item__action" data-today="paid" data-id="${i.id}">${icon('check')}<span>Recebi</span></button>` : ''}
                ${done ? html`<button type="button" class="m-item__action" data-today="done" data-id="${i.id}">${icon('check')}<span>Feito</span></button>` : ''}
              </li>`;
            })}</ul>`
          : empty('Nada pendente', 'Nada fora do ar, nenhuma cobrança atrasada, nenhum vencimento perto.'),
        t.items.length ? `${t.items.length} ${t.items.length === 1 ? 'item' : 'itens'}` : '',
      )}
      ${live.length
        ? section('Publicados', list(live.map((p) => {
            const site = m.monitors.find((x) => x.productId === p.id && x.kind === 'site');
            const monthly = m.subs.filter((s) => s.productId === p.id && s.status === 'active').reduce((sum, s) => sum + (s.monthlyAmount ?? 0), 0);
            return row({ href: `#/projetos/${p.id}`, title: p.name, sub: site ? monitorPill(site) : 'sem verificação', end: monthly ? formatMoney(monthly) : '', endSub: monthly ? 'por mês' : '' });
          })))
        : ''}`;
  },
  /** "Recebi" e "Feito": as mesmas gravações do computador, com o login deste celular. @param {HTMLElement} el @param {import('../model.js').Model} m @param {any} ctx */
  mount(el, m, ctx) {
    el.addEventListener('click', async (event) => {
      const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (event.target).closest('[data-today]'));
      if (!b) return;
      if (b.dataset.today === 'money') return openMoney(m, b.dataset.kind);
      if (b.dataset.today === 'paid') {
        const bill = m.today?.billings.find((x) => x.subId === b.dataset.id);
        if (!bill) return;
        const month = monthKey(m.todayKey);
        if (!(await ctx.confirm('Recebi o pagamento?', `${bill.customerName} · ${bill.productName}: ${bill.amountLabel}, mensalidade de ${month.slice(5)}/${month.slice(0, 4)}.`, 'Recebi'))) return;
        b.disabled = true;
        await ctx.edit(async () => (await editData()).payments.save(m.org.id, /** @type {any} */ ({ subscriptionId: bill.subId, month, amount: bill.sub.monthlyAmount, paidOn: m.todayKey, note: 'Registrado pelo celular' })), 'Pagamento registrado.');
      } else {
        const task = m.tasks.find((x) => x.id === b.dataset.id);
        if (!task) return;
        b.disabled = true;
        await ctx.edit(async () => (await editData()).tasks.save(m.org.id, /** @type {any} */ ({ ...task, status: 'done' }), task.id), 'Tarefa feita.');
      }
    });
  },
};
