// IA do Master na nuvem (Groq, plano gratuito), pela Edge Function "ai" do Supabase:
//   transcrição: Whisper large-v3 (o melhor em português), com os nomes da reunião como dica
//   escrita (ata, mensagens, resumos, respostas): modelo grande de linguagem
// Nada para baixar e nada pesado no aparelho: o navegador só manda o áudio/texto e recebe a resposta.
// A chave do Groq fica só no Supabase. Pode ser desligada por pessoa (Caderno › IA): aí a ata sai por regras.

import { data } from '../../services/data.js';
import { getState } from '../../core/state.js';
import { toast } from '../../shared/components/feedback.js';

const LEVEL_KEY = 'dum.caderno.ai';

export const AI_LEVELS = /** @type {const} */ ([
  { key: 'on', label: 'Ligada', hint: 'Transcreve reuniões e ditados, monta a ata e escreve textos. Roda na nuvem (Groq, grátis): nada para baixar.' },
  { key: 'off', label: 'Desligada', hint: 'Nada é enviado. Transcrição só colando o texto; ata por regras.' },
]);

/** @returns {'on' | 'off'} (os níveis antigos "full"/"light" contam como ligada) */
export function aiLevel() {
  return localStorage.getItem(LEVEL_KEY) === 'off' ? 'off' : 'on';
}
/** @param {'on' | 'off'} level */
export const setAiLevel = (level) => localStorage.setItem(LEVEL_KEY, level);

const orgId = () => {
  const id = getState().org?.id;
  if (!id) throw new Error('Escolha uma organização primeiro.');
  return id;
};
const ensureOn = () => {
  if (aiLevel() === 'off') throw new Error('A IA está desligada (Caderno › IA).');
};

/** IA ligada? Avisa e devolve false quando não. */
export function aiOn() {
  if (aiLevel() !== 'off') return true;
  toast('A IA está desligada. Ligue em Caderno › IA.', 'info');
  return false;
}

/** @type {{ at: number, value: Promise<{ ok: true, chat: string, audio: string } | { ok: false, message: string, code: string }> } | null} */
let statusMemo = null;
/** A IA do servidor está pronta? (lembra por 5 min) */
export function aiStatus(force = false) {
  if (!force && statusMemo && Date.now() - statusMemo.at < 300_000) return statusMemo.value;
  const value = data.ai.status(orgId())
    .then((s) => /** @type {const} */ ({ ok: true, chat: s.chat, audio: s.audio }))
    .catch((/** @type {any} */ e) => /** @type {const} */ ({ ok: false, message: String(e?.message ?? e), code: String(e?.code ?? '') }));
  statusMemo = { at: Date.now(), value };
  return value;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Chama a IA e espera quando o limite gratuito do minuto acaba (até 3 vezes).
 * @template T @param {() => Promise<T>} fn @param {(text: string) => void} [onWait]
 */
async function withRetry(fn, onWait) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const e = /** @type {any} */ (error);
      if (e?.code !== 'rate_limit' || attempt >= 3) throw error;
      const wait = Math.min(Number(e.retryAfter) || 20, 70);
      onWait?.(`Limite grátis do minuto: continuo em ${wait} s…`);
      await sleep(wait * 1000);
    }
  }
}

/** Float32 16 kHz mono → WAV 16 bits (base64). */
function wavBase64(/** @type {Float32Array} */ audio, rate = 16000) {
  const bytes = new Uint8Array(44 + audio.length * 2);
  const view = new DataView(bytes.buffer);
  const str = (/** @type {number} */ at, /** @type {string} */ s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, 36 + audio.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, audio.length * 2, true);
  for (let i = 0; i < audio.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, audio[i])) * 0x7fff, true);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Frases que o Whisper "inventa" no silêncio (créditos de legenda, despedidas de vídeo). */
const HALLUCINATION = /^(legendas? (pela|por)|obrigad[oa] (por assistir|pela aten)|inscreva-se|amara\.org|tchau[.!]*$|\.+$|música\.?$|\[?(música|risos|aplausos)\]?\.?$)/i;

let hint = '';
export const transcriber = {
  /** Nada para carregar: só confere se a IA está ligada. @param {(text: string, pct: number | null) => void} [_report] */
  async load(_report) {
    ensureOn();
  },
  /** Dica para o Whisper: nomes da equipe e do cliente, termos da reunião (melhora nomes próprios). @param {string} text */
  setHint(text) {
    hint = String(text ?? '').slice(0, 700);
  },
  /**
   * @param {Float32Array} audio 16 kHz mono
   * @param {number} offset segundos desde o começo
   * @param {string | null} who
   * @param {(text: string) => void} [onWait]
   * @returns {Promise<import('../../core/minutes.js').Segment[]>}
   */
  async run(audio, offset, who, onWait) {
    ensureOn();
    const r = await withRetry(() => data.ai.transcribe(orgId(), { audio: wavBase64(audio), mime: 'audio/wav', name: 'trecho.wav', prompt: hint }), onWait);
    return r.segments
      .filter((s) => !(s.noSpeech > 0.6 && s.logprob < -0.8) && !HALLUCINATION.test(s.text.trim()))
      .map((s) => ({ s: Math.round((offset + s.start) * 10) / 10, e: Math.round((offset + s.end) * 10) / 10, who, text: s.text.trim() }));
  },
  reset() {},
};

export const minutesModel = {
  /** @param {(text: string, pct: number | null) => void} [_report] @returns {Promise<string>} nome do motor */
  async load(_report) {
    ensureOn();
    return 'Groq';
  },
  /**
   * @param {{ role: 'system' | 'user' | 'assistant', content: string }[]} messages
   * @param {object | null} schema   não nulo = resposta em JSON
   * @param {number} [maxTokens]
   * @param {((text: string) => void) | null} [onToken]   recebe o texto pronto
   * @param {(text: string) => void} [onWait]
   * @returns {Promise<string>}
   */
  async chat(messages, schema, maxTokens = 900, onToken = null, onWait) {
    ensureOn();
    const r = await withRetry(() => data.ai.chat(orgId(), { messages, json: Boolean(schema), maxTokens, temperature: schema ? 0.2 : 0.4 }), onWait);
    onToken?.(r.text);
    return r.text;
  },
  reset() {},
};

/** Apaga os modelos que a versão antiga (IA no aparelho) baixou: libera espaço. */
export async function clearModels() {
  const names = await caches.keys();
  await Promise.all(names.filter((n) => /transformers|webllm|onnx/i.test(n)).map((n) => caches.delete(n)));
  for (const key of Object.keys(localStorage)) if (key.startsWith('dum.caderno.ai.ok')) localStorage.removeItem(key);
}

/** Quanto o site ocupa no aparelho (aprox.). */
export async function storageUsed() {
  try {
    const est = await navigator.storage.estimate();
    return est.usage ?? 0;
  } catch {
    return 0;
  }
}
