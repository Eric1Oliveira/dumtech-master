// Memória curta das leituras: voltar a uma tela já aberta não espera o servidor (o Supabase fica nos EUA e cada
// ida leva ~0,5 s). Regras:
// - Leituras de lista (list, listMine…) valem por 60 s; pedidos iguais ao mesmo tempo viram um só.
// - Qualquer outra chamada que não seja leitura conhecida (salvar, excluir, mudar…) limpa tudo ao terminar:
//   o que você mudou aparece na hora. O que outra pessoa mudou aparece em até 1 minuto.
// - Fica de fora o que precisa estar sempre fresco ou é sensível: editor do Caderno, abrir segredo, sininho,
//   login e o retrato dos produtos (que tem a própria memória).
// Cada chamada devolve uma cópia: a tela pode mexer no que recebeu sem estragar a memória.

const TTL_MS = 60_000;

/** Leituras guardadas na memória: "grupo.método". */
const CACHED = new Set([
  'orgs.listMine', 'customers.list', 'customerContacts.list', 'customerProducts.list', 'payments.list', 'products.list',
  'proposals.list', 'projects.list', 'tasks.list', 'assets.list', 'assetLinks.list', 'monitors.list', 'saleItems.list',
  'documents.list', 'pages.list', 'files.list', 'members.list', 'invites.list', 'orgs.auditViewers', 'automations.list', 'backups.list',
  'integrations.list', 'productEntries.list', 'analytics.keys', 'settings.get', 'vault.settings', 'vault.list', 'vault.received',
  'vault.members', 'telegram.status', 'mobile.devices', 'apps.list', 'audit.list', 'finance.items', 'proposals.items',
  'monitoring.checks', 'monitoring.history', 'analytics.daily', 'analytics.top', 'prefs.get',
]);

/** Leituras que não entram na memória e também não a limpam. */
const FRESH_READS = new Set([
  'auth.getUser', 'auth.onChange', 'auth.hasStoredSession', 'notifications.subscribe', 'pages.get', 'pages.versions', 'pages.version', 'pages.search', 'pages.live', 'pages.room',
  'notifications.list', 'vault.open', 'vault.openShared', 'vault.exportAll', 'vault.sharesOf', 'apps.snapshot', 'apps.detail',
  'apps.refOf', 'health.info', 'invites.preview', 'backups.get', 'ai.status', 'ai.transcribe', 'ai.chat',
]);

/**
 * @template {Record<string, any>} T
 * @param {T} backend
 * @returns {T & { cache: { clear: () => void, writes: () => number } }}
 */
export function cached(backend) {
  /** @type {Map<string, { at: number, value: Promise<any> }>} */
  const memory = new Map();
  const clear = () => memory.clear();
  // Quantas gravações desta tela terminaram: quem lê ao vivo compara antes e depois para saber se a leitura
  // pode ter vindo de antes de algo que a própria tela acabou de mudar.
  let writes = 0;
  const copy = (/** @type {any} */ v) => (v === null || typeof v !== 'object' ? v : structuredClone(v));

  /** @param {string} path @param {(...args: any[]) => any} fn @param {any} owner */
  const wrap = (path, fn, owner) => {
    if (CACHED.has(path)) {
      return (/** @type {any[]} */ ...args) => {
        const key = `${path}:${JSON.stringify(args)}`;
        const hit = memory.get(key);
        if (hit && Date.now() - hit.at < TTL_MS) return hit.value.then(copy);
        const value = Promise.resolve(fn.apply(owner, args));
        memory.set(key, { at: Date.now(), value });
        value.catch(() => memory.get(key)?.value === value && memory.delete(key)); // erro não fica guardado
        return value.then(copy);
      };
    }
    if (FRESH_READS.has(path)) return fn.bind(owner);
    return async (/** @type {any[]} */ ...args) => {
      try {
        return await fn.apply(owner, args);
      } finally {
        writes += 1;
        clear(); // mudou alguma coisa: a próxima leitura vai ao servidor
      }
    };
  };

  /** @type {any} */
  const out = { cache: { clear, writes: () => writes } };
  for (const [group, value] of Object.entries(backend)) {
    if (value && typeof value === 'object') {
      out[group] = {};
      for (const [name, fn] of Object.entries(value)) {
        out[group][name] = typeof fn === 'function' ? wrap(`${group}.${name}`, fn, value) : fn;
      }
    } else {
      out[group] = typeof value === 'function' ? wrap(group, value, backend) : value;
    }
  }
  return out;
}
