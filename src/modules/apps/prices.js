// Preços do DumTech Hub: os planos da vitrine (preço, promoção e onde aparecem). Desde 27/11/2026 o Hub vende só
// por plano, sem módulo avulso: não há mais preço por módulo aqui. Grava nas mesmas tabelas do Painel DumTech.

import { html, setHtml, bindActions } from '../../shared/utils/dom.js';
import { openDialog } from '../../shared/components/dialog.js';
import { emptyState } from '../../shared/components/feedback.js';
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

/** @param {import('./index.js').HubView} v */
export function drawPrices(v) {
  const p = v.model.precos;
  setHtml(
    v.root,
    html`<div class="hub-prices">
      <section class="panel hub-prices__plans" aria-labelledby="p-plans">
        <header class="panel__head"><div><h2 class="panel__title" id="p-plans">Planos</h2><p class="panel__hint">A vitrine do site, na ordem em que aparece. Só planos: não existe mais módulo avulso. ${p.automatica ? 'Cobrança automática no cartão ligada.' : 'Cobrança confirmada à mão.'}</p></div></header>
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

  bindActions(v.root, {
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
