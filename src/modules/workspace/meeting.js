// Painel da reunião (página do tipo "meeting"): gravar (microfone e, se quiser, a aba do Meet/Zoom),
// enviar áudio ou colar a transcrição; o Whisper (na nuvem, Groq grátis) transcreve enquanto grava. "Montar ata"
// usa a IA (ou regras) e abre a revisão: só depois de confirmar as tarefas viram tarefas de verdade.
// O áudio fica guardado neste navegador (audio-store.js): gravação interrompida ou transcrição que falhou se retoma.

import { html, setHtml } from '../../shared/utils/dom.js';
import { formatDate } from '../../shared/utils/format.js';
import { today } from '../../core/validate.js';
import {
  parseTranscriptText, cleanSegments, transcriptText, formatClock, extractMinutes, mergeMinutes, chunkTranscript,
  topicsToText, textToTopics, minutesPrompt, finalizePrompt, parseLlmMinutes, minutesToBlocks, matchMember, MINUTES_SCHEMA, MINUTES_SYSTEM, fold,
} from '../../core/minutes.js';
import { openDialog, confirmDialog } from '../../shared/components/dialog.js';
import { toast, toastError, errorMessage } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';
import { aiLevel, aiOn, transcriber, minutesModel } from './ai.js';
import { startRecording, decodeAudioFile, findCallDevice, isOpera, RATE } from './recorder.js';
import { audioStore } from './audio-store.js';
import { openShare } from './minutes-share.js';
import { openAsk } from './meeting-ask.js';

/** @typedef {import('../../services/data.js').Meeting} Meeting */
/** @typedef {import('../../core/minutes.js').Segment} Segment */
/** @typedef {import('../../core/minutes.js').Minutes} Minutes */
/** @typedef {{ userId: string, name: string, email?: string }} Member */
/** @typedef {import('./audio-store.js').SavedAudio} SavedAudio */
/** @typedef {{ audio: Float32Array, offset: number, who: string | null, saved?: SavedAudio | null, from?: number }} Job   from = segundos dentro do áudio guardado */

/**
 * @param {HTMLElement} slot
 * @param {{
 *   title: () => string,
 *   manage: boolean,
 *   canTasks: boolean,
 *   members: Member[],
 *   me: { id: string, name: string },
 *   products: { id: string, name: string }[],
 *   productId: string | null,
 *   pageId: string,
 *   meeting: Meeting,
 *   save: (meeting: Meeting) => void,
 *   hasContent: () => boolean,
 *   blocks: () => import('../../core/blocks.js').Block[],
 *   taskNote: (block: import('../../core/blocks.js').Block) => string,
 *   contacts: { id: string, name: string, phone: string }[],
 *   customerId: string | null,
 *   applyMinutes: (blocks: import('../../core/blocks.js').Block[], mode: 'append' | 'replace') => void,
 *   createTask: (input: { title: string, assigneeId: string | null, dueDate: string | null, productId: string | null }) => Promise<string>,
 * }} opts
 */
export function mountMeeting(slot, opts) {
  /** @type {Meeting} */
  const meeting = {
    date: opts.meeting?.date || today(),
    durationS: Number(opts.meeting?.durationS) || 0,
    participants: Array.isArray(opts.meeting?.participants) ? opts.meeting.participants.slice(0, 40) : [],
    transcript: Array.isArray(opts.meeting?.transcript) ? opts.meeting.transcript : [],
  };
  /** @type {Awaited<ReturnType<typeof startRecording>> | null} */
  let rec = null;
  /** @type {Job[]} */
  const queue = [];
  /** Áudios desta reunião guardados neste navegador. @type {SavedAudio[]} */
  let audios = [];
  /** O que está sendo gravado agora. @type {SavedAudio | null} */
  let current = null;
  let gone = false;
  let queued = 0;
  let transcribed = 0;
  let busy = false;
  let building = false;
  let status = '';
  /** @type {number | null} */
  let pct = null;
  let level = 0;
  let audioUrl = '';
  let showAll = false;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  const ac = new AbortController();

  const speaker = (/** @type {string | null} */ who) => (who === 'me' ? opts.me.name || 'Você' : who === 'others' ? 'Outros' : who ?? '');
  const persist = () => opts.save({ ...meeting, transcript: meeting.transcript.slice(0, 20000) });

  /** Quem falou com nome ("me" vira o seu nome): a IA atribui as falas certo. */
  const namedTranscript = () => meeting.transcript.map((s) => ({ ...s, who: s.who ? speaker(s.who) : null }));

  function audioList() {
    const free = !rec && !busy && !queue.length;
    const list = audios.filter((a) => a !== current);
    return list.length
      ? html`<div class="mt-audios"><p class="mt-note">${icon('lock')} Áudio guardado só neste computador</p>
          <ul>${list.map((a) => html`<li><span>${new Date(a.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              <small>${a.durationS ? formatClock(a.durationS) : 'gravação interrompida'}${a.done ? '' : ` · falta transcrever a partir de ${formatClock(a.until)}`}</small></span>
            ${!a.done && opts.manage && free ? html`<button type="button" class="btn btn--primary btn--sm" data-mt="recover" data-id="${a.id}">${icon('refresh')}<span>Retomar transcrição</span></button>` : ''}
            <button type="button" class="btn btn--ghost btn--sm" data-mt="audio-get" data-id="${a.id}">${icon('download')}<span>Baixar</span></button>
            ${free ? html`<button type="button" class="icon-btn icon-btn--sm" data-mt="audio-del" data-id="${a.id}" aria-label="Apagar este áudio" title="Apagar">${icon('trash')}</button>` : ''}</li>`)}</ul></div>`
      : '';
  }

  function draw() {
    const lines = meeting.transcript;
    const visible = showAll ? lines : lines.slice(-60);
    const recording = Boolean(rec);
    setHtml(
      slot,
      html`<section class="mt" aria-label="Reunião">
        <div class="mt-meta">
          <label class="mt-field">${icon('calendar')}<span class="sr-only">Data</span>
            <input class="input input--sm" type="date" name="mt-date" value="${meeting.date}" ${opts.manage ? '' : html`disabled`}></label>
          <span class="mt-chip">${icon('clock')}<span>${meeting.durationS ? `${Math.max(1, Math.round(meeting.durationS / 60))} min` : 'sem gravação'}</span></span>
          <div class="mt-people" aria-label="Participantes">
            ${meeting.participants.map((p, i) => html`<span class="mt-person">${p}${opts.manage ? html`<button type="button" data-mt="rm-person" data-i="${i}" aria-label="Tirar ${p}">×</button>` : ''}</span>`)}
            ${opts.manage
              ? html`<input class="input input--sm mt-add-person" list="mt-members" name="mt-person" placeholder="+ participante" autocomplete="off">
                <datalist id="mt-members">${opts.members.map((m) => html`<option value="${m.name}"></option>`)}</datalist>`
              : ''}
          </div>
        </div>
        ${opts.manage
          ? html`<div class="mt-actions">
              ${recording
                ? html`<button type="button" class="btn btn--danger" data-mt="stop">${icon('check')}<span>Parar gravação</span></button>
                  <span class="mt-rec" aria-live="off"><span class="mt-rec__dot" aria-hidden="true"></span><span data-mt-time>${formatClock(rec?.elapsed() ?? 0)}</span>
                    <span class="mt-level" aria-hidden="true"><span data-mt-level></span></span></span>`
                : html`<button type="button" class="btn btn--primary" data-mt="record-tab" title="Grava você e o que os outros falam no Meet, Zoom ou Teams">${icon('monitor')}<span>Gravar reunião</span></button>
                  <button type="button" class="btn btn--secondary" data-mt="record" title="Só microfone — para reuniões presenciais">${icon('message')}<span>Gravar presencial</span></button>
                  <label class="btn btn--secondary file-pick">${icon('send')}<span>Enviar áudio</span><input type="file" accept="audio/*,video/webm,video/mp4" class="sr-only" data-mt-file></label>
                  <button type="button" class="btn btn--secondary" data-mt="paste">${icon('edit')}<span>Colar transcrição</span></button>`}
              <span class="mt-actions__gap"></span>
              <button type="button" class="btn btn--primary mt-build" data-mt="build" ${!lines.length || building || recording ? html`disabled` : ''}>✨ <span>${building ? 'Montando a ata…' : 'Montar ata'}</span></button>
            </div>`
          : ''}
        <div class="mt-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-mt="ask" ${lines.length ? '' : html`disabled`}>${icon('help')}<span>Perguntar sobre a reunião</span></button>
          <button type="button" class="btn btn--ghost btn--sm" data-mt="share">${icon('send')}<span>Enviar ata</span></button>
        </div>
        ${status || busy || queue.length
          ? html`<div class="mt-status" role="status">
              <span>${status || (busy ? `Transcrevendo… ${transcribed} de ${queued} pedaço(s)` : '')}</span>
              ${queue.length && !busy ? html`<button type="button" class="btn btn--secondary btn--sm mt-again" data-mt="again">${icon('refresh')}<span>Continuar transcrição</span></button>` : ''}
              ${pct !== null ? html`<span class="progress"><span class="mt-progress" data-pct="${Math.round(pct * 100)}"></span></span>` : ''}
            </div>`
          : ''}
        ${audioUrl ? html`<p class="mt-note">${icon('lock')} O áudio ficou só neste computador. <a class="link-action" href="${audioUrl}" download="reuniao-${meeting.date}.webm">Baixar o áudio</a></p>` : ''}
        ${audioList()}
        <details class="mt-transcript" ${lines.length && lines.length < 40 ? html`open` : ''}>
          <summary><span>Transcrição</span><small>${lines.length ? `${lines.length} fala(s)` : 'vazia'}</small></summary>
          ${lines.length
            ? html`${!showAll && lines.length > visible.length ? html`<button type="button" class="link-action mt-more" data-mt="all">Mostrar as ${lines.length} falas</button>` : ''}
              <ol class="mt-lines">${visible.map((s) => html`<li>${s.s !== null && s.s !== undefined ? html`<time>${formatClock(s.s)}</time>` : ""}${s.who ? html`<strong>${speaker(s.who)}</strong>` : ''}<span>${s.text}</span></li>`)}</ol>
              ${opts.manage ? html`<div class="mt-lines__tools"><button type="button" class="btn btn--ghost btn--sm" data-mt="edit">${icon('edit')}<span>Corrigir transcrição</span></button></div>` : ''}`
            : html`<p class="mt-empty">${opts.manage ? 'Grave a reunião, envie um áudio ou cole a transcrição do Meet, Zoom ou Teams. A transcrição é feita na nuvem, sem instalar nada.' : 'Sem transcrição.'}</p>`}
        </details>
      </section>`,
    );
    const bar = /** @type {HTMLElement | null} */ (slot.querySelector('.mt-progress'));
    if (bar) bar.style.width = `${bar.dataset.pct}%`;
  }

  /** @param {string} text @param {number | null} [p] */
  const setStatus = (text, p = null) => {
    status = text;
    pct = p;
    draw();
  };

  /** A IA está ligada? (sem ela: colar a transcrição) */
  async function canTranscribe() {
    return aiOn();
  }

  /** Anota até onde o áudio guardado já foi transcrito. @param {Job} job */
  async function markProgress(job) {
    const a = job.saved;
    if (!a) return;
    const rest = queue.filter((j) => j.saved === a).map((j) => j.from ?? 0);
    a.until = rest.length ? Math.min(...rest) : (job.from ?? 0) + job.audio.length / RATE;
    if (!rest.length && a.durationS) a.done = true;
    await audioStore.update(a).catch(() => {});
  }

  /** Fila de transcrição (um pedaço por vez, enquanto grava). */
  async function pump() {
    if (busy || !queue.length) return;
    busy = true;
    draw();
    try {
      await transcriber.load();
      // Nomes da equipe, dos participantes e o título ajudam o Whisper a acertar nomes próprios.
      transcriber.setHint(`Reunião da DUMTech: ${opts.title()}. Participantes: ${[...new Set([...meeting.participants, ...opts.members.map((m) => m.name)])].join(', ')}.`);
      status = '';
      pct = null;
      while (queue.length) {
        const job = queue[0]; // só sai da fila depois de transcrito: se falhar, continua dali
        draw();
        const segs = await transcriber.run(job.audio, job.offset, job.who, (text) => setStatus(text));
        queue.shift();
        if (status.startsWith('Limite')) status = '';
        transcribed += 1;
        meeting.transcript = cleanSegments([...meeting.transcript, ...segs].sort((a, b) => (a.s ?? 0) - (b.s ?? 0)));
        persist();
        await markProgress(job);
      }
      if (!rec) setStatus(meeting.transcript.length ? 'Transcrição pronta. Confira e clique em Montar ata.' : 'Não encontrei fala no áudio.');
    } catch (error) {
      setStatus(`Transcrição parou: ${errorMessage(error)} Nada foi perdido.`);
    } finally {
      busy = false;
      draw();
    }
  }

  /** @param {Job} job */
  const enqueue = (job) => {
    if (gone && job.saved) return; // saiu da página: retoma pelo áudio guardado
    queue.push(job);
    queued += 1;
    pump();
  };

  /** @param {boolean} withCall */
  async function record(withCall) {
    if (!(await canTranscribe())) return;
    /** @type {'tab' | { deviceId: string } | null} */
    let call = null;
    if (withCall) {
      const deviceId = await findCallDevice();
      if (deviceId) call = { deviceId };
      else if (isOpera()) {
        const ok = await confirmDialog({
          title: 'O Opera não grava o som da chamada',
          message: 'O Opera GX fecha sozinho quando um site pede para compartilhar a aba. Para gravar o que os outros falam, abra o DUM no Edge ou no Chrome e grave por lá (ou ative a "Mixagem estéreo" do Windows). Aqui no Opera dá para gravar só o seu microfone.',
          confirmLabel: 'Gravar só o microfone',
        });
        if (!ok) return;
      } else call = 'tab';
    }
    try {
      // Quem já estava antes desta gravação: a próxima continua no tempo certo.
      const base = meeting.durationS;
      // Sem espaço ou com o armazenamento bloqueado, grava do mesmo jeito (só sem poder retomar).
      const saved = await audioStore.start(opts.pageId, base).catch(() => null);
      current = saved;
      let part = 0;
      rec = await startRecording({
        call,
        onChunk: (c) => enqueue({ ...c, offset: c.offset + base, saved, from: c.offset }),
        onData: (blob) => {
          if (saved) audioStore.addPart(saved.id, part++, blob).catch(() => toast('Não consegui guardar o áudio neste computador. A transcrição continua.', 'info'));
        },
        onLevel: (v) => {
          level = v;
          const el = /** @type {HTMLElement | null} */ (slot.querySelector('[data-mt-level]'));
          if (el) el.style.transform = `scaleX(${Math.max(0.04, level)})`;
        },
        onCallEnded: () => {
          if (rec) setStatus('O som da chamada parou de ser compartilhado. Continuo gravando só o seu microfone.');
        },
      });
      if (saved) audios.push(saved);
      if (!meeting.participants.some((p) => fold(p) === fold(opts.me.name))) meeting.participants.push(opts.me.name);
      status = call ? 'Gravando você e o som da chamada (todos os participantes). A transcrição sai a cada minuto.' : 'Gravando o microfone. A transcrição sai a cada minuto.';
      draw();
      timer = setInterval(() => {
        const el = slot.querySelector('[data-mt-time]');
        if (el && rec) el.textContent = formatClock(rec.elapsed());
      }, 1000);
    } catch (error) {
      rec = null;
      if (current) audioStore.remove(current.id).catch(() => {});
      current = null;
      if (call === 'tab' && /** @type {Error} */ (error).message?.includes('cancelada')) {
        const fallback = await confirmDialog({
          title: 'Aba não compartilhada',
          message: 'Para gravar o que os outros falam, escolha a aba da chamada com "Compartilhar áudio da guia" ligado (ou "Tela inteira" com "Compartilhar áudio do sistema", se a reunião estiver no app do Zoom/Teams). Quer gravar só o seu microfone?',
          confirmLabel: 'Gravar só microfone',
        });
        if (fallback) record(false);
        return;
      }
      toastError(error);
    }
  }

  async function stop() {
    if (!rec) return;
    const recording = rec;
    if (timer) clearInterval(timer);
    status = 'Finalizando a gravação…';
    draw();
    const { blob, durationS } = await recording.stop();
    rec = null;
    meeting.durationS += durationS;
    const saved = current;
    current = null;
    if (saved) {
      saved.durationS = Math.max(1, durationS);
      if (!busy && !queue.length) saved.done = true;
      await audioStore.update(saved).catch(() => {});
    } else if (blob) {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(blob);
    }
    persist();
    status = queue.length || busy ? '' : 'Gravação encerrada.';
    draw();
  }

  /** Transcreve o que faltou de um áudio guardado (a aba fechou ou a transcrição falhou). @param {SavedAudio} a */
  async function recover(a) {
    if (!(await canTranscribe())) return;
    try {
      setStatus('Lendo o áudio guardado…');
      const blob = await audioStore.blob(a.id);
      if (!blob) throw new Error('Este áudio não tem nada gravado. Pode apagar.');
      const { chunks, durationS } = await decodeAudioFile(new File([blob], 'reuniao.webm', { type: blob.type }));
      a.durationS = Math.max(1, durationS);
      meeting.durationS = Math.max(meeting.durationS, a.base + a.durationS);
      // As falas depois do ponto de parada vão ser refeitas: tira para não repetir.
      const start = a.base + a.until;
      const end = a.base + a.durationS;
      meeting.transcript = meeting.transcript.filter((s) => s.s === null || s.s < start || s.s >= end);
      persist();
      const jobs = chunks.filter((c) => c.offset + c.audio.length / RATE > a.until).map((c) => {
        const skip = Math.max(0, a.until - c.offset);
        return { audio: c.audio.slice(Math.round(skip * RATE)), offset: a.base + c.offset + skip, from: c.offset + skip, who: null, saved: a };
      });
      if (!jobs.length) a.done = true;
      await audioStore.update(a).catch(() => {});
      if (!jobs.length) return setStatus('Não há mais fala para transcrever neste áudio.');
      status = '';
      queue.push(...jobs);
      queued += jobs.length;
      pump();
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }

  /** @param {SavedAudio} a */
  async function downloadAudio(a) {
    try {
      const blob = await audioStore.blob(a.id);
      if (!blob) throw new Error('Este áudio não tem nada gravado.');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `reuniao-${meeting.date}.webm`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch (error) {
      toastError(error);
    }
  }

  /** @param {SavedAudio} a */
  async function removeAudio(a) {
    if (!(await confirmDialog({ title: 'Apagar o áudio?', message: 'Ele só existe neste computador e não dá para recuperar. A transcrição e a ata continuam.', confirmLabel: 'Apagar', danger: true }))) return;
    try {
      await audioStore.remove(a.id);
      audios = audios.filter((x) => x !== a);
      draw();
    } catch (error) {
      toastError(error);
    }
  }

  function share() {
    if (!opts.hasContent()) return toast('A página ainda está vazia. Monte a ata primeiro.', 'info');
    openShare({ title: opts.title(), date: meeting.date, blocks: opts.blocks(), taskNote: opts.taskNote, contacts: opts.contacts, customerId: opts.customerId });
  }

  /** @param {File} file */
  async function upload(file) {
    if (!(await canTranscribe())) return;
    try {
      setStatus('Lendo o áudio…');
      const { chunks, durationS } = await decodeAudioFile(file);
      const base = meeting.durationS;
      meeting.durationS += durationS;
      persist();
      if (!chunks.length) return setStatus('Não encontrei fala neste áudio.');
      status = '';
      for (const c of chunks) enqueue({ ...c, offset: c.offset + base, who: null });
    } catch (error) {
      setStatus(errorMessage(error));
    }
  }

  /** @param {'paste' | 'edit'} mode */
  async function pasteOrEdit(mode) {
    const current = mode === 'edit' ? meeting.transcript.map((s) => `${s.s !== null && s.s !== undefined ? `[${formatClock(s.s)}] ` : ''}${s.who ? `${speaker(s.who)}: ` : ''}${s.text}`).join('\n') : '';
    await openDialog({
      title: mode === 'edit' ? 'Corrigir transcrição' : 'Colar transcrição',
      description: mode === 'edit' ? 'Uma fala por linha. Pode corrigir nomes e palavras.' : 'Cole o texto do Meet, Zoom, Teams (ou .vtt). Formato livre: "Nome: fala" em cada linha funciona melhor.',
      wide: true,
      body: html`<label class="field"><span class="field__label">Transcrição</span><textarea class="input mt-textarea" name="text" rows="14" maxlength="400000" required>${current}</textarea></label>`,
      submitLabel: mode === 'edit' ? 'Salvar' : 'Usar este texto',
      onSubmit: (form) => {
        const segs = cleanSegments(parseTranscriptText(String(form.get('text') ?? '')));
        if (!segs.length) throw new Error('Não achei falas neste texto.');
        meeting.transcript = mode === 'edit' ? segs : [...meeting.transcript, ...segs];
        for (const who of new Set(segs.map((s) => s.who).filter(Boolean))) {
          const name = matchMember(who, opts.members)?.name ?? who;
          if (name && !['me', 'others'].includes(String(who)) && !meeting.participants.some((p) => fold(p) === fold(String(name)))) meeting.participants.push(String(name));
        }
        persist();
        status = 'Transcrição pronta. Clique em Montar ata.';
        draw();
      },
    });
  }

  /** Monta a ata (IA ou regras) e abre a revisão. */
  async function build() {
    if (!meeting.transcript.length) return toast('Grave, envie o áudio ou cole a transcrição primeiro.', 'info');
    building = true;
    draw();
    const ctx = { members: opts.members, todayKey: meeting.date || today() };
    /** @type {Minutes | null} */
    let minutes = null;
    /** @type {'ai' | 'rules'} */
    let engine = 'rules';
    try {
      if (aiLevel() !== 'off') {
        try {
          await minutesModel.load();
          const chunks = chunkTranscript(namedTranscript(), 12000); // o plano grátis aceita 8 mil tokens por minuto, contando a resposta
          const team = [...new Set(opts.members.map((m) => m.name))];
          const wait = (/** @type {string} */ text) => setStatus(text);
          /** @type {Minutes[]} */
          const parts = [];
          for (let i = 0; i < chunks.length; i += 1) {
            setStatus(chunks.length > 1 ? `Montando a ata: parte ${i + 1} de ${chunks.length}…` : 'Montando a ata…', chunks.length > 1 ? i / chunks.length : null);
            const text = await minutesModel.chat([
              { role: 'system', content: MINUTES_SYSTEM },
              { role: 'user', content: minutesPrompt(chunks[i], { title: opts.title(), date: formatDate(meeting.date), team, participants: meeting.participants, part: i + 1, parts: chunks.length }) },
            ], MINUTES_SCHEMA, 2800, null, wait);
            parts.push(parseLlmMinutes(text, ctx));
          }
          minutes = mergeMinutes(parts);
          if (parts.length > 1) {
            setStatus('Juntando as partes numa ata só…', 0.95);
            // Se a junção falhar, ficam as partes já prontas (sem repetição).
            const joined = await (async () => parseLlmMinutes(await minutesModel.chat([{ role: 'system', content: MINUTES_SYSTEM }, { role: 'user', content: finalizePrompt(minutes) }], MINUTES_SCHEMA, 2800, null, wait), ctx))().catch(() => null);
            if (joined?.summary.length) minutes = joined;
          }
          if (!minutes.tasks.length) minutes.tasks = extractMinutes(meeting.transcript, ctx).tasks;
          engine = 'ai';
        } catch (error) {
          toast(`A IA não conseguiu montar a ata (${errorMessage(error)}). Montei por regras.`, 'info');
        }
      }
      minutes ??= extractMinutes(meeting.transcript, ctx);
      status = '';
      pct = null;
      building = false;
      draw();
      await review(minutes, engine);
    } catch (error) {
      toastError(error);
    } finally {
      building = false;
      status = '';
      pct = null;
      draw();
    }
  }

  /** Revisão: resumo, decisões e "quem faz o quê" editáveis antes de entrar na página. @param {Minutes} minutes @param {'ai' | 'rules'} engine */
  async function review(minutes, engine) {
    let rows = minutes.tasks.map((t) => ({ ...t, member: matchMember(t.who, opts.members) }));
    /** Tarefas já criadas: se uma falhar no meio, tentar de novo não repete as outras. @type {Map<string, string>} */
    const created = new Map();
    const memberOptions = (/** @type {any} */ row) => html`<option value="">Sem responsável</option>
      ${opts.members.map((m) => html`<option value="${m.userId}" ${row.member?.userId === m.userId ? html`selected` : ''}>${m.name}</option>`)}
      ${row.who && !row.member ? html`<option value="ext:${row.who}" selected>${row.who} (fora da equipe)</option>` : ''}`;
    const rowHtml = (/** @type {any} */ row, /** @type {number} */ i) => html`<div class="mr-task" data-row="${i}">
        <input class="input" name="t-title-${i}" value="${row.title}" maxlength="200" aria-label="O que fazer" required>
        <select class="input" name="t-who-${i}" aria-label="Responsável">${memberOptions(row)}</select>
        <input class="input" type="date" name="t-due-${i}" value="${row.due ?? ''}" aria-label="Prazo">
        ${opts.canTasks ? html`<label class="check"><input type="checkbox" name="t-make-${i}" ${row.who && !row.member ? '' : html`checked`}><span>Criar tarefa</span></label>` : ''}
        <button type="button" class="icon-btn icon-btn--sm" data-mr="del" data-i="${i}" aria-label="Tirar tarefa">${icon('x')}</button>
      </div>`;
    const done = openDialog({
      title: engine === 'ai' ? 'Ata montada pela IA' : 'Ata montada por regras',
      description: 'Revise. As marcadas com "Criar tarefa" viram tarefas do Master e aparecem no Hoje do responsável.',
      wide: true,
      body: html`<label class="field"><span class="field__label">Resumo (uma frase por linha)</span><textarea class="input" name="summary" rows="5">${minutes.summary.join('\n')}</textarea></label>
        <label class="field"><span class="field__label">Assuntos tratados ("# Assunto" e um ponto por linha)</span><textarea class="input" name="topics" rows="8">${topicsToText(minutes.topics ?? [])}</textarea></label>
        <label class="field"><span class="field__label">Decisões (uma por linha)</span><textarea class="input" name="decisions" rows="3">${minutes.decisions.join('\n')}</textarea></label>
        <label class="field"><span class="field__label">Pendências e dúvidas (uma por linha)</span><textarea class="input" name="open" rows="3">${(minutes.open ?? []).join('\n')}</textarea></label>
        <div class="field"><span class="field__label">Quem faz o quê</span>
          <div class="mr-tasks" data-mr-list>${rows.map(rowHtml)}</div>
          <button type="button" class="btn btn--ghost btn--sm mr-add" data-mr="add">${icon('plus')}<span>Adicionar tarefa</span></button></div>
        <div class="form-grid">
          ${opts.canTasks
            ? html`<label class="field"><span class="field__label">Projeto das tarefas</span><select class="input" name="project"><option value="">Nenhum (só a reunião)</option>
                ${opts.products.map((p) => html`<option value="${p.id}" ${p.id === opts.productId ? html`selected` : ''}>${p.name}</option>`)}</select></label>`
            : ''}
          ${opts.hasContent()
            ? html`<label class="field"><span class="field__label">Na página</span><select class="input" name="mode"><option value="append">Adicionar a ata no fim</option><option value="replace">Trocar o conteúdo pela ata</option></select></label>`
            : ''}
        </div>`,
      submitLabel: 'Inserir ata na página',
      onSubmit: async (form) => {
        const lines = (/** @type {string} */ name) => String(form.get(name) ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
        const productId = String(form.get('project') ?? '') || null;
        /** @type {(import('../../core/minutes.js').MinutesTask & { taskId?: string })[]} */
        const tasks = [];
        for (const el of /** @type {HTMLElement[]} */ ([...(document.querySelector('dialog[open] [data-mr-list]')?.querySelectorAll('[data-row]') ?? [])])) {
          const i = el.dataset.row;
          const title = String(form.get(`t-title-${i}`) ?? '').trim();
          if (title.length < 2) continue;
          const who = String(form.get(`t-who-${i}`) ?? '');
          const due = String(form.get(`t-due-${i}`) ?? '') || null;
          const member = opts.members.find((m) => m.userId === who) ?? null;
          /** @type {import('../../core/minutes.js').MinutesTask & { taskId?: string }} */
          const task = { title, who: member ? member.name : who.startsWith('ext:') ? who.slice(4) : null, due };
          if (opts.canTasks && form.get(`t-make-${i}`)) {
            if (!member && task.who) task.title = `${title} (${task.who})`.slice(0, 200);
            const key = String(i);
            if (!created.has(key)) created.set(key, await opts.createTask({ title: task.title, assigneeId: member?.userId ?? null, dueDate: due, productId }));
            task.taskId = created.get(key);
          }
          tasks.push(task);
        }
        const blocks = minutesToBlocks({ summary: lines('summary'), decisions: lines('decisions'), tasks, open: lines('open'), topics: textToTopics(String(form.get('topics') ?? '')) }, { participants: meeting.participants, engine });
        opts.applyMinutes(blocks, /** @type {'append' | 'replace'} */ (String(form.get('mode') ?? 'append')));
      },
    });
    const dialog = /** @type {HTMLElement | null} */ (document.querySelector('dialog[open]'));
    const list = dialog?.querySelector('[data-mr-list]');
    dialog?.addEventListener('click', (e) => {
      const btn = /** @type {HTMLElement} */ (e.target).closest('[data-mr]');
      if (!btn || !list) return;
      if (/** @type {HTMLElement} */ (btn).dataset.mr === 'add') {
        const i = rows.length;
        rows = [...rows, { title: '', who: null, due: null, member: null }];
        list.insertAdjacentHTML('beforeend', String(rowHtml(rows[i], i)));
        /** @type {HTMLInputElement | null} */ (list.querySelector(`[name="t-title-${i}"]`))?.focus();
      } else {
        list.querySelector(`[data-row="${/** @type {HTMLElement} */ (btn).dataset.i}"]`)?.remove();
      }
    });
    if (await done) toast('Ata inserida na página.', 'success');
  }

  slot.addEventListener('click', (e) => {
    const btn = /** @type {HTMLElement} */ (e.target).closest('[data-mt]');
    if (!btn) return;
    const action = /** @type {HTMLElement} */ (btn).dataset.mt;
    if (action === 'record') record(false);
    if (action === 'record-tab') record(true);
    if (action === 'stop') stop();
    if (action === 'paste') pasteOrEdit('paste');
    if (action === 'edit') pasteOrEdit('edit');
    if (action === 'build') build();
    if (action === 'again') pump();
    if (action === 'share') share();
    if (action === 'ask' && aiOn()) openAsk({ title: opts.title(), date: formatDate(meeting.date), segments: namedTranscript() });
    const saved = audios.find((a) => a.id === /** @type {HTMLElement} */ (btn).dataset.id);
    if (action === 'recover' && saved) recover(saved);
    if (action === 'audio-get' && saved) downloadAudio(saved);
    if (action === 'audio-del' && saved) removeAudio(saved);
    if (action === 'all') {
      showAll = true;
      draw();
    }
    if (action === 'rm-person') {
      meeting.participants.splice(Number(/** @type {HTMLElement} */ (btn).dataset.i), 1);
      persist();
      draw();
    }
  }, { signal: ac.signal });
  slot.addEventListener('change', (e) => {
    const target = /** @type {HTMLInputElement} */ (e.target);
    if (target.name === 'mt-date' && target.value) {
      meeting.date = target.value;
      persist();
    }
    if (target.name === 'mt-person') {
      const name = target.value.trim().slice(0, 80);
      if (name && !meeting.participants.some((p) => fold(p) === fold(name))) {
        meeting.participants.push(name);
        persist();
      }
      draw();
      /** @type {HTMLInputElement | null} */ (slot.querySelector('[name="mt-person"]'))?.focus();
    }
    if (target.matches('[data-mt-file]') && target.files?.[0]) upload(target.files[0]);
  }, { signal: ac.signal });

  draw();
  audioStore.list(opts.pageId).then((list) => {
    if (gone || !list.length) return;
    audios = [...list.filter((a) => !audios.some((x) => x.id === a.id)), ...audios];
    draw();
  }).catch(() => {}); // navegador sem armazenamento: só não há o que retomar
  return {
    /** Gravando ou transcrevendo? (a página avisa antes de sair) */
    busy: () => Boolean(rec) || busy || queue.length > 0,
    destroy() {
      gone = true;
      ac.abort();
      if (timer) clearInterval(timer);
      rec?.stop();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    },
  };
}
