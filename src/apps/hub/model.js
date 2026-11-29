// O DumTech Hub como as telas do Master mostram: o retrato que a função `apps` traz + as regras do
// próprio painel (rules/, cópias fiéis). Sem DOM e sem rede (tests/apps.test.js).

import { montarClientes, versaoAlvo, versaoPendente, ATALHOS, filtrar, CANAIS } from './rules/gestao.js';
import { montarFila, numerosDoMes, urgentes } from './rules/fila.js';
import { diaLocal, ultimosDias, ESTADOS_DE_USO } from './rules/saude.js';
import { descreverEvento, SITUACAO, precoVigente, situacaoDoPlano, ordenarPlanos } from './rules/mensalidade.js';
import { dinheiro, data, quando, relativo, numero, contagem } from './rules/formato.js';
import { modulo } from './rules/modulos.js';

export { ESTADOS_DE_USO, SITUACAO, CANAIS, modulo, dinheiro, data, quando, relativo };

export const TIPOS = { vitalicia: 'Vitalícia', assinatura: 'Assinatura', teste: 'Teste grátis' };
export const LICENCA = {
  ativa: { texto: 'Ativa', tom: 'ok' },
  suspensa: { texto: 'Suspensa', tom: 'warn' },
  cancelada: { texto: 'Cancelada', tom: 'danger' },
  expirada: { texto: 'Vencida', tom: 'danger' },
};
/** Tom do painel → tom do Master (status-pill / todo). */
export const TOM = { ok: 'ok', aviso: 'warn', ruim: 'danger', marca: 'info', neutro: 'muted' };

/** Os atalhos do painel, com "Todos" na frente. */
export const QUICK = [{ id: '', texto: 'Todos', filtros: {} }, ...ATALHOS.filter((a) => a.id === 'online' || a.id === 'atencao'),
  ...ATALHOS.filter((a) => a.id !== 'online' && a.id !== 'atencao')];

/** @param {any[]} linhas @param {string} quick @param {string} busca */
export const filterRows = (linhas, quick, busca, now = new Date()) =>
  filtrar(linhas, { busca, filtros: QUICK.find((q) => q.id === quick)?.filtros ?? {} }, now);

/** @param {any} snap @param {Date} [now] */
export function hubModel(snap, now = new Date()) {
  const atual = snap.versoes?.[0] ?? null;
  const publicada = String(atual?.versao || '');
  const produtos = snap.produtos ?? [];
  const linhas = montarClientes({
    clientes: snap.clientes, ativacoes: snap.ativacoes, presencas: snap.presencas, liberacoes: snap.liberacoes,
    gestao: snap.gestao, faixas: snap.faixas, aparelhos: snap.aparelhos, testes: snap.testes, publicada,
    forcadaGeral: Boolean(atual?.forcada), alvo: versaoAlvo(snap.lancamentos ?? [], publicada),
    mensalidades: snap.mensalidades, catalogo: produtos.filter((p) => p.ativo).map((p) => p.codigo),
  }, now);
  const fila = montarFila({
    pedidos: snap.pedidosAssinatura, automatica: Boolean(snap.config?.cobranca_automatica), avisosMP: snap.avisosMP,
    mensalidades: snap.mensalidades, pedidosLoja: snap.pedidosLoja, linhas,
    pendente: versaoPendente(snap.lancamentos ?? [], publicada)?.versao || '', tentativas: snap.resumo?.tentativas_24h ?? 0,
  }, now);
  const ativos = linhas.filter((l) => l.uso);
  const online = linhas.filter((l) => l.online > 0).sort((a, b) => String(a.onlineDesde ?? '').localeCompare(String(b.onlineDesde ?? '')));
  const days = ultimosDias(30, now);
  const perDay = new Map(days.map((d) => [d, 0]));
  for (const l of linhas) for (const p of l.serie) if (perDay.has(p.dia)) perDay.set(p.dia, perDay.get(p.dia) + p.valor);
  return {
    at: snap.at,
    linhas,
    fila,
    urgentes: urgentes(fila),
    mes: numerosDoMes(snap.mensalidades ?? []),
    online,
    computadoresOnline: online.reduce((s, l) => s + l.online, 0),
    ativos: ativos.length,
    usando: ativos.filter((l) => l.uso === 'usando' || l.uso === 'comecando').length,
    atencao: ativos.filter((l) => ['sumiu', 'nunca', 'sem_ativar', 'esfriando'].includes(l.uso)).length,
    uso30: days.map((dia) => ({ dia, valor: perDay.get(dia) })),
    vendas: salesView(snap.vendas ?? [], now),
    publicada,
    precos: pricesView(snap),
    timeline: timeline(snap, now),
  };
}

// ---------------------------------------------------------------- vendas --
/** Vendas da loja e diretas (pedidos atendidos), por mês, com o que está esperando liberar. */
export function salesView(vendas, now = new Date()) {
  const month = (d) => diaLocal(new Date(d)).slice(0, 7);
  const thisMonth = diaLocal(now).slice(0, 7);
  const months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 15);
    months.push({ key: diaLocal(d).slice(0, 7), total: 0, count: 0 });
  }
  const byKey = new Map(months.map((m) => [m.key, m]));
  const done = vendas.filter((v) => v.atendido_em);
  for (const v of done) {
    const m = byKey.get(month(v.atendido_em));
    if (m) {
      m.total += Number(v.total || 0);
      m.count += 1;
    }
  }
  const current = byKey.get(thisMonth);
  const year = months.reduce((s, m) => s + m.total, 0);
  const yearCount = months.reduce((s, m) => s + m.count, 0);
  return {
    months,
    month: current?.total ?? 0,
    monthCount: current?.count ?? 0,
    year,
    yearCount,
    ticket: yearCount ? year / yearCount : 0,
    rows: vendas.map((v) => ({
      id: v.id, clienteId: v.cliente_id, nome: v.nome, total: Number(v.total || 0), canal: CANAIS[v.origem] ?? v.origem ?? '',
      itens: (v.itens ?? []).map((i) => i?.nome || modulo(i?.codigo).nome).filter(Boolean).join(' + '),
      quando: v.atendido_em ?? v.criado_em, feita: Boolean(v.atendido_em), cupom: v.cupom || '', desconto: Number(v.desconto || 0),
    })),
  };
}

// ---------------------------------------------------------------- preços --
export function pricesView(snap) {
  const mensal = new Map((snap.modulosMensais ?? []).map((m) => [m.codigo, m]));
  return {
    modulos: (snap.produtos ?? []).map((p) => ({
      codigo: p.codigo, nome: p.nome || modulo(p.codigo).nome, cor: modulo(p.codigo).cor, ativo: p.ativo,
      vitalicio: Number(p.preco || 0), mensal: mensal.has(p.codigo) ? Number(mensal.get(p.codigo).preco || 0) : null,
      papel: mensal.get(p.codigo)?.papel ?? null, aVenda: mensal.get(p.codigo)?.a_venda ?? false,
    })),
    base: snap.config?.preco_base != null ? Number(snap.config.preco_base) : null,
    adicional: snap.config?.preco_adicional != null ? Number(snap.config.preco_adicional) : null,
    automatica: Boolean(snap.config?.cobranca_automatica),
    planos: ordenarPlanos(snap.planos ?? []).map((p) => ({
      id: p.id, nome: p.nome, descricao: p.descricao, modulos: p.modulos ?? [], preco: Number(p.preco || 0),
      vigente: precoVigente(p), promoPreco: p.promo_preco != null ? Number(p.promo_preco) : null, promoAte: p.promo_ate,
      promoRotulo: p.promo_rotulo, destaque: p.destaque, situacao: situacaoDoPlano(p),
    })),
  };
}

export const PLAN_STATE = {
  site: { texto: 'No site', tom: 'ok' },
  cupom: { texto: 'Só por cupom', tom: 'info' },
  desligado: { texto: 'Desligado', tom: 'muted' },
};

// --------------------------------------------------------- linha do tempo --
/** O que aconteceu por último: assinaturas, clientes novos e vendas (mais novo primeiro). */
export function timeline(snap, now = new Date()) {
  const limit = new Date(now.getTime() - 30 * 864e5);
  const byLicense = new Map((snap.mensalidades ?? []).map((m) => [m.licenca_id, m]));
  const items = [];
  for (const e of snap.eventos ?? []) {
    const m = byLicense.get(e.licenca_id);
    const { titulo, detalhe } = descreverEvento(e);
    items.push({ at: e.criado_em, kind: 'sub', title: m ? `${m.nome}: ${titulo.charAt(0).toLowerCase()}${titulo.slice(1)}` : titulo,
      detail: [detalhe, e.quem].filter(Boolean).join(' · '), clienteId: m?.cliente_id ?? null });
  }
  for (const c of snap.clientes ?? []) {
    if (c.cliente_desde && new Date(c.cliente_desde) >= limit) {
      items.push({ at: c.cliente_desde, kind: 'client', title: c.licenca_id ? `${c.nome} virou cliente` : `${c.nome} instalou o Hub`,
        detail: c.licenca_id ? TIPOS[c.tipo] ?? '' : 'sem chave ainda', clienteId: c.cliente_id });
    }
  }
  for (const v of snap.vendas ?? []) {
    if (v.atendido_em && new Date(v.atendido_em) >= limit) {
      items.push({ at: v.atendido_em, kind: 'sale', title: `Venda: ${v.nome}`, detail: `${dinheiro(v.total)} · ${CANAIS[v.origem] ?? v.origem}`, clienteId: v.cliente_id });
    }
  }
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 14);
}

// ------------------------------------------------- "precisa de você" (fila) --
const ola = (nome) => `Olá, ${String(nome || '').split(/\s+/)[0] || 'tudo bem'}!`;
const emDias = (dias) => (dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : dias === -1 ? 'ontem' : dias > 1 ? `em ${dias} dias` : `há ${Math.abs(dias)} dias`);
const oQueFoiPedido = (p) => `${p.adicionais?.length ? `Base + ${p.adicionais.map((c) => modulo(c).nome).join(', ')}` : 'Plano'} por ${dinheiro(p.valor)}/mês`;

/**
 * Um item da fila do painel como o Master desenha: título, detalhe, tom, botões (ações do Hub) e o
 * WhatsApp com a mensagem pronta (as mesmas do painel).
 * @returns {{ key: string, tone: 'error' | 'warn' | 'info', icon: string, title: string, detail: string, clienteId: string | null,
 *   actions: { op: string, args: Record<string, unknown>, label: string, primary?: boolean, confirm?: string, done: string }[],
 *   whatsapp: { phone: string, text: string } | null, href: string | null }}
 */
export function queueView(item, now = new Date()) {
  const m = item.mensal;
  const base = { key: item.chave, tone: /** @type {'error' | 'warn' | 'info'} */ (item.urgente ? 'error' : 'info'), clienteId: item.clienteId ?? null, actions: [], whatsapp: null, href: item.clienteId ? `#/apps/hub/clientes/${item.clienteId}` : null };
  const wa = (phone, text) => (phone ? { phone, text } : null);
  switch (item.tipo) {
    case 'aviso_mp':
      return { ...base, tone: 'error', icon: 'alert', title: item.quantos === 1 ? 'Um aviso do Mercado Pago não deu certo' : `${item.quantos} avisos do Mercado Pago não deram certo`,
        detail: `O último, ${quando(item.ultimo?.recebido_em, now)}: ${item.ultimo?.erro ?? ''}. A conferência diária tenta acertar sozinha.` };
    case 'confirmar': {
      const p = item.pedido;
      return { ...base, tone: 'error', icon: 'wallet', title: `${p.nome} quer assinar`,
        detail: `${oQueFoiPedido(p)} · pediu ${quando(p.criado_em, now)}. Confira o pagamento antes de confirmar.`,
        actions: [
          { op: 'sub.confirm', args: { pedido: p.id }, label: 'Confirmar assinatura', primary: true, done: `Assinatura de ${p.nome} confirmada.`,
            confirm: `Confirmar a assinatura de ${p.nome}? A licença vira mensal com este plano e o cliente recebe um e-mail.` },
          { op: 'sub.discard', args: { pedido: p.id }, label: 'Descartar', done: 'Pedido descartado.', confirm: `Descartar o pedido de ${p.nome}? Nada muda na licença dele.` },
        ],
        whatsapp: wa(p.telefone, `${ola(p.nome)} Vi o seu pedido de assinatura e queria combinar o pagamento com você. Posso ajudar em algo?`) };
    }
    case 'cobranca':
      return { ...base, tone: 'error', icon: 'wallet',
        title: m.situacao === 'consulta' ? `${m.nome} está só para consulta` : `Pagamento de ${m.nome} a confirmar`,
        detail: m.situacao === 'consulta' ? `O Hub dele está só para consulta desde ${data(m.expira_em)}.` : `${dinheiro(m.valor)}/mês · ${m.expira_em ? `${new Date(`${m.expira_em}T23:59:59`) < now ? 'venceu' : 'vence'} ${quando(m.expira_em, now)}` : 'sem data'}.`,
        actions: [{ op: 'sub.paid', args: { licenca: m.licenca_id }, label: 'Pagamento em dia', primary: true, done: `${m.nome} está em dia.` }],
        whatsapp: wa(m.telefone, `${ola(m.nome)} Passando porque a mensalidade do DumTech Hub não foi confirmada este mês. Às vezes é só o cartão que mudou ou ficou sem limite. Posso te ajudar a acertar?`) };
    case 'pedido_loja':
      return { ...base, tone: 'error', icon: 'package', title: item.quantos === 1 ? 'Um pedido da loja em aberto' : `${item.quantos} pedidos da loja em aberto`,
        detail: 'Libere a chave ou descarte em Vendas para a lista ficar limpa.', href: '#/apps/hub/vendas' };
    case 'teste_acabando':
    case 'teste_terminou':
      return { ...base, tone: 'warn', icon: 'clock',
        title: item.tipo === 'teste_acabando' ? `Teste de ${m.nome} termina ${emDias(item.dias)}` : `Teste de ${m.nome} terminou sem assinatura`,
        detail: item.tipo === 'teste_acabando' ? `Termina em ${data(m.expira_em)}. Boa hora para perguntar como foi e ajudar a assinar.` : `Terminou ${emDias(item.dias)}. Os dados dele continuam lá, só para consulta.`,
        actions: [{ op: 'sub.extend', args: { licenca: m.licenca_id, dias: 7 }, label: '+7 dias', done: `O teste de ${m.nome} ganhou mais 7 dias.` }],
        whatsapp: wa(m.telefone, item.tipo === 'teste_acabando'
          ? `${ola(m.nome)} O seu teste do DumTech Hub termina ${emDias(item.dias)}. O que está achando? Se quiser continuar, eu te ajudo a escolher o plano.`
          : `${ola(m.nome)} O seu teste grátis do DumTech Hub terminou. O que achou? Os seus dados continuam guardados. Se quiser continuar, eu te ajudo a assinar.`) };
    case 'cancelou':
      return { ...base, tone: 'warn', icon: 'xCircle', title: `${m.nome} cancelou a assinatura`,
        detail: `Funciona até ${data(m.expira_em)} (${emDias(item.dias)}).`,
        actions: [{ op: 'sub.reopen', args: { licenca: m.licenca_id }, label: 'Reabrir', done: 'Assinatura reaberta.', confirm: `Reabrir a assinatura de ${m.nome}? Volta a valer, sem prazo.` }],
        whatsapp: wa(m.telefone, `${ola(m.nome)} Vi que você cancelou o DumTech Hub. Posso perguntar o que faltou? Sua opinião me ajuda muito.`) };
    case 'retorno':
      return { ...base, tone: 'warn', icon: 'calendar', title: `Retornar para ${item.nome}`,
        detail: item.dias === 0 ? 'Combinado para hoje.' : `Estava combinado para ${emDias(item.dias)}.`,
        actions: [{ op: 'client.followup', args: { cliente: item.clienteId, data: null }, label: 'Feito', done: 'Retorno feito.' }] };
    case 'sem_instalar':
      return { ...base, tone: 'info', icon: 'download', title: `${m.nome} ainda não instalou o Hub`,
        detail: `Começou o teste ${quando(m.criado_em, now)} e não ativou em nenhum computador. Uma ajuda agora vale ouro.`,
        whatsapp: wa(m.telefone, `${ola(m.nome)} Vi que você começou o teste do DumTech Hub. Conseguiu instalar? Se quiser, te ajudo agora mesmo.`) };
    case 'parou':
      return { ...base, tone: 'warn', icon: 'alert', title: `${m.nome} parou de usar o Hub`,
        detail: item.ultimoUso ? `Último uso ${relativo(item.ultimoUso, now)}. Assinante em dia: vale saber se está tudo bem.` : 'Assinante em dia sem uso recente.',
        whatsapp: wa(m.telefone, `${ola(m.nome)} Passando para saber se está tudo certo com o DumTech Hub. Precisa de alguma ajuda?`) };
    case 'teste_novo':
      return { ...base, tone: 'info', icon: 'star', title: `${m.nome} começou o teste`,
        detail: `Começou ${quando(m.criado_em, now)}. Uma mensagem de boas-vindas ajuda a dar o primeiro passo.`,
        whatsapp: wa(m.telefone, `${ola(m.nome)} Que bom ter você testando o DumTech Hub! Qualquer dúvida para começar, é só me chamar.`) };
    case 'versao':
      return { ...base, tone: 'info', icon: 'rocket', title: `Versão ${item.versao} do Hub pronta para lançar`,
        detail: 'Nenhum cliente recebe até você escolher, no Painel DumTech › Atualizações.' };
    case 'tentativas':
      return { ...base, tone: 'warn', icon: 'shield', title: `${numero(item.quantos)} chaves recusadas nas últimas 24 horas`,
        detail: 'Pode ser alguém digitando errado ou tentando uma chave que não é dele.' };
    default:
      return { ...base, icon: 'info', title: item.nome || item.tipo, detail: '' };
  }
}

/** "3 clientes · 2 online" para cabeçalhos. */
export const plural = contagem;
