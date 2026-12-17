// Busca pelo sentido no Caderno: acha páginas e reuniões mesmo sem a palavra exata
// ("aquela reunião sobre preço"). A IA (Groq, grátis) lê título e começo de cada página e escolhe as do
// assunto. Nada para baixar. Os textos ficam na memória da aba.

import { data } from '../../services/data.js';
import { blocksToText } from '../../core/blocks.js';
import { transcriptText } from '../../core/minutes.js';
import { aiLevel, minutesModel } from './ai.js';

/** @typedef {{ id: string, stamp: string, title: string, text: string }} Doc */

/** @type {Map<string, Doc>} */
const texts = new Map();

/** Texto das páginas (busca no servidor só o que mudou). @param {string} orgId @param {{ id: string, updatedAt: string }[]} metas @returns {Promise<Doc[]>} */
export async function pageTexts(orgId, metas) {
  const todo = metas.filter((m) => texts.get(m.id)?.stamp !== m.updatedAt).slice(0, 120);
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(
      todo.slice(i, i + 6).map(async (m) => {
        const p = await data.pages.get(orgId, m.id).catch(() => null);
        if (!p) return;
        const transcript = p.meeting?.transcript?.length ? `\n${transcriptText(p.meeting.transcript)}` : '';
        texts.set(m.id, { id: m.id, stamp: m.updatedAt, title: p.title.trim() || 'Sem título', text: `${blocksToText(p.content)}${transcript}` });
      }),
    );
  }
  return metas.map((m) => texts.get(m.id)).filter((d) => d !== undefined);
}

/** Pode usar? (só precisa da IA ligada) */
export async function semanticAllowed() {
  return aiLevel() !== 'off';
}

/**
 * Ordena pelo sentido: as páginas que a IA aponta como do assunto ganham nota de 0,4 a 1 (a primeira = 1);
 * as outras ficam com 0.
 * @param {string} query @param {Doc[]} docs @param {(text: string, pct: number | null) => void} [onStatus]
 */
export async function semanticRank(query, docs, onStatus) {
  if (!docs.length) return [];
  onStatus?.('Procurando pelo sentido…', null);
  const pool = docs.slice(0, 120);
  const list = pool.map((d, i) => `[${i}] ${d.title} — ${d.text.replace(/\s+/g, ' ').trim().slice(0, 240)}`).join('\n');
  const answer = await minutesModel.chat([
    {
      role: 'system',
      content: 'Você ajuda a achar páginas no caderno de uma empresa pelo assunto, mesmo sem a palavra exata. ' +
        'Responda SOMENTE JSON {"paginas": [números]} com até 8 páginas que tratam do assunto da busca, da mais para a menos relevante. ' +
        'Considere sinônimos e o sentido. Sem nada relevante, responda {"paginas": []}.',
    },
    { role: 'user', content: `Busca: ${query}\n\nPáginas:\n${list}` },
  ], {}, 200, null, (text) => onStatus?.(text, null));
  /** @type {number[]} */
  let picked = [];
  try {
    const json = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
    picked = (Array.isArray(json.paginas) ? json.paginas : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < pool.length);
  } catch {
    picked = [];
  }
  const rank = new Map([...new Set(picked)].map((n, i) => [n, i]));
  return pool
    .map((d, i) => ({ ...d, score: rank.has(i) ? Math.max(0.4, 1 - /** @type {number} */ (rank.get(i)) * 0.08) : 0 }))
    .sort((a, b) => b.score - a.score);
}
