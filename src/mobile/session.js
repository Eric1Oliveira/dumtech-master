// O login do celular tem duas partes: a sessão do app (desbloqueio, 30 min, até 12 h) e a sessão do Supabase
// da pessoa, só desta aba, para editar com as mesmas regras do site. O desbloqueio não espera a segunda:
// ela abre logo depois, em segundo plano (warmEdit), e a camada de dados só carrega quando precisa.

import './boot.js';
import { api } from './api.js';
import { getSession, setSession, clearSession } from './device.js';

const ORG_KEY = 'dum.phone.org';
const dataLayer = () => import('../services/data.js').then((m) => m.data);

/** Depois do desbloqueio. @param {{ session: string }} unlock */
export function begin(unlock) {
  setSession(unlock.session);
}

/** Bloquear, desligar ou sessão vencida: o servidor já encerra o login; aqui some da aba. */
export async function end() {
  clearSession();
  sessionStorage.removeItem(ORG_KEY);
  if (!sessionStorage.getItem('dum.phone.auth')) return; // nunca abriu o login de edição: nada a carregar
  await (await dataLayer()).auth.dropSession().catch(() => null);
}

/** A organização do celular (o sistema completo abre nela). @param {string} orgId */
export const rememberOrg = (orgId) => (orgId ? sessionStorage.setItem(ORG_KEY, orgId) : undefined);

let opening = /** @type {Promise<void> | null} */ (null);

/** Garante o login da pessoa antes de editar (abre se ainda não abriu). */
export function ensureEdit() {
  opening ??= (async () => {
    const data = await dataLayer();
    if (await data.auth.getUser().catch(() => null)) return;
    const session = getSession();
    if (!session) throw new Error('O app foi bloqueado. Desbloqueie de novo.');
    const r = await api('auth', { session });
    await data.auth.adoptSession(r.auth);
  })().finally(() => {
    opening = null;
  });
  return opening;
}

/** Abre um login de edição novo por cima do atual (o anterior pode ter vencido com o app bloqueado). */
export function renewEdit() {
  if (!sessionStorage.getItem('dum.phone.auth')) return;
  (async () => {
    const r = await api('auth', { session: getSession() });
    await (await dataLayer()).auth.adoptSession(r.auth);
  })().catch(() => null);
}

/** Logo depois de abrir: deixa a edição pronta sem a pessoa esperar. */
export const warmEdit = () => {
  ensureEdit().catch(() => null);
};

/** A camada de dados (carrega na primeira edição). */
export const editData = dataLayer;
