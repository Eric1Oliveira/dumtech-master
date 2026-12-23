// Áudio das reuniões guardado só neste navegador (IndexedDB), gravado aos poucos: se a aba fechar ou a
// transcrição falhar, dá para retomar. Nada daqui vai ao servidor.

/**
 * @typedef {Object} SavedAudio
 * @property {string} id
 * @property {string} pageId
 * @property {string} at          quando começou (ISO)
 * @property {number} base        segundos de reunião antes desta gravação
 * @property {number} durationS   0 = a gravação foi interrompida
 * @property {number} until       segundos desta gravação já transcritos
 * @property {boolean} done       transcrição completa
 */

/** @returns {Promise<IDBDatabase>} */
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('dum-reunioes', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('audios', { keyPath: 'id' }).createIndex('page', 'pageId');
    req.result.createObjectStore('parts', { keyPath: ['id', 'n'] });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/**
 * @param {IDBTransactionMode} mode
 * @param {(tx: IDBTransaction) => IDBRequest | void} work
 * @returns {Promise<any>}
 */
async function run(mode, work) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['audios', 'parts'], mode);
      const req = work(tx);
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onabort = () => reject(tx.error ?? new Error('Não consegui guardar o áudio neste computador.'));
    });
  } finally {
    db.close();
  }
}

const partsOf = (/** @type {string} */ id) => IDBKeyRange.bound([id, 0], [id, Infinity]);

export const audioStore = {
  /** @param {string} pageId @param {number} base @returns {Promise<SavedAudio>} */
  async start(pageId, base) {
    const audio = { id: crypto.randomUUID(), pageId, at: new Date().toISOString(), base, durationS: 0, until: 0, done: false };
    await run('readwrite', (tx) => void tx.objectStore('audios').put(audio));
    navigator.storage?.persist?.().catch(() => {}); // pede ao navegador para não apagar sozinho
    return audio;
  },
  /** @param {string} id @param {number} n @param {Blob} blob */
  addPart: (id, n, blob) => run('readwrite', (tx) => void tx.objectStore('parts').put({ id, n, blob })),
  /** @param {SavedAudio} audio */
  update: (audio) => run('readwrite', (tx) => void tx.objectStore('audios').put({ ...audio })),
  /** @param {string} pageId @returns {Promise<SavedAudio[]>} */
  async list(pageId) {
    const rows = await run('readonly', (tx) => tx.objectStore('audios').index('page').getAll(pageId));
    return rows.sort((/** @type {SavedAudio} */ a, /** @type {SavedAudio} */ b) => a.at.localeCompare(b.at));
  },
  /** @param {string} id @returns {Promise<Blob | null>} */
  async blob(id) {
    const parts = await run('readonly', (tx) => tx.objectStore('parts').getAll(partsOf(id)));
    return parts.length ? new Blob(parts.map((/** @type {{ blob: Blob }} */ p) => p.blob), { type: 'audio/webm' }) : null;
  },
  /** @param {string} id @returns {Promise<void>} */
  remove: (id) => run('readwrite', (tx) => {
    tx.objectStore('audios').delete(id);
    tx.objectStore('parts').delete(partsOf(id));
  }),
};
