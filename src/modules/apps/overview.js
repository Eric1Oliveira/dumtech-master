// Visão geral do DumTech Hub: números, o que precisa de você (a fila do painel, com os botões que
// resolvem), quem está com o Hub aberto agora, o uso de 30 dias e o que aconteceu por último.

import { html, setHtml } from '../../shared/utils/dom.js';
import { formatMoney, formatInteger } from '../../shared/utils/format.js';
import { emptyState } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { queueView, quando, relativo } from '../../apps/hub/model.js';
import { actionButton, whatsButton, modChips } from './ui.js';

const KIND_ICON = { sub: 'wallet', client: 'userPlus', sale: 'star' };

/** @param {import('./index.js').HubView} v */
export function drawOverview(v) {
  const m = v.model;
  const items = m.fila.map((/** @type {any} */ i) => queueView(i));
  const top = Math.max(1, ...m.uso30.map((/** @type {any} */ d) => d.valor));
  const total30 = m.uso30.reduce((/** @type {number} */ s, /** @type {any} */ d) => s + d.valor, 0);
  setHtml(
    v.root,
    html`<dl class="stat-strip">
        <div><dt>Online agora</dt><dd class="mono">${formatInteger(m.online.length)}</dd>
          <span class="stat-note">${m.online.length ? `${m.computadoresOnline} computador${m.computadoresOnline === 1 ? '' : 'es'} com o Hub aberto` : 'ninguém com o Hub aberto'}</span></div>
        <div><dt>Usando o Hub</dt><dd class="mono">${formatInteger(m.usando)}<small class="stat-of"> de ${formatInteger(m.ativos)}</small></dd>
          <span class="stat-note">${m.atencao ? html`<a href="#/apps/hub/clientes?f=atencao">${m.atencao} pede${m.atencao === 1 ? '' : 'm'} atenção</a>` : 'licenças ativas, abriram nos últimos 7 dias'}</span></div>
        <div><dt>Assinaturas</dt><dd class="mono">${formatMoney(m.mes.receita)}</dd>
          <span class="stat-note">por mês · ${m.mes.assinantes} assinante${m.mes.assinantes === 1 ? '' : 's'}${m.mes.testando ? ` · ${m.mes.testando} testando` : ''}</span></div>
        <div><dt>Vendido no mês</dt><dd class="mono">${formatMoney(m.vendas.month)}</dd>
          <span class="stat-note">${m.vendas.monthCount} venda${m.vendas.monthCount === 1 ? '' : 's'} · ${formatMoney(m.vendas.year)} em 12 meses</span></div>
      </dl>
      <div class="detail-layout">
        <div class="detail-main">
          <section class="panel" aria-labelledby="hub-todo">
            <header class="panel__head">
              <div><h2 class="panel__title" id="hub-todo">Precisa de você</h2>
                <p class="panel__hint">${items.length ? `${items.length} ${items.length === 1 ? 'item' : 'itens'}${m.urgentes ? ` · ${m.urgentes} urgente${m.urgentes === 1 ? '' : 's'}` : ''}` : 'A mesma lista do Hoje do Painel DumTech'}</p></div>
            </header>
            ${items.length
              ? html`<ul class="todo-list">${items.map((i) => html`<li class="todo todo--${i.tone}">
                  <span class="todo__icon" aria-hidden="true">${icon(/** @type {any} */ (i.icon))}</span>
                  <div class="todo__body">
                    ${i.href ? html`<a class="todo__title" href="${i.href}">${i.title}</a>` : html`<span class="todo__title">${i.title}</span>`}
                    <small>${i.detail}</small>
                  </div>
                  <div class="todo__actions">${i.actions.map((a) => actionButton(a, v.manage))}${whatsButton(i.whatsapp)}</div>
                </li>`)}</ul>`
              : emptyState({ title: 'Nada pendente no Hub', text: 'Nenhum pagamento a confirmar, teste acabando ou cliente sumido.', compact: true })}
          </section>
          <section class="panel" aria-labelledby="hub-feed">
            <header class="panel__head"><h2 class="panel__title" id="hub-feed">Últimos acontecimentos</h2></header>
            ${m.timeline.length
              ? html`<ol class="feed">${m.timeline.map((/** @type {any} */ e) => html`<li class="feed__item feed__item--${e.kind}">
                  <span class="feed__icon" aria-hidden="true">${icon(/** @type {any} */ (KIND_ICON[/** @type {keyof typeof KIND_ICON} */ (e.kind)]))}</span>
                  <span class="feed__body">${e.clienteId ? html`<a href="#/apps/hub/clientes/${e.clienteId}">${e.title}</a>` : e.title}${e.detail ? html`<small>${e.detail}</small>` : ''}</span>
                  <time class="feed__when" datetime="${e.at}">${relativo(e.at)}</time>
                </li>`)}</ol>`
              : emptyState({ title: 'Nada nos últimos 30 dias', text: 'Clientes novos, vendas e assinaturas aparecem aqui.', compact: true })}
          </section>
        </div>
        <aside class="detail-aside">
          <section class="panel hub-live" aria-labelledby="hub-live">
            <header class="panel__head"><h2 class="panel__title" id="hub-live"><span class="live-dot ${m.online.length ? 'is-on' : ''}" aria-hidden="true"></span>Agora no Hub</h2></header>
            ${m.online.length
              ? html`<ul class="hub-online">${m.online.map((/** @type {any} */ l) => html`<li>
                  <a class="hub-online__name" href="#/apps/hub/clientes/${l.id}">${l.nome}</a>
                  <small>${l.onlineDesde ? `aberto ${relativo(l.onlineDesde)}` : 'aberto agora'}${l.online > 1 ? ` · ${l.online} computadores` : ''}${l.versoes[0] ? ` · v${l.versoes[0]}` : ''}</small>
                  ${modChips(l.modulos)}
                </li>`)}</ul>`
              : html`<p class="muted hub-live__empty">Ninguém com o Hub aberto agora. A lista se atualiza sozinha a cada minuto.</p>`}
          </section>
          <section class="panel" aria-labelledby="hub-use">
            <header class="panel__head"><div><h2 class="panel__title" id="hub-use">Uso em 30 dias</h2>
              <p class="panel__hint">${formatInteger(total30)} aberturas de módulo, somando todos os clientes</p></div></header>
            <div class="hub-bars" role="img" aria-label="Aberturas por dia nos últimos 30 dias">${m.uso30.map(
              (/** @type {any} */ d) => html`<span class="hub-bars__bar" data-h="${d.valor ? Math.max(4, Math.round((d.valor / top) * 100)) : 2}" title="${d.dia.split('-').reverse().join('/')}: ${d.valor}"></span>`,
            )}</div>
            <div class="hub-bars__axis"><span>${quando(m.uso30[0].dia)}</span><span>hoje</span></div>
          </section>
        </aside>
      </div>`,
  );
}
