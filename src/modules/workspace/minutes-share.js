// Enviar a ata: texto pronto para o WhatsApp (editável) ou PDF pela impressão do navegador.
// Usa o que está na página agora, com as correções feitas à mão.

import { html, createElement } from '../../shared/utils/dom.js';
import { formatDate } from '../../shared/utils/format.js';
import { minutesMessage, shareableBlocks } from '../../core/minutes.js';
import { runsText } from '../../core/blocks.js';
import { whatsappLink } from '../../core/customers.js';
import { openDialog } from '../../shared/components/dialog.js';
import { toast } from '../../shared/components/feedback.js';
import { icon } from '../../shared/components/icons.js';

/** @typedef {import('../../core/blocks.js').Block} Block */
/**
 * @typedef {{ title: string, date: string, participants: string[], blocks: Block[], taskNote: (b: Block) => string,
 *   contacts: { id: string, name: string, phone: string }[], customerId: string | null }} ShareInput
 */

/** @param {ShareInput} o */
export function openShare(o) {
  const message = minutesMessage(o.blocks, { title: o.title, date: formatDate(o.date), taskNote: o.taskNote });
  const done = openDialog({
    title: 'Enviar ata',
    description: 'Revise o texto antes de mandar. O PDF sai com o conteúdo da página.',
    wide: true,
    body: html`<label class="field"><span class="field__label">Para</span><select class="input" name="to"><option value="">Escolher o contato no WhatsApp</option>
        ${o.contacts.map((c) => html`<option value="${c.phone}" ${c.id === o.customerId ? html`selected` : ''}>${c.name}</option>`)}</select></label>
      <label class="field"><span class="field__label">Mensagem</span><textarea class="input" name="text" rows="14" required>${message}</textarea></label>
      <div class="mt-share"><button type="button" class="btn btn--secondary btn--sm" data-share="pdf">${icon('printer')}<span>Salvar em PDF</span></button>
        <button type="button" class="btn btn--ghost btn--sm" data-share="copy">${icon('copy')}<span>Copiar texto</span></button></div>`,
    submitLabel: 'Abrir no WhatsApp',
    onSubmit: (form) => {
      const base = whatsappLink(String(form.get('to') ?? '') || null) ?? 'https://wa.me/';
      window.open(`${base}?text=${encodeURIComponent(String(form.get('text') ?? ''))}`, '_blank', 'noopener');
    },
  });
  const dialog = /** @type {HTMLDialogElement} */ ([...document.querySelectorAll('dialog[open]')].at(-1));
  dialog.addEventListener('click', async (e) => {
    const action = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-share]'))?.dataset.share;
    if (action === 'pdf') printMinutes(o);
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(/** @type {HTMLTextAreaElement} */ (dialog.querySelector('[name=text]')).value);
        toast('Texto copiado.', 'success');
      } catch {
        toast('Não consegui copiar. Selecione o texto e use Ctrl+C.', 'info');
      }
    }
  });
  return done;
}

/** @param {ShareInput} o */
function printMinutes(o) {
  const row = (/** @type {Block} */ b) => {
    const text = runsText(b.text);
    if (b.type === 'h1' || b.type === 'h2') return html`<h2>${text}</h2>`;
    if (b.type === 'h3') return html`<h3>${text}</h3>`;
    if (b.type === 'ul' || b.type === 'ol' || b.type === 'toggle') return html`<p class="print-doc__item">• ${text}</p>`;
    if (b.type === 'todo') return html`<p class="print-doc__item">${b.checked ? '☑' : '☐'} ${text}${o.taskNote(b)}</p>`;
    return html`<p>${text}</p>`;
  };
  const sheet = /** @type {HTMLElement} */ (createElement(html`<article class="print-doc">
      <h1>${o.title}</h1>
      <p class="print-doc__meta">Ata de reunião · ${formatDate(o.date)}</p>
      ${shareableBlocks(o.blocks).map(row)}
    </article>`));
  const title = document.title;
  document.body.append(sheet);
  document.body.classList.add('is-printing-doc');
  document.title = `Ata - ${o.title} - ${o.date}`; // vira o nome do arquivo
  window.addEventListener('afterprint', () => {
    sheet.remove();
    document.body.classList.remove('is-printing-doc');
    document.title = title;
  }, { once: true });
  window.print();
}
