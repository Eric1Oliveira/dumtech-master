// Preços do DumTech Hub: o vitalício de cada módulo, a mensalidade (base, adicional e por módulo) e os
// planos da vitrine (preço, promoção e onde aparecem). Grava nas mesmas tabelas do Painel DumTech.

import { html, setHtml, bindActions } from '../../shared/utils/dom.js';
import { openDialog } from '../../shared/components/dialog.js';
import { emptyState, toastError } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { dinheiro, data as dia, PLAN_STATE } from '../../apps/hub/model.js';
import { modChips, planPill } from './ui.js';

const toNumber = (/** @type {unknown} */ v) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new Error('Use um valor como 49,90.');
  return n;
};
const asInput = (/** @type {number | null} */ n) => (n === null || n === undefined ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Campo de preço com o botão Salvar (só para quem mexe). */
const priceField = (/** @type {boolean} */ manage, /** @type {string} */ action, /** @type {string} */ key, /** @type {number | null} */ value, /** @type {string} */ label) =>
  manage
    ? html`<span class="price-edit"><span class="price-edit__prefix">R$</span><input class="input input--sm mono" inputmode="decimal" value="${asInput(value)}" aria-label="${label}" data-price="${action}:${key}">
        <button type="button" class="btn btn--quiet btn--sm" data-action="save-price" data-key="${action}:${key}">Salvar</button></span>`
    : html`<span class="mono">${value === null ? '—' : dinheiro(value)}</span>`;

/** @param {import('./index.js').HubView} v */
export function drawPrices(v) {
  const p = v.model.precos;
  const monthly = p.modulos.filter((/** @type {any} */ m) => m.mensal !== null);
  setHtml(
    v.root,
    html`<div class="hub-prices">
      <section class="panel" aria-labelledby="p-life">
        <header class="panel__head"><div><h2 class="panel__title" id="p-life">Vitalício</h2><p class="panel__hint">Preço de cada módulo pago uma vez (loja e venda direta)</p></div></header>
        <ul class="price-list">${p.modulos.map((/** @type {any} */ m) => html`<li>
          <span class="price-list__name">${modChips([m.codigo])}${m.ativo ? '' : html` <span class="status-pill status-pill--muted">fora do catálogo</span>`}</span>
          ${priceField(v.manage, 'lifetime', m.codigo, m.vitalicio, `Preço vitalício de ${m.nome}`)}
        </li>`)}</ul>
      </section>
      <section class="panel" aria-labelledby="p-month">
        <header class="panel__head"><div><h2 class="panel__title" id="p-month">Mensalidade</h2><p class="panel__hint">Monte o seu: base + cada adicional. ${p.automatica ? 'Cobrança automática no cartão ligada.' : 'Cobrança confirmada à mão.'}</p></div></header>
        <ul class="price-list">
          <li><span class="price-list__name"><strong>Base</strong><small class="muted">o que todo assinante paga</small></span>${priceField(v.manage, 'base', 'base', p.base, 'Preço da base')}</li>
          <li><span class="price-list__name"><strong>Adicional</strong><small class="muted">cada módulo além da base</small></span>${priceField(v.manage, 'base', 'adicional', p.adicional, 'Preço do adicional')}</li>
          ${monthly.map((/** @type {any} */ m) => html`<li>
            <span class="price-list__name">${modChips([m.codigo])}<small class="muted">${m.papel === 'base' ? 'faz parte da base' : 'adicional'}${m.aVenda ? '' : ' · fora da venda'}</small></span>
            ${priceField(v.manage, 'monthly', m.codigo, m.mensal, `Mensalidade de ${m.nome}`)}
          </li>`)}
        </ul>
      </section>
      <section class="panel hub-prices__plans" aria-labelledby="p-plans">
        <header class="panel__head"><div><h2 class="panel__title" id="p-plans">Planos</h2><p class="panel__hint">A vitrine do site, na ordem em que aparece</p></div></header>
        ${p.planos.length
          ? html`<ul class="plan-list">${p.planos.map((/** @type {any} */ pl) => html`<li class="plan ${pl.destaque ? 'is-featured' : ''}">
              <div class="plan__head"><strong>${pl.nome}</strong>${pl.destaque ? html`<span class="status-pill status-pill--info">destaque</span>` : ''}${planPill(pl.situacao)}</div>
              ${pl.descricao ? html`<p class="plan__desc">${pl.descricao}</p>` : ''}
              ${modChips(pl.modulos)}
              <p class="plan__price"><span class="mono">${dinheiro(pl.vigente)}</span><small>/mês</small>
                ${pl.promoPreco !== null && pl.vigente !== pl.preco ? html`<s class="muted mono">${dinheiro(pl.preco)}</s> <small class="muted">${pl.promoRotulo || 'promoção'} até ${dia(pl.promoAte)}</small>` : ''}</p>
              ${v.manage ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="edit-plan" data-id="${pl.id}">${icon('edit')}<span>Editar</span></button>` : ''}
            </li>`)}</ul>`
          : emptyState({ title: 'Nenhum plano', text: 'Os planos são criados no Painel DumTech.', compact: true })}
      </section>
    </div>`,
  );

  const OPS = /** @type {Record<string, (key: string, value: number | null) => [string, Record<string, unknown>]>} */ ({
    lifetime: (key, value) => ['price.lifetime', { modulo: key, preco: value }],
    monthly: (key, value) => ['price.monthly', { modulo: key, preco: value }],
    base: (key, value) => ['price.base', { [key]: value }],
  });
  bindActions(v.root, {
    'save-price': async (el) => {
      const [kind, key] = String(el.dataset.key).split(':');
      const input = /** @type {HTMLInputElement} */ (v.root.querySelector(`[data-price="${CSS.escape(String(el.dataset.key))}"]`));
      try {
        const value = toNumber(input.value);
        if (value === null) throw new Error('Informe o preço.');
        const [op, args] = OPS[kind](key, value);
        /** @type {HTMLButtonElement} */ (el).disabled = true;
        await v.act(op, args, 'Preço salvo no Hub.');
      } catch (error) {
        toastError(error);
        /** @type {HTMLButtonElement} */ (el).disabled = false;
      }
    },
    'edit-plan': (el) => {
      const pl = p.planos.find((/** @type {any} */ x) => x.id === el.dataset.id);
      if (!pl) return;
      openDialog({
        title: `Plano ${pl.nome}`,
        description: 'Preço e promoção valem no site na hora. Quem já assina continua com o valor dele.',
        body: html`<div class="form-grid">
          <label class="field"><span class="field__label">Preço por mês (R$)</span><input class="input mono" name="preco" inputmode="decimal" required value="${asInput(pl.preco)}"></label>
          <label class="field"><span class="field__label">Onde aparece</span><select class="input" name="situacao">${Object.entries(PLAN_STATE).map(([k, s]) => html`<option value="${k}" ${k === pl.situacao ? html`selected` : ''}>${s.texto}</option>`)}</select></label>
          <label class="field"><span class="field__label">Preço da promoção (R$)</span><input class="input mono" name="promoPreco" inputmode="decimal" placeholder="sem promoção" value="${asInput(pl.promoPreco)}"></label>
          <label class="field"><span class="field__label">Promoção até</span><input class="input" type="date" name="promoAte" value="${pl.promoAte ?? ''}"></label>
        </div>`,
        onSubmit: async (f) => {
          const promoPreco = toNumber(f.get('promoPreco'));
          await v.act('plan.update', { plano: pl.id, preco: toNumber(f.get('preco')), promoPreco, promoAte: promoPreco === null ? null : String(f.get('promoAte') || ''), situacao: f.get('situacao') }, `Plano ${pl.nome} salvo.`);
        },
      });
    },
  }, v.signal);
}
