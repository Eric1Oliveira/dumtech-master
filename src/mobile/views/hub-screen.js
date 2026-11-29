// Tela Hub do celular (parte pesada: regras do painel e camada de dados), carregada só ao abrir o Hub:
// o que precisa de você com os botões que resolvem, quem está com o Hub aberto, os clientes e a ficha.
// As mesmas regras do computador (apps/hub/model.js) e as mesmas ações (função apps, com o login da
// pessoa). O resto do Hub fica a um toque, no sistema completo.

import { html, setHtml } from '../../shared/utils/dom.js';
import { icon } from '../../shared/components/icons.js';
import { whatsappLink } from '../../core/customers.js';
import { data } from '../../services/data.js';
import { hubModel, queueView, filterRows, QUICK, dinheiro, quando, relativo, TIPOS, ESTADOS_DE_USO, SITUACAO, LICENCA, TOM, modulo } from '../../apps/hub/model.js';
import { ensureEdit } from '../session.js';
import { empty, section, list, row, pill } from '../ui.js';
import { PRODUCTS } from '../../apps/catalog.js';

const FRESH_MS = 60_000;
/** @type {{ org: string, model: any, at: number } | null} */
let cache = null;
let quick = '';
let search = '';

/** @param {string} orgId @param {boolean} [force] */
async function load(orgId, force = false) {
  if (!force && cache?.org === orgId && Date.now() - cache.at < FRESH_MS) return cache.model;
  await ensureEdit();
  const snap = await data.apps.snapshot(orgId, 'hub');
  cache = { org: orgId, model: hubModel(snap), at: Date.now() };
  return cache.model;
}

const wa = (/** @type {{ phone: string, text: string } | null} */ w) => {
  const base = w ? whatsappLink(w.phone) : null;
  return base ? html`<a class="m-item__action" href="${base}?text=${encodeURIComponent(w.text)}" target="_blank" rel="noopener noreferrer">${icon('message')}<span>WhatsApp</span></a>` : '';
};
const actionBtn = (/** @type {any} */ a) => html`<button type="button" class="m-chip-btn ${a.primary ? 'is-primary' : ''}" data-hub-op="${a.op}"
  data-args="${JSON.stringify(a.args)}" data-done="${a.done}" ${a.confirm ? html`data-confirm="${a.confirm}"` : ''}>${a.label}</button>`;
const usePill = (/** @type {string | null} */ u) => (u ? pill(ESTADOS_DE_USO[u].texto, TOM[ESTADOS_DE_USO[u].tom]) : '');
const mods = (/** @type {string[]} */ codes) => (codes.length ? codes.map((c) => modulo(c).nome).join(' · ') : 'sem módulos');

/** @param {any} hm @param {boolean} manage */
function overview(hm, manage) {
  const items = hm.fila.map((/** @type {any} */ i) => queueView(i));
  return html`
    <dl class="m-stats">
      <div><dt>Online agora</dt><dd>${hm.online.length}</dd><span>${hm.computadoresOnline} computador${hm.computadoresOnline === 1 ? '' : 'es'}</span></div>
      <div><dt>Usando o Hub</dt><dd>${hm.usando}<small> de ${hm.ativos}</small></dd><span>${hm.atencao ? `${hm.atencao} pede${hm.atencao === 1 ? '' : 'm'} atenção` : 'nos últimos 7 dias'}</span></div>
      <div><dt>Assinaturas</dt><dd>${dinheiro(hm.mes.receita)}</dd><span>por mês · ${hm.mes.assinantes} assinante${hm.mes.assinantes === 1 ? '' : 's'}</span></div>
      <div><dt>Vendido no mês</dt><dd>${dinheiro(hm.vendas.month)}</dd><span>${hm.vendas.monthCount} venda${hm.vendas.monthCount === 1 ? '' : 's'}</span></div>
    </dl>
    ${section('Precisa de você', items.length
      ? html`<ul class="m-items">${items.map((i) => html`<li class="m-item m-item--${i.tone === 'error' ? 'error' : i.tone}">
          <div class="m-item__stack">
            <a class="m-item__main" href="${i.clienteId ? `#/produtos/hub/${i.clienteId}` : '#/produtos/hub'}">
              <span class="m-item__icon" aria-hidden="true">${icon(/** @type {any} */ (i.icon))}</span>
              <span class="m-item__body"><strong>${i.title}</strong><small>${i.detail}</small></span>
            </a>
            ${manage && i.actions.length ? html`<div class="m-item__chips">${i.actions.map(actionBtn)}</div>` : ''}
          </div>
          ${wa(i.whatsapp)}
        </li>`)}</ul>`
      : empty('Nada pendente no Hub', 'Nenhum pagamento a confirmar, teste acabando ou cliente sumido.'),
      items.length ? `${items.length} ${items.length === 1 ? 'item' : 'itens'}` : '')}
    ${section('Agora no Hub', hm.online.length
      ? list(hm.online.map((/** @type {any} */ l) => row({ href: `#/produtos/hub/${l.id}`, lead: html`<span class="m-live" aria-hidden="true"></span>`, title: l.nome,
          sub: `${l.onlineDesde ? `aberto ${relativo(l.onlineDesde)}` : 'aberto agora'}${l.versoes[0] ? ` · v${l.versoes[0]}` : ''}` })))
      : empty('Ninguém com o Hub aberto agora'))}
    ${section('Clientes', html`
      <label class="m-search">${icon('search')}<input type="search" placeholder="Buscar cliente do Hub" value="${search}" data-hub-search aria-label="Buscar cliente do Hub"></label>
      <div class="m-filters" role="tablist" aria-label="Filtro de clientes">${QUICK.map((q) => html`<button type="button" role="tab" aria-selected="${q.id === quick}" data-hub-quick="${q.id}">${q.texto}</button>`)}</div>
      <div data-hub-list></div>`)}`;
}

/** @param {any} hm */
function clientList(hm) {
  const rows = filterRows(hm.linhas, quick, search).slice(0, 60);
  return rows.length
    ? list(rows.map((/** @type {any} */ l) => row({
        href: `#/produtos/hub/${l.id}`, title: l.nome, sub: html`${usePill(l.uso)} ${l.online ? 'online agora' : l.visto ? `visto ${relativo(l.visto)}` : TIPOS[l.cliente.tipo] ?? 'sem licença'}`,
        end: l.mensal ? dinheiro(l.mensal.valor) : '', endSub: l.mensal ? 'por mês' : TIPOS[l.cliente.tipo] ?? '' })))
    : empty('Nenhum cliente aqui', 'Troque o filtro ou a busca.');
}

/** @param {any} hm @param {string} id @param {boolean} manage */
function client(hm, id, manage) {
  const l = hm.linhas.find((/** @type {any} */ x) => x.id === id);
  if (!l) return empty('Cliente não encontrado no Hub');
  const c = l.cliente;
  const m = l.mensal;
  const lic = c.licenca_id;
  const btn = (/** @type {string} */ op, /** @type {string} */ label, /** @type {string} */ done, extra = {}, confirm = '', primary = false) =>
    actionBtn({ op, args: { licenca: lic, ...extra }, label, done, confirm, primary });
  const subActions = !m ? []
    : m.tipo === 'teste' ? [btn('sub.extend', '+7 dias de teste', 'O teste ganhou mais 7 dias.', { dias: 7 })]
    : m.cobranca_motivo === 'cancelou' ? [btn('sub.reopen', 'Reabrir', 'Assinatura reaberta.', {}, `Reabrir a assinatura de ${c.nome}?`, true)]
    : m.situacao === 'em_dia' ? [btn('sub.failed', 'Cobrança falhou', 'Cobrança marcada como falha.', {}, `Marcar que a cobrança de ${c.nome} falhou?`)]
    : [btn('sub.paid', 'Pagamento em dia', `${c.nome} está em dia.`, {}, '', true)];
  const phone = whatsappLink(c.telefone);
  return html`
    <div class="m-detail">
      <div class="m-detail__pills">${lic ? pill(LICENCA[c.situacao]?.texto ?? c.situacao, LICENCA[c.situacao]?.tom ?? 'muted') : pill('Sem licença')}
        ${m ? pill(SITUACAO[m.situacao]?.texto ?? m.situacao, TOM[SITUACAO[m.situacao]?.tom] ?? 'muted') : ''} ${usePill(l.uso)}
        ${l.online ? pill('Online agora', 'ok') : ''}</div>
      <h2 class="m-detail__title">${c.nome}</h2>
      <p class="m-detail__meta">${TIPOS[c.tipo] ?? 'Sem licença'}${c.expira_em ? ` · vale até ${quando(c.expira_em)}` : ''}${lic ? ` · chave •••• ${c.chaveFim}` : ''}</p>
    </div>
    <div class="m-reach">
      ${phone ? html`<a class="m-reach__btn" href="${phone}" target="_blank" rel="noopener noreferrer">${icon('message')}<span>WhatsApp</span></a>` : ''}
      ${c.telefone ? html`<a class="m-reach__btn" href="tel:${String(c.telefone).replace(/[^\d+]/g, '')}">${icon('phone')}<span>Ligar</span></a>` : ''}
      ${c.email ? html`<a class="m-reach__btn" href="mailto:${c.email}">${icon('mail')}<span>E-mail</span></a>` : ''}
    </div>
    <dl class="m-stats">
      <div><dt>Aberturas</dt><dd>${l.aberturas}</dd><span>em 30 dias${c.ultimo_uso ? ` · último ${quando(c.ultimo_uso)}` : ''}</span></div>
      <div><dt>Computadores</dt><dd>${l.maquinas.length}<small> de ${c.max_computadores || '—'}</small></dd><span>${l.online ? `${l.online} online` : 'nenhum online'}</span></div>
      <div><dt>${m ? 'Mensalidade' : 'Já pagou'}</dt><dd>${m ? dinheiro(m.valor) : dinheiro(c.total_comprado)}</dd><span>${m ? m.plano_nome ? `plano ${m.plano_nome}` : 'montado à mão' : 'vitalícia'}</span></div>
      <div><dt>Módulos</dt><dd>${l.modulos.length}</dd><span>${mods(l.modulos)}</span></div>
    </dl>
    ${m ? section('Assinatura', html`<p class="m-note">${SITUACAO[m.situacao]?.texto ?? ''} · ${dinheiro(m.valor)}/mês${m.expira_em ? ` · ${m.tipo === 'teste' ? 'teste até' : 'vale até'} ${quando(m.expira_em)}` : ''}</p>
      ${manage ? html`<div class="m-item__chips">${subActions}</div>` : ''}`) : ''}
    ${manage && lic ? section('Licença', html`<div class="m-item__chips">
      ${c.status === 'ativa'
        ? btn('license.status', 'Suspender', 'Licença suspensa.', { status: 'suspensa' }, `Suspender a licença de ${c.nome}? Os módulos param de abrir até você reativar.`)
        : btn('license.status', 'Reativar', 'Licença reativada.', { status: 'ativa' }, '', true)}
      ${btn('license.sendKey', 'Reenviar chave', 'Chave reenviada.', {}, `Reenviar a chave por e-mail para ${c.email || 'o cliente'}?`)}
    </div>`) : ''}
    <a class="m-btn m-btn--block" href="#/completo/apps/hub/clientes/${id}">${icon('panel')}<span>Abrir a ficha completa</span></a>`;
}

/**
 * A lista dos produtos da DumTech (o Hub é um deles); tocar abre o produto.
 * @param {HTMLElement} slot @param {import('../model.js').Model} m @param {any} ctx
 */
async function productList(slot, m, ctx) {
  let links;
  try {
    await ensureEdit();
    links = (await data.apps.list(m.org.id)).links;
  } catch (e) {
    setHtml(slot, empty('Os produtos não abriram agora', e instanceof Error ? e.message : ''));
    return;
  }
  if (!slot.isConnected) return;
  const linkOf = (/** @type {string} */ kind) => links.find((/** @type {any} */ l) => l.kind === kind) ?? null;
  const sub = (/** @type {string} */ kind) => {
    const l = linkOf(kind);
    return !l ? 'Não conectado: conecte no computador, em Produtos' : l.status === 'expired' ? 'Desconectado: conecte de novo no computador' : 'Conectado';
  };
  setHtml(slot, html`<ul class="m-products">${PRODUCTS.map((p) => html`<li><a class="m-product" href="#/produtos/${p.kind}">
      <span class="m-product__mark" aria-hidden="true">${p.mark}</span>
      <span class="m-product__body"><strong>${p.name}</strong><small>${p.tagline}</small>
        <span class="m-product__nums" data-nums="${p.kind}">${sub(p.kind)}</span></span>
      ${icon('chevronRight')}</a></li>`)}</ul>`);
  if (linkOf('hub')?.status !== 'connected') return;
  try {
    const hm = await load(m.org.id, ctx.forceHub?.());
    const nums = slot.querySelector('[data-nums="hub"]');
    if (nums) setHtml(/** @type {HTMLElement} */ (nums), html`<b>${hm.online.length}</b> online · <b>${hm.usando}</b> de ${hm.ativos} usando · <b>${hm.fila.length}</b> precisa${hm.fila.length === 1 ? '' : 'm'} de você`);
  } catch {
    /* os números ficam para a próxima */
  }
}

/** @param {HTMLElement} el @param {import('../model.js').Model} m @param {any} ctx */
export async function mountHub(el, m, ctx) {
  const slot = /** @type {HTMLElement} */ (el.querySelector('[data-hub]'));
  const [kind, clientId] = String(ctx.route().id ?? '').split('/');
  if (!kind) return productList(slot, m, ctx);
  if (kind !== 'hub') return setHtml(slot, empty('Produto não encontrado'));
  const route = { id: clientId ?? null };
  const manage = m.can('apps.manage');
  let hm;
  try {
    hm = await load(m.org.id, ctx.forceHub?.());
  } catch (e) {
    const code = /** @type {any} */ (e).code;
    setHtml(slot, code === 'expired' || code === 'not_connected'
      ? empty('O DumTech Hub está desconectado', 'Conecte de novo no computador, em Produtos.')
      : empty('O Hub não respondeu agora', e instanceof Error ? e.message : ''));
    return;
  }
  if (!slot.isConnected) return;
  const draw = () => {
    setHtml(slot, route.id ? client(hm, route.id, manage) : overview(hm, manage));
    const listSlot = slot.querySelector('[data-hub-list]');
    if (listSlot) setHtml(/** @type {HTMLElement} */ (listSlot), clientList(hm));
  };
  draw();
  slot.addEventListener('input', (event) => {
    const input = /** @type {HTMLInputElement} */ (event.target);
    if (!input.matches('[data-hub-search]')) return;
    search = input.value;
    setHtml(/** @type {HTMLElement} */ (slot.querySelector('[data-hub-list]')), clientList(hm));
  });
  slot.addEventListener('click', async (event) => {
    const q = /** @type {HTMLElement} */ (event.target).closest('[data-hub-quick]');
    if (q) {
      quick = /** @type {HTMLElement} */ (q).dataset.hubQuick ?? '';
      for (const b of slot.querySelectorAll('[data-hub-quick]')) b.setAttribute('aria-selected', String(b === q));
      setHtml(/** @type {HTMLElement} */ (slot.querySelector('[data-hub-list]')), clientList(hm));
      return;
    }
    const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (event.target).closest('[data-hub-op]'));
    if (!b) return;
    if (b.dataset.confirm && !(await ctx.confirm('Confirmar', b.dataset.confirm, 'Confirmar'))) return;
    b.disabled = true;
    try {
      await ensureEdit();
      await data.apps.act(m.org.id, 'hub', String(b.dataset.hubOp), JSON.parse(b.dataset.args || '{}'));
      ctx.toast(b.dataset.done || 'Feito.');
      hm = await load(m.org.id, true);
      draw();
    } catch (e) {
      ctx.toast(e instanceof Error ? e.message : 'Não deu certo.', 'error');
      b.disabled = false;
    }
  });
}
