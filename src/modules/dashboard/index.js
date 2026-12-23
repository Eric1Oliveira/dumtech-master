// Hoje: o que precisa de você agora, numa lista só por prioridade — cada item com a ação ao lado
// (WhatsApp com a mensagem pronta, Pago, Recebi, Renovei, Feito) —, os números do mês e os
// projetos publicados com o "No ar".

import { html, setHtml, $, bindActions } from '../../shared/utils/dom.js';
import { formatDateLong, formatMoney, formatDate, formatDateTime } from '../../shared/utils/format.js';
import { getState } from '../../core/state.js';
import { roleName } from '../../core/permissions.js';
import { billingMessage } from '../../core/billing.js';
import { whatsappLink } from '../../core/customers.js';
import { dayLabel, greeting } from '../../core/today.js';
import { todayBoard, moneyBoard, moneyDetail } from '../../core/boards.js';
import { areaChart, donutChart } from '../../shared/components/charts.js';
import { summarizeGoals } from '../../core/goals.js';
import { goalRows } from '../workspace/goal-rows.js';
import { today } from '../../core/validate.js';
import { data } from '../../services/data.js';
import { canDo } from '../../services/auth.js';
import { emptyState, loadError, toast, toastError } from '../../shared/components/feedback.js';
import { openRecordDialog } from '../../shared/components/record-form.js';
import { icon } from '../../shared/components/icons.js';
import { aiWrite, sendText } from '../../shared/components/ai-write.js';
import { billingMessages, weekMessages, outageMessages, BILLING_TONES } from '../../core/ai-prompts.js';
import { causeText } from '../../core/monitor.js';
import { openDialog } from '../../shared/components/dialog.js';
import { markPaid } from '../customers/billing-ui.js';
import { editAsset, monitorBadge } from '../infrastructure/index.js';

const KIND_ICON = /** @type {const} */ ({ down: 'alert', billing: 'wallet', setup: 'wallet', renewal: 'calendar', unstable: 'zap', task: 'check', proposal: 'fileText' });

/** @param {import('../index.js').ModuleContext} ctx */
export async function render({ root, signal }) {
  const { org, user } = getState();
  const firstName = (user?.name ?? '').trim().split(/\s+/)[0] ?? '';
  setHtml(
    root,
    html`<header class="page-head">
        <div>
          <h1 class="page-title">${greeting()}${firstName ? `, ${firstName}` : ''}</h1>
          <p class="page-sub">${formatDateLong(new Date())} · ${org.name} · você é ${roleName(org.role)}</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn--secondary" data-action="ai-week">${icon('sparkles')}<span>Resumo da semana</span></button>
          ${canDo('products.manage') ? html`<a class="btn btn--primary" href="#/projects/novo">${icon('plus')}<span>Novo projeto</span></a>` : ''}
        </div>
      </header>
      <div data-numbers><div class="skeleton"></div></div>
      <div class="today-grid">
        <div class="today-grid__main">
          <section class="panel" aria-labelledby="todo-title">
            <header class="panel__head"><div><h2 class="panel__title" id="todo-title">Precisa de você</h2><p class="panel__hint" data-count></p></div></header>
            <div data-list><div class="skeleton"></div></div>
          </section>
          <section class="panel" aria-labelledby="goals-title" data-goals-panel hidden>
            <header class="panel__head"><div><h2 class="panel__title" id="goals-title">Metas em andamento</h2><p class="panel__hint">O próximo passo de cada meta e quem resolve</p></div>
              <a class="link-action" href="#/workspace/metas">Todas as metas →</a></header>
            <div data-goals></div>
          </section>
          <section class="panel" aria-labelledby="flow-title" data-flow-panel hidden>
            <header class="panel__head"><div><h2 class="panel__title" id="flow-title">Recebido por mês</h2><p class="panel__hint" data-flow-hint></p></div>
              <a class="link-action" href="#/finance">Dinheiro →</a></header>
            <div data-flow></div>
          </section>
        </div>
        <div class="today-grid__aside">
          <section class="panel" aria-labelledby="mix-title" data-mix-panel hidden>
            <header class="panel__head"><div><h2 class="panel__title" id="mix-title">Mensalidades por projeto</h2><p class="panel__hint">De quem está pagando hoje</p></div></header>
            <div data-mix></div>
          </section>
          <section class="panel" aria-labelledby="live-title" data-board-panel hidden>
            <header class="panel__head"><div><h2 class="panel__title" id="live-title">Publicados</h2><p class="panel__hint">Verificados a cada minuto pelo servidor</p></div>
              <a class="link-action" href="#/projects">Todos os projetos →</a></header>
            <div class="live-grid" data-board></div>
          </section>
        </div>
      </div>`,
  );

  /** @type {any} */
  let state = null;

  const load = async () => {
    const todayKey = today();
    const [products, subs, payments, customers, contacts, monitors, assets, links, tasks, proposals, billing, pages, members] = await Promise.all([
      canDo('products.view') ? data.products.list(org.id) : [],
      canDo('products.view') ? data.customerProducts.list(org.id) : [],
      canDo('customers.view') ? data.payments.list(org.id) : null,
      canDo('customers.view') ? data.customers.list(org.id) : [],
      canDo('customers.view') ? data.customerContacts.list(org.id).catch(() => []) : [],
      data.monitors.list(org.id).catch(() => []),
      canDo('infra.view') ? data.assets.list(org.id) : [],
      data.assetLinks.list(org.id).catch(() => []),
      canDo('projects.view') ? data.tasks.list(org.id) : [],
      canDo('proposals.view') ? data.proposals.list(org.id) : [],
      data.settings.get(org.id, 'billing').catch(() => null),
      canDo('workspace.view') ? data.pages.list(org.id).catch(() => []) : [],
      canDo('workspace.view') ? data.members.list(org.id).catch(() => []) : [],
    ]);
    state = todayBoard({ products, subs, payments, customers, contacts, monitors, assets, links, tasks, proposals, billing }, { todayKey, me: user?.id ?? null, can: canDo });
    // Metas do Caderno em andamento: o próximo passo de cada uma, com quem resolve.
    state.goals = summarizeGoals(pages, new Map(tasks.map((/** @type {any} */ t) => [t.id, t])), todayKey).filter((g) => !g.state.reached);
    state.pageById = new Map(pages.map((/** @type {any} */ p) => [p.id, p]));
    state.memberName = (/** @type {string | null} */ id) => { const m = members.find((x) => x.userId === id); return m ? m.name || m.email : ''; };
    // Recebido mês a mês (mensalidades + implantações): a mesma conta do Dinheiro, sem os lançamentos avulsos.
    state.months = payments ? moneyBoard({ products, subs, payments, assets, links, entries: [] }, { todayKey, can: canDo }).months.slice().reverse() : null;
  };

  /** Mensalidades ativas por projeto: os 5 maiores e o resto em "Outros". */
  const mix = () => {
    /** @type {Map<string, { name: string, value: number }>} */
    const by = new Map();
    for (const s of state.subs) {
      if (s.status !== 'active' || !s.monthlyAmount) continue;
      const item = by.get(s.productId) ?? { name: s.productName || 'Sem projeto', value: 0 };
      item.value += s.monthlyAmount;
      by.set(s.productId, item);
    }
    const list = [...by.values()].sort((a, b) => b.value - a.value);
    if (list.length <= 6) return list;
    return [...list.slice(0, 5), { name: `Outros (${list.length - 5})`, value: list.slice(5).reduce((t, x) => t + x.value, 0) }];
  };

  const monthName = (/** @type {string} */ ym, /** @type {'short' | 'long'} */ size) => {
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('pt-BR', { month: size, year: size === 'long' ? 'numeric' : undefined, timeZone: 'UTC' }).replace('.', '');
  };

  const draw = () => {
    const s = state;
    const late = s.items.filter((/** @type {any} */ i) => i.tone === 'error').length;
    setHtml(
      /** @type {HTMLElement} */ ($('[data-numbers]', root)),
      html`<dl class="stat-strip">
        <div><span class="stat-icon" aria-hidden="true">${icon('wallet')}</span><dt>Mensalidades</dt><dd class="mono">${formatMoney(s.monthly)}</dd><span class="stat-note">por mês, de quem está pagando</span><button type="button" class="stat-open" data-action="money" data-kind="monthly" aria-label="Ver o que entra em Mensalidades"></button></div>
        <div><span class="stat-icon" aria-hidden="true">${icon('checkCircle')}</span><dt>Recebido no mês</dt><dd class="mono">${s.seesBilling ? formatMoney(s.received) : '—'}</dd>${s.seesBilling && s.expected > 0 ? html`<progress class="meter ${s.received >= s.expected ? 'is-full' : ''}" value="${Math.min(s.received, s.expected)}" max="${s.expected}" aria-label="Recebido do previsto no mês"></progress>` : ''}<span class="stat-note">${s.seesBilling ? `de ${formatMoney(s.expected)} previsto` : 'sem acesso às cobranças'}</span>${s.seesBilling ? html`<button type="button" class="stat-open" data-action="money" data-kind="received" aria-label="Ver o que entra em Recebido no mês"></button>` : ''}</div>
        <div><span class="stat-icon" aria-hidden="true">${icon('server')}</span><dt>Custo dos serviços</dt><dd class="mono">${s.cost === null ? '—' : formatMoney(s.cost)}</dd><span class="stat-note">por mês, compartilhados + exclusivos</span>${s.cost !== null ? html`<button type="button" class="stat-open" data-action="money" data-kind="cost" aria-label="Ver o que entra em Custo dos serviços"></button>` : ''}</div>
        <div><span class="stat-icon" aria-hidden="true">${icon('chart')}</span><dt>Lucro estimado</dt><dd class="mono ${s.cost !== null && s.monthly - s.cost < 0 ? 'is-overdue' : ''}">${s.cost === null ? '—' : formatMoney(s.monthly - s.cost)}</dd><span class="stat-note">mensalidades − serviços${s.cost !== null && s.monthly > 0 ? ` · margem ${Math.round(((s.monthly - s.cost) / s.monthly) * 100)}%` : ''}</span>${s.cost !== null ? html`<button type="button" class="stat-open" data-action="money" data-kind="profit" aria-label="Ver o que entra em Lucro estimado"></button>` : ''}</div>
      </dl>`,
    );

    const goalsPanel = /** @type {HTMLElement} */ ($('[data-goals-panel]', root));
    goalsPanel.hidden = !s.goals.length;
    if (s.goals.length) {
      setHtml(
        /** @type {HTMLElement} */ ($('[data-goals]', root)),
        goalRows(s.goals.slice(0, 5), {
          me: user?.id ?? null,
          nameOf: s.memberName,
          projectOf: (/** @type {any} */ p) => (p.productId ? s.products.find((/** @type {any} */ x) => x.id === p.productId)?.name ?? '' : s.pageById.get(p.parentId)?.kind === 'project' ? s.pageById.get(p.parentId).title : ''),
          compact: true,
          todayKey: today(),
        }),
      );
    }

    const flowPanel = /** @type {HTMLElement} */ ($('[data-flow-panel]', root));
    flowPanel.hidden = !s.months;
    if (s.months) {
      const total = s.months.reduce((t, /** @type {any} */ m) => t + m.fees + m.setups, 0);
      /** @type {HTMLElement} */ ($('[data-flow-hint]', root)).textContent = `Mensalidades e implantações · ${formatMoney(total)} em 12 meses`;
      setHtml(
        /** @type {HTMLElement} */ ($('[data-flow]', root)),
        areaChart(s.months.map((/** @type {any} */ m) => ({ label: monthName(m.month, 'short'), title: monthName(m.month, 'long'), value: m.fees + m.setups })), {
          label: `Recebido por mês nos últimos 12 meses: ${formatMoney(total)} no total`,
          format: formatMoney,
          empty: 'Nenhum recebimento registrado nos últimos 12 meses. Marque "Pago" nas cobranças e o gráfico aparece aqui.',
        }),
      );
    }

    const slices = canDo('products.view') ? mix() : [];
    const mixPanel = /** @type {HTMLElement} */ ($('[data-mix-panel]', root));
    mixPanel.hidden = !slices.length;
    if (slices.length) {
      setHtml(
        /** @type {HTMLElement} */ ($('[data-mix]', root)),
        donutChart(slices, {
          label: `Mensalidades por projeto: ${slices.map((x) => `${x.name} ${formatMoney(x.value)}`).join(', ')}`,
          center: formatMoney(slices.reduce((t, x) => t + x.value, 0)),
          sub: 'por mês',
          format: formatMoney,
          empty: '',
        }),
      );
    }
    const count = /** @type {HTMLElement} */ ($('[data-count]', root));
    count.textContent = s.items.length ? `${s.items.length} ${s.items.length === 1 ? 'item' : 'itens'}${late ? ` · ${late} urgente${late > 1 ? 's' : ''}` : ''}` : 'Nada pendente';
    setHtml(
      /** @type {HTMLElement} */ ($('[data-list]', root)),
      s.items.length
        ? html`<ul class="todo-list">${s.items.map((/** @type {any} */ i) => html`<li class="todo todo--${i.tone}">
            <span class="todo__icon" aria-hidden="true">${icon(KIND_ICON[/** @type {keyof typeof KIND_ICON} */ (i.kind)])}</span>
            <div class="todo__body">
              <a class="todo__title" href="${i.href}">${i.title}</a>
              <small>${i.context}${i.date ? ` · ${dayLabel(i.date, today())}` : ''}</small>
            </div>
            <div class="todo__actions">${actions(i)}</div>
          </li>`)}</ul>`
        : emptyState({ title: 'Tudo em dia', text: 'Nada fora do ar, nenhuma cobrança atrasada, nenhum vencimento perto.', compact: true }),
    );
    const live = s.products.filter((/** @type {any} */ p) => p.status === 'live');
    const boardPanel = /** @type {HTMLElement} */ ($('[data-board-panel]', root));
    boardPanel.hidden = !live.length;
    setHtml(
      /** @type {HTMLElement} */ ($('[data-board]', root)),
      html`${live.map((/** @type {any} */ p) => {
        const site = s.monitors.find((/** @type {any} */ m) => m.productId === p.id && m.kind === 'site');
        const monthly = s.subs.filter((/** @type {any} */ x) => x.productId === p.id && x.status === 'active').reduce((sum, /** @type {any} */ x) => sum + (x.monthlyAmount ?? 0), 0);
        return html`<a class="live-card" href="#/projects/${p.id}">
          <span class="live-card__name">${p.name}</span>
          ${site ? monitorBadge(site) : html`<span class="muted">sem verificação</span>`}
          <span class="live-card__money mono">${monthly ? `${formatMoney(monthly)}/mês` : ''}</span>
        </a>`;
      })}`,
    );
    /** @type {HTMLElement} */ ($('[data-list]', root)).dataset.ready = 'true';
  };

  /** Ação do item: WhatsApp com a mensagem pronta e Pago; Recebi; Renovei; Feito; Ver. @param {any} i */
  function actions(i) {
    if (i.kind === 'billing') {
      const b = state.billings.find((/** @type {any} */ x) => x.subId === i.id);
      const base = whatsappLink(i.phone);
      const text = billingMessage(state.billing?.message, {
        cliente: b.customerName,
        projeto: b.productName,
        valor: b.amountLabel,
        vencimento: formatDate(b.due),
        pix: state.billing?.pixKey,
      });
      return html`${base ? html`<a class="btn btn--secondary btn--sm" href="${base}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">${icon('message')}<span>WhatsApp</span></a>` : ''}
        ${base ? html`<button type="button" class="btn btn--ghost btn--sm" data-action="ai-billing" data-id="${i.id}" title="Mensagem com IA">${icon('sparkles')}</button>` : ''}
        ${canDo('customers.manage') ? html`<button type="button" class="btn btn--quiet btn--sm" data-action="paid" data-id="${i.id}">${icon('check')}<span>Pago</span></button>` : ''}`;
    }
    if (i.kind === 'down') {
      const m = state.monitors.find((/** @type {any} */ x) => x.id === i.id);
      const who = m ? state.contactOf(m.productId) : null;
      return html`${who ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="ai-outage" data-id="${i.id}" title="A IA escreve o aviso para o cliente">${icon('sparkles')}<span>Avisar cliente</span></button>` : ''}
        <a class="btn btn--ghost btn--sm" href="${i.href}">Ver</a>`;
    }
    if (i.kind === 'adjust') {
      return html`<button type="button" class="btn btn--secondary btn--sm" data-action="adjust" data-id="${i.id}">${icon('edit')}<span>Reajustar</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-action="keep" data-id="${i.id}">Manter</button>`;
    }
    if (i.kind === 'setup') return html`<button type="button" class="btn btn--quiet btn--sm" data-action="setup" data-id="${i.id}">${icon('check')}<span>Recebi</span></button>`;
    if (i.kind === 'renewal' && canDo('infra.manage')) return html`<button type="button" class="btn btn--secondary btn--sm" data-action="renew" data-id="${i.id}">${icon('calendar')}<span>Renovei</span></button>`;
    if (i.kind === 'task' && canDo('projects.manage')) return html`<button type="button" class="btn btn--quiet btn--sm" data-action="task" data-id="${i.id}">${icon('check')}<span>Feito</span></button>`;
    return html`<a class="btn btn--ghost btn--sm" href="${i.href}">Ver</a>`;
  }

  const refresh = async (/** @type {string} */ message) => {
    if (message) toast(message, 'success');
    try {
      await load();
      if (!signal.aborted) draw();
    } catch (error) {
      toastError(error);
    }
  };

  try {
    await load();
    if (!signal.aborted) draw();
  } catch (error) {
    if (!signal.aborted) setHtml(/** @type {HTMLElement} */ ($('[data-list]', root)), loadError(error));
    return;
  }

  bindActions(root, {
    money: (el) => {
      const detail = moneyDetail(state, /** @type {any} */ (el.dataset.kind));
      if (!detail) return;
      openDialog({
        title: detail.title,
        description: detail.hint,
        submitLabel: null,
        cancelLabel: 'Fechar',
        body: html`<div class="money-detail">
          <p class="money-detail__total"><span>Total</span><strong class="mono">${formatMoney(detail.total)}</strong></p>
          ${detail.groups.some((g) => g.rows.length) ? '' : html`<p class="muted">Nada entrou nesta conta ainda.</p>`}
          ${detail.groups.filter((g) => g.rows.length).map((g) => html`<section><header class="money-detail__head"><h3>${g.label}</h3><span class="mono">${formatMoney(g.total)}</span></header>
            <ul class="money-detail__rows">${g.rows.map((r) => html`<li><span>${r.href ? html`<a href="${r.href}">${r.title}</a>` : r.title}<small>${r.sub}</small></span><span class="mono">${formatMoney(r.amount)}</span></li>`)}</ul></section>`)}
        </div>`,
      });
      const dialog = /** @type {HTMLDialogElement} */ ([...document.querySelectorAll('dialog[open]')].at(-1));
      dialog.addEventListener('click', (e) => {
        if (/** @type {HTMLElement} */ (e.target).closest('a')) dialog.close();
      });
    },
    'ai-billing': async (el) => {
      const b = state.billings.find((/** @type {any} */ x) => x.subId === el.dataset.id);
      const item = state.items.find((/** @type {any} */ x) => x.kind === 'billing' && x.id === el.dataset.id);
      if (!b) return;
      const late = Math.max(0, Math.round((Date.parse(today()) - Date.parse(b.due)) / 864e5));
      let tom = late > 30 ? 'last' : late > 0 ? 'late' : b.due === today() ? 'due' : 'gentle';
      const ok = await openDialog({ title: 'Mensagem com IA', body: html`<label class="field"><span class="field__label">Tom</span><select class="input" name="tom">${BILLING_TONES.map((t) => html`<option value="${t.value}" ${t.value === tom ? html`selected` : ''}>${t.label}</option>`)}</select></label>`, submitLabel: 'Gerar', onSubmit: (f) => { tom = String(f.get('tom')); } });
      if (!ok) return;
      const text = await aiWrite(billingMessages({ cliente: b.customerName, projeto: b.productName, valor: b.amountLabel, vencimento: formatDate(b.due), diasAtraso: late, pix: state.billing?.pixKey, tom }), { title: `Cobrança de ${b.customerName}`, useLabel: 'Abrir no WhatsApp', maxTokens: 400 });
      const link = whatsappLink(item?.phone);
      if (text && link) window.open(`${link}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    },
    'ai-outage': async (el) => {
      const m = state.monitors.find((/** @type {any} */ x) => x.id === el.dataset.id);
      const who = m ? state.contactOf(m.productId) : null;
      if (!m || !who) return;
      const site = state.products.find((/** @type {any} */ p) => p.id === m.productId)?.name ?? m.label;
      const text = await aiWrite(outageMessages({
        customer: who.name,
        site,
        since: m.downSince ? formatDateTime(m.downSince) : 'há poucos minutos',
        cause: m.lastCode ? causeText('http', m.lastCode) : 'o site não respondeu',
      }), { title: `Aviso de queda para ${who.name}`, useLabel: who.phone ? 'Abrir no WhatsApp' : 'Copiar texto', maxTokens: 300 });
      if (text) sendText(text, who.phone);
    },
    'ai-week': async () => {
      const s = state;
      const late = s.items.filter((/** @type {any} */ i) => i.tone === 'error');
      const facts = [
        `Mensalidades por mês: ${formatMoney(s.monthly)}`,
        s.seesBilling ? `Recebido no mês: ${formatMoney(s.received)} de ${formatMoney(s.expected)} previstos` : '',
        `${late.length} item(ns) urgente(s): ${late.slice(0, 6).map((/** @type {any} */ i) => i.title).join('; ') || 'nenhum'}`,
        `${s.items.length} pendência(s) no Hoje: ${s.items.slice(0, 8).map((/** @type {any} */ i) => i.title).join('; ') || 'nenhuma'}`,
        `Sites fora do ar: ${s.monitors.filter((/** @type {any} */ m) => m.enabled && m.state === 'down').length}`,
      ].filter(Boolean);
      await aiWrite(weekMessages(facts), { title: 'Resumo da semana', useLabel: 'Fechar', readOnly: true, maxTokens: 500 });
    },
    paid: async (el) => {
      const b = state.billings.find((/** @type {any} */ x) => x.subId === el.dataset.id);
      if (b && (await markPaid(org.id, b.sub).catch((e) => (toastError(e), false)))) refresh('Pagamento registrado.');
    },
    adjust: async (el) => {
      const j = state.adjustments.find((/** @type {any} */ x) => x.subId === el.dataset.id);
      if (!j) return;
      const ok = await openRecordDialog({
        title: 'Reajuste anual',
        description: `${j.customerName} · ${j.productName}. O valor novo passa a valer nas próximas cobranças.`,
        fields: [{ name: 'monthlyAmount', label: 'Mensalidade nova (R$)', type: 'money', required: true, full: true }],
        values: { monthlyAmount: j.due.amount },
        submitLabel: 'Reajustar',
        onSubmit: (v) => data.customerProducts.update(org.id, j.sub.id, /** @type {any} */ ({ monthlyAmount: v.monthlyAmount, billingDay: j.sub.billingDay, adjustedOn: j.due.date })),
      }).catch((e) => (toastError(e), false));
      if (ok) refresh('Mensalidade reajustada.');
    },
    keep: async (el) => {
      const j = state.adjustments.find((/** @type {any} */ x) => x.subId === el.dataset.id);
      if (!j) return;
      try {
        await data.customerProducts.update(org.id, j.sub.id, /** @type {any} */ ({ monthlyAmount: j.sub.monthlyAmount, billingDay: j.sub.billingDay, adjustedOn: j.due.date }));
        refresh('Valor mantido. O próximo reajuste fica para daqui a 1 ano.');
      } catch (error) {
        toastError(error);
      }
    },
    setup: async (el) => {
      const p = state.products.find((/** @type {any} */ x) => x.id === el.dataset.id);
      if (!p) return;
      try {
        await data.products.save(org.id, /** @type {any} */ ({ ...p, setupPaidOn: today() }), p.id);
        refresh('Implantação recebida.');
      } catch (error) {
        toastError(error);
      }
    },
    renew: async (el) => {
      const a = state.assets.find((/** @type {any} */ x) => x.id === el.dataset.id);
      if (a && (await editAsset(a).catch((e) => (toastError(e), false)))) refresh('Vencimento atualizado.');
    },
    task: async (el) => {
      const t = state.tasks.find((/** @type {any} */ x) => x.id === el.dataset.id);
      if (!t) return;
      try {
        await data.tasks.save(org.id, /** @type {any} */ ({ ...t, status: 'done' }), t.id);
        refresh('Tarefa feita.');
      } catch (error) {
        toastError(error);
      }
    },
  }, signal);
}
