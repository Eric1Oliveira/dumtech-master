// Clientes do DumTech Hub: a lista (atalhos e busca do painel) e a ficha de cada um, com as ações que o
// Painel DumTech tem (assinatura, módulos, computadores, licença, chave, anotações e retorno).

import { html, setHtml, $, bindActions } from '../../shared/utils/dom.js';
import { formatMoney, formatInteger } from '../../shared/utils/format.js';
import { dataTable } from '../../shared/components/table.js';
import { openDialog } from '../../shared/components/dialog.js';
import { emptyState, loadError, toast, toastError } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { data } from '../../services/data.js';
import { QUICK, filterRows, ESTADOS_DE_USO, TIPOS, modulo, dinheiro, data as dia, quando, relativo, CANAIS } from '../../apps/hub/model.js';
import { descreverEvento } from '../../apps/hub/rules/mensalidade.js';
import { documento } from '../../apps/hub/rules/formato.js';
import { usePill, subPill, licensePill, modChips, presence, strip, whatsButton, applySizes, activePlans, planOptions } from './ui.js';

const params = () => new URLSearchParams(location.hash.split('?')[1] ?? '');
let lastQuick = '';
let lastSearch = '';

/** @param {import('./index.js').HubView} v */
export function drawClients(v) {
  const rows = v.model.linhas;
  let quick = params().get('f') ?? lastQuick;
  setHtml(
    v.root,
    html`<section class="panel">
      <header class="panel__head">
        <div class="segmented segmented--counts" role="tablist" aria-label="Clientes do Hub" data-quick></div>
        <label class="search-field">${icon('search')}<span class="sr-only">Buscar cliente do Hub</span>
          <input class="input input--bare" type="search" placeholder="Nome, e-mail, telefone ou etiqueta" data-search value="${lastSearch}"></label>
      </header>
      <div data-table></div>
    </section>`,
  );
  const quickSlot = /** @type {HTMLElement} */ ($('[data-quick]', v.root));
  const tableSlot = /** @type {HTMLElement} */ ($('[data-table]', v.root));
  const search = /** @type {HTMLInputElement} */ ($('[data-search]', v.root));

  const draw = () => {
    lastQuick = quick;
    lastSearch = search.value;
    setHtml(quickSlot, html`${QUICK.map((q) => html`<button type="button" class="segmented__item" role="tab" aria-selected="${q.id === quick}" data-action="quick" data-quick="${q.id}">
      ${q.texto} <span class="segmented__count">${filterRows(rows, q.id, search.value).length}</span></button>`)}`);
    const shown = filterRows(rows, quick, search.value);
    tableSlot.replaceChildren(dataTable({
      label: 'Clientes do DumTech Hub',
      rows: shown,
      sort: { key: 'use', dir: 'asc' },
      empty: emptyState({ title: 'Nenhum cliente aqui', text: search.value ? 'Nada com essa busca.' : 'Troque o atalho acima.', compact: true }),
      columns: [
        { key: 'name', label: 'Cliente', sortValue: (l) => l.nome, render: (l) => html`<a class="cell-title" href="#/apps/hub/clientes/${l.id}">${l.nome}</a>
          <small class="cell-sub">${[l.cliente.email, l.cliente.telefone].filter(Boolean).join(' · ') || '—'}</small>` },
        { key: 'license', label: 'Licença', sortValue: (l) => `${l.cliente.tipo ?? 'z'}${l.cliente.situacao ?? ''}`, render: (l) => html`<span class="cell-stack">
          <span>${TIPOS[l.cliente.tipo] ?? '—'}</span>${l.mensal ? subPill(l.mensal.situacao) : licensePill(l.cliente)}</span>` },
        { key: 'use', label: 'Uso em 30 dias', sortValue: (l) => (l.uso ? ESTADOS_DE_USO[l.uso].ordem * 1e6 - l.aberturas : 9e6), render: (l) => (l.uso ? html`<span class="cell-stack">${usePill(l.uso)}${strip(l.serie)}</span>` : html`<span class="muted">—</span>`) },
        { key: 'online', label: 'Conexão', sortValue: (l) => (l.online ? 2e13 : 0) + (l.visto?.getTime() ?? 0), render: (l) => presence(l) },
        { key: 'mods', label: 'Módulos', hideOnMobile: true, render: (l) => modChips(l.modulos) },
        { key: 'value', label: 'Valor', align: 'end', sortValue: (l) => Number(l.mensal?.valor ?? l.cliente.total_comprado ?? 0), render: (l) => (l.mensal
          ? html`<span class="mono">${dinheiro(l.mensal.valor)}</span><small class="cell-sub">por mês</small>`
          : Number(l.cliente.total_comprado) ? html`<span class="mono">${dinheiro(l.cliente.total_comprado)}</span><small class="cell-sub">pago</small>` : html`<span class="muted">—</span>`) },
      ],
    }));
    applySizes(tableSlot);
  };
  search.addEventListener('input', draw, { signal: v.signal });
  bindActions(quickSlot, { quick: (el) => { quick = el.dataset.quick ?? ''; draw(); } }, v.signal);
  draw();
}

// ------------------------------------------------------------------ ficha --
/** @param {import('./index.js').HubView} v @param {string} id */
export async function drawClient(v, id) {
  const l = v.model.linhas.find((/** @type {any} */ x) => x.id === id);
  if (!l) {
    setHtml(v.root, emptyState({ title: 'Cliente não encontrado no Hub', text: 'Ele pode ter sido excluído no Painel DumTech.', action: { label: 'Voltar aos clientes', href: '#/apps/hub/clientes' } }));
    return;
  }
  setHtml(v.root, html`<div class="skeleton"></div>`);
  let more;
  try {
    more = await data.apps.detail(v.org, 'hub', id);
  } catch (error) {
    if (!v.signal.aborted) setHtml(v.root, loadError(error));
    return;
  }
  if (v.signal.aborted) return;
  document.title = `${l.nome} · DumTech Hub — DUMTech Master`;
  const c = l.cliente;
  const m = l.mensal;
  const lic = c.licenca_id;
  const max = Number(c.max_computadores || 0);
  const owned = new Set(l.modulos);
  const missing = (v.snap.produtos ?? []).filter((/** @type {any} */ p) => p.ativo && !owned.has(p.codigo));
  const useOf = new Map((more.modulos ?? []).map((/** @type {any} */ x) => [x.codigo, x]));
  const events = [
    ...(more.eventos ?? []).map((/** @type {any} */ e) => ({ at: e.criado_em, title: descreverEvento(e).titulo, detail: [descreverEvento(e).detalhe, e.quem].filter(Boolean).join(' · ') })),
    ...(more.pedidos ?? []).map((/** @type {any} */ p) => ({ at: p.atendido_em ?? p.criado_em, title: p.atendido_em ? `Comprou ${dinheiro(p.total)}` : `Pediu ${dinheiro(p.total)} (aguardando)`,
      detail: [(p.itens ?? []).map((/** @type {any} */ i) => i?.nome || modulo(i?.codigo).nome).filter(Boolean).join(' + '), CANAIS[p.origem] ?? p.origem].filter(Boolean).join(' · ') })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const wa = c.telefone ? { phone: c.telefone, text: `Olá, ${String(c.nome).split(/\s+/)[0]}!` } : null;

  setHtml(
    v.root,
    html`<section class="hub-person">
        <span class="avatar avatar--lg" aria-hidden="true">${String(c.nome).slice(0, 2).toUpperCase()}</span>
        <div class="hub-person__text">
          <h2 class="hub-person__name">${c.nome}</h2>
          <p class="page-sub--row">${TIPOS[c.tipo] ?? 'Sem licença'} ${lic ? licensePill(c) : ''} ${m ? subPill(m.situacao) : ''} ${usePill(l.uso)} ${presence(l)}</p>
        </div>
        <div class="hub-person__actions">
          ${whatsButton(wa)}
          ${v.manage ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="edit">${icon('edit')}<span>Editar</span></button>` : ''}
          ${v.manage && !lic ? html`<a class="btn btn--primary btn--sm" href="#/apps/hub/vendas?nova=1&cliente=${id}">${icon('plus')}<span>Criar licença</span></a>` : ''}
          ${c.email ? html`<a class="btn btn--secondary btn--sm" href="mailto:${c.email}">${icon('mail')}<span>E-mail</span></a>` : ''}
          ${v.manage && lic ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="key">${icon('copy')}<span>Copiar chave</span></button>
            <button type="button" class="btn btn--secondary btn--sm" data-action="hub-act" data-op="license.sendKey" data-args="${JSON.stringify({ licenca: lic })}" data-done="Chave reenviada para ${c.email || 'o cliente'}." data-confirm="Reenviar a chave por e-mail para ${c.email || 'o cliente'}?">${icon('send')}<span>Reenviar chave</span></button>` : ''}
        </div>
      </section>
      <dl class="stat-strip stat-strip--spaced">
        <div><dt>Licença</dt><dd>${lic ? licensePill(c) : html`<span class="muted">sem licença</span>`}</dd><span class="stat-note">${TIPOS[c.tipo] ?? ''}${c.expira_em ? ` · vale até ${dia(c.expira_em)}` : lic ? ' · sem prazo' : ''}</span></div>
        <div><dt>Aberturas em 30 dias</dt><dd class="mono">${formatInteger(l.aberturas)}</dd><span class="stat-note">${c.ultimo_uso ? `último uso ${quando(c.ultimo_uso)}` : 'nunca usou'}</span></div>
        <div><dt>Computadores</dt><dd class="mono">${formatInteger(l.maquinas.length)}<small class="stat-of"> de ${max || '—'}</small></dd><span class="stat-note">${l.online ? `${l.online} online agora` : 'nenhum online'}${l.celulares ? ` · ${l.celulares} celular${l.celulares === 1 ? '' : 'es'}` : ''}</span></div>
        <div><dt>${m ? 'Mensalidade' : 'Já pagou'}</dt><dd class="mono">${m ? dinheiro(m.valor) : formatMoney(Number(c.total_comprado || 0))}</dd><span class="stat-note">${m ? (m.plano_nome ? `plano ${m.plano_nome}` : 'montado à mão') : `${l.compras} compra${l.compras === 1 ? '' : 's'} · fica só em Produtos`}</span></div>
      </dl>
      <div class="detail-layout">
        <div class="detail-main">
          <section class="panel" aria-labelledby="c-use">
            <header class="panel__head"><div><h2 class="panel__title" id="c-use">Uso e módulos</h2><p class="panel__hint">Cada traço é um dia; a altura é quanto abriu</p></div>
              ${v.manage && lic && c.tipo === 'vitalicia' && missing.length ? html`<div class="panel__tools"><button type="button" class="btn btn--secondary btn--sm" data-action="add-mods">${icon('plus')}<span>Liberar módulo</span></button></div>` : ''}</header>
            ${strip(l.serie, { tall: true })}
            ${l.modulos.length
              ? html`<ul class="hub-mods">${l.modulos.map((/** @type {string} */ code) => {
                  const u = useOf.get(code);
                  return html`<li>${modChips([code])}
                    <span class="muted">${u?.aberturas_30d ? `${u.aberturas_30d} aberturas em 30 dias` : 'não abriu em 30 dias'}${u?.ultimo_uso ? ` · último uso ${quando(u.ultimo_uso)}` : ''}</span>
                    ${v.manage ? html`<button type="button" class="icon-btn icon-btn--sm" data-action="hub-act" data-op="license.removeModule" data-args="${JSON.stringify({ licenca: lic, modulo: code })}"
                      data-done="${modulo(code).nome} retirado." data-confirm="Tirar ${modulo(code).nome} da licença de ${c.nome}? O módulo para de abrir no computador dele em até 2 minutos." aria-label="Tirar ${modulo(code).nome}" title="Tirar">${icon('x')}</button>` : ''}
                  </li>`;
                })}</ul>`
              : html`<p class="muted">Nenhum módulo liberado.</p>`}
          </section>
          ${m ? subscriptionPanel(v, l) : ''}
          <section class="panel" aria-labelledby="c-time">
            <header class="panel__head"><h2 class="panel__title" id="c-time">Linha do tempo</h2></header>
            ${events.length
              ? html`<ol class="feed">${events.map((e) => html`<li class="feed__item"><span class="feed__body">${e.title}${e.detail ? html`<small>${e.detail}</small>` : ''}</span><time class="feed__when" datetime="${e.at}">${dia(e.at)}</time></li>`)}</ol>`
              : html`<p class="muted">Sem compras nem acontecimentos de assinatura.</p>`}
          </section>
        </div>
        <aside class="detail-aside">
          <section class="panel" aria-labelledby="c-contact">
            <header class="panel__head"><h2 class="panel__title" id="c-contact">Contato</h2></header>
            <dl class="facts facts--stack">
              <div><dt>E-mail</dt><dd>${c.email ? html`<a href="mailto:${c.email}">${c.email}</a>` : '—'}</dd></div>
              <div><dt>Telefone</dt><dd>${c.telefone || '—'}</dd></div>
              <div><dt>Documento</dt><dd class="mono">${documento(c.documento) || '—'}</dd></div>
              <div><dt>Cliente desde</dt><dd>${dia(c.cliente_desde)}${l.canal ? ` · ${CANAIS[l.canal] ?? l.canal}` : ''}</dd></div>
              ${lic ? html`<div><dt>Chave</dt><dd class="mono">•••• ${c.chaveFim}</dd></div>` : ''}
            </dl>
          </section>
          <section class="panel" aria-labelledby="c-pcs">
            <header class="panel__head"><h2 class="panel__title" id="c-pcs">Computadores</h2>
              ${v.manage && lic ? html`<button type="button" class="icon-btn icon-btn--sm" data-action="computers" aria-label="Mudar o limite de computadores" title="Mudar o limite">${icon('edit')}</button>` : ''}</header>
            ${l.maquinas.length
              ? html`<ul class="hub-pcs">${l.maquinas.map((/** @type {any} */ pc) => html`<li>
                  <strong>${pc.apelido || 'Computador'}</strong>
                  <small>${pc.versao ? `v${pc.versao}` : 'sem versão'} · ativado ${dia(pc.ativado_em)}</small>
                </li>`)}</ul>`
              : html`<p class="muted">Ainda não ativou em nenhum computador.</p>`}
            <p class="panel__hint">Limite: ${max || '—'} computador${max === 1 ? '' : 'es'}</p>
          </section>
          <section class="panel" aria-labelledby="c-notes">
            <header class="panel__head"><h2 class="panel__title" id="c-notes">Retorno e anotações</h2>
              ${v.manage ? html`<button type="button" class="icon-btn icon-btn--sm" data-action="note" aria-label="Escrever anotação" title="Escrever anotação">${icon('plus')}</button>` : ''}</header>
            <p class="hub-followup">${icon('calendar')}<span>${l.proximoContato ? html`Retornar <strong>${quando(l.proximoContato)}</strong> (${dia(l.proximoContato)})` : 'Sem retorno combinado'}</span>
              ${v.manage ? html`<button type="button" class="btn btn--quiet btn--sm" data-action="followup">${l.proximoContato ? 'Mudar' : 'Combinar'}</button>` : ''}</p>
            ${(more.notas ?? []).length
              ? html`<ul class="hub-notes">${more.notas.map((/** @type {any} */ n) => html`<li><p class="prewrap">${n.texto}</p><small>${n.autor || 'DumTech'} · ${relativo(n.criado_em)}</small></li>`)}</ul>`
              : html`<p class="muted">Nenhuma anotação.</p>`}
          </section>
          ${v.manage && lic
            ? html`<section class="panel hub-danger" aria-labelledby="c-danger">
                <header class="panel__head"><h2 class="panel__title" id="c-danger">Licença</h2></header>
                <p class="panel__hint">Suspender ou cancelar vale no computador do cliente em até 2 minutos. Para assinante que quer sair, prefira Encerrar, em Assinatura.</p>
                <div class="hub-danger__row">
                  ${c.status === 'ativa'
                    ? html`<button type="button" class="btn btn--secondary btn--sm" data-action="hub-act" data-op="license.status" data-args="${JSON.stringify({ licenca: lic, status: 'suspensa' })}" data-done="Licença suspensa." data-confirm="Suspender a licença de ${c.nome}? Os módulos param de abrir até você reativar.">Suspender</button>`
                    : html`<button type="button" class="btn btn--primary btn--sm" data-action="hub-act" data-op="license.status" data-args="${JSON.stringify({ licenca: lic, status: 'ativa' })}" data-done="Licença reativada.">Reativar</button>`}
                  ${c.status !== 'cancelada' ? html`<button type="button" class="btn btn--ghost btn--sm hub-danger__cancel" data-action="hub-act" data-op="license.status" data-args="${JSON.stringify({ licenca: lic, status: 'cancelada' })}" data-done="Licença cancelada." data-confirm="Cancelar a licença de ${c.nome} agora? Os módulos param de abrir no computador dele em até 2 minutos.">Cancelar licença</button>` : ''}
                </div>
              </section>`
            : ''}
        </aside>
      </div>`,
  );
  applySizes(v.root);

  bindActions(v.root, {
    key: async () => {
      try {
        const k = await data.apps.act(v.org, 'hub', 'license.key', { licenca: lic });
        const chave = k?.chave ?? k?.dados?.chave ?? '';
        if (!chave) throw new Error('O Hub não devolveu a chave.');
        await navigator.clipboard.writeText(chave);
        toast('Chave copiada.', 'success');
      } catch (error) {
        toastError(error);
      }
    },
    'add-mods': () => openDialog({
      title: `Liberar módulo para ${c.nome}`,
      description: 'Entra na licença vitalícia na hora; o computador dele recebe em até 2 minutos.',
      body: html`<div class="check-list">${missing.map((/** @type {any} */ p) => html`<label class="check"><input type="checkbox" name="mod" value="${p.codigo}"><span>${modChips([p.codigo])}</span></label>`)}</div>`,
      submitLabel: 'Liberar',
      onSubmit: async (f) => {
        const modulos = f.getAll('mod').map(String);
        if (!modulos.length) throw new Error('Marque pelo menos um módulo.');
        await v.act('license.addModules', { licenca: lic, modulos }, `${modulos.length === 1 ? 'Módulo liberado' : 'Módulos liberados'}.`);
      },
    }),
    edit: () => {
      const plans = activePlans(v.model);
      const lifetime = Boolean(lic) && c.tipo === 'vitalicia';
      const owned = l.modulos.map((/** @type {string} */ x) => String(x).toUpperCase());
      openDialog({
        title: `Editar ${c.nome}`,
        description: lifetime ? 'Dados do cliente e o tipo da licença. Salva direto no Hub.' : 'Dados do cliente. Salva direto no Hub.',
        wide: lifetime,
        body: html`<div class="form-grid hub-form" data-edit>
          <label class="field"><span class="field__label">Nome</span><input class="input" name="nome" required maxlength="120" value="${c.nome ?? ''}" autocomplete="off"></label>
          <label class="field"><span class="field__label">E-mail</span><input class="input" type="email" name="email" maxlength="160" value="${c.email ?? ''}" autocomplete="off"></label>
          <label class="field"><span class="field__label">WhatsApp ou telefone</span><input class="input" type="tel" name="telefone" maxlength="40" value="${c.telefone ?? ''}" autocomplete="off"></label>
          <label class="field"><span class="field__label">CPF ou CNPJ</span><input class="input mono" name="documento" inputmode="numeric" maxlength="18" value="${documento(c.documento) || ''}" autocomplete="off"></label>
          ${lifetime ? html`<fieldset class="form-grid__full hub-license-type"><legend class="field__label">Tipo da licença</legend>
              <label class="hub-choice"><input type="radio" name="tipo" value="vitalicia" checked><span><strong>Vitalícia</strong><small>Como está hoje: pagou uma vez.</small></span></label>
              <label class="hub-choice"><input type="radio" name="tipo" value="mensal" ${plans.length ? '' : html`disabled`}><span><strong>Mensal</strong><small>${plans.length ? 'Passa a pagar todo mês, num plano da vitrine.' : 'Nenhum plano ligado no Hub.'}</small></span></label>
            </fieldset>
            <label class="field" data-show="mensal"><span class="field__label">Plano</span><select class="input" name="plano">${planOptions(plans)}</select></label>
            <label class="field" data-show="mensal"><span class="field__label">Valor por mês (R$)</span><input class="input mono" name="valor" inputmode="decimal" autocomplete="off"><span class="field__hint" data-value-hint></span></label>
            <div class="form-grid__full hub-switch" data-show="mensal" data-mods aria-live="polite"></div>
            <label class="check form-grid__full" data-show="mensal"><input type="checkbox" name="avisar" ${c.email ? '' : html`disabled`}><span>${c.email ? `Avisar ${c.email} por e-mail que a assinatura começou` : 'Sem e-mail para avisar o cliente'}</span></label>` : ''}
        </div>`,
        submitLabel: 'Salvar',
        onSubmit: async (f) => {
          const contact = {
            nome: String(f.get('nome') ?? '').trim(),
            email: String(f.get('email') ?? '').trim().toLowerCase(),
            telefone: String(f.get('telefone') ?? '').trim(),
            documento: String(f.get('documento') ?? '').replace(/\D/g, ''),
          };
          const changed = contact.nome !== String(c.nome ?? '') || contact.email !== String(c.email ?? '').toLowerCase()
            || contact.telefone !== String(c.telefone ?? '') || contact.documento !== String(c.documento ?? '').replace(/\D/g, '');
          const monthly = lifetime && f.get('tipo') === 'mensal';
          const plan = plans.find((/** @type {any} */ p) => p.id === f.get('plano'));
          if (monthly && !plan) throw new Error('Escolha o plano.');
          const valor = String(f.get('valor') ?? '').trim();
          if (changed) await data.apps.act(v.org, 'hub', 'client.edit', { cliente: id, ...contact });
          if (monthly) {
            await data.apps.act(v.org, 'hub', 'license.toMonthly', {
              licenca: lic, plano: plan.id, avisar: f.get('avisar') === 'on',
              ...(valor ? { valor: Number(valor.replace(/\./g, '').replace(',', '.')) } : {}),
            });
          }
          if (!changed && !monthly) return;
          toast(monthly ? `${contact.nome} agora é mensal, no plano ${plan.nome}.` : 'Dados do cliente salvos.', 'success');
          v.reload().catch(toastError);
        },
      });
      if (!lifetime) return;
      const dialog = /** @type {HTMLDialogElement} */ (document.querySelector('dialog.dialog[open]:last-of-type'));
      const form = /** @type {HTMLElement} */ ($('[data-edit]', dialog));
      const plano = /** @type {HTMLSelectElement} */ ($('[name=plano]', form));
      const valor = /** @type {HTMLInputElement} */ ($('[name=valor]', form));
      const submit = /** @type {HTMLButtonElement} */ ($('[type=submit]', dialog));
      const sync = () => {
        const monthly = /** @type {HTMLInputElement | null} */ ($('[name=tipo]:checked', form))?.value === 'mensal';
        for (const el of form.querySelectorAll('[data-show]')) /** @type {HTMLElement} */ (el).hidden = !monthly;
        submit.textContent = monthly ? 'Salvar e passar para mensal' : 'Salvar';
        const plan = plans.find((/** @type {any} */ p) => p.id === plano.value);
        if (!plan) return;
        valor.placeholder = plan.vigente.toFixed(2).replace('.', ',');
        /** @type {HTMLElement} */ ($('[data-value-hint]', form)).textContent = `Vazio = ${dinheiro(plan.vigente)}, o preço do plano hoje.`;
        const mods = plan.modulos.map((/** @type {string} */ x) => String(x).toUpperCase());
        const keep = mods.filter((/** @type {string} */ x) => owned.includes(x));
        const gain = mods.filter((/** @type {string} */ x) => !owned.includes(x));
        const lose = owned.filter((/** @type {string} */ x) => !mods.includes(x));
        setHtml(/** @type {HTMLElement} */ ($('[data-mods]', form)), html`
          <p class="hub-switch__title">Os módulos passam a ser os do plano ${plan.nome}</p>
          ${keep.length ? html`<p class="hub-switch__row"><span>Continua com</span>${modChips(keep)}</p>` : ''}
          ${gain.length ? html`<p class="hub-switch__row"><span>Ganha</span>${modChips(gain)}</p>` : ''}
          ${lose.length ? html`<p class="hub-switch__row hub-switch__row--lose"><span>Deixa de ter</span>${modChips(lose, { muted: lose })}</p>` : ''}
          <p class="hub-switch__note">A assinatura começa hoje. O que ele já pagou continua no histórico da ficha.</p>`);
      };
      form.addEventListener('change', sync);
      sync();
    },
    computers: () => openDialog({
      title: 'Limite de computadores',
      description: 'Quantos computadores podem usar esta licença ao mesmo tempo.',
      body: html`<label class="field"><span class="field__label">Computadores</span><input class="input mono" type="number" name="max" min="1" max="50" value="${max || 1}" required></label>`,
      onSubmit: (f) => v.act('license.computers', { licenca: lic, maximo: Number(f.get('max')) }, 'Limite de computadores salvo.'),
    }),
    note: () => openDialog({
      title: `Anotação sobre ${c.nome}`,
      body: html`<label class="field"><span class="field__label">O que aconteceu</span><textarea class="input" name="texto" rows="4" maxlength="2000" required></textarea></label>`,
      onSubmit: (f) => v.act('client.note', { cliente: id, texto: String(f.get('texto') ?? '') }, 'Anotação salva.'),
    }),
    followup: () => openDialog({
      title: 'Combinar retorno',
      description: 'No dia, o retorno aparece em "Precisa de você".',
      body: html`<label class="field"><span class="field__label">Retornar em</span><input class="input" type="date" name="data" value="${l.proximoContato ?? ''}"></label>`,
      onSubmit: (f) => v.act('client.followup', { cliente: id, data: String(f.get('data') ?? '') || null }, 'Retorno combinado.'),
    }),
    'sub-activate': () => {
      const plans = activePlans(v.model);
      if (!plans.length) return toast('Nenhum plano ligado no Hub. Ligue um em Preços.', 'info');
      openDialog({
        title: `Ativar a assinatura de ${c.nome}`,
        description: 'O teste vira assinatura mensal hoje, com os módulos do plano. O Hub pode avisar o cliente por e-mail.',
        body: html`<label class="field"><span class="field__label">Plano</span><select class="input" name="plano">${planOptions(plans, m?.plano_id ?? '')}</select></label>
          <label class="field"><span class="field__label">Valor por mês (R$)</span><input class="input mono" name="valor" inputmode="decimal" autocomplete="off"><span class="field__hint">Vazio = o preço do plano hoje.</span></label>`,
        submitLabel: 'Ativar assinatura',
        onSubmit: (f) => {
          const valor = String(f.get('valor') ?? '').trim();
          return v.act('sub.activate', { licenca: lic, plano: f.get('plano'), ...(valor ? { valor: Number(valor.replace(/\./g, '').replace(',', '.')) } : {}) }, `Assinatura de ${c.nome} ativada.`);
        },
      });
    },
    'sub-cancel': () => openDialog({
      title: `Encerrar a assinatura de ${c.nome}`,
      description: 'Até a data o Hub funciona; depois fica só para consulta, sem perder dados. Cobrança no cartão para na hora.',
      danger: true,
      body: html`<label class="field"><span class="field__label">Funciona até</span><input class="input" type="date" name="ate" required value="${new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)}"></label>`,
      submitLabel: 'Encerrar',
      onSubmit: (f) => v.act('sub.cancel', { licenca: lic, ate: String(f.get('ate')) }, 'Assinatura encerrada.'),
    }),
    'sub-value': () => openDialog({
      title: 'Mudar o valor da mensalidade',
      description: 'Vale a partir da próxima cobrança (no cartão, o Mercado Pago também muda).',
      body: html`<label class="field"><span class="field__label">Valor por mês (R$)</span><input class="input mono" name="valor" inputmode="decimal" required value="${String(m?.valor ?? '').replace('.', ',')}"></label>`,
      onSubmit: (f) => v.act('sub.value', { licenca: lic, valor: Number(String(f.get('valor')).replace(/\./g, '').replace(',', '.')) }, 'Valor da mensalidade salvo.'),
    }),
  }, v.signal);
}

/** O bloco Assinatura da ficha (as ações dependem da situação, como no painel). */
function subscriptionPanel(/** @type {import('./index.js').HubView} */ v, /** @type {any} */ l) {
  const m = l.mensal;
  const lic = m.licenca_id;
  const btn = (/** @type {string} */ op, /** @type {string} */ label, /** @type {string} */ done, primary = false, confirm = '', extra = {}) =>
    html`<button type="button" class="btn ${primary ? 'btn--primary' : 'btn--secondary'} btn--sm" data-action="hub-act" data-op="${op}" data-args="${JSON.stringify({ licenca: lic, ...extra })}" data-done="${done}" ${confirm ? html`data-confirm="${confirm}"` : ''}>${label}</button>`;
  let actions = [];
  if (m.tipo === 'teste') {
    actions = [
      html`<button type="button" class="btn btn--primary btn--sm" data-action="sub-activate">Ativar assinatura</button>`,
      btn('sub.extend', '+7 dias de teste', 'O teste ganhou mais 7 dias.', false, '', { dias: 7 }),
    ];
  }
  else if (m.cobranca_motivo === 'cancelou') actions = [btn('sub.reopen', 'Reabrir assinatura', 'Assinatura reaberta.', true, `Reabrir a assinatura de ${m.nome}? Volta a valer, sem prazo.`)];
  else {
    actions = [
      m.situacao === 'em_dia'
        ? btn('sub.failed', 'Cobrança falhou', 'Cobrança marcada como falha.', false, `Marcar que a cobrança de ${m.nome} falhou? O Hub dele continua funcionando alguns dias, com um aviso gentil.`)
        : btn('sub.paid', 'Pagamento em dia', `${m.nome} está em dia.`, true),
      html`<button type="button" class="btn btn--secondary btn--sm" data-action="sub-value">Mudar valor</button>`,
      html`<button type="button" class="btn btn--ghost btn--sm" data-action="sub-cancel">Encerrar</button>`,
    ];
  }
  return html`<section class="panel" aria-labelledby="c-sub">
    <header class="panel__head"><div><h2 class="panel__title" id="c-sub">Assinatura</h2><p class="panel__hint">Cobrança e situação vêm do Hub (Mercado Pago ou confirmação manual)</p></div></header>
    <dl class="facts">
      <div><dt>Situação</dt><dd>${subPill(m.situacao)}</dd></div>
      <div><dt>Plano</dt><dd>${m.plano_nome ?? 'Montado à mão'}</dd></div>
      <div><dt>Valor</dt><dd class="mono">${dinheiro(m.valor)}/mês</dd></div>
      <div><dt>${m.tipo === 'teste' ? 'Teste até' : 'Vale até'}</dt><dd>${m.expira_em ? `${dia(m.expira_em)} (${quando(m.expira_em)})` : '—'}</dd></div>
      <div><dt>Assinante desde</dt><dd>${m.assinatura_desde ? dia(m.assinatura_desde) : '—'}</dd></div>
      <div><dt>Cartão</dt><dd>${m.mp_assinatura ? `Mercado Pago${m.mp_situacao ? ` · ${m.mp_situacao}` : ''}` : 'confirmação manual'}</dd></div>
    </dl>
    ${v.manage ? html`<div class="hub-sub-actions">${actions}</div>` : ''}
  </section>`;
}

