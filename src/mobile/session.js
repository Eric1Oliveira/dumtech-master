// O login do celular tem duas partes: a sessão do app (desbloqueio, 30 min, até 12 h) e a sessão do Supabase
// da pessoa, só desta aba, para editar com as mesmas regras do site. As duas abrem e fecham juntas.

import './boot.js';
import { data } from '../services/data.js';
import { api } from './api.js';
import { getSession, setSession, clearSession } from './device.js';

const ORG_KEY = 'dum.phone.org';

/** Depois do desbloqueio. @param {{ session: string, auth?: { access_token: string, refresh_token: string } | null }} unlock */
export async function begin(unlock) {
  setSession(unlock.session);
  if (unlock.auth) await data.auth.adoptSession(unlock.auth).catch(() => null);
}

/** Bloquear, desligar ou sessão vencida: o servidor já encerra o login; aqui some da aba. */
export async function end() {
  clearSession();
  sessionStorage.removeItem(ORG_KEY);
  await data.auth.dropSession().catch(() => null);
}

/** A organização do celular (o sistema completo abre nela). @param {string} orgId */
export const rememberOrg = (orgId) => (orgId ? sessionStorage.setItem(ORG_KEY, orgId) : undefined);

/** Garante o login da pessoa antes de editar (abre de novo se a aba perdeu). */
export async function ensureEdit() {
  if (await data.auth.getUser().catch(() => null)) return;
  const session = getSession();
  if (!session) throw new Error('O app foi bloqueado. Desbloqueie de novo.');
  const r = await api('auth', { session });
  await data.auth.adoptSession(r.auth);
}
