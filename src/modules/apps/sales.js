// Vendas do DumTech Hub: quanto entrou por mês (loja e venda direta), os pedidos da loja esperando a chave e
// "Registrar venda" (a mesma venda manual do painel). Nada daqui entra no Dinheiro nem no FinanceSolux:
// esse dinheiro já está lá.

import { html, setHtml, $, bindActions } from '../../shared/utils/dom.js';
import { formatMoney, formatMonth } from '../../shared/utils/format.js';
import { dataTable } from '../../shared/components/table.js';
import { openDialog } from '../../shared/components/dialog.js';
import { emptyState } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { dinheiro, data as dia, quando } from '../../apps/hub/model.js';
import { modChips, applySizes, activePlans, planOptions } from './ui.js';

const money = (/** @type {FormDataEntryValue | null} */ v) => {
  const s = String(v ?? '').trim();
  return s ? Number(s.replace(/\./g, '').replace(',', '.')) : null;
};

/** @param {import('./index.js').HubView} v @param {{ openSale?: boolean, saleFor?: string | null }} [o] saleFor = quem já é cliente do Hub */
export function drawSales(v, { openSale = false, saleFor = null } = {}) {
  const s = v.model.vendas;
  const pending = v.snap.pedidosLoja ?? [];
  const top = Math.max(1, ...s.months.map((/** @type {any} */ m) => m.total));
  setHtml(
    v.root,
    html`<dl class="stat-strip">
        <div><dt>Vendido no mês</dt><dd class="mono">${formatMoney(s.month)}</dd><span class="stat-note">${s.monthCount} venda${s.monthCount === 1 ? '' : 's'}</span></div>
        <div><dt>Em 12 meses</dt><dd class="mono">${formatMoney(s.year)}</dd><span class="stat-note">${s.yearCount} venda${s.yearCount === 1 ? '' : 's'}</span></div>
        <div><dt>Ticket médio</dt><dd class="mono">${formatMoney(s.ticket)}</dd><span class="stat-note">por venda, em 12 meses</span></div>
        <div><dt>Assinaturas</dt><dd class="mono">${formatMoney(v.model.mes.receita)}</dd><span class="stat-note">por mês · ${v.model.mes.emDia} em dia</span></div>
      </dl>
      <p class="hub-note">${icon('info')}<span>Vendas e mensalidades do Hub ficam só aqui. Elas não entram no Dinheiro nem no FinanceSolux, porque esse dinheiro já está lançado lá.</span></p>
      <section class="panel" aria-labelledby="s-months">
        <header class="panel__head"><h2 class="panel__title" id="s-months">Por mês</h2></header>
        <div class="hub-months" role="img" aria-label="Vendas por mês nos últimos 12 meses">${s.months.map((/** @type {any} */ m) => html`<div class="hub-months__col">
          <span class="hub-months__val mono">${m.total ? formatMoney(m.total).replace(/,00$/, '') : ''}</span>
          <span class="hub-months__bar" data-h="${m.total ? Math.max(4, Math.round((m.total / top) * 100)) : 1}"></span>
          <span class="hub-months__label">${formatMonth(m.key).slice(0, 3)}</span></div>`)}</div>
      </section>
      ${pending.length
        ? html`<section class="panel" aria-labelledby="s-pending">
            <header class="panel__head"><div><h2 class="panel__title" id="s-pending">Pedidos da loja esperando</h2><p class="panel__hint">Confira o pagamento e libere a chave</p></div></header>
            <ul class="todo-list">${pending.map((/** @type {any} */ p) => html`<li class="todo todo--warn">
              <span class="todo__icon" aria-hidden="true">${icon('package')}</span>
              <div class="todo__body"><span class="todo__title">${p.nome} · ${dinheiro(p.total)}</span><small>${p.kit || 'kit'} · pediu ${quando(p.criado_em)}${p.email ? ` · ${p.email}` : ''}</small></div>
              <div class="todo__actions">${v.manage ? html`<button type="button" class="btn btn--primary btn--sm" data-action="approve" data-id="${p.pedido_id}">Liberar chave</button>` : ''}</div>
            </li>`)}</ul>
          </section>`
        : ''}
      <section class="panel" aria-labelledby="s-list">
        <header class="panel__head"><h2 class="panel__title" id="s-list">Vendas e pedidos</h2>
          ${v.manage ? html`<div class="panel__tools"><button type="button" class="btn btn--primary btn--sm" data-action="new-sale">${icon('plus')}<span>Registrar venda</span></button></div>` : ''}</header>
        <div data-table></div>
      </section>`,
  );
  /** @type {HTMLElement} */ ($('[data-table]', v.root)).replaceChildren(dataTable({
    label: 'Vendas do DumTech Hub',
    rows: s.rows,
    sort: { key: 'when', dir: 'desc' },
    empty: emptyState({ title: 'Nenhuma venda em 12 meses', text: 'Vendas da loja e diretas aparecem aqui.', compact: true }),
    columns: [
      { key: 'when', label: 'Quando', sortValue: (r) => r.quando, render: (r) => dia(r.quando) },
      { key: 'name', label: 'Cliente', sortValue: (r) => r.nome, render: (r) => (r.clienteId ? html`<a href="#/apps/hub/clientes/${r.clienteId}">${r.nome}</a>` : r.nome) },
      { key: 'items', label: 'O que levou', hideOnMobile: true, render: (r) => r.itens || html`<span class="muted">—</span>` },
      { key: 'channel', label: 'Canal', hideOnMobile: true, sortValue: (r) => r.canal, render: (r) => r.canal },
      { key: 'state', label: 'Situação', sortValue: (r) => Number(r.feita), render: (r) => html`<span class="status-pill status-pill--${r.feita ? 'ok' : 'warn'}">${r.feita ? 'Vendida' : 'Aguardando'}</span>` },
      { key: 'total', label: 'Valor', align: 'end', sortValue: (r) => r.total, render: (r) => html`<span class="mono">${dinheiro(r.total)}</span>${r.desconto ? html`<small class="cell-sub">${r.cupom ? `cupom ${r.cupom}` : 'com desconto'}</small>` : ''}` },
    ],
  }));
  applySizes(v.root);

  const modules = (v.snap.produtos ?? []).filter((/** @type {any} */ p) => p.ativo);
  const plans = activePlans(v.model);
  // Como a venda do painel (Novo cliente): mensal e teste são por plano; só a vitalícia escolhe os módulos.
  const newSale = (/** @type {any} */ who = null) => {
    openDialog({
      title: 'Registrar venda',
      description: 'A mesma venda direta do Painel DumTech: cria o cliente (ou usa o que já existe pelo e-mail) e a licença. A chave sai na ficha.',
      wide: true,
      body: html`<div class="form-grid hub-form" data-sale>
        <label class="field"><span class="field__label">Nome do cliente</span><input class="input" name="nome" value="${who?.nome ?? ''}" required maxlength="120" autocomplete="off"></label>
        <label class="field"><span class="field__label">E-mail</span><input class="input" type="email" name="email" value="${who?.email ?? ''}" maxlength="200" placeholder="opcional" autocomplete="off"></label>
        <label class="field"><span class="field__label">WhatsApp</span><input class="input" type="tel" name="telefone" value="${who?.telefone ?? ''}" maxlength="30" placeholder="opcional" autocomplete="off"></label>
        <label class="field"><span class="field__label">Tipo</span><select class="input" name="tipo">
          <option value="mensal" ${plans.length ? '' : html`disabled`}>Assinatura mensal</option>
          <option value="vitalicia" ${plans.length ? '' : html`selected`}>Vitalícia (pagou uma vez)</option>
          <option value="teste" ${plans.length ? '' : html`disabled`}>Teste grátis de 7 dias</option></select>
          ${plans.length ? '' : html`<span class="field__hint">Nenhum plano ligado no Hub: só dá para registrar vitalícia.</span>`}</label>
        <label class="field" data-show="mensal teste"><span class="field__label">Plano</span><select class="input" name="plano">${planOptions(plans)}</select></label>
        <label class="field" data-show="mensal vitalicia"><span class="field__label" data-total-label>Valor por mês (R$)</span><input class="input mono" name="total" inputmode="decimal" autocomplete="off"><span class="field__hint" data-total-hint></span></label>
        <label class="field"><span class="field__label">Computadores</span><input class="input mono" type="number" name="computadores" min="1" max="50" value="1"></label>
        <label class="field"><span class="field__label">Referência</span><input class="input" name="referencia" maxlength="120" placeholder="opcional (nº do Pix, pedido…)" autocomplete="off"></label>
        <fieldset class="form-grid__full check-list" data-show="vitalicia"><legend class="field__label">Módulos da licença</legend>
          ${modules.map((/** @type {any} */ p) => html`<label class="check"><input type="checkbox" name="mod" value="${p.codigo}"><span>${modChips([p.codigo])}</span></label>`)}
        </fieldset>
      </div>`,
      submitLabel: 'Registrar venda',
      onSubmit: async (f) => {
        const tipo = String(f.get('tipo'));
        const modulos = f.getAll('mod').map(String);
        if (tipo === 'vitalicia' && !modulos.length) throw new Error('Marque os módulos da licença vitalícia.');
        const nome = String(f.get('nome') ?? '').trim();
        await v.act('sale.manual', {
          ...(who ? { cliente: who.cliente_id } : {}),
          nome, email: f.get('email'), telefone: f.get('telefone'), tipo, computadores: Number(f.get('computadores') || 1), referencia: f.get('referencia'),
          ...(tipo === 'vitalicia' ? { modulos } : { plano: f.get('plano') }),
          ...(tipo === 'teste' ? {} : { total: money(f.get('total')) }),
        }, `Venda de ${nome} registrada no Hub.`);
      },
    });
    const form = /** @type {HTMLElement} */ (document.querySelector('dialog.dialog[open]:last-of-type [data-sale]'));
    const tipo = /** @type {HTMLSelectElement} */ ($('[name=tipo]', form));
    const plano = /** @type {HTMLSelectElement} */ ($('[name=plano]', form));
    const total = /** @type {HTMLInputElement} */ ($('[name=total]', form));
    const sync = () => {
      for (const el of form.querySelectorAll('[data-show]')) /** @type {HTMLElement} */ (el).hidden = !String(/** @type {HTMLElement} */ (el).dataset.show).split(' ').includes(tipo.value);
      const plan = plans.find((/** @type {any} */ p) => p.id === plano.value);
      const monthly = tipo.value === 'mensal';
      $('[data-total-label]', form).textContent = monthly ? 'Valor por mês (R$)' : 'Valor recebido (R$)';
      total.placeholder = monthly && plan ? plan.vigente.toFixed(2).replace('.', ',') : '0,00';
      $('[data-total-hint]', form).textContent = monthly ? `Vazio = ${dinheiro(plan?.vigente ?? 0)} por mês, o preço do plano.` : 'Fica só no histórico do Hub.';
    };
    tipo.addEventListener('change', sync);
    plano.addEventListener('change', sync);
    sync();
  };
  bindActions(v.root, {
    'new-sale': () => { newSale(); },
    approve: (el) => {
      const p = pending.find((/** @type {any} */ x) => x.pedido_id === el.dataset.id);
      if (!p) return;
      openDialog({
        title: `Liberar a chave de ${p.nome}`,
        description: `Confirme que o pagamento de ${dinheiro(p.total)} entrou.`,
        body: html`<label class="field"><span class="field__label">Computadores que podem usar</span><input class="input mono" type="number" name="computadores" min="1" max="50" value="1" required></label>`,
        submitLabel: 'Liberar chave',
        onSubmit: (f) => v.act('order.approve', { pedido: p.pedido_id, computadores: Number(f.get('computadores')) }, `Chave liberada para ${p.nome}.`),
      });
    },
  }, v.signal);
  if (openSale && v.manage) {
    history.replaceState(null, '', '#/apps/hub/vendas');
    newSale(saleFor ? (v.snap.clientes ?? []).find((/** @type {any} */ c) => c.cliente_id === saleFor) : null);
  }
}
