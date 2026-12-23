// Perguntar à IA sobre a reunião: responde só com o que está na transcrição. A conversa vale enquanto a janela
// está aberta (não é salva).

import { html, setHtml } from '../../shared/utils/dom.js';
import { openDialog } from '../../shared/components/dialog.js';
import { errorMessage } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { aiRun } from '../../shared/components/ai-write.js';
import { meetingAskMessages } from '../../core/ai-prompts.js';

const SUGGESTIONS = ['O que ficou combinado com o cliente?', 'Quais valores e prazos foram falados?', 'O que ainda precisa de resposta?'];

/** @param {{ title: string, date: string, segments: import('../../core/minutes.js').Segment[] }} meeting */
export function openAsk(meeting) {
  /** @type {{ q: string, a: string, state: 'wait' | 'ok' | 'error' }[]} */
  const turns = [];
  let busy = false;
  const done = openDialog({
    title: 'Perguntar sobre a reunião',
    description: 'A IA responde só com o que foi falado. Confira na transcrição antes de usar.',
    wide: true,
    submitLabel: null,
    cancelLabel: 'Fechar',
    body: html`<div class="mt-ask"><div class="mt-ask__log" data-ask-log aria-live="polite"></div>
      <div class="mt-ask__bar"><input class="input" data-ask-input maxlength="500" placeholder="Escreva a pergunta" aria-label="Pergunta" autocomplete="off">
        <button type="button" class="btn btn--primary" data-ask-send>${icon('send')}<span>Perguntar</span></button></div></div>`,
  });
  const dialog = /** @type {HTMLDialogElement} */ ([...document.querySelectorAll('dialog[open]')].at(-1));
  const log = /** @type {HTMLElement} */ (dialog.querySelector('[data-ask-log]'));
  const input = /** @type {HTMLInputElement} */ (dialog.querySelector('[data-ask-input]'));
  const send = /** @type {HTMLButtonElement} */ (dialog.querySelector('[data-ask-send]'));

  const draw = () => {
    setHtml(log, turns.length
      ? html`${turns.map((t) => html`<div class="mt-ask__turn"><p class="mt-ask__q">${t.q}</p><p class="prewrap ${t.state === 'error' ? 'is-overdue' : t.state === 'wait' ? 'muted' : ''}">${t.a}</p></div>`)}`
      : html`<div class="mt-ask__chips">${SUGGESTIONS.map((s) => html`<button type="button" class="btn btn--secondary btn--sm" data-ask-chip>${s}</button>`)}</div>`);
    log.scrollTop = log.scrollHeight;
  };
  /** @param {string} question */
  const ask = async (question) => {
    const q = question.trim();
    if (!q || busy) return;
    busy = true;
    send.disabled = true;
    input.value = '';
    const history = turns.filter((t) => t.state === 'ok').slice(-3);
    const turn = { q, a: 'Procurando na reunião…', state: /** @type {'wait' | 'ok' | 'error'} */ ('wait') };
    turns.push(turn);
    draw();
    try {
      turn.a = await aiRun(meetingAskMessages(meeting, q, history), { maxTokens: 1200, onStatus: (text) => { turn.a = text; draw(); } });
      turn.state = 'ok';
    } catch (error) {
      turn.a = errorMessage(error);
      turn.state = 'error';
    }
    busy = false;
    send.disabled = false;
    draw();
    input.focus();
  };
  dialog.addEventListener('click', (e) => {
    const el = /** @type {HTMLElement} */ (e.target);
    const chip = el.closest('[data-ask-chip]');
    if (chip) ask(chip.textContent ?? '');
    else if (el.closest('[data-ask-send]')) ask(input.value);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    ask(input.value);
  });
  draw();
  input.focus();
  return done;
}
