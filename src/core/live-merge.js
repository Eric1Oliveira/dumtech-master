// Caderno em tempo real: juntar o que duas ou mais pessoas mudam ao mesmo tempo, item por item
// (bloco de texto, ponto ou ligação de uma meta). Funções puras, sem tela.
//
// Regra única (merge de 3 vias): base = o último estado em comum; mine = o desta tela; theirs = o que
// chegou de outra pessoa. O que só um lado mudou fica com a mudança. Os dois mudaram o mesmo item: vale o
// desta tela (quem está mexendo nele agora; a versão dela segue para os outros logo em seguida). Apagado de
// um lado e mudado do outro: fica o mudado, para nada se perder sem querer.

/** Texto estável de um valor: a ordem das chaves não importa (o banco reordena o JSON). @param {any} v @returns {string} */
export function stableKey(v) {
  if (v === undefined) return 'undefined';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableKey(x))).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableKey(v[k])}`).join(',')}}`;
}
/** @param {any} a @param {any} b */
export const sameValue = (a, b) => a === b || (a !== undefined && b !== undefined && stableKey(a) === stableKey(b));

/**
 * Ordem final: a lista principal manda; o que só existe na outra entra logo depois de quem vinha antes dele lá.
 * @param {string[]} primary @param {string[]} secondary @param {Set<string>} keep  ids que ficam
 */
export function weave(primary, secondary, keep) {
  const out = primary.filter((id, i) => keep.has(id) && primary.indexOf(id) === i);
  const placed = new Set(out);
  secondary.forEach((id, i) => {
    if (placed.has(id) || !keep.has(id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(secondary[j]);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, id);
    placed.add(id);
  });
  return out;
}

/** A ordem relativa mudou entre a base e a lista (ignorando quem entrou ou saiu)? @param {string[]} base @param {string[]} list */
function reordered(base, list) {
  const inList = new Set(list);
  const inBase = new Set(base);
  const a = base.filter((id) => inList.has(id));
  const b = list.filter((id) => inBase.has(id));
  return a.length !== b.length || a.some((id, i) => id !== b[i]);
}

/**
 * Merge de 3 vias de uma lista de itens com identidade (blocos, pontos, ligações).
 * @template T
 * @param {T[]} base @param {T[]} mine @param {T[]} theirs
 * @param {(item: T) => string} [keyOf]
 * @returns {T[]}
 */
export function mergeList(base, mine, theirs, keyOf = (/** @type {any} */ x) => x.id) {
  const B = new Map(base.map((x) => [keyOf(x), x]));
  const M = new Map(mine.map((x) => [keyOf(x), x]));
  const T = new Map(theirs.map((x) => [keyOf(x), x]));
  /** @type {Map<string, T>} */
  const out = new Map();
  for (const id of new Set([...M.keys(), ...T.keys(), ...B.keys()])) {
    const b = B.get(id);
    const m = M.get(id);
    const t = T.get(id);
    const r = sameValue(m, b) ? t : sameValue(t, b) ? m : m ?? t;
    if (r !== undefined) out.set(id, r);
  }
  const ids = { base: base.map(keyOf), mine: mine.map(keyOf), theirs: theirs.map(keyOf) };
  const mineFirst = reordered(ids.base, ids.mine) && !reordered(ids.base, ids.theirs);
  const keep = new Set(out.keys());
  const order = mineFirst ? weave(ids.mine, ids.theirs, keep) : weave(ids.theirs, ids.mine, keep);
  return order.map((id) => /** @type {T} */ (out.get(id)));
}

/**
 * Põe a lista nova do servidor dentro da lista que as telas já usam, sem trocar os objetos: quem guardou uma
 * tarefa (o painel aberto, a página) continua com ela e já vê o que mudou. Ordem e quem entrou/saiu: do servidor.
 * @template {{ id: string }} T
 * @param {T[]} list  muda no lugar
 * @param {T[]} fresh
 */
export function mergeById(list, fresh) {
  const old = new Map(list.map((x) => [x.id, x]));
  const next = fresh.map((f) => {
    const o = old.get(f.id);
    return o ? Object.assign(o, f) : f;
  });
  list.splice(0, list.length, ...next);
  return list;
}

// Metas ---------------------------------------------------------------------------------------------

/**
 * Junta duas versões de uma meta (pontos por id, ligações por "de|para", nome da chegada, dono e âncoras).
 * Ligações que apontam para ponto que saiu caem fora.
 * @param {import('./goals.js').Goal} base @param {import('./goals.js').Goal} mine @param {import('./goals.js').Goal} theirs
 * @returns {import('./goals.js').Goal}
 */
export function mergeGoal(base, mine, theirs) {
  const points = mergeList(base.points, mine.points, theirs.points);
  const ids = new Set(['start', ...points.map((p) => p.id)]);
  const links = mergeList(base.links, mine.links, theirs.links, (l) => `${l[0]}|${l[1]}`).filter((l) => ids.has(l[0]) && ids.has(l[1]));
  /** @param {any} b @param {any} m @param {any} t */
  const pick = (b, m, t) => (sameValue(m, b) ? t : m);
  return {
    done: pick(base.done, mine.done, theirs.done),
    ownerId: pick(base.ownerId, mine.ownerId, theirs.ownerId),
    points,
    links,
    anchors: {
      start: pick(base.anchors?.start, mine.anchors?.start, theirs.anchors?.start),
      end: pick(base.anchors?.end, mine.anchors?.end, theirs.anchors?.end),
    },
  };
}

// Páginas de texto: o que cada tela manda enquanto a pessoa digita ------------------------------------

/**
 * @typedef {{ order: string[], upsert: import('./blocks.js').Block[], removed: string[] }} BlockPatch
 */

/**
 * O que mudou de `prev` para `next`: blocos novos ou mudados, os que saíram e a ordem. null = nada mudou.
 * @param {import('./blocks.js').Block[]} prev @param {import('./blocks.js').Block[]} next
 * @returns {BlockPatch | null}
 */
export function diffBlocks(prev, next) {
  const before = new Map(prev.map((b) => [b.id, stableKey(b)]));
  const ids = new Set(next.map((b) => b.id));
  const upsert = next.filter((b) => before.get(b.id) !== stableKey(b));
  const removed = prev.map((b) => b.id).filter((id) => !ids.has(id));
  const order = next.map((b) => b.id);
  const sameOrder = order.length === prev.length && order.every((id, i) => id === prev[i].id);
  if (!upsert.length && !removed.length && sameOrder) return null;
  return { order, upsert, removed };
}

/**
 * Aplica o que chegou de outra pessoa nos blocos desta tela. `keep(id)` protege o bloco que você está mexendo
 * agora (o seu vale; a sua versão segue para os outros). Bloco seu que você apagou e a outra pessoa mudou volta.
 * @param {import('./blocks.js').Block[]} local @param {BlockPatch} patch @param {(id: string) => boolean} [keep]
 * @returns {import('./blocks.js').Block[]}
 */
export function applyBlockPatch(local, patch, keep = () => false) {
  const map = new Map(local.map((b) => [b.id, b]));
  for (const b of patch.upsert) if (!(map.has(b.id) && keep(b.id))) map.set(b.id, b);
  for (const id of patch.removed) if (!keep(id)) map.delete(id);
  return weave(patch.order, local.map((b) => b.id), new Set(map.keys())).map((id) => /** @type {any} */ (map.get(id)));
}
