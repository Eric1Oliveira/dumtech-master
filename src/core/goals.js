// Metas do Caderno (DUMTech Path): o caminho até um objetivo, guardado nas propriedades da página
// (props.goal). Pontos: atividade (é uma tarefa de verdade), decisão (abre caminhos) e dúvida
// (fecha com uma conclusão). O caminho só anda para frente; todo fim de ramo ativo chega na meta.
// Funções puras: a tela só desenha o que sai daqui.

/** @typedef {'step' | 'decision' | 'question'} PointKind */
/**
 * @typedef {Object} Point
 * @property {string} id
 * @property {PointKind} kind
 * @property {string} title
 * @property {string | null} [taskId]   atividade: a tarefa do Caderno (status, responsável, prazo moram lá)
 * @property {string} [answer]          dúvida: a conclusão
 * @property {string | null} [chosen]   decisão: o caminho escolhido (id do ponto seguinte)
 * @property {string | null} [ownerId]  decisão/dúvida: quem resolve (na atividade, o responsável é o da tarefa)
 * @property {number} [x]               posição no mapa (canto superior esquerdo); sem ela, a arrumação automática decide
 * @property {number} [y]
 * @property {string} at                criado em (ISO)
 */
/** @typedef {{ x: number, y: number }} XY */
/** @typedef {{ done: string, ownerId: string | null, points: Point[], links: [string, string][], anchors: { start?: XY, end?: XY } }} Goal */
/** @typedef {{ status: string, title: string, dueDate: string | null, assigneeId?: string | null }} TaskLike */

export const START = 'start';
export const END = 'end';
export const KIND_LABEL = /** @type {const} */ ({ step: 'Atividade', decision: 'Decisão', question: 'Dúvida' });

/** @param {Partial<Goal> | null | undefined} raw @returns {Goal} */
export function normalizeGoal(raw) {
  const points = Array.isArray(raw?.points) ? raw.points.filter((p) => p && typeof p.id === 'string' && KIND_LABEL[p.kind]) : [];
  const ids = new Set([START, ...points.map((p) => p.id)]);
  const links = Array.isArray(raw?.links) ? raw.links.filter((l) => Array.isArray(l) && ids.has(l[0]) && ids.has(l[1]) && l[0] !== l[1]) : [];
  const xy = (/** @type {any} */ v) => (v && Number.isFinite(v.x) && Number.isFinite(v.y) ? { x: v.x, y: v.y } : undefined);
  const anchors = { start: xy(raw?.anchors?.start), end: xy(raw?.anchors?.end) };
  return { done: typeof raw?.done === 'string' ? raw.done : '', ownerId: typeof raw?.ownerId === 'string' ? raw.ownerId : null, points, links: /** @type {[string, string][]} */ (links), anchors };
}

export const newId = () => (globalThis.crypto?.randomUUID?.() ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

const childrenOf = (/** @type {Goal} */ g, /** @type {string} */ id) => g.links.filter((l) => l[0] === id).map((l) => l[1]);
const parentsOf = (/** @type {Goal} */ g, /** @type {string} */ id) => g.links.filter((l) => l[1] === id).map((l) => l[0]);
/** Pontos soltos (ninguém antes): saem do Início. @param {Goal} g */
export const loosePoints = (g) => g.points.filter((p) => !g.links.some((l) => l[1] === p.id)).map((p) => p.id);

/** Todos os pontos que vêm antes (para não fechar um ciclo). @param {Goal} g @param {string} id */
export function ancestors(g, id) {
  const seen = new Set();
  const stack = [id];
  while (stack.length) for (const p of parentsOf(g, /** @type {string} */ (stack.pop()))) if (!seen.has(p)) (seen.add(p), stack.push(p));
  return seen;
}

/**
 * Estado do caminho: o que está feito, o que é o próximo passo, o que ficou num caminho não seguido,
 * o progresso (só o caminho ativo conta) e o que vale pensar. Nunca decide nada pela pessoa.
 * @param {Goal} g @param {Map<string, TaskLike>} tasks @param {string} todayKey
 */
export function goalState(g, tasks, todayKey) {
  const byId = new Map(g.points.map((p) => [p.id, p]));
  /** @param {Point} p */
  const isDone = (p) =>
    p.kind === 'step' ? tasks.get(p.taskId ?? '')?.status === 'done'
    : p.kind === 'decision' ? Boolean(p.chosen && childrenOf(g, p.id).includes(p.chosen))
    : Boolean(p.answer?.trim());
  // Caminho ativo: do início, seguindo só o escolhido nas decisões já tomadas.
  const active = new Set();
  const queue = [START];
  while (queue.length) {
    const id = /** @type {string} */ (queue.shift());
    const p = byId.get(id);
    const next = p?.kind === 'decision' && isDone(p) ? [/** @type {string} */ (p.chosen)] : id === START ? [...childrenOf(g, id), ...loosePoints(g)] : childrenOf(g, id);
    for (const c of next) if (!active.has(c) && byId.has(c)) (active.add(c), queue.push(c));
  }
  const done = new Set(g.points.filter(isDone).map((p) => p.id));
  const ready = (/** @type {string} */ id) => parentsOf(g, id).filter((x) => x === START || active.has(x)).every((x) => x === START || done.has(x));
  const next = new Set([...active].filter((id) => !done.has(id) && ready(id)));
  const total = active.size;
  const doneActive = [...active].filter((id) => done.has(id)).length;
  const reached = total > 0 && doneActive === total;

  /** @type {{ text: string, pointId: string | null }[]} */
  const hints = [];
  const name = (/** @type {Point} */ p) => `“${(p.kind === 'step' ? tasks.get(p.taskId ?? '')?.title : null) || p.title}”`;
  if (!g.done.trim()) hints.push({ text: 'Escreva como você vai saber que chegou. Sem isso, a meta não tem chegada.', pointId: null });
  if (!g.points.length) hints.push({ text: 'Comece pelo primeiro passo: o que dá para fazer agora?', pointId: null });
  for (const id of next) {
    const p = /** @type {Point} */ (byId.get(id));
    if (p.kind === 'decision') hints.push({ text: `A decisão ${name(p)} está segurando o caminho. Vale decidir antes de seguir.`, pointId: id });
  }
  for (const id of active) {
    const p = /** @type {Point} */ (byId.get(id));
    if (done.has(id)) continue;
    const days = Math.floor((Date.parse(todayKey) - Date.parse(p.at.slice(0, 10))) / 864e5);
    if (p.kind === 'question' && days >= 3) hints.push({ text: `A dúvida ${name(p)} está sem conclusão há ${days} dias.`, pointId: id });
    if (p.kind === 'step' && p.taskId && !tasks.has(p.taskId)) hints.push({ text: `A tarefa de ${name(p)} foi apagada. Recrie ou tire o ponto do caminho.`, pointId: id });
    const due = tasks.get(p.taskId ?? '')?.dueDate;
    if (p.kind === 'step' && due && due < todayKey) hints.push({ text: `A atividade ${name(p)} passou do prazo.`, pointId: id });
  }
  return { isDone, done, active, next, reached, progress: { done: doneActive, total, pct: total ? Math.round((doneActive / total) * 100) : 0 }, hints: hints.slice(0, 3) };
}

/**
 * Posição automática (a pessoa nunca arruma nada à mão): colunas pela distância até o início,
 * linhas pelos ramos; o primeiro filho continua na linha do pai, os outros vão para baixo.
 * @param {Goal} g
 * @returns {{ pos: Map<string, { col: number, row: number }>, cols: number, rows: number }}
 */
export function layoutGoal(g) {
  const ids = [START, ...g.points.map((p) => p.id)];
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const [, to] of g.links) indeg.set(to, (indeg.get(to) ?? 0) + 1);
  // Pontos soltos (sem ninguém antes) saem do início.
  const kids = (/** @type {string} */ id) => {
    const list = childrenOf(g, id);
    const p = g.points.find((x) => x.id === id);
    if (p?.kind === 'decision' && p.chosen) list.sort((a, b) => (a === p.chosen ? -1 : b === p.chosen ? 1 : 0));
    return id === START ? [...list, ...g.points.filter((x) => (indeg.get(x.id) ?? 0) === 0).map((x) => x.id)] : list;
  };
  const col = new Map([[START, 0]]);
  const order = [];
  const remaining = new Map(indeg);
  const queue = [START];
  for (const p of g.points) if ((indeg.get(p.id) ?? 0) === 0) remaining.set(p.id, 1);
  while (queue.length) {
    const id = /** @type {string} */ (queue.shift());
    order.push(id);
    for (const c of kids(id)) {
      col.set(c, Math.max(col.get(c) ?? 0, (col.get(id) ?? 0) + 1));
      remaining.set(c, (remaining.get(c) ?? 1) - 1);
      if ((remaining.get(c) ?? 0) <= 0) queue.push(c);
    }
  }
  /** @type {Map<number, Set<number>>} */
  const used = new Map();
  const take = (/** @type {number} */ c, /** @type {number} */ want) => {
    const set = used.get(c) ?? new Set();
    let r = want;
    while (set.has(r)) r++;
    set.add(r);
    used.set(c, set);
    return r;
  };
  const row = new Map([[START, take(0, 0)]]);
  for (const id of order) {
    let first = true;
    for (const c of kids(id)) {
      if (row.has(c)) continue;
      row.set(c, take(col.get(c) ?? 1, first ? (row.get(id) ?? 0) : (row.get(id) ?? 0) + 1));
      first = false;
    }
  }
  const cols = Math.max(0, ...col.values()) + 1;
  /** @type {Map<string, { col: number, row: number }>} */
  const pos = new Map(order.map((id) => [id, { col: col.get(id) ?? 0, row: row.get(id) ?? 0 }]));
  pos.set(END, { col: cols, row: 0 });
  return { pos, cols: cols + 1, rows: Math.max(0, ...[...pos.values()].map((p) => p.row)) + 1 };
}

// Mudanças (devolvem uma meta nova) -------------------------------------------------------------

/** Ponto novo logo depois de `afterId`: quem vinha depois passa a vir depois do novo. @param {Goal} g @param {string} afterId @param {Point} point */
export function insertAfter(g, afterId, point) {
  const outs = g.links.filter((l) => l[0] === afterId).map((l) => l[1]);
  const links = g.links.filter((l) => l[0] !== afterId);
  links.push([afterId, point.id], ...outs.map((to) => /** @type {[string, string]} */ ([point.id, to])));
  return { ...g, points: [...g.points, point], links };
}

/** Caminho novo saindo de `fromId` (opção de uma decisão, ou um ramo paralelo). @param {Goal} g @param {string} fromId @param {Point} point */
export const addBranch = (g, fromId, point) => ({ ...g, points: [...g.points, point], links: [...g.links, [fromId, point.id]] });

/** Junta caminhos: depois de `from` vem `to` (recusa se fechar um ciclo). @param {Goal} g @param {string} from @param {string} to */
export function joinTo(g, from, to) {
  if (from === to || ancestors(g, from).has(to) || g.links.some((l) => l[0] === from && l[1] === to)) return g;
  return { ...g, links: [...g.links, [from, to]] };
}

/** Pontos para onde dá para juntar a partir de `from` (à frente, sem ciclo). @param {Goal} g @param {string} from */
export const joinTargets = (g, from) => {
  const back = ancestors(g, from);
  const direct = new Set(childrenOf(g, from));
  return g.points.filter((p) => p.id !== from && !back.has(p.id) && !direct.has(p.id));
};

/** Tira o ponto e religa quem vinha antes a quem vinha depois. @param {Goal} g @param {string} id */
export function removePoint(g, id) {
  const ins = parentsOf(g, id);
  const outs = childrenOf(g, id);
  const links = g.links.filter((l) => l[0] !== id && l[1] !== id);
  for (const a of ins) for (const b of outs) if (!links.some((l) => l[0] === a && l[1] === b)) links.push([a, b]);
  const points = g.points.filter((p) => p.id !== id).map((p) => (p.chosen === id ? { ...p, chosen: null } : p));
  return { ...g, points, links };
}

/** Desfaz a ligação a → b (se era o caminho escolhido da decisão, ela volta a ficar aberta). @param {Goal} g @param {string} a @param {string} b */
export function unlink(g, a, b) {
  const links = g.links.filter((l) => !(l[0] === a && l[1] === b));
  const points = g.points.map((p) => (p.id === a && p.chosen === b ? { ...p, chosen: null } : p));
  return { ...g, points, links };
}

/** @param {Goal} g @param {string} id @param {Partial<Point>} changes */
export const updatePoint = (g, id, changes) => ({ ...g, points: g.points.map((p) => (p.id === id ? { ...p, ...changes } : p)) });

/** Tira vários pontos de uma vez (cada um religa quem vinha antes a quem vinha depois). @param {Goal} g @param {Iterable<string>} ids */
export const removePoints = (g, ids) => [...ids].reduce((acc, id) => removePoint(acc, id), g);

/** Todos os pontos que vêm depois de `id`. @param {Goal} g @param {string} id */
export function descendants(g, id) {
  const seen = new Set();
  const stack = [id];
  while (stack.length) for (const c of childrenOf(g, /** @type {string} */ (stack.pop()))) if (!seen.has(c)) (seen.add(c), stack.push(c));
  return seen;
}

/**
 * Põe `point` no meio da ligação a → b. As ligações implícitas também valem: Início → ponto solto
 * (o novo fica solto e vem antes dele) e fim de caminho → Chegada (o novo vira o fim).
 * @param {Goal} g @param {string} a @param {string} b @param {Point} point
 */
export function insertOnLink(g, a, b, point) {
  const points = [...g.points.map((p) => (p.id === a && p.chosen === b ? { ...p, chosen: point.id } : p)), point];
  if (b === END) return { ...g, points, links: [...g.links, [a, point.id]] };
  const stored = g.links.some((l) => l[0] === a && l[1] === b);
  const links = g.links.filter((l) => !(l[0] === a && l[1] === b));
  if (stored || a !== START) links.push([a, point.id]);
  links.push([point.id, b]);
  return { ...g, points, links: /** @type {[string, string][]} */ (links) };
}

/**
 * Troca o tipo do ponto. A atividade perde a tarefa ao virar outra coisa (a tela apaga a tarefa e
 * guarda para desfazer); decisão e dúvida começam em aberto.
 * @param {Goal} g @param {string} id @param {PointKind} kind
 */
export function setKind(g, id, kind) {
  return {
    ...g,
    points: g.points.map((p) => {
      if (p.id !== id || p.kind === kind) return p;
      const { id: pid, title, at, x, y, ownerId } = p;
      return { id: pid, title, at, x, y, ownerId, kind, ...(kind === 'step' ? { taskId: null } : kind === 'decision' ? { chosen: null } : { answer: '' }) };
    }),
  };
}

/**
 * O que muda nas tarefas entre duas versões da meta (criar, apagar, desfazer, trocar tipo):
 * `drop` = atividades que deixaram de existir (a tarefa sai); `need` = atividades que acabaram de
 * aparecer (a tarefa entra). Uma atividade antiga cuja tarefa foi apagada em outro lugar não entra
 * em `need`: quem apagou decidiu.
 * @param {Goal} prev @param {Goal} next
 */
export function taskDiff(prev, next) {
  const before = new Map(prev.points.filter((p) => p.kind === 'step').map((p) => [p.id, p]));
  const after = new Map(next.points.filter((p) => p.kind === 'step').map((p) => [p.id, p]));
  return {
    drop: [...before.values()].filter((p) => !after.has(p.id) && p.taskId),
    need: [...after.values()].filter((p) => !before.has(p.id)),
  };
}

// Geometria do mapa (mundo em px; caixas pelo canto superior esquerdo) ----------------------------

/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
/** @typedef {'left' | 'right' | 'top' | 'bottom'} Side */

const f1 = (/** @type {number} */ n) => n.toFixed(1);
/** Ponto no meio do lado da caixa. @param {Box} b @param {Side} s */
export const sidePoint = (b, s) =>
  s === 'left' ? { x: b.x, y: b.y + b.h / 2 } : s === 'right' ? { x: b.x + b.w, y: b.y + b.h / 2 } : s === 'top' ? { x: b.x + b.w / 2, y: b.y } : { x: b.x + b.w / 2, y: b.y + b.h };
const NORMAL = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

/**
 * Linha de `a` até `b` pelos lados que se olham: lado a lado sai pela direita/esquerda, um em cima
 * do outro sai por baixo/cima. `b` com w = h = 0 é um ponto solto (arrastando uma ligação).
 * @param {Box} a @param {Box} b
 * @returns {{ d: string, mid: { x: number, y: number }, from: Side, to: Side }}
 */
export function edgeGeometry(a, b) {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  const gapX = Math.abs(dx) - (a.w + b.w) / 2;
  const gapY = Math.abs(dy) - (a.h + b.h) / 2;
  /** @type {[Side, Side]} */
  const [from, to] = gapX >= gapY ? (dx >= 0 ? ['right', 'left'] : ['left', 'right']) : dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
  const p0 = sidePoint(a, from);
  const raw = b.w || b.h ? sidePoint(b, to) : { x: b.x, y: b.y };
  const [nx, ny] = NORMAL[to];
  const p3 = b.w || b.h ? { x: raw.x + nx * 5, y: raw.y + ny * 5 } : raw; // a ponta da seta encosta sem entrar
  const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const k = Math.min(160, Math.max(36, dist * 0.42));
  const p1 = { x: p0.x + NORMAL[from][0] * k, y: p0.y + NORMAL[from][1] * k };
  const p2 = { x: p3.x + nx * k, y: p3.y + ny * k };
  const mid = { x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8, y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8 };
  return { d: `M${f1(p0.x)},${f1(p0.y)} C${f1(p1.x)},${f1(p1.y)} ${f1(p2.x)},${f1(p2.y)} ${f1(p3.x)},${f1(p3.y)}`, mid, from, to };
}

/**
 * Alinhamento ao arrastar: se a caixa passa perto (até `tol`) da borda ou do centro de outra, encaixa
 * e devolve as guias para desenhar.
 * @param {Box} box @param {Box[]} others @param {number} tol
 * @returns {{ x: number, y: number, guides: { x1: number, y1: number, x2: number, y2: number }[] }}
 */
export function snapBox(box, others, tol) {
  let best = { dx: Infinity, dy: Infinity, ox: /** @type {Box | null} */ (null), oy: /** @type {Box | null} */ (null), gx: 0, gy: 0 };
  const xs = (/** @type {Box} */ b) => [b.x, b.x + b.w / 2, b.x + b.w];
  const ys = (/** @type {Box} */ b) => [b.y, b.y + b.h / 2, b.y + b.h];
  for (const o of others) {
    xs(box).forEach((v, i) => {
      const d = xs(o)[i] - v;
      if (Math.abs(d) <= tol && Math.abs(d) < Math.abs(best.dx)) best = { ...best, dx: d, ox: o, gx: xs(o)[i] };
    });
    ys(box).forEach((v, i) => {
      const d = ys(o)[i] - v;
      if (Math.abs(d) <= tol && Math.abs(d) < Math.abs(best.dy)) best = { ...best, dy: d, oy: o, gy: ys(o)[i] };
    });
  }
  const x = box.x + (best.ox ? best.dx : 0);
  const y = box.y + (best.oy ? best.dy : 0);
  const guides = [];
  if (best.ox) guides.push({ x1: best.gx, y1: Math.min(y, best.ox.y) - 16, x2: best.gx, y2: Math.max(y + box.h, best.ox.y + best.ox.h) + 16 });
  if (best.oy) guides.push({ x1: Math.min(x, best.oy.x) - 16, y1: best.gy, x2: Math.max(x + box.w, best.oy.x + best.oy.w) + 16, y2: best.gy });
  return { x, y, guides };
}

/**
 * Lugar livre para um ponto novo ao lado de `from` (na direção `side`); se estiver ocupado,
 * desce (ou vai para a direita, quando cresce para cima/baixo) até achar espaço.
 * @param {Box} from @param {Side} side @param {{ w: number, h: number }} size @param {Box[]} taken
 */
export function freeSpot(from, side, size, taken, gap = { x: 72, y: 44 }) {
  const c = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  let x = side === 'right' ? from.x + from.w + gap.x : side === 'left' ? from.x - gap.x - size.w : c.x - size.w / 2;
  let y = side === 'bottom' ? from.y + from.h + gap.y : side === 'top' ? from.y - gap.y - size.h : c.y - size.h / 2;
  const hits = () => taken.some((b) => x < b.x + b.w + 16 && x + size.w + 16 > b.x && y < b.y + b.h + 12 && y + size.h + 12 > b.y);
  for (let i = 0; i < 40 && hits(); i++) {
    if (side === 'left' || side === 'right') y += size.h + gap.y / 2;
    else x += size.w + gap.x / 2;
  }
  return { x, y };
}

/** A página é uma meta? @param {{ kind?: string, props?: Record<string, any> } | null | undefined} p */
export const isGoalPage = (p) => Boolean(p && p.kind === 'page' && p.props && typeof p.props.goal === 'object' && p.props.goal);

/**
 * Resumo de cada meta ativa (lista de Metas, Início do Caderno e Hoje): progresso e os próximos passos
 * com quem resolve. Em andamento primeiro; dentro disso, a mexida mais recente.
 * @template {{ id: string, kind: string, title: string, props: Record<string, any>, archivedAt: string | null, updatedAt: string }} P
 * @param {P[]} pages @param {Map<string, TaskLike>} tasks @param {string} todayKey
 */
export function summarizeGoals(pages, tasks, todayKey) {
  return pages
    .filter((p) => !p.archivedAt && isGoalPage(p))
    .map((page) => {
      const goal = normalizeGoal(page.props.goal);
      const state = goalState(goal, tasks, todayKey);
      const next = [...state.next].map((id) => /** @type {Point} */ (goal.points.find((x) => x.id === id))).map((x) => {
        const t = x.kind === 'step' ? tasks.get(x.taskId ?? '') : undefined;
        return { id: x.id, kind: x.kind, title: t?.title || x.title, ownerId: t ? t.assigneeId ?? null : x.ownerId ?? null, dueDate: t?.dueDate ?? null };
      });
      return { page, goal, state, next };
    })
    .sort((a, b) => Number(a.state.reached) - Number(b.state.reached) || b.page.updatedAt.localeCompare(a.page.updatedAt));
}

export { childrenOf, parentsOf };
