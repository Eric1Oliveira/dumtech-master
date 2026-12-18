// Caderno › Metas › uma meta: o quadro do caminho. Tudo se faz no próprio mapa: escrever um ponto
// novo ali mesmo (sem janela), puxar ligações de qualquer lado, inserir no meio de uma ligação,
// arrastar um ou vários pontos com guias de alinhamento, desfazer/refazer, menu do botão direito
// e tela cheia. Cada atividade é uma tarefa de verdade (pageId = a meta): criar, apagar, desfazer
// e trocar o tipo mantêm as tarefas em dia (taskDiff); concluir em Tarefas/Hoje/celular avança o caminho.

import { html, setHtml, createElement } from '../../shared/utils/dom.js';
import { formatDate } from '../../shared/utils/format.js';
import { data } from '../../services/data.js';
import { today } from '../../core/validate.js';
import { icon } from '../../shared/components/icons.js';
import { openDialog } from '../../shared/components/dialog.js';
import { toast, toastError } from '../../shared/components/feedback.js';
import { taskPanel, syncTaskPanel } from './views.js';
import {
  START, END, KIND_LABEL, normalizeGoal, newId, goalState, layoutGoal, addBranch, insertOnLink, joinTo, joinTargets,
  removePoints, updatePoint, setKind, unlink, childrenOf, loosePoints, ancestors, descendants, taskDiff,
  edgeGeometry, snapBox, freeSpot,
} from '../../core/goals.js';
import { projectOptions, projectValue, fromProjectValue, memberOptions } from './goals.js';
import { drawViewers } from './live.js';
import { mergeGoal, stableKey, mergeById } from '../../core/live-merge.js';

/** @typedef {import('./views.js').ViewCtx} ViewCtx */
/** @typedef {import('../../core/goals.js').Goal} Goal */
/** @typedef {import('../../core/goals.js').Point} Point */
/** @typedef {import('../../core/goals.js').PointKind} PointKind */
/** @typedef {import('../../core/goals.js').Side} Side */
/** @typedef {{ x: number, y: number }} XY */

const SIZE = { start: { w: 128, h: 48 }, end: { w: 264, h: 84 }, point: { w: 248, h: 80 } };
const GAP = { x: 72, y: 44 };
const COL = SIZE.point.w + GAP.x + 8;
const ROW = SIZE.point.h + GAP.y;
const GRID = 8;
/** @type {PointKind[]} */
const KINDS = ['step', 'decision', 'question'];
const KIND_ICON = /** @type {const} */ ({ step: 'checkCircle', decision: 'compass', question: 'info' });
const ASK = /** @type {const} */ ({ step: 'O que precisa ser feito?', decision: 'O que precisa ser decidido?', question: 'Qual é a dúvida?' });
/** @type {Side[]} */
const SIDES = ['top', 'right', 'bottom', 'left'];
const short = (/** @type {string} */ s) => (s.length > 26 ? `${s.slice(0, 25).trimEnd()}…` : s);
const initials = (/** @type {string} */ name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const clamp = (/** @type {number} */ v, /** @type {number} */ a, /** @type {number} */ b) => Math.min(b, Math.max(a, v));
const onGrid = (/** @type {number} */ v) => Math.round(v / GRID) * GRID;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** @param {HTMLElement} main @param {ViewCtx} ctx @param {import('../../services/data.js').Page} page */
export function renderGoal(main, ctx, page) {
  const { org, manage, signal } = ctx;
  const canEdit = manage && !page.archivedAt;
  const dis = canEdit ? '' : html`disabled`;
  let goal = normalizeGoal(page.props.goal);
  // Tempo real: `base` = a meta como o servidor tem (a última que esta tela leu ou gravou); `shared` = a que as
  // outras telas abertas já têm (o que esta mandou ou recebeu). Mudanças chegam e saem juntando item por item.
  let base = goal;
  let shared = goal;

  setHtml(
    main,
    html`<div class="goal" data-goal>
      <header class="gbar">
        <a class="gbar__back" href="#/workspace/metas" title="Voltar para Metas">${icon('arrowLeft')}<span>Metas</span></a>
        <div class="gbar__main">
          <input class="gbar__title" name="goal-title" value="${page.title}" maxlength="200" placeholder="Nome da meta" aria-label="Nome da meta" ${canEdit ? '' : html`readonly`}>
          <div class="gbar__meta">
            <label class="gchip" title="Projeto da meta">${icon('package')}<select name="goal-project" aria-label="Projeto" ${dis}>${projectOptions(ctx, projectValue(ctx, page))}</select></label>
            <label class="gchip" title="Responsável pela meta">${icon('user')}<select name="goal-owner" aria-label="Responsável" ${dis}>${memberOptions(ctx, goal.ownerId)}</select></label>
          </div>
        </div>
        <div class="gbar__score" data-score></div>
        <span class="pg-viewers" data-viewers hidden></span>
        ${canEdit ? html`<button type="button" class="icon-btn" data-g="delete-goal" aria-label="Excluir meta" title="Excluir meta">${icon('trash')}</button>` : ''}
      </header>
      ${page.archivedAt ? html`<p class="notice notice--warn">Esta meta está na Lixeira do Caderno. ${manage ? html`<button type="button" class="link-action" data-g="restore-goal">Restaurar</button>` : ''}</p>` : ''}
      <section class="gmap" data-map tabindex="0" aria-label="Mapa da meta. Duplo clique cria um ponto, arraste para mover, puxe a bolinha de um ponto para ligar, Delete apaga, Ctrl+Z desfaz. Botão direito mostra todas as ações.">
        <div class="gmap__world" data-world>
          <svg class="gmap__edges" data-edges aria-hidden="true"></svg>
          <div class="gmap__nodes" data-nodes></div>
          <svg class="gmap__guides" data-guides aria-hidden="true"></svg>
        </div>
        <div class="gmap__marquee" data-marquee hidden></div>
        ${canEdit
          ? html`<div class="gmap__tools gmap__tools--add" data-ui role="toolbar" aria-label="Criar no mapa">
              <button type="button" class="btn btn--secondary btn--sm" data-act="add-step" title="Nova atividade (Tab cria depois do ponto selecionado)">${icon('checkCircle')}<span>Atividade</span></button>
              <button type="button" class="btn btn--secondary btn--sm" data-act="add-decision" title="Nova decisão">${icon('compass')}<span>Decisão</span></button>
              <button type="button" class="btn btn--secondary btn--sm" data-act="add-question" title="Nova dúvida">${icon('info')}<span>Dúvida</span></button>
              <span class="gmap__sep" aria-hidden="true"></span>
              <button type="button" class="icon-btn icon-btn--sm" data-act="undo" aria-label="Desfazer" title="Desfazer (Ctrl+Z)" disabled>${icon('undo')}</button>
              <button type="button" class="icon-btn icon-btn--sm" data-act="redo" aria-label="Refazer" title="Refazer (Ctrl+Y)" disabled>${icon('redo')}</button>
            </div>`
          : ''}
        <button type="button" class="gmap__chip" data-ui data-act="hints" data-hints-btn hidden></button>
        <div class="gpop gpop--hints" data-ui data-hints hidden></div>
        <div class="gmap__tools gmap__tools--view" data-ui role="toolbar" aria-label="Visão do mapa">
          <button type="button" class="icon-btn icon-btn--sm" data-act="zoom-out" aria-label="Diminuir o zoom" title="Diminuir (−)">${icon('minus')}</button>
          <button type="button" class="gmap__zoom mono" data-act="zoom-reset" data-zoom title="Voltar para 100%">100%</button>
          <button type="button" class="icon-btn icon-btn--sm" data-act="zoom-in" aria-label="Aumentar o zoom" title="Aumentar (+)">${icon('plus')}</button>
          <span class="gmap__sep" aria-hidden="true"></span>
          <button type="button" class="btn btn--ghost btn--sm" data-act="fit" title="Mostrar o caminho inteiro (0)">${icon('scan')}<span>Ajustar</span></button>
          ${canEdit ? html`<button type="button" class="btn btn--ghost btn--sm" data-act="organize" title="Arrumar os pontos automaticamente (dá para desfazer)">${icon('workflow')}<span>Organizar</span></button>` : ''}
          <button type="button" class="icon-btn icon-btn--sm" data-act="full" data-full aria-label="Tela cheia" title="Tela cheia (F)">${icon('maximize')}</button>
        </div>
        <button type="button" class="gmap__chip gmap__chip--help" data-ui data-act="help" aria-label="Como usar o mapa" title="Como usar o mapa (?)">${icon('help')}</button>
        <div class="gpop gpop--help" data-ui data-help hidden>
          <p class="gpop__title">Como usar o mapa</p>
          <dl class="gkeys">
            <div><dt>Criar um ponto</dt><dd>duplo clique no fundo · <b>+</b> na beira de um ponto</dd></div>
            <div><dt>Próximo da fila</dt><dd><kbd>Tab</kbd> no ponto selecionado ou enquanto escreve</dd></div>
            <div><dt>Ligar dois pontos</dt><dd>puxe o <b>+</b> de um ponto até o outro</dd></div>
            <div><dt>Pôr no meio</dt><dd>duplo clique numa ligação</dd></div>
            <div><dt>Renomear</dt><dd>duplo clique no ponto · <kbd>Enter</kbd></dd></div>
            <div><dt>Detalhes</dt><dd><kbd>Espaço</kbd> · botão Detalhes</dd></div>
            <div><dt>Mover vários</dt><dd><kbd>Shift</kbd> + clique · <kbd>Shift</kbd> + arrastar o fundo · <kbd>Ctrl</kbd>+<kbd>A</kbd></dd></div>
            <div><dt>Ajuste fino</dt><dd>setas (<kbd>Shift</kbd>: passo maior) · <kbd>Alt</kbd> solta o alinhamento</dd></div>
            <div><dt>Apagar</dt><dd><kbd>Delete</kbd></dd></div>
            <div><dt>Desfazer</dt><dd><kbd>Ctrl</kbd>+<kbd>Z</kbd> · refazer <kbd>Ctrl</kbd>+<kbd>Y</kbd></dd></div>
            <div><dt>Navegar</dt><dd>arraste o fundo · roda do mouse: zoom · <kbd>0</kbd> ajusta · <kbd>F</kbd> tela cheia</dd></div>
            <div><dt>Tudo num lugar só</dt><dd>botão direito (no celular, segure o dedo)</dd></div>
          </dl>
        </div>
        <div class="gsel" data-ui data-selbar hidden></div>
        <div class="gsnack" data-ui data-snack hidden></div>
      </section>
    </div>`,
  );

  const goalEl = /** @type {HTMLElement} */ (main.querySelector('[data-goal]'));
  const map = /** @type {HTMLElement} */ (main.querySelector('[data-map]'));
  const world = /** @type {HTMLElement} */ (map.querySelector('[data-world]'));
  const edgesEl = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (map.querySelector('[data-edges]')));
  const guidesEl = /** @type {SVGSVGElement} */ (/** @type {unknown} */ (map.querySelector('[data-guides]')));
  const nodesEl = /** @type {HTMLElement} */ (map.querySelector('[data-nodes]'));
  const marqueeEl = /** @type {HTMLElement} */ (map.querySelector('[data-marquee]'));
  const selbar = /** @type {HTMLElement} */ (map.querySelector('[data-selbar]'));
  const snackEl = /** @type {HTMLElement} */ (map.querySelector('[data-snack]'));
  const zoomLabel = /** @type {HTMLElement} */ (map.querySelector('[data-zoom]'));

  // Estado ----------------------------------------------------------------------------------------
  const VIEW_KEY = `dum.meta.view.${page.id}`;
  let view = { x: 40, y: 40, k: 1 };
  let hadView = false;
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null');
    if (v && [v.x, v.y, v.k].every(Number.isFinite)) (view = v, (hadView = true));
  } catch { /* sem memória da aba */ }
  /** @type {Map<string, XY>} */
  let pos = new Map();
  /** @type {Set<string>} pontos selecionados (também Início e Chegada) */
  let selected = new Set();
  /** @type {string | null} ligação selecionada: "a|b" */
  let selEdge = null;
  /** @type {string | null} ponto com o painel aberto */
  let openId = null;
  /**
   * Escrevendo no mapa: ponto novo (draft) ou renomeando um que existe.
   * @type {null | { type: 'draft', kind: PointKind, x: number, y: number, from: string | null, insert: [string, string] | null, push: { ids: string[], dx: number, dy: number } | null }
   *   | { type: 'rename', id: string }}
   */
  let editing = null;
  /** Quando a pessoa abriu um select do painel do ponto (o change fecha): redesenhar agora fecharia a lista. */
  let pickingAt = 0;
  document.addEventListener('pointerdown', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest?.('.gpanel select')) pickingAt = Date.now();
  }, { capture: true, signal });
  document.addEventListener('change', () => (pickingAt = 0), { capture: true, signal });
  /** @type {HTMLElement | null} */
  let editorEl = null;
  let st = goalState(goal, tasksOf(), today());
  /** Histórico: cada passo guarda a meta antes e depois do que VOCÊ fez; desfazer volta só isso, e o que outra
   *  pessoa mudou nesse meio fica. @type {{ before: Goal, after: Goal }[]} */
  const past = [];
  /** @type {{ before: Goal, after: Goal }[]} */
  const future = [];
  let merge = { key: '', at: 0 };
  /** atividades esperando a tarefa ser criada */
  const pendingTasks = new Set();
  /** tarefa apagada junto com o ponto (para desfazer trazer de volta igual) */
  const stash = new Map();
  /** a tarefa atual de cada atividade (o histórico guarda ids antigos) */
  const taskOfPoint = new Map(goal.points.filter((p) => p.taskId).map((p) => [p.id, p.taskId]));

  function tasksOf() {
    return new Map(ctx.tasks.map((t) => [t.id, t]));
  }
  const pointOf = (/** @type {string} */ id) => goal.points.find((p) => p.id === id);
  const taskOf = (/** @type {Point | undefined} */ p) => (p?.kind === 'step' && p.taskId ? ctx.tasks.find((t) => t.id === p.taskId) : undefined);
  const titleOf = (/** @type {Point | undefined} */ p) => taskOf(p)?.title || p?.title || '';
  const sizeOf = (/** @type {string} */ id) => (id === START ? SIZE.start : id === END ? SIZE.end : SIZE.point);
  const boxOf = (/** @type {string} */ id) => ({ ...(pos.get(id) ?? { x: 0, y: 0 }), ...sizeOf(id) });
  const allIds = () => [START, ...goal.points.map((p) => p.id), END];
  const box = () => map.getBoundingClientRect();
  const toWorld = (/** @type {number} */ cx, /** @type {number} */ cy) => {
    const r = box();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };

  // Posições ------------------------------------------------------------------------------------
  /** O lugar salvo de cada ponto ou, se ainda não tem, a arrumação automática. */
  function positions() {
    const auto = layoutGoal(goal).pos;
    const place = (/** @type {string} */ id) => {
      const a = auto.get(id) ?? { col: 0, row: 0 };
      return { x: a.col * COL, y: a.row * ROW };
    };
    /** @type {Map<string, XY>} */
    const out = new Map();
    const s0 = place(START);
    out.set(START, goal.anchors?.start ?? { x: COL - GAP.x - SIZE.start.w, y: s0.y + (SIZE.point.h - SIZE.start.h) / 2 });
    for (const p of goal.points) out.set(p.id, Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: /** @type {number} */ (p.x), y: /** @type {number} */ (p.y) } : place(p.id));
    if (goal.anchors?.end) out.set(END, goal.anchors.end);
    else {
      const s = /** @type {XY} */ (out.get(START));
      const right = goal.points.length ? Math.max(...goal.points.map((p) => /** @type {XY} */ (out.get(p.id)).x + SIZE.point.w)) : s.x + SIZE.start.w + GAP.x + SIZE.point.w;
      out.set(END, { x: right + GAP.x, y: s.y + SIZE.start.h / 2 - SIZE.end.h / 2 });
    }
    if (editing?.type === 'draft' && editing.push) {
      for (const id of editing.push.ids) {
        const p = out.get(id);
        if (p) out.set(id, { x: p.x + editing.push.dx, y: p.y + editing.push.dy });
      }
    }
    return out;
  }
  const ghostAt = () => {
    const s = boxOf(START);
    return { x: s.x + s.w + GAP.x, y: s.y + s.h / 2 - SIZE.point.h / 2 };
  };

  /** Ligações: as guardadas + as implícitas (Início → pontos soltos; fins de caminho → Chegada). */
  function edgeList() {
    const list = goal.links.map(([a, b]) => ({ a, b, stored: true }));
    for (const id of loosePoints(goal)) list.push({ a: START, b: id, stored: false });
    for (const id of st.active) if (!childrenOf(goal, id).length) list.push({ a: id, b: END, stored: false });
    return list;
  }
  const edgeClass = (/** @type {string} */ a, /** @type {string} */ b) =>
    b !== END && !st.active.has(b) ? 'is-off' : (a === START || st.done.has(a)) && (b === END ? st.reached : true) && (a === START || st.active.has(a)) ? 'is-done' : '';

  // Desenho -------------------------------------------------------------------------------------
  function nodeHtml(/** @type {string} */ id) {
    const sel = selected.has(id) ? 'is-selected' : '';
    const handles = (/** @type {string} */ what) =>
      canEdit ? SIDES.map((s) => html`<span class="gnode__handle gnode__handle--${s}" data-handle="${s}" title="${what}" aria-hidden="true">${icon('plus')}</span>`) : '';
    if (id === START) {
      return html`<div class="gnode gnode--start ${sel}" data-node="${START}" tabindex="-1" role="button" aria-label="Início do caminho">
        <span class="gnode__dot" aria-hidden="true"></span><span>Início</span>${handles('Clique para criar o primeiro passo, ou puxe até um ponto para ligar')}</div>`;
    }
    if (id === END) {
      return html`<div class="gnode gnode--end ${st.reached ? 'is-done' : ''} ${sel}" data-node="${END}" tabindex="-1" role="button" aria-label="Chegada: ${goal.done || 'sem definição'}${st.reached ? ', meta alcançada' : ''}">
        <span class="gnode__dot" aria-hidden="true">${icon(st.reached ? 'check' : 'flag')}</span>
        <span class="gnode__body"><span class="gnode__kind">${st.reached ? html`Chegada <b>Alcançada</b>` : 'Chegada'}</span><span class="gnode__title ${goal.done ? '' : 'is-empty'}">${goal.done || (canEdit ? 'Como você vai saber que chegou? Duplo clique para escrever' : 'Sem chegada definida')}</span></span></div>`;
    }
    const p = /** @type {Point} */ (pointOf(id));
    const t = taskOf(p);
    const todayKey = today();
    const state = !st.active.has(id) ? 'is-off' : st.done.has(id) ? 'is-done' : st.next.has(id) ? 'is-next' : '';
    const status = { 'is-off': 'Não seguido', 'is-done': 'Feito', 'is-next': 'Próximo', '': '' }[state];
    const ownerId = p.kind === 'step' ? t?.assigneeId ?? null : p.ownerId ?? null;
    const owner = ownerId ? ctx.members.find((m) => m.userId === ownerId)?.name ?? '' : '';
    const due = t?.dueDate ?? null;
    const glyph = state === 'is-done' ? icon('check') : p.kind === 'decision' ? html`<span class="gnode__diamond"></span>` : p.kind === 'question' ? html`<span class="gnode__q">?</span>` : '';
    return html`<div class="gnode gnode--${p.kind} ${state} ${sel} ${id === openId ? 'is-open' : ''} ${pendingTasks.has(id) ? 'is-pending' : ''} ${editing?.type === 'rename' && editing.id === id ? 'is-editing' : ''}" data-node="${id}" tabindex="-1" role="button" aria-label="${KIND_LABEL[p.kind]}: ${titleOf(p)}${status ? `, ${status.toLowerCase()}` : ''}">
      <span class="gnode__dot" aria-hidden="true">${glyph}</span>
      <span class="gnode__body">
        <span class="gnode__kind">${KIND_LABEL[p.kind]}${status ? html`<b>${status}</b>` : ''}${due ? html`<i class="${due < todayKey && state !== 'is-done' ? 'is-late' : ''}">${due === todayKey ? 'hoje' : formatDate(due)}</i>` : ''}</span>
        <span class="gnode__title">${titleOf(p)}</span>
      </span>
      ${owner ? html`<span class="gnode__who" title="${owner}">${initials(owner)}</span>` : ''}
      ${handles('Clique para criar o próximo · puxe até outro ponto para ligar')}
    </div>`;
  }

  function edgeHtml(/** @type {{ a: string, b: string, stored: boolean }} */ { a, b, stored }) {
    const c = edgeClass(a, b);
    const key = `${a}|${b}`;
    const on = selEdge === key;
    const { d } = edgeGeometry(boxOf(a), boxOf(b));
    return html`<g class="gmap__edge ${c} ${on ? 'is-selected' : ''} ${stored ? '' : 'is-implicit'}" data-edge="${key}" data-stored="${stored ? '1' : ''}" data-from="${a}" data-to="${b}">
      <path class="gmap__hit" d="${d}"></path><path class="gmap__line" d="${d}" marker-end="url(#gm-arrow${on ? '-sel' : c === 'is-done' ? '-done' : c === 'is-off' ? '-off' : ''})"></path></g>`;
  }

  function draw(/** @type {Map<string, XY> | null} */ animateFrom = null) {
    stopTween();
    st = goalState(goal, tasksOf(), today());
    pos = positions();
    for (const id of [...selected]) if (id !== START && id !== END && !pointOf(id)) selected.delete(id);
    const edges = edgeList();
    if (selEdge && !edges.some((e) => `${e.a}|${e.b}` === selEdge)) selEdge = null;
    const marker = (/** @type {string} */ id, /** @type {string} */ cls) => html`<marker id="${id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path class="gmap__arrow ${cls}" d="M0,0 L10,5 L0,10 z"></path></marker>`;
    const draft = editing?.type === 'draft' ? editing : null;
    const draftFrom = draft?.insert ? draft.insert[0] : draft?.from;
    setHtml(
      /** @type {any} */ (edgesEl),
      html`<defs>${marker('gm-arrow', '')}${marker('gm-arrow-done', 'is-done')}${marker('gm-arrow-off', 'is-off')}${marker('gm-arrow-sel', 'is-sel')}</defs>
        ${edges.map(edgeHtml)}
        ${!goal.points.length && !draft ? html`<path class="gmap__line gmap__line--ghost" d="${edgeGeometry(boxOf(START), { ...ghostAt(), ...SIZE.point }).d}"></path><path class="gmap__line gmap__line--ghost" d="${edgeGeometry({ ...ghostAt(), ...SIZE.point }, boxOf(END)).d}"></path>` : ''}
        ${draft && draftFrom ? html`<path class="gmap__temp" data-draft-edge d="${edgeGeometry(boxOf(draftFrom), { x: draft.x, y: draft.y, ...SIZE.point }).d}"></path>` : ''}
        <path class="gmap__temp" data-temp d="M0,0"></path>`,
    );
    setHtml(
      nodesEl,
      html`${nodeHtml(START)}${goal.points.map((p) => nodeHtml(p.id))}${nodeHtml(END)}
        ${!goal.points.length && canEdit && !draft
          ? html`<button type="button" class="gghost" data-ghost><span class="gghost__plus">${icon('plus')}</span><span><b>Primeiro passo</b><small>ou duplo clique em qualquer lugar</small></span></button>`
          : ''}`,
    );
    const ghost = /** @type {HTMLElement | null} */ (nodesEl.querySelector('[data-ghost]'));
    if (ghost) {
      const g = ghostAt();
      ghost.style.transform = `translate(${g.x}px, ${g.y}px)`;
    }
    placeAll();
    setView(view);
    renderScore();
    renderHints();
    renderSelbar();
    const undoBtn = /** @type {HTMLButtonElement | null} */ (map.querySelector('[data-act="undo"]'));
    const redoBtn = /** @type {HTMLButtonElement | null} */ (map.querySelector('[data-act="redo"]'));
    if (undoBtn) undoBtn.disabled = !past.length;
    if (redoBtn) redoBtn.disabled = !future.length;
    if (openId && (openId === START || pointOf(openId))) {
      const a = document.activeElement;
      const typing = a?.closest('.gpanel') && (a.matches('input:not([type=checkbox]):not([type=radio]), textarea') || (a.matches('select') && Date.now() - pickingAt < 10_000));
      if (!typing) panel(openId);
    }
    if (animateFrom) tween(animateFrom);
  }

  function placeNode(/** @type {HTMLElement} */ el) {
    const p = pos.get(/** @type {string} */ (el.dataset.node));
    if (p) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }
  function placeAll() {
    for (const el of nodesEl.querySelectorAll('[data-node]')) placeNode(/** @type {HTMLElement} */ (el));
  }
  /** Redesenha as linhas (só as de `ids`, se vier). @param {Set<string> | null} [ids] */
  function updateEdges(ids = null) {
    for (const g of edgesEl.querySelectorAll('[data-from]')) {
      const el = /** @type {HTMLElement} */ (/** @type {unknown} */ (g));
      const a = /** @type {string} */ (el.dataset.from);
      const b = /** @type {string} */ (el.dataset.to);
      if (ids && !ids.has(a) && !ids.has(b)) continue;
      const { d } = edgeGeometry(boxOf(a), boxOf(b));
      for (const path of g.querySelectorAll('path')) path.setAttribute('d', d);
    }
  }

  // Animação curta quando muitos pontos mudam de lugar (organizar, desfazer, abrir espaço).
  let tweenRaf = 0;
  /** @type {Map<string, XY> | null} */
  let tweenTo = null;
  function stopTween() {
    if (!tweenRaf) return;
    cancelAnimationFrame(tweenRaf);
    tweenRaf = 0;
    if (tweenTo) pos = tweenTo;
    tweenTo = null;
  }
  function tween(/** @type {Map<string, XY>} */ from) {
    if (calm()) return;
    const to = new Map(pos);
    const moved = [...to.keys()].filter((id) => {
      const a = from.get(id);
      const b = to.get(id);
      return a && b && (a.x !== b.x || a.y !== b.y);
    });
    if (!moved.length) return;
    tweenTo = to;
    const t0 = performance.now();
    const frame = (/** @type {number} */ now) => {
      const t = Math.min(1, (now - t0) / 240);
      const e = 1 - (1 - t) ** 3;
      for (const id of moved) {
        const a = /** @type {XY} */ (from.get(id));
        const b = /** @type {XY} */ (to.get(id));
        pos.set(id, { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e });
      }
      placeAll();
      updateEdges();
      placeSelbar();
      if (t < 1) tweenRaf = requestAnimationFrame(frame);
      else (tweenRaf = 0), (tweenTo = null);
    };
    frame(t0);
  }

  function setView(/** @type {{ x: number, y: number, k: number }} */ v) {
    view = v;
    world.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    map.style.backgroundPosition = `${v.x}px ${v.y}px`;
    map.style.backgroundSize = `${24 * v.k}px ${24 * v.k}px`;
    zoomLabel.textContent = `${Math.round(v.k * 100)}%`;
    map.classList.toggle('is-far', v.k < 0.72); // de longe, o cartão mostra só o título, maior
    placeSelbar();
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify(v));
    } catch { /* sem memória da aba */ }
  }
  function zoomAt(/** @type {number} */ k, /** @type {number} */ cx, /** @type {number} */ cy) {
    const nk = clamp(k, 0.2, 2.5);
    const w = toWorld(cx, cy);
    const r = box();
    setView({ k: nk, x: cx - r.left - w.x * nk, y: cy - r.top - w.y * nk });
  }
  const center = () => {
    const r = box();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  function fit() {
    const r = box();
    if (!r.width) return;
    const ids = allIds();
    const xs = ids.flatMap((id) => [boxOf(id).x, boxOf(id).x + sizeOf(id).w]);
    const ys = ids.flatMap((id) => [boxOf(id).y, boxOf(id).y + sizeOf(id).h]);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = clamp(Math.min((r.width - 140) / (maxX - minX || 1), (r.height - 170) / (maxY - minY || 1)), 0.35, 1.1);
    setView({ k, x: (r.width - (maxX - minX) * k) / 2 - minX * k, y: (r.height - (maxY - minY) * k) / 2 - minY * k + 12 });
  }
  function centerOn(/** @type {string} */ id) {
    const b = boxOf(id);
    const r = box();
    setView({ k: view.k, x: r.width / 2 - (b.x + b.w / 2) * view.k, y: r.height / 2 - (b.y + b.h / 2) * view.k });
  }
  /** Traz a caixa para a área visível; se o zoom estiver pequeno demais para ler, aproxima. @param {{ x: number, y: number, w: number, h: number }} b */
  function reveal(b) {
    const r = box();
    if (view.k < 0.8) {
      const k = 1;
      setView({ k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k });
      return;
    }
    const m = 80;
    const sx = b.x * view.k + view.x;
    const sy = b.y * view.k + view.y;
    let dx = 0;
    let dy = 0;
    if (sx < m) dx = m - sx;
    else if (sx + b.w * view.k > r.width - m) dx = r.width - m - (sx + b.w * view.k);
    if (sy < m + 30) dy = m + 30 - sy;
    else if (sy + b.h * view.k > r.height - m) dy = r.height - m - (sy + b.h * view.k);
    if (dx || dy) setView({ ...view, x: view.x + dx, y: view.y + dy });
  }

  // Seleção ------------------------------------------------------------------------------------
  /** Atualiza as marcas de seleção sem redesenhar tudo. */
  function refreshSel() {
    for (const el of nodesEl.querySelectorAll('[data-node]')) {
      const id = /** @type {string} */ (/** @type {HTMLElement} */ (el).dataset.node);
      el.classList.toggle('is-selected', selected.has(id));
    }
    for (const el of edgesEl.querySelectorAll('[data-edge]')) {
      const on = /** @type {HTMLElement} */ (/** @type {unknown} */ (el)).dataset.edge === selEdge;
      el.classList.toggle('is-selected', on);
      const c = el.classList.contains('is-done') ? '-done' : el.classList.contains('is-off') ? '-off' : '';
      el.querySelector('.gmap__line')?.setAttribute('marker-end', `url(#gm-arrow${on ? '-sel' : c})`);
    }
    renderSelbar();
  }
  function selectOnly(/** @type {string | null} */ id) {
    selected = new Set(id ? [id] : []);
    selEdge = null;
    if (openId && id && (id === START || pointOf(id)) && id !== openId) {
      openId = id;
      draw();
      return;
    }
    refreshSel();
  }
  const single = () => (selected.size === 1 ? /** @type {string} */ ([...selected][0]) : null);

  /** Barra de ações sobre o que está selecionado (fica acima do ponto, na tela). */
  function renderSelbar() {
    const id = single();
    const p = id ? pointOf(id) : undefined;
    /** @type {any} */
    let content = '';
    if (editing) content = '';
    else if (selEdge) {
      const stored = Boolean(edgesEl.querySelector(`[data-edge="${CSS.escape(selEdge)}"][data-stored="1"]`));
      content = canEdit
        ? html`<button type="button" class="gsel__btn" data-act="edge-insert" title="Pôr um ponto no meio (duplo clique na ligação)">${icon('plus')}<span>Ponto no meio</span></button>
            ${stored ? html`<button type="button" class="gsel__btn is-danger" data-act="edge-delete" title="Apagar ligação (Delete)">${icon('x')}<span>Apagar ligação</span></button>` : html`<span class="gsel__note">Ligação automática</span>`}`
        : '';
    } else if (selected.size > 1) {
      const n = [...selected].filter((x) => x !== START && x !== END).length;
      content = html`<span class="gsel__note">${selected.size} selecionados</span>${canEdit && n ? html`<button type="button" class="gsel__btn is-danger" data-act="delete" title="Apagar (Delete)">${icon('trash')}<span>Apagar ${n === 1 ? '1 ponto' : `${n} pontos`}</span></button>` : ''}`;
    } else if (p) {
      const t = taskOf(p);
      content = html`${canEdit
          ? html`<span class="gsel__seg" role="group" aria-label="Tipo do ponto">${KINDS.map((k) => html`<button type="button" class="gsel__kind ${p.kind === k ? 'is-on' : ''}" data-act="kind-${k}" aria-pressed="${p.kind === k ? 'true' : 'false'}" title="${KIND_LABEL[k]}">${icon(KIND_ICON[k])}<span>${KIND_LABEL[k]}</span></button>`)}</span>`
          : ''}
        ${p.kind === 'step' && t && canEdit ? html`<button type="button" class="gsel__btn ${t.status === 'done' ? 'is-on' : ''}" data-act="toggle-done" title="${t.status === 'done' ? 'Reabrir a atividade' : 'Marcar como concluída'}">${icon('check')}<span>${t.status === 'done' ? 'Concluída' : 'Concluir'}</span></button>` : ''}
        <button type="button" class="gsel__btn" data-act="details" title="Detalhes (Espaço)">${icon('panelRight')}<span>Detalhes</span></button>
        ${canEdit ? html`<button type="button" class="gsel__icon is-danger" data-act="delete" aria-label="Apagar" title="Apagar (Delete)">${icon('trash')}</button>` : ''}`;
    } else if (id === END && canEdit) content = html`<button type="button" class="gsel__btn" data-act="rename" title="Editar a chegada (Enter)">${icon('edit')}<span>Editar a chegada</span></button>`;
    else if (id === START && canEdit) content = html`<button type="button" class="gsel__btn" data-act="next" title="Novo caminho a partir do início (Tab)">${icon('plus')}<span>${childrenOf(goal, START).length + loosePoints(goal).length ? 'Novo caminho' : 'Primeiro passo'}</span></button>`;
    setHtml(selbar, content || html``);
    selbar.hidden = !content;
    placeSelbar();
  }
  function placeSelbar() {
    if (selbar.hidden) return;
    /** @type {{ x: number, y: number, w: number, h: number } | null} */
    let b = null;
    if (selEdge) {
      const [a, z] = selEdge.split('|');
      const { mid } = edgeGeometry(boxOf(a), boxOf(z));
      b = { x: mid.x, y: mid.y - 6, w: 0, h: 12 };
    } else if (selected.size) {
      const boxes = [...selected].map(boxOf);
      const x = Math.min(...boxes.map((q) => q.x));
      const y = Math.min(...boxes.map((q) => q.y));
      b = { x, y, w: Math.max(...boxes.map((q) => q.x + q.w)) - x, h: Math.max(...boxes.map((q) => q.y + q.h)) - y };
    }
    if (!b) return;
    const r = box();
    const cx = (b.x + b.w / 2) * view.k + view.x;
    const top = b.y * view.k + view.y;
    const below = top < 70;
    const y = below ? (b.y + b.h) * view.k + view.y + 12 : top - 12;
    const half = selbar.offsetWidth / 2;
    selbar.style.transform = `translate(${clamp(cx, half + 8, r.width - half - 8)}px, ${y}px) translate(-50%, ${below ? '0' : '-100%'})`;
  }

  // Salvar: fila (cada gravação espera a anterior e usa a versão que ela devolveu) e com uma pausa
  // curta, para arrastar e ajustar não virar uma gravação por movimento ---------------------------------
  let queue = Promise.resolve();
  /** @param {() => Record<string, any>} changes  calculado na hora de gravar (pega a meta mais recente) */
  function savePage(changes) {
    const run = queue.then(async () => {
      for (let tries = 0; ; tries++) {
        const c = changes();
        try {
          const r = await data.pages.save(org.id, page.id, c, page.updatedAt);
          Object.assign(page, c, { updatedAt: r.updatedAt });
          if (c.props?.goal) base = normalizeGoal(c.props.goal);
          const meta = ctx.byId.get(page.id);
          if (meta) Object.assign(meta, c, { updatedAt: r.updatedAt });
          return true;
        } catch (error) {
          // Outra pessoa salvou no meio: junta a versão dela com a sua (nada se perde) e grava de novo.
          if (/** @type {any} */ (error)?.code === 'conflict' && tries < 4 && (await adoptServer().catch(() => false))) continue;
          toastError(error);
          return false;
        }
      }
    });
    queue = run.then(() => undefined);
    return run;
  }
  let saveTimer = 0;
  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    return savePage(() => ({ props: { ...page.props, goal }, searchText: `${page.title}\n${goal.done}\n${goal.points.map((p) => p.title).join('\n')}` }));
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flushSave, 450);
  }

  // Mudanças com histórico (desfazer/refazer) ----------------------------------------------------
  /** @param {Goal} next @param {{ merge?: string, animate?: boolean }} [opts] */
  function change(next, { merge: key = '', animate = false } = {}) {
    if (next === goal) return;
    const now = Date.now();
    if (key && key === merge.key && now - merge.at < 900 && past.length) past[past.length - 1].after = next;
    else {
      past.push({ before: goal, after: next });
      if (past.length > 120) past.shift();
    }
    merge = { key, at: now };
    future.length = 0;
    apply(next, animate);
  }
  /** @param {Goal} next @param {boolean} animate */
  function apply(next, animate) {
    const prev = goal;
    const before = animate ? new Map(pos) : null;
    goal = next;
    syncTasks(prev, next);
    draw(before);
    scheduleSave();
    queueLive();
  }
  /** O histórico guarda ids de tarefas antigos: troca pelos atuais. @param {Goal} g */
  const withLiveTasks = (g) => ({ ...g, points: g.points.map((p) => (p.kind === 'step' && taskOfPoint.has(p.id) ? { ...p, taskId: taskOfPoint.get(p.id) } : p)) });
  function undo() {
    if (!past.length || !canEdit) return;
    finishEditing(false);
    snackEl.hidden = true;
    const step = /** @type {{ before: Goal, after: Goal }} */ (past.pop());
    future.push(step);
    merge = { key: '', at: 0 };
    apply(withLiveTasks(normalizeGoal(mergeGoal(step.after, step.before, goal))), true);
  }
  function redo() {
    if (!future.length || !canEdit) return;
    finishEditing(false);
    snackEl.hidden = true;
    const step = /** @type {{ before: Goal, after: Goal }} */ (future.pop());
    past.push(step);
    merge = { key: '', at: 0 };
    apply(withLiveTasks(normalizeGoal(mergeGoal(step.before, step.after, goal))), true);
  }

  // Tarefas: acompanham a meta (criar, apagar, desfazer, trocar o tipo) -----------------------------
  /** @param {Record<string, any>} t @param {Record<string, any>} changes */
  async function saveTask(t, changes) {
    const next = { ...t, ...changes };
    await data.tasks.save(org.id, /** @type {any} */ (next), t.id);
    const member = ctx.members.find((m) => m.userId === next.assigneeId);
    Object.assign(t, changes, { assigneeName: member?.name ?? '', doneAt: next.status === 'done' ? t.doneAt ?? new Date().toISOString() : null });
  }
  /** Cria a tarefa da atividade (pageId = a meta); `old` = a que foi apagada e volta igual. @param {string} title @param {Record<string, any> | null} [old] */
  async function createTask(title, old = null) {
    const input = {
      pageId: page.id, productId: page.productId ?? null, title, status: old?.status ?? 'todo', priority: old?.priority ?? null,
      description: old?.description ?? '', assigneeId: old?.assigneeId ?? null, dueDate: old?.dueDate ?? null, position: old?.position ?? Date.now() / 1000,
    };
    const id = await data.tasks.save(org.id, /** @type {any} */ (input));
    const member = ctx.members.find((m) => m.userId === input.assigneeId);
    ctx.tasks.push(/** @type {any} */ ({ ...input, id, assigneeName: member?.name ?? '', projectName: '', pageTitle: page.title, doneAt: input.status === 'done' ? old?.doneAt ?? new Date().toISOString() : null, createdAt: new Date().toISOString() }));
    return id;
  }
  let taskQueue = Promise.resolve();
  /** @param {Goal} prev @param {Goal} next */
  function syncTasks(prev, next) {
    // Nome: a tarefa acompanha o ponto (renomear no mapa, desfazer, refazer). Já na tela; grava na fila.
    const before = new Map(prev.points.map((p) => [p.id, p]));
    for (const p of next.points) {
      const t = p.kind === 'step' && before.has(p.id) && before.get(p.id)?.title !== p.title ? taskOf(p) : undefined;
      if (!t || t.title === p.title) continue;
      t.title = p.title;
      taskQueue = taskQueue.then(() => saveTask(t, { title: p.title })).catch(toastError);
    }
    const { drop, need } = taskDiff(prev, next);
    if (!drop.length && !need.length) return;
    for (const p of need) pendingTasks.add(p.id);
    taskQueue = taskQueue.then(async () => {
      for (const p of drop) {
        const t = ctx.tasks.find((x) => x.id === p.taskId);
        if (!t) continue;
        stash.set(p.id, { ...t });
        try {
          await data.tasks.remove(org.id, t.id);
          const i = ctx.tasks.indexOf(t);
          if (i >= 0) ctx.tasks.splice(i, 1);
        } catch (error) {
          toastError(error);
        }
      }
      for (const p of need) {
        try {
          const cur = pointOf(p.id);
          if (!cur || cur.kind !== 'step') continue; // já saiu de novo (desfeito antes de a tarefa nascer)
          if (cur.taskId && ctx.tasks.some((t) => t.id === cur.taskId)) continue;
          const id = await createTask(cur.title, stash.get(p.id) ?? null);
          stash.delete(p.id);
          taskOfPoint.set(p.id, id);
          if (pointOf(p.id)?.kind === 'step') goal = updatePoint(goal, p.id, { taskId: id });
          else {
            // Apagado enquanto a tarefa nascia: a tarefa sai também (e volta se desfizer).
            const t = ctx.tasks.find((x) => x.id === id);
            if (t) stash.set(p.id, { ...t });
            await data.tasks.remove(org.id, id);
            ctx.tasks.splice(ctx.tasks.findIndex((x) => x.id === id), 1);
          }
        } catch (error) {
          toastError(error);
        } finally {
          pendingTasks.delete(p.id);
        }
      }
      if (!signal.aborted) {
        if (!editing && !gesture) draw();
        scheduleSave();
      } else flushSave();
    });
  }

  // Escrever no mapa (ponto novo ou renomear) -----------------------------------------------------
  /** Lugares ocupados (para o ponto novo não cair em cima de ninguém). A Chegada sem lugar fixo
   * anda sozinha para depois do último ponto: não conta. */
  const takenBoxes = () => allIds().filter((id) => id !== END || goal.anchors?.end).map(boxOf);

  /**
   * Começa um ponto novo, escrito no próprio mapa. `from` + `side`: ao lado de um ponto (ligado a ele);
   * `insert`: no meio de uma ligação; `at`: num lugar livre do mapa (solto, sai do Início).
   * @param {{ from?: string, side?: Side, at?: XY, insert?: [string, string], kind?: PointKind }} o
   */
  function startDraft(o) {
    if (!canEdit) return;
    finishEditing(true);
    const kind = o.kind ?? 'step';
    let at = o.at ?? null;
    /** @type {{ ids: string[], dx: number, dy: number } | null} */
    let push = null;
    let from = o.from ?? null;
    if (o.insert) {
      const [a, b] = o.insert;
      const g = edgeGeometry(boxOf(a), boxOf(b));
      const ab = boxOf(a);
      const s = /** @type {Side} */ (g.from);
      at = s === 'right' ? { x: ab.x + ab.w + GAP.x, y: ab.y + ab.h / 2 - SIZE.point.h / 2 }
        : s === 'left' ? { x: ab.x - GAP.x - SIZE.point.w, y: ab.y + ab.h / 2 - SIZE.point.h / 2 }
        : s === 'bottom' ? { x: ab.x + ab.w / 2 - SIZE.point.w / 2, y: ab.y + ab.h + GAP.y }
        : { x: ab.x + ab.w / 2 - SIZE.point.w / 2, y: ab.y - GAP.y - SIZE.point.h };
      // Abre espaço: quem vem depois anda para o lado, se o novo não couber.
      const bb = boxOf(b);
      const need = s === 'right' ? at.x + SIZE.point.w + GAP.x - bb.x : s === 'left' ? bb.x + bb.w + GAP.x - at.x : s === 'bottom' ? at.y + SIZE.point.h + GAP.y - bb.y : bb.y + bb.h + GAP.y - at.y;
      if (need > 0 && (b !== END || goal.anchors?.end)) {
        const ids = b === END ? [END] : [b, ...descendants(goal, b)];
        if (b !== END && !ids.includes(END) && goal.anchors?.end && (s === 'right' ? boxOf(END).x >= bb.x : s === 'bottom' ? boxOf(END).y >= bb.y : false)) ids.push(END);
        const sign = s === 'right' || s === 'bottom' ? 1 : -1;
        push = { ids, dx: s === 'right' || s === 'left' ? sign * need : 0, dy: s === 'top' || s === 'bottom' ? sign * need : 0 };
      }
      from = null;
    } else if (!at && from) at = freeSpot(boxOf(from), o.side ?? 'right', SIZE.point, takenBoxes(), GAP);
    if (!at) {
      const [cx, cy] = center();
      const c = toWorld(cx, cy);
      // No meio da tela; se já tiver alguém ali, anda para o lado.
      at = freeSpot({ x: c.x - SIZE.point.w / 2, y: c.y - SIZE.point.h / 2 - GAP.y, w: SIZE.point.w, h: 0 }, 'bottom', SIZE.point, takenBoxes(), GAP);
    }
    const before = push ? new Map(pos) : null;
    editing = { type: 'draft', kind, x: onGrid(at.x), y: onGrid(at.y), from, insert: o.insert ?? null, push };
    selected = new Set();
    selEdge = null;
    closeMenu();
    draw(before);
    reveal({ x: editing.x, y: editing.y, ...SIZE.point });
    showEditor();
  }

  /** Renomear um ponto (ou escrever a chegada) ali mesmo. @param {string} id */
  function startRename(id) {
    if (!canEdit || id === START) return;
    if (id !== END && !pointOf(id)) return;
    finishEditing(true);
    editing = { type: 'rename', id };
    closeMenu();
    nodesEl.querySelector(`[data-node="${CSS.escape(id)}"]`)?.classList.add('is-editing');
    renderSelbar();
    reveal(boxOf(id));
    showEditor();
  }

  function showEditor() {
    editorEl?.remove();
    if (!editing) return;
    const isDraft = editing.type === 'draft';
    const id = editing.type === 'rename' ? editing.id : '';
    const isEnd = id === END;
    const p = id && !isEnd ? pointOf(id) : undefined;
    const kind = isDraft ? editing.kind : p?.kind ?? 'step';
    const value = isEnd ? goal.done : p ? titleOf(p) : '';
    const placeholder = isEnd ? 'Como você vai saber que chegou?' : ASK[kind];
    editorEl = createElement(html`<div class="gedit gedit--${isEnd ? 'end' : kind}" data-ui="editor">
      ${isDraft
        ? html`<div class="gedit__kinds" role="group" aria-label="Tipo do ponto">${KINDS.map((k) => html`<button type="button" class="gedit__kind ${k === kind ? 'is-on' : ''}" data-ekind="${k}" tabindex="-1" aria-pressed="${k === kind ? 'true' : 'false'}">${icon(KIND_ICON[k])}<span>${KIND_LABEL[k]}</span></button>`)}</div>`
        : html`<p class="gedit__label">${isEnd ? 'Chegada' : KIND_LABEL[kind]}</p>`}
      <textarea class="gedit__input" rows="2" maxlength="${isEnd ? 500 : 200}" placeholder="${placeholder}" aria-label="${placeholder}">${value}</textarea>
      <p class="gedit__hint"><kbd>Enter</kbd> salva${isEnd ? '' : html` · <kbd>Tab</kbd> cria o próximo`} · <kbd>Esc</kbd> cancela</p>
    </div>`);
    const b = isDraft ? { x: editing.x, y: editing.y, ...SIZE.point } : boxOf(id);
    editorEl.style.transform = `translate(${b.x}px, ${b.y}px)`;
    editorEl.style.width = `${b.w}px`;
    editorEl.style.minHeight = `${b.h}px`;
    world.append(editorEl);
    const input = /** @type {HTMLTextAreaElement} */ (editorEl.querySelector('textarea'));
    input.focus({ preventScroll: true });
    input.select();
    editorEl.addEventListener('pointerdown', (e) => {
      if (/** @type {HTMLElement} */ (e.target).closest('[data-ekind]')) e.preventDefault(); // não tira o foco do texto
    });
    editorEl.addEventListener('click', (e) => {
      const k = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-ekind]'));
      if (!k || editing?.type !== 'draft') return;
      editing.kind = /** @type {PointKind} */ (k.dataset.ekind);
      for (const el of editorEl?.querySelectorAll('[data-ekind]') ?? []) {
        const on = /** @type {HTMLElement} */ (el).dataset.ekind === editing.kind;
        el.classList.toggle('is-on', on);
        el.setAttribute('aria-pressed', String(on));
      }
      editorEl?.classList.remove('gedit--step', 'gedit--decision', 'gedit--question');
      editorEl?.classList.add(`gedit--${editing.kind}`);
      input.placeholder = ASK[editing.kind];
      input.focus({ preventScroll: true });
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        finishEditing(true);
        map.focus({ preventScroll: true });
      } else if (e.key === 'Tab' && !isEnd) {
        e.preventDefault();
        const made = finishEditing(true);
        if (made) startDraft({ from: made.id, side: 'right', kind: made.kind });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finishEditing(false);
        map.focus({ preventScroll: true });
      }
    });
    input.addEventListener('blur', () => {
      // Clicar fora salva (como num quadro de verdade); o atraso deixa o clique de um botão chegar antes.
      setTimeout(() => {
        if (editorEl && !editorEl.contains(document.activeElement)) finishEditing(true);
      }, 0);
    });
  }

  /**
   * Termina o que está sendo escrito: `save` grava (texto vazio num ponto novo = desiste).
   * Devolve o ponto criado/renomeado (para o Tab seguir dali).
   * @param {boolean} save @returns {{ id: string, kind: PointKind } | null}
   */
  function finishEditing(save) {
    if (!editing) return null;
    const ed = editing;
    const text = /** @type {HTMLTextAreaElement | null} */ (editorEl?.querySelector('textarea'))?.value.replace(/\s+/g, ' ').trim() ?? '';
    editing = null;
    const el = editorEl;
    editorEl = null;
    el?.remove();
    if (ed.type === 'draft') {
      if (!save || !text) {
        draw(ed.push ? new Map(pos) : null);
        return null;
      }
      /** @type {Point} */
      const point = { id: newId(), kind: ed.kind, title: text.slice(0, 200), at: new Date().toISOString(), x: ed.x, y: ed.y, ...(ed.kind === 'step' ? { taskId: null } : ed.kind === 'decision' ? { chosen: null } : { answer: '' }) };
      let next = ed.insert ? insertOnLink(goal, ed.insert[0], ed.insert[1], point) : ed.from ? addBranch(goal, ed.from, point) : { ...goal, points: [...goal.points, point] };
      if (ed.push) next = shifted(next, ed.push);
      selected = new Set([point.id]);
      if (openId) openId = point.id;
      change(next);
      return { id: point.id, kind: point.kind };
    }
    const id = ed.id;
    if (!save) {
      draw();
      return null;
    }
    if (id === END) {
      const done = text.slice(0, 500);
      if (done !== goal.done) change({ ...goal, done });
      else draw();
      return null;
    }
    const p = pointOf(id);
    if (!p) return null;
    if (!text || text === titleOf(p)) {
      draw();
      return { id, kind: p.kind };
    }
    change(updatePoint(goal, id, { title: text.slice(0, 200) }));
    return { id, kind: p.kind };
  }
  /** Grava o espaço aberto na meta. @param {Goal} g @param {{ ids: string[], dx: number, dy: number }} push */
  function shifted(g, push) {
    let next = g;
    const anchors = { ...g.anchors };
    for (const id of push.ids) {
      const b = /** @type {XY} */ (pos.get(id) ?? { x: 0, y: 0 }); // pos já tem o deslocamento (o desenho com o rascunho)
      const xy = { x: onGrid(b.x), y: onGrid(b.y) };
      if (id === END) anchors.end = xy;
      else if (id === START) anchors.start = xy;
      else next = updatePoint(next, id, xy);
    }
    return { ...next, anchors };
  }

  // Ações (botões, menu, barra da seleção e teclado usam as mesmas) ---------------------------------
  function deleteSelection() {
    if (!canEdit) return;
    if (selEdge) return removeEdge(selEdge);
    const ids = [...selected].filter((id) => id !== START && id !== END);
    if (!ids.length) return;
    if (openId && ids.includes(openId)) closePanel();
    selected = new Set();
    change(removePoints(goal, ids));
    snack(ids.length === 1 ? 'Ponto apagado.' : `${ids.length} pontos apagados.`);
  }
  function removeEdge(/** @type {string} */ key) {
    const [a, b] = key.split('|');
    if (!goal.links.some((l) => l[0] === a && l[1] === b)) return toast('Essa ligação é automática: todo ponto solto sai do Início e todo fim de caminho chega na Chegada.', 'info');
    selEdge = null;
    change(unlink(goal, a, b));
    snack('Ligação apagada.');
  }
  function organize() {
    const auto = layoutGoal(goal).pos;
    const at = (/** @type {string} */ id) => auto.get(id) ?? { col: 0, row: 0 };
    const s = at(START);
    const e = at(END);
    change(
      {
        ...goal,
        points: goal.points.map((p) => ({ ...p, x: at(p.id).col * COL, y: at(p.id).row * ROW })),
        anchors: {
          start: { x: s.col * COL + COL - GAP.x - SIZE.start.w, y: s.row * ROW + (SIZE.point.h - SIZE.start.h) / 2 },
          end: { x: e.col * COL, y: e.row * ROW - (SIZE.end.h - SIZE.point.h) / 2 },
        },
      },
      { animate: true },
    );
    setTimeout(fit, calm() ? 0 : 260);
    snack('Pontos organizados.');
  }
  async function toggleDone(/** @type {string} */ id) {
    const t = taskOf(pointOf(id));
    if (!t || !canEdit) return;
    try {
      const done = t.status !== 'done';
      await saveTask(t, { status: done ? 'done' : 'todo' });
      if (done) toast('Atividade concluída. O caminho andou.', 'success');
      draw();
    } catch (error) {
      toastError(error);
    }
  }
  /** Um ponto novo pelos botões de cima: depois do ponto selecionado, ou no meio da tela. @param {PointKind} kind */
  function addFromToolbar(kind) {
    const id = single();
    if (id && id !== END) startDraft({ from: id, side: 'right', kind });
    else startDraft({ kind });
  }

  /** @param {string} act @param {{ type: 'node', id: string } | { type: 'edge', key: string } | { type: 'empty', at: XY } | null} [target] */
  function run(act, target = null) {
    closeMenu();
    const id = target?.type === 'node' ? target.id : single();
    const [cx, cy] = center();
    if (act === 'undo') return undo();
    if (act === 'redo') return redo();
    if (act.startsWith('add-')) {
      const kind = /** @type {PointKind} */ (act.slice(4));
      if (target?.type === 'empty') return startDraft({ kind, at: { x: target.at.x - SIZE.point.w / 2, y: target.at.y - SIZE.point.h / 2 } });
      return addFromToolbar(kind);
    }
    if (act === 'zoom-in') return zoomAt(view.k * 1.2, cx, cy);
    if (act === 'zoom-out') return zoomAt(view.k / 1.2, cx, cy);
    if (act === 'zoom-reset') return zoomAt(1, cx, cy);
    if (act === 'fit') return fit();
    if (act === 'organize') return canEdit && organize();
    if (act === 'full') return toggleFull();
    if (act === 'hints' || act === 'help') return togglePop(act);
    if (act === 'select-all') {
      selected = new Set(allIds());
      selEdge = null;
      return refreshSel();
    }
    if (act === 'edge-insert' || act === 'edge-delete') {
      const key = target?.type === 'edge' ? target.key : selEdge;
      if (!key) return;
      if (act === 'edge-delete') return removeEdge(key);
      const [a, b] = key.split('|');
      return startDraft({ insert: [a, b] });
    }
    if (act === 'delete') return deleteSelection();
    if (!id) return;
    if (act === 'rename') return startRename(id);
    if (act === 'details') return id === END ? startRename(END) : open(id);
    if (act === 'next') return startDraft({ from: id, side: 'right' });
    if (act === 'toggle-done') return toggleDone(id);
    if (act.startsWith('kind-')) {
      const kind = /** @type {PointKind} */ (act.slice(5));
      const p = pointOf(id);
      if (!p || p.kind === kind || !canEdit) return;
      change(setKind(goal, id, kind));
      if (p.kind === 'step' && taskOf(p)) snack(`Virou ${KIND_LABEL[kind].toLowerCase()}. A tarefa saiu de Tarefas.`);
    }
  }

  // Menu do botão direito (no celular: segurar o dedo) ------------------------------------------------
  /** @type {HTMLElement | null} */
  let menuEl = null;
  let menuAt = 0;
  function closeMenu() {
    menuEl?.remove();
    menuEl = null;
  }
  /** @param {Element} el @param {number} cx @param {number} cy */
  function targetOf(el, cx, cy) {
    const node = /** @type {HTMLElement | null} */ (el.closest('[data-node]'));
    if (node?.dataset.node) return /** @type {const} */ ({ type: 'node', id: node.dataset.node });
    const edge = /** @type {HTMLElement | null} */ (el.closest('[data-edge]'));
    if (edge?.dataset.edge) return /** @type {const} */ ({ type: 'edge', key: edge.dataset.edge });
    return /** @type {const} */ ({ type: 'empty', at: toWorld(cx, cy) });
  }
  /** @param {number} cx @param {number} cy @param {ReturnType<typeof targetOf>} target */
  function openMenu(cx, cy, target) {
    closeMenu();
    closePops();
    finishEditing(true);
    if (target.type === 'node' && !selected.has(target.id)) selectOnly(target.id);
    if (target.type === 'edge') {
      selected = new Set();
      selEdge = target.key;
      refreshSel();
    }
    if (target.type === 'empty' && (selected.size || selEdge)) selectOnly(null);
    /** @type {({ act: string, label: string, icon: string, kbd?: string, danger?: boolean } | '-')[]} */
    const items = [];
    if (target.type === 'node') {
      const id = target.id;
      const p = pointOf(id);
      const many = selected.size > 1;
      if (many && canEdit) items.push({ act: 'delete', label: `Apagar ${[...selected].filter((x) => x !== START && x !== END).length} pontos`, icon: 'trash', kbd: 'Del', danger: true });
      else if (id === START) {
        if (canEdit) items.push({ act: 'next', label: 'Novo caminho a partir daqui', icon: 'plus', kbd: 'Tab' });
        items.push({ act: 'details', label: 'Detalhes do início', icon: 'panelRight' });
      } else if (id === END) {
        if (canEdit) items.push({ act: 'rename', label: 'Editar a chegada', icon: 'edit', kbd: 'Enter' });
      } else if (p) {
        if (canEdit) items.push({ act: 'rename', label: 'Renomear', icon: 'edit', kbd: 'Enter' });
        items.push({ act: 'details', label: 'Detalhes', icon: 'panelRight', kbd: 'Espaço' });
        if (canEdit) {
          if (p.kind === 'step' && taskOf(p)) items.push({ act: 'toggle-done', label: taskOf(p)?.status === 'done' ? 'Reabrir a atividade' : 'Concluir a atividade', icon: 'check' });
          items.push({ act: 'next', label: p.kind === 'decision' ? 'Nova opção depois daqui' : 'Novo ponto depois daqui', icon: 'plus', kbd: 'Tab' });
          items.push('-');
          for (const k of KINDS) if (k !== p.kind) items.push({ act: `kind-${k}`, label: `Virar ${KIND_LABEL[k].toLowerCase()}`, icon: KIND_ICON[k] });
          items.push('-');
          items.push({ act: 'delete', label: 'Apagar', icon: 'trash', kbd: 'Del', danger: true });
        }
      }
    } else if (target.type === 'edge') {
      if (canEdit) {
        items.push({ act: 'edge-insert', label: 'Pôr um ponto no meio', icon: 'plus' });
        const [a, b] = target.key.split('|');
        if (goal.links.some((l) => l[0] === a && l[1] === b)) items.push({ act: 'edge-delete', label: 'Apagar a ligação', icon: 'x', kbd: 'Del', danger: true });
      }
    } else {
      if (canEdit) {
        for (const k of KINDS) items.push({ act: `add-${k}`, label: `Nova ${KIND_LABEL[k].toLowerCase()} aqui`, icon: KIND_ICON[k] });
        items.push('-');
        items.push({ act: 'organize', label: 'Organizar os pontos', icon: 'workflow' });
      }
      items.push({ act: 'fit', label: 'Mostrar o caminho inteiro', icon: 'scan', kbd: '0' });
      items.push({ act: 'select-all', label: 'Selecionar tudo', icon: 'checkSquare', kbd: 'Ctrl+A' });
    }
    while (items[items.length - 1] === '-') items.pop();
    if (!items.length) return;
    menuEl = createElement(html`<div class="gmenu" data-ui role="menu">${items.map((it) =>
      it === '-' ? html`<hr class="gmenu__sep">` : html`<button type="button" role="menuitem" class="gmenu__item ${it.danger ? 'is-danger' : ''}" data-mact="${it.act}">${icon(it.icon)}<span>${it.label}</span>${it.kbd ? html`<kbd>${it.kbd}</kbd>` : ''}</button>`)}</div>`);
    map.append(menuEl);
    const r = box();
    const w = menuEl.offsetWidth;
    const h = menuEl.offsetHeight;
    menuEl.style.transform = `translate(${clamp(cx - r.left, 8, r.width - w - 8)}px, ${clamp(cy - r.top, 8, r.height - h - 8)}px)`;
    menuAt = Date.now();
    const first = /** @type {HTMLElement | null} */ (menuEl.querySelector('button'));
    first?.focus({ preventScroll: true });
    menuEl.addEventListener('click', (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-mact]'));
      if (b?.dataset.mact) run(b.dataset.mact, target);
    });
    menuEl.addEventListener('keydown', (e) => {
      const items2 = /** @type {HTMLElement[]} */ ([...(menuEl?.querySelectorAll('button') ?? [])]);
      const i = items2.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items2[(i + (e.key === 'ArrowDown' ? 1 : -1) + items2.length) % items2.length]?.focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        map.focus({ preventScroll: true });
      }
    });
  }

  // Dicas e ajuda (balões que abrem e fecham) ------------------------------------------------------
  function closePops() {
    for (const el of map.querySelectorAll('.gpop')) /** @type {HTMLElement} */ (el).hidden = true;
  }
  function togglePop(/** @type {string} */ which) {
    const el = /** @type {HTMLElement} */ (map.querySelector(which === 'hints' ? '[data-hints]' : '[data-help]'));
    const show = el.hidden;
    closePops();
    el.hidden = !show;
  }

  let snackTimer = 0;
  function snack(/** @type {string} */ text) {
    clearTimeout(snackTimer);
    setHtml(snackEl, html`<span>${text}</span>${canEdit && past.length ? html`<button type="button" class="gsnack__undo" data-act="undo">${icon('undo')}<span>Desfazer</span></button>` : ''}`);
    snackEl.hidden = false;
    snackTimer = window.setTimeout(() => (snackEl.hidden = true), 5000);
  }

  function renderScore() {
    setHtml(
      /** @type {HTMLElement} */ (main.querySelector('[data-score]')),
      html`<div class="gbar__pct"><strong class="mono">${st.progress.pct}%</strong><small>${st.reached ? 'meta alcançada' : `${st.progress.done} de ${st.progress.total} no caminho`}</small></div>
        <progress class="meter ${st.reached ? 'is-full' : ''}" value="${st.progress.done}" max="${Math.max(1, st.progress.total)}" aria-label="Progresso da meta"></progress>`,
    );
  }
  function renderHints() {
    const btn = /** @type {HTMLElement} */ (map.querySelector('[data-hints-btn]'));
    const pop = /** @type {HTMLElement} */ (map.querySelector('[data-hints]'));
    btn.hidden = !st.hints.length;
    setHtml(btn, html`${icon('lightbulb')}<span>Vale pensar</span><b>${st.hints.length}</b>`);
    if (!st.hints.length) pop.hidden = true;
    setHtml(
      pop,
      html`<p class="gpop__title">${icon('lightbulb')}<span>Vale pensar</span></p>
        <ul class="gpop__list">${st.hints.map((h) => html`<li>${h.pointId ? html`<button type="button" class="link-strong" data-go="${h.pointId}">${h.text}</button>` : h.text}</li>`)}</ul>`,
    );
  }

  function toggleFull(/** @type {boolean} */ on = !goalEl.classList.contains('is-full')) {
    const before = box();
    goalEl.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('goal-full', on);
    const btn = /** @type {HTMLElement} */ (map.querySelector('[data-full]'));
    setHtml(btn, html`${icon(on ? 'minimize' : 'maximize')}`);
    btn.title = on ? 'Sair da tela cheia (F)' : 'Tela cheia (F)';
    btn.setAttribute('aria-label', on ? 'Sair da tela cheia' : 'Tela cheia');
    // Mantém o mesmo centro na tela.
    const after = box();
    setView({ ...view, x: view.x + (after.width - before.width) / 2, y: view.y + (after.height - before.height) / 2 });
    map.focus({ preventScroll: true });
  }

  // Painel do ponto (o mesmo painel lateral das tarefas) -------------------------------------------
  function closePanel() {
    if (!openId) return;
    openId = null;
    const el = document.querySelector('.gpanel');
    el?.classList.remove('is-open');
    setTimeout(() => el?.remove(), 200);
    map.querySelector('.gnode.is-open')?.classList.remove('is-open');
  }
  const open = (/** @type {string} */ id) => {
    if (id === END) return startRename(END);
    selected = new Set([id]);
    selEdge = null;
    openId = id;
    draw();
  };

  /** @param {string} id */
  function panel(id) {
    const s = st;
    const p = pointOf(id);
    const t = taskOf(p);
    const isStart = id === START;
    const kind = p?.kind;
    const options = p ? childrenOf(goal, p.id).map(pointOf).filter(Boolean) : [];
    const targets = p && canEdit ? joinTargets(goal, p.id) : [];
    const status = isStart ? '' : !s.active.has(id) ? 'Caminho não seguido' : s.done.has(id) ? 'Concluído' : s.next.has(id) ? 'Próximo passo' : 'Mais à frente';
    const el = createElement(html`<aside class="tp gpanel" role="dialog" aria-label="${isStart ? 'Início do caminho' : `${KIND_LABEL[/** @type {PointKind} */ (kind)]}: ${titleOf(p)}`}" tabindex="-1">
      <header class="tp__head">
        <span class="gpanel__kind gpanel__kind--${isStart ? 'start' : kind}">${isStart ? 'Início' : KIND_LABEL[/** @type {PointKind} */ (kind)]}${status ? html`<small>${status}</small>` : ''}</span>
        <span class="tp__tools">
          ${canEdit && !isStart ? html`<button type="button" class="icon-btn" data-g="delete" aria-label="Apagar este ponto" title="Apagar este ponto">${icon('trash')}</button>` : ''}
          <button type="button" class="icon-btn" data-g="close" aria-label="Fechar">${icon('x')}</button>
        </span>
      </header>
      ${isStart
        ? html`<p class="gpanel__lead">O começo do caminho. Daqui saem os primeiros passos; um caminho novo daqui corre em paralelo.</p>`
        : html`<textarea class="tp__title" name="title" rows="1" maxlength="200" ${dis}>${titleOf(p)}</textarea>`}
      ${p && canEdit
        ? html`<div class="gpanel__kinds" role="group" aria-label="Tipo do ponto">${KINDS.map((k) => html`<button type="button" class="gsel__kind ${kind === k ? 'is-on' : ''}" data-g-kind="${k}" aria-pressed="${kind === k ? 'true' : 'false'}">${icon(KIND_ICON[k])}<span>${KIND_LABEL[k]}</span></button>`)}</div>`
        : ''}
      ${kind === 'step'
        ? t
          ? html`<div class="gpanel__section">
              <label class="gpanel__check"><input type="checkbox" name="done" ${t.status === 'done' ? html`checked` : ''} ${dis}><span>${t.status === 'done' ? 'Concluída' : 'Marcar como concluída'}</span></label>
              <dl class="props">
                <div><dt>${icon('user')}Responsável</dt><dd><select class="input input--sm" name="assigneeId" ${dis}><option value="">—</option>${ctx.members.map((m) => html`<option value="${m.userId}" ${t.assigneeId === m.userId ? html`selected` : ''}>${m.name}</option>`)}</select></dd></div>
                <div><dt>${icon('calendar')}Prazo</dt><dd><input class="input input--sm" type="date" name="dueDate" value="${t.dueDate ?? ''}" ${dis}></dd></div>
              </dl>
              <button type="button" class="btn btn--ghost btn--sm" data-g="open-task">${icon('panelRight')}<span>Abrir a tarefa completa</span></button>
            </div>`
          : pendingTasks.has(id)
            ? html`<p class="muted gpanel__section">Criando a tarefa…</p>`
            : html`<div class="notice notice--warn">A tarefa desta atividade foi apagada.${canEdit ? html` <button type="button" class="link-action" data-g="recreate">Recriar a tarefa</button>` : ''}</div>`
        : ''}
      ${kind === 'decision'
        ? html`<div class="gpanel__section">
            <p class="gpanel__label">Caminhos possíveis</p>
            ${options.length
              ? html`<div class="gpanel__options">${options.map((o) => html`<label class="choice"><input type="radio" name="chosen" value="${/** @type {Point} */ (o).id}" ${p?.chosen === /** @type {Point} */ (o).id ? html`checked` : ''} ${dis}><span>${titleOf(o)}<small>${p?.chosen === /** @type {Point} */ (o).id ? 'O caminho escolhido' : 'Escolher este caminho'}</small></span></label>`)}</div>
                ${p?.chosen && canEdit ? html`<button type="button" class="btn btn--ghost btn--sm" data-g="reopen">${icon('refresh')}<span>Reabrir a decisão</span></button>` : ''}`
              : html`<p class="muted">Adicione as opções abaixo: cada uma vira um caminho.</p>`}
          </div>`
        : ''}
      ${kind === 'question'
        ? html`<label class="field gpanel__section"><span class="field__label">Conclusão</span>
            <textarea class="input" name="answer" rows="4" maxlength="2000" placeholder="O que você concluiu? Com a conclusão escrita, a dúvida fica resolvida." ${dis}>${p?.answer ?? ''}</textarea></label>`
        : ''}
      ${kind === 'decision' || kind === 'question'
        ? html`<dl class="props gpanel__section"><div><dt>${icon('user')}Quem resolve</dt><dd><select class="input input--sm" name="ownerId" ${dis}>${memberOptions(ctx, p?.ownerId, '—')}</select></dd></div></dl>`
        : ''}
      ${canEdit
        ? html`<div class="gpanel__section">
            <p class="gpanel__label">${kind === 'decision' ? 'Nova opção' : isStart && childrenOf(goal, START).length ? 'Novo caminho a partir do início' : 'Depois daqui'}</p>
            <div class="gpanel__add">
              ${KINDS.map((k) => html`<button type="button" class="btn btn--secondary btn--sm" data-g-add="${k}">${icon(KIND_ICON[k])}<span>${KIND_LABEL[k]}</span></button>`)}
            </div>
            ${targets.length
              ? html`<label class="field"><span class="field__label">Ou ligar a um ponto à frente</span>
                  <select class="input input--sm" name="join"><option value="">Escolha…</option>${targets.map((x) => html`<option value="${x.id}">${KIND_LABEL[x.kind]}: ${short(titleOf(x))}</option>`)}</select></label>`
              : ''}
          </div>`
        : ''}
    </aside>`);
    const old = document.querySelector('.tp');
    const wasOpen = old?.classList.contains('gpanel') && old.classList.contains('is-open');
    old?.remove();
    document.body.append(el);
    if (wasOpen) el.classList.add('is-open');
    else requestAnimationFrame(() => el.classList.add('is-open'));

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closePanel();
        map.focus({ preventScroll: true });
      }
    });
    el.addEventListener('click', async (e) => {
      const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-g], [data-g-add], [data-g-kind]'));
      if (!b) return;
      if (b.dataset.gAdd) return startDraft({ from: id, side: 'right', kind: /** @type {PointKind} */ (b.dataset.gAdd) });
      if (b.dataset.gKind) return run(`kind-${b.dataset.gKind}`, { type: 'node', id });
      const what = b.dataset.g;
      if (what === 'close') return closePanel();
      if (what === 'open-task' && t) {
        openId = null; // o painel da tarefa toma o lugar; redesenhar não pode trocá-lo de volta
        return taskPanel(t, ctx, { save: saveTask, onChange: draw, projectOfTask: () => null });
      }
      if (what === 'reopen' && p) return change(updatePoint(goal, p.id, { chosen: null }));
      if (what === 'recreate' && p) {
        try {
          const tid = await createTask(p.title);
          taskOfPoint.set(p.id, tid);
          goal = updatePoint(goal, p.id, { taskId: tid });
          draw();
          scheduleSave();
        } catch (error) {
          toastError(error);
        }
        return;
      }
      if (what === 'delete' && p) {
        selected = new Set([p.id]);
        return deleteSelection();
      }
    });
    el.addEventListener('change', async (e) => {
      const f = /** @type {HTMLInputElement} */ (e.target);
      try {
        if (f.name === 'title' && p) {
          const title = f.value.replace(/\s+/g, ' ').trim().slice(0, 200);
          if (!title) return;
          change(updatePoint(goal, p.id, { title }));
        } else if (f.name === 'done' && t) {
          await saveTask(t, { status: f.checked ? 'done' : 'todo' });
          if (f.checked) toast('Atividade concluída. O caminho andou.', 'success');
          draw();
        } else if ((f.name === 'assigneeId' || f.name === 'dueDate') && t) {
          await saveTask(t, { [f.name]: f.value || null });
          draw();
        } else if (f.name === 'ownerId' && p) {
          change(updatePoint(goal, p.id, { ownerId: f.value || null }));
        } else if (f.name === 'chosen' && p) {
          change(updatePoint(goal, p.id, { chosen: f.value }));
        } else if (f.name === 'answer' && p) {
          change(updatePoint(goal, p.id, { answer: f.value.trim() }));
          if (f.value.trim()) toast('Conclusão registrada. A dúvida está resolvida.', 'success');
        } else if (f.name === 'join' && p && f.value) {
          change(joinTo(goal, p.id, f.value));
        }
      } catch (error) {
        toastError(error);
      }
    });
  }

  // Gestos no mapa ------------------------------------------------------------------------------
  /** @type {any} */
  let gesture = null;
  /** @type {Map<number, XY>} */
  const pointers = new Map();
  let pressTimer = 0;
  let lastUp = { key: '', t: 0, x: 0, y: 0 };
  /** Duplo clique/toque feito à mão (a captura do ponteiro atrapalha o dblclick do navegador). */
  function isDouble(/** @type {string} */ key, /** @type {PointerEvent} */ e) {
    const now = performance.now();
    const yes = key === lastUp.key && now - lastUp.t < 400 && Math.hypot(e.clientX - lastUp.x, e.clientY - lastUp.y) < 10;
    lastUp = yes ? { key: '', t: 0, x: 0, y: 0 } : { key, t: now, x: e.clientX, y: e.clientY };
    return yes;
  }
  const temp = () => /** @type {SVGPathElement} */ (edgesEl.querySelector('[data-temp]'));
  const nodeAt = (/** @type {number} */ x, /** @type {number} */ y) => /** @type {HTMLElement | null} */ (document.elementFromPoint(x, y)?.closest('[data-node]') ?? null);
  const clearTargets = () => {
    for (const el of nodesEl.querySelectorAll('.is-target, .is-invalid')) el.classList.remove('is-target', 'is-invalid');
  };
  /** Pode ligar from → to? Devolve o motivo quando não pode. */
  function linkProblem(/** @type {string} */ from, /** @type {string} */ to) {
    if (to === from || to === START) return 'self';
    if (to === END) return childrenOf(goal, from).length ? 'end-busy' : 'end';
    if (goal.links.some((l) => l[0] === from && l[1] === to)) return 'exists';
    if (ancestors(goal, from).has(to)) return 'cycle';
    return '';
  }
  function drawGuides(/** @type {{ x1: number, y1: number, x2: number, y2: number }[]} */ guides) {
    setHtml(/** @type {any} */ (guidesEl), html`${guides.map((g) => html`<line x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}"></line>`)}`);
  }

  map.addEventListener('pointerdown', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (menuEl && !menuEl.contains(target)) closeMenu();
    if (target.closest('[data-ui]')) return;
    if (!target.closest('.gpop')) closePops();
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    if (editing) finishEditing(true);
    stopTween();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      map.setPointerCapture(e.pointerId);
    } catch { /* o ponteiro já saiu */ }
    clearTimeout(pressTimer);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (gesture?.kind === 'node' && gesture.moved) draw();
      gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...view } };
      return;
    }
    map.focus({ preventScroll: true });
    const node = /** @type {HTMLElement | null} */ (target.closest('[data-node]'));
    const handle = /** @type {HTMLElement | null} */ (target.closest('[data-handle]'));
    const edge = /** @type {HTMLElement | null} */ (target.closest('[data-edge]'));
    const ghost = target.closest('[data-ghost]');
    const base = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    if (e.pointerType === 'touch') {
      pressTimer = window.setTimeout(() => {
        if (!gesture || gesture.moved || pointers.size !== 1) return;
        gesture = null;
        map.classList.remove('is-panning', 'is-dragging', 'is-linking');
        openMenu(base.sx, base.sy, targetOf(target, base.sx, base.sy));
      }, 520);
    }
    if (e.button === 1) gesture = { kind: 'pan', ...base, moved: true };
    else if (ghost) gesture = { kind: 'ghost', ...base };
    else if (node && handle && canEdit) gesture = { kind: 'link', from: node.dataset.node, side: handle.dataset.handle, ...base };
    else if (node) {
      const id = /** @type {string} */ (node.dataset.node);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      let toggled = false;
      if (additive) {
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        selEdge = null;
        toggled = true;
        refreshSel();
      } else if (!selected.has(id)) selectOnly(id);
      const ids = selected.has(id) ? [...selected] : [];
      gesture = { kind: 'node', id, ids, origin: new Map(ids.map((x) => [x, { ...(pos.get(x) ?? { x: 0, y: 0 }) }])), toggled, ...base };
    } else if (edge?.dataset.edge) gesture = { kind: 'edge', key: edge.dataset.edge, ...base };
    else if (e.shiftKey) gesture = { kind: 'marquee', keep: new Set(selected), ...base };
    else gesture = { kind: 'pan', ...base };
  }, { signal });

  map.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (pointers.size !== 2) return;
      const [a, b] = [...pointers.values()];
      const r = box();
      const k = clamp(g.k * (Math.hypot(a.x - b.x, a.y - b.y) / (g.d || 1)), 0.2, 2.5);
      const wx = (g.mid.x - r.left - g.view.x) / g.view.k;
      const wy = (g.mid.y - r.top - g.view.y) / g.view.k;
      setView({ k, x: (a.x + b.x) / 2 - r.left - wx * k, y: (a.y + b.y) / 2 - r.top - wy * k });
      return;
    }
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return;
      g.moved = true;
      clearTimeout(pressTimer);
      if (g.kind === 'edge' || g.kind === 'ghost') Object.assign(g, { kind: 'pan' }); // arrastar daqui move o mapa
      if (g.kind === 'node' && (!canEdit || !g.ids.length)) Object.assign(g, { kind: 'none' });
      if (g.kind === 'node') {
        map.classList.add('is-dragging');
        selbar.hidden = true;
      }
      if (g.kind === 'link') map.classList.add('is-linking');
      if (g.kind === 'pan') map.classList.add('is-panning');
      if (g.kind === 'marquee') marqueeEl.hidden = false;
    }
    if (g.kind === 'pan') setView({ ...view, x: g.vx + dx, y: g.vy + dy });
    else if (g.kind === 'node') {
      const o = /** @type {XY} */ (g.origin.get(g.id));
      const raw = { x: o.x + dx / view.k, y: o.y + dy / view.k, ...sizeOf(g.id) };
      let mx = raw.x;
      let my = raw.y;
      /** @type {{ x1: number, y1: number, x2: number, y2: number }[]} */
      let guides = [];
      if (!e.altKey) {
        const moving = new Set(g.ids);
        const snap = snapBox(raw, allIds().filter((x) => !moving.has(x)).map((x) => boxOf(x)), 7 / view.k);
        guides = snap.guides;
        mx = guides.some((q) => q.x1 === q.x2) ? snap.x : onGrid(raw.x);
        my = guides.some((q) => q.y1 === q.y2) ? snap.y : onGrid(raw.y);
      }
      const ddx = mx - o.x;
      const ddy = my - o.y;
      for (const id of g.ids) {
        const p0 = /** @type {XY} */ (g.origin.get(id));
        pos.set(id, { x: p0.x + ddx, y: p0.y + ddy });
        const el = /** @type {HTMLElement | null} */ (nodesEl.querySelector(`[data-node="${CSS.escape(id)}"]`));
        if (el) placeNode(el);
      }
      updateEdges(new Set(g.ids));
      drawGuides(guides);
      queuePos(g.ids);
    } else if (g.kind === 'link') {
      const w = toWorld(e.clientX, e.clientY);
      clearTargets();
      const over = nodeAt(e.clientX, e.clientY);
      const to = over?.dataset.node;
      const problem = to ? linkProblem(g.from, to) : '';
      if (over && to && problem !== 'self') over.classList.add(problem && problem !== 'end' ? 'is-invalid' : 'is-target');
      temp().setAttribute('d', edgeGeometry(boxOf(g.from), over && to && !problem ? boxOf(to) : { x: w.x, y: w.y, w: 0, h: 0 }).d);
    } else if (g.kind === 'marquee') {
      const r = box();
      const x = Math.min(e.clientX, g.sx) - r.left;
      const y = Math.min(e.clientY, g.sy) - r.top;
      const w = Math.abs(dx);
      const h = Math.abs(dy);
      marqueeEl.style.transform = `translate(${x}px, ${y}px)`;
      marqueeEl.style.width = `${w}px`;
      marqueeEl.style.height = `${h}px`;
      const a = { x: (x - view.x) / view.k, y: (y - view.y) / view.k };
      const b = { x: (x + w - view.x) / view.k, y: (y + h - view.y) / view.k };
      selected = new Set(g.keep);
      for (const id of allIds()) {
        const q = boxOf(id);
        if (q.x < b.x && q.x + q.w > a.x && q.y < b.y && q.y + q.h > a.y) selected.add(id);
      }
      selEdge = null;
      refreshSel();
    }
  }, { signal });

  const endGesture = (/** @type {PointerEvent} */ e) => {
    pointers.delete(e.pointerId);
    clearTimeout(pressTimer);
    const g = gesture;
    if (g?.kind === 'pinch') {
      if (pointers.size < 2) gesture = null;
      return;
    }
    gesture = null;
    map.classList.remove('is-panning', 'is-dragging', 'is-linking');
    marqueeEl.hidden = true;
    drawGuides([]);
    if (!g) return;
    if (e.type === 'pointercancel') {
      if (g.kind === 'node' && g.moved) draw();
      if (g.kind === 'link') (temp().setAttribute('d', 'M0,0'), clearTargets());
      return;
    }
    if (g.kind === 'pan' || g.kind === 'none') {
      if (!g.moved) {
        if (isDouble('empty', e) && canEdit) {
          const w = toWorld(e.clientX, e.clientY);
          return startDraft({ at: { x: w.x - SIZE.point.w / 2, y: w.y - SIZE.point.h / 2 } });
        }
        if (selected.size || selEdge || openId) {
          closePanel();
          selectOnly(null);
        }
      }
      return;
    }
    if (g.kind === 'ghost') return startDraft({ from: START, at: ghostAt() });
    if (g.kind === 'marquee') {
      renderSelbar();
      return;
    }
    if (g.kind === 'edge') {
      if (isDouble(`edge:${g.key}`, e) && canEdit) {
        const [a, b] = g.key.split('|');
        return startDraft({ insert: [a, b] });
      }
      selected = new Set();
      selEdge = g.key;
      refreshSel();
      return;
    }
    if (g.kind === 'node') {
      if (g.moved) {
        const anchors = { ...goal.anchors };
        let next = goal;
        for (const id of g.ids) {
          const p = /** @type {XY} */ (pos.get(id));
          const xy = { x: Math.round(p.x), y: Math.round(p.y) };
          if (id === START) anchors.start = xy;
          else if (id === END) anchors.end = xy;
          else next = updatePoint(next, id, xy);
        }
        change({ ...next, anchors });
        return;
      }
      if (isDouble(`node:${g.id}`, e)) return startRename(g.id);
      if (!g.toggled) selectOnly(g.id);
      return;
    }
    if (g.kind === 'link') {
      temp().setAttribute('d', 'M0,0');
      clearTargets();
      if (!g.moved) return startDraft({ from: g.from, side: g.side });
      const to = nodeAt(e.clientX, e.clientY)?.dataset.node;
      if (to) {
        const problem = linkProblem(g.from, to);
        if (problem === 'self') return;
        if (problem === 'end') return toast('Pronto: todo fim de caminho já chega na Chegada sozinho.', 'success');
        if (problem === 'end-busy') return toast('Este ponto continua em outro ponto; a Chegada recebe só os fins de caminho.', 'info');
        if (problem === 'exists') return toast('Essa ligação já existe.', 'info');
        if (problem === 'cycle') return toast('Essa ligação faria o caminho andar em círculo.', 'danger');
        selected = new Set();
        selEdge = `${g.from}|${to}`;
        change(joinTo(goal, g.from, to));
        return;
      }
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (!under || !map.contains(under) || under.closest('[data-ui]')) return;
      const w = toWorld(e.clientX, e.clientY);
      startDraft({ from: g.from, at: { x: w.x - SIZE.point.w / 2, y: w.y - SIZE.point.h / 2 } });
    }
  };
  map.addEventListener('pointerup', endGesture, { signal });
  map.addEventListener('pointercancel', endGesture, { signal });

  map.addEventListener('contextmenu', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.closest('textarea, input')) return;
    e.preventDefault();
    if (t.closest('[data-ui]') || Date.now() - menuAt < 600) return;
    openMenu(e.clientX, e.clientY, targetOf(t, e.clientX, e.clientY));
  }, { signal });

  // Roda do mouse = zoom; trackpad (dois dedos) = mover; Ctrl/pinça no trackpad = zoom.
  map.addEventListener('wheel', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('.gpop, .gmenu, .gedit')) return;
    e.preventDefault();
    closeMenu();
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
    const mouseWheel = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(dy) >= 40 && Number.isInteger(dy));
    if (e.ctrlKey || e.metaKey || mouseWheel) zoomAt(view.k * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
    else setView({ ...view, x: view.x - e.deltaX, y: view.y - dy });
  }, { passive: false, signal });

  map.addEventListener('click', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    const go = /** @type {HTMLElement | null} */ (t.closest('[data-go]'));
    if (go?.dataset.go) {
      closePops();
      open(go.dataset.go);
      requestAnimationFrame(() => centerOn(/** @type {string} */ (go.dataset.go)));
      return;
    }
    const b = /** @type {HTMLElement | null} */ (t.closest('[data-act]'));
    if (b?.dataset.act && !(/** @type {HTMLButtonElement} */ (b).disabled)) run(b.dataset.act);
  }, { signal });

  // Teclado: vale com o foco no mapa (ou em lugar nenhum); escrevendo num campo, o campo manda.
  document.addEventListener('keydown', (e) => {
    if (!map.isConnected || document.querySelector('dialog[open]')) return;
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.closest?.('input, textarea, select, [contenteditable="true"], .gmenu')) return;
    const inMap = map.contains(t) || t === document.body || t === document.documentElement;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z' && (inMap || goalEl.contains(t))) {
      e.preventDefault();
      return e.shiftKey ? redo() : undo();
    }
    if (mod && key === 'y' && (inMap || goalEl.contains(t))) {
      e.preventDefault();
      return redo();
    }
    if (!inMap) return;
    const id = single();
    const onControl = Boolean(t.closest?.('button, a, [data-ui]'));
    if (mod && key === 'a') {
      e.preventDefault();
      return run('select-all');
    }
    if (mod) return;
    if (e.key === 'Escape') {
      if (menuEl) return closeMenu();
      if ([...map.querySelectorAll('.gpop')].some((x) => !(/** @type {HTMLElement} */ (x).hidden))) return closePops();
      if (selected.size || selEdge || openId) {
        closePanel();
        return selectOnly(null);
      }
      if (goalEl.classList.contains('is-full')) return toggleFull(false);
      return;
    }
    if (onControl && ['Delete', 'Backspace', 'Enter', ' ', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && canEdit && (selected.size || selEdge)) {
      e.preventDefault();
      return deleteSelection();
    }
    if ((e.key === 'Enter' || e.key === 'F2') && id) {
      e.preventDefault();
      return id === START ? open(START) : startRename(id);
    }
    if (e.key === ' ' && id) {
      e.preventDefault();
      return run('details');
    }
    if (e.key === 'Tab' && id && id !== END && canEdit) {
      e.preventDefault();
      return startDraft({ from: id, side: 'right' });
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? 48 : GRID;
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[/** @type {'ArrowLeft'} */ (e.key)] ?? [0, 0];
      if (selected.size && canEdit) {
        const anchors = { ...goal.anchors };
        let next = goal;
        for (const sid of selected) {
          const p = boxOf(sid);
          const xy = { x: p.x + dx * step, y: p.y + dy * step };
          if (sid === START) anchors.start = xy;
          else if (sid === END) anchors.end = xy;
          else next = updatePoint(next, sid, xy);
        }
        return change({ ...next, anchors }, { merge: 'nudge' });
      }
      return setView({ ...view, x: view.x - dx * 80, y: view.y - dy * 80 });
    }
    const [cx, cy] = center();
    if (e.key === '+' || e.key === '=') zoomAt(view.k * 1.2, cx, cy);
    else if (e.key === '-' || e.key === '_') zoomAt(view.k / 1.2, cx, cy);
    else if (e.key === '0') fit();
    else if (key === 'f') toggleFull();
    else if (e.key === '?') togglePop('help');
  }, { signal });

  // Cabeçalho -----------------------------------------------------------------------------------
  main.addEventListener('change', async (e) => {
    const f = /** @type {HTMLInputElement} */ (e.target);
    if (f.name === 'goal-owner') change({ ...goal, ownerId: f.value || null });
    if (f.name === 'goal-title') {
      const title = f.value.trim().slice(0, 200) || 'Meta sem nome';
      if (await savePage(() => ({ title }))) document.title = `${title} · Metas — DUMTech Master`;
    }
    if (f.name === 'goal-project') {
      const changes = fromProjectValue(f.value);
      if (!(await savePage(() => changes))) return;
      // As tarefas da meta seguem o projeto de cliente: Tarefas, Projetos e Hoje mostram o projeto certo.
      try {
        for (const t of ctx.tasks.filter((x) => x.pageId === page.id && (x.productId ?? null) !== changes.productId)) await saveTask(t, { productId: changes.productId });
        toast(changes.productId || changes.parentId ? 'Meta ligada ao projeto.' : 'A meta ficou sem projeto.', 'success');
      } catch (error) {
        toastError(error);
      }
    }
  }, { signal });
  main.addEventListener('keydown', (e) => {
    const f = /** @type {HTMLElement} */ (e.target);
    if (f.matches('.gbar__title') && e.key === 'Enter') {
      e.preventDefault();
      /** @type {HTMLInputElement} */ (f).blur();
    }
  }, { signal });
  main.addEventListener('click', async (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-g="delete-goal"], [data-g="restore-goal"]'));
    if (!b) return;
    if (b.dataset.g === 'restore-goal') {
      try {
        await data.pages.archive(org.id, page.id, false);
        toast('Meta restaurada.', 'success');
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      } catch (error) {
        toastError(error);
      }
      return;
    }
    const openTasks = ctx.tasks.filter((t) => t.pageId === page.id && t.status !== 'done');
    let alsoTasks = false;
    const ok = await openDialog({
      title: 'Excluir esta meta?',
      body: html`<p class="dialog__text">A meta vai para a Lixeira do Caderno e dá para restaurar de lá.</p>
        ${openTasks.length ? html`<label class="checkbox"><input type="checkbox" name="tasks" checked><span>Apagar também ${openTasks.length === 1 ? 'a tarefa em aberto' : `as ${openTasks.length} tarefas em aberto`} desta meta</span></label>` : ''}`,
      submitLabel: 'Excluir meta',
      danger: true,
      onSubmit: (f) => {
        alsoTasks = f.get('tasks') === 'on';
      },
    }).catch((error) => (toastError(error), false));
    if (!ok) return;
    try {
      if (saveTimer) await flushSave();
      if (alsoTasks) for (const t of openTasks) await data.tasks.remove(org.id, t.id);
      await data.pages.archive(org.id, page.id, true);
      document.querySelector('.gpanel')?.remove();
      toast('Meta excluída. Ela fica na Lixeira do Caderno.', 'success');
      location.hash = '#/workspace/metas';
    } catch (error) {
      toastError(error);
    }
  }, { signal });

  // Tempo real ----------------------------------------------------------------------------------------
  // 1) Sala da meta: bolinhas de quem está vendo; cada mudança no mapa vai direto para as outras telas
  //    (~0,1 s) e, arrastando, o ponto anda na tela do outro junto com o seu mouse.
  // 2) Quando alguém salva ou mexe numa tarefa da meta, as outras telas leem o servidor e juntam.
  // Juntar é item por item (mergeGoal): cada um mexe no que quiser ao mesmo tempo, sem trava nem diálogo.
  const viewersEl = /** @type {HTMLElement} */ (main.querySelector('[data-viewers]'));
  const meName = ctx.members.find((m) => m.userId === ctx.user?.id)?.name || ctx.user?.name || 'Você';
  const room = data.pages.room(org.id, page.id, { id: ctx.user?.id ?? '', name: meName }, {
    onViewers: (vs) => drawViewers(viewersEl, vs, ctx.user?.id ?? ''),
    onMessage: (m) => onLive(m),
  });
  const busyNow = () => Boolean(editing || gesture);
  let liveSendTimer = 0;
  let liveSentAt = 0;
  function queueLive() {
    if (!canEdit || liveSendTimer) return;
    liveSendTimer = window.setTimeout(sendLive, Math.max(0, 80 - (Date.now() - liveSentAt)));
  }
  function sendLive() {
    liveSendTimer = 0;
    liveSentAt = Date.now();
    if (signal.aborted || stableKey(goal) === stableKey(shared)) return;
    room.send({ t: 'goal', from: meName, goal });
    shared = goal;
  }
  /** Arrastando: as posições vão a cada ~50 ms (só a vista; a meta vai ao soltar). @type {Set<string>} */
  const posIds = new Set();
  let posTimer = 0;
  function queuePos(/** @type {string[]} */ ids) {
    if (!canEdit) return;
    for (const id of ids) posIds.add(id);
    posTimer ||= window.setTimeout(() => {
      posTimer = 0;
      const at = [...posIds].map((id) => [id, Math.round(pos.get(id)?.x ?? 0), Math.round(pos.get(id)?.y ?? 0)]);
      posIds.clear();
      if (!signal.aborted && at.length) room.send({ t: 'pos', from: meName, at });
    }, 50);
  }
  /** Junta a meta que chegou com a desta tela e redesenha se mudou. @param {Goal} theirs @param {Goal} from  o estado em comum */
  function takeGoal(theirs, from) {
    const merged = normalizeGoal(mergeGoal(from, goal, theirs));
    if (stableKey(merged) === stableKey(goal)) return merged;
    const before = new Map(pos);
    goal = merged;
    for (const pt of goal.points) if (pt.taskId) taskOfPoint.set(pt.id, pt.taskId);
    draw(before);
    return merged;
  }
  /** @type {Goal | null} meta que chegou enquanto você arrastava ou escrevia: entra quando terminar */
  let waiting = null;
  let waitTimer = 0;
  function takeLive(/** @type {Goal} */ theirs) {
    if (busyNow()) {
      waiting = theirs;
      waitTimer ||= window.setTimeout(function retry() {
        waitTimer = 0;
        if (signal.aborted || !waiting) return;
        if (busyNow()) waitTimer = window.setTimeout(retry, 200);
        else takeLive(/** @type {Goal} */ (waiting));
      }, 200);
      return;
    }
    waiting = null;
    const merged = takeGoal(theirs, shared);
    shared = theirs;
    if (stableKey(merged) !== stableKey(theirs)) queueLive(); // você tem algo que os outros ainda não têm
  }
  /** Chegou o que outra pessoa mexeu agora. @param {any} m */
  function onLive(m) {
    if (signal.aborted || !m || typeof m !== 'object') return;
    if (m.t === 'goal' && m.goal && typeof m.goal === 'object') return takeLive(normalizeGoal(m.goal));
    if (m.t === 'pos' && Array.isArray(m.at)) {
      const mine = gesture?.kind === 'node' ? new Set(gesture.ids) : new Set();
      const moved = new Set();
      for (const [id, x, y] of m.at) {
        if (typeof id !== 'string' || !Number.isFinite(x) || !Number.isFinite(y) || mine.has(id) || !pos.has(id)) continue;
        pos.set(id, { x, y });
        const el = /** @type {HTMLElement | null} */ (nodesEl.querySelector(`[data-node="${CSS.escape(id)}"]`));
        if (el) placeNode(el);
        moved.add(id);
      }
      if (moved.size) updateEdges(moved);
    }
  }
  const taskSig = (/** @type {any[]} */ ts) => ts.filter((t) => t.pageId === page.id).map((t) => `${t.id}:${t.status}:${t.title}:${t.assigneeId}:${t.dueDate}`).sort().join('|');
  let lastTaskSig = taskSig(ctx.tasks);
  /** As tarefas lidas vieram de antes de algo que esta tela gravou: lê de novo logo depois. */
  let tasksStale = false;
  /** Lê a meta (e, se pedir, as tarefas) do servidor e junta com a desta tela. Devolve se conseguiu ler. */
  async function adoptServer(withTasks = false) {
    data.cache?.clear?.();
    const writes = data.cache?.writes?.() ?? 0;
    const [fresh, freshTasks] = await Promise.all([data.pages.get(org.id, page.id), withTasks ? data.tasks.list(org.id).catch(() => null) : null]);
    if (signal.aborted || !fresh) return false;
    tasksStale = Boolean(freshTasks) && (data.cache?.writes?.() ?? 0) !== writes;
    if (freshTasks && !tasksStale) {
      mergeById(ctx.tasks, freshTasks); // as mesmas tarefas, atualizadas: o painel aberto continua nelas
      syncTaskPanel();
    }
    page.updatedAt = fresh.updatedAt;
    page.props = fresh.props;
    page.productId = fresh.productId;
    if (fresh.title !== page.title) {
      page.title = fresh.title;
      const titleInput = /** @type {HTMLInputElement | null} */ (main.querySelector('[name="goal-title"]'));
      if (titleInput && document.activeElement !== titleInput) titleInput.value = fresh.title;
      const meta = ctx.byId.get(page.id);
      if (meta) meta.title = fresh.title;
      ctx.refreshNav();
    }
    const projectSel = /** @type {HTMLSelectElement | null} */ (main.querySelector('[name="goal-project"]'));
    if (projectSel && document.activeElement !== projectSel) projectSel.value = projectValue(ctx, page);
    const theirs = normalizeGoal(fresh.props.goal);
    const merged = takeGoal(theirs, base);
    base = theirs;
    shared = theirs;
    if (stableKey(merged) !== stableKey(theirs)) queueLive(); // o que só esta tela tem segue para as outras
    const sig = taskSig(ctx.tasks);
    if (sig !== lastTaskSig) {
      lastTaskSig = sig;
      draw(); // atividade concluída, renomeada ou com outro responsável
    }
    return true;
  }
  let liveTimer = 0;
  let retries = 0;
  const stopLive = data.pages.live(org.id, (ev) => {
    if (ev.beat || (ev.table === 'pages' && (ev.id !== page.id || ev.event === 'DELETE'))) return; // outra página: a árvore é cuidada pelo índice
    clearTimeout(liveTimer);
    retries = 0;
    liveTimer = window.setTimeout(async function tryAdopt() {
      if (signal.aborted) return;
      if (busyNow()) {
        liveTimer = window.setTimeout(tryAdopt, 400); // você está arrastando ou escrevendo: logo depois
        return;
      }
      await queue; // a sua gravação em andamento termina primeiro
      await adoptServer(true).catch(() => false);
      if (tasksStale && ++retries < 5) liveTimer = window.setTimeout(tryAdopt, 400);
    }, 300);
  });

  // Saindo da meta: grava o que faltava e limpa o que ficou fora do mapa.
  signal.addEventListener('abort', () => {
    if (saveTimer) flushSave();
    if (liveSendTimer) sendLive();
    clearTimeout(liveSendTimer);
    clearTimeout(posTimer);
    clearTimeout(waitTimer);
    clearTimeout(liveTimer);
    stopLive();
    room.stop();
    document.querySelector('.gpanel')?.remove();
    document.documentElement.classList.remove('goal-full');
    clearTimeout(snackTimer);
    stopTween();
  });
  window.addEventListener('pagehide', () => saveTimer && flushSave(), { signal });

  document.title = `${page.title || 'Meta'} · Metas — DUMTech Master`;
  draw();
  if (!hadView) requestAnimationFrame(fit);
}
