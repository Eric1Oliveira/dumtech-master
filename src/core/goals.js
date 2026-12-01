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
 * @property {string} at                criado em (ISO)
 */
/** @typedef {{ done: string, ownerId: string | null, points: Point[], links: [string, string][] }} Goal */
/** @typedef {{ status: string, title: string, dueDate: string | null, assigneeId?: string | null }} TaskLike */

export const START = 'start';
export const END = 'end';
export const KIND_LABEL = /** @type {const} */ ({ step: 'Atividade', decision: 'Decisão', question: 'Dúvida' });

/** @param {Partial<Goal> | null | undefined} raw @returns {Goal} */
export function normalizeGoal(raw) {
  const points = Array.isArray(raw?.points) ? raw.points.filter((p) => p && typeof p.id === 'string' && KIND_LABEL[p.kind]) : [];
  const ids = new Set([START, ...points.map((p) => p.id)]);
  const links = Array.isArray(raw?.links) ? raw.links.filter((l) => Array.isArray(l) && ids.has(l[0]) && ids.has(l[1]) && l[0] !== l[1]) : [];
  return { done: typeof raw?.done === 'string' ? raw.done : '', ownerId: typeof raw?.ownerId === 'string' ? raw.ownerId : null, points, links: /** @type {[string, string][]} */ (links) };
}

export const newId = () => (globalThis.crypto?.randomUUID?.() ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

const childrenOf = (/** @type {Goal} */ g, /** @type {string} */ id) => g.links.filter((l) => l[0] === id).map((l) => l[1]);
const parentsOf = (/** @type {Goal} */ g, /** @type {string} */ id) => g.links.filter((l) => l[1] === id).map((l) => l[0]);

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
    const next = p?.kind === 'decision' && isDone(p) ? [/** @type {string} */ (p.chosen)] : childrenOf(g, id);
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

/** @param {Goal} g @param {string} id @param {Partial<Point>} changes */
export const updatePoint = (g, id, changes) => ({ ...g, points: g.points.map((p) => (p.id === id ? { ...p, ...changes } : p)) });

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
