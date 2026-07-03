'use strict';
// FASE 3a — "/perguntar": porte do "Pergunte ao revisor" do painel Análise de
// Pauta (montarContextoChat / montarPromptChat / enviarPerguntaIA em
// analise.js). O contexto vem da nota técnica salva em
// /analises_pauta/{chave}/{parecerKey} + texto dos PDFs cujas URLs ficam
// gravadas dentro da análise (analise.documentos[]).

const { fbGet } = require('./firebase');
const { extrairTextoPdf } = require('./parser');
const { chamarIAtexto } = require('./ia');

const CHAT_CTX_MAX = 60000;   // teto de caracteres do contexto (limita tokens)
const CHAT_TTL_MS  = 60 * 60 * 1000;   // conversa é efêmera, como no painel

// Estado por usuário: { modo: 'item'|'pauta', chave, itemLabel, mensagens[],
//                       contexto, truncado, ts }
const _chats = new Map();

function limparChatsExpirados() {
  const agora = Date.now();
  for (const [k, c] of _chats) if (agora - c.ts > CHAT_TTL_MS) _chats.delete(k);
}

function getChat(userId) { return _chats.get(String(userId)) || null; }
function limparChat(userId) { return _chats.delete(String(userId)); }

// ============================================================
//  Referência a proposição na mensagem ("PL 1234/2026", "pl 1234 2026")
// ============================================================
const RE_ITEM = /^(PL|PLP|PEC|PDL|PDC|MPV|PRC|REQ|REC)[\s.]*([\d.]+)\s*[\/\s]\s*(\d{4})\b[\s—–-]*/i;

function extrairReferenciaItem(texto) {
  const m = RE_ITEM.exec((texto || '').trim());
  if (!m) return null;
  const sigla = m[1].toUpperCase();
  const numero = m[2].replace(/\./g, '');
  return {
    sigla, numero, ano: m[3],
    chave: `${sigla}-${numero}-${m[3]}`,
    label: `${sigla} ${numero}/${m[3]}`,
    resto: texto.slice(m[0].length).trim(),
  };
}

// ============================================================
//  Análise mais recente de uma proposição
//  A análise é indexada por versão do parecer (parecerKey); usamos a entrada
//  mais recente (editadoEm/geradoEm), como especificado no plano.
// ============================================================
async function analiseMaisRecente(chave) {
  const todas = await fbGet(`/analises_pauta/${encodeURIComponent(chave)}`);
  if (!todas || typeof todas !== 'object') return null;
  const entradas = Object.entries(todas)
    .map(([parecerKey, analise]) => ({ parecerKey, analise }))
    .filter(e => e.analise && typeof e.analise === 'object');
  if (!entradas.length) return null;
  entradas.sort((a, b) =>
    String(b.analise.editadoEm || b.analise.geradoEm || '')
      .localeCompare(String(a.analise.editadoEm || a.analise.geradoEm || '')));
  return entradas[0];
}

// ============================================================
//  Texto puro da nota (equivalente a notaTextoPlano do painel, sem DOM)
// ============================================================
const RE_ACOLH_LINHA = /\[\[\s*ACOLHIMENTO\s*:/i;

function htmlParaTexto(html) {
  return String(html || '')
    .replace(/<(?:br|\/p|\/div|\/h[1-6]|\/li|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}

function notaTextoPlano(analise) {
  let txt = analise?.formato === 'html'
    ? htmlParaTexto(analise.html || '')
    : String(analise?.markdown || '');
  txt = txt.split('\n').filter(l => !RE_ACOLH_LINHA.test(l)).join('\n');
  // Remove marcadores internos do editor ([[12]], [[/]], [[center]], …)
  return txt.replace(/\[\[[^\]]*\]\]/g, '').trim();
}

// ============================================================
//  Contexto do item: nota + texto dos PDFs da matéria, truncado em 60k
// ============================================================
async function baixarPdf(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

async function montarContextoItem(analise) {
  let ctx = `NOTA TÉCNICA JÁ PRODUZIDA:\n${notaTextoPlano(analise) || '(sem nota)'}\n`;
  const docs = (analise?.documentos || []).filter(d => d && d.url);
  if (docs.length) {
    ctx += `\n=== DOCUMENTOS DA MATÉRIA ===\n`;
    for (const d of docs) {
      if (ctx.length > CHAT_CTX_MAX) break;
      try {
        const buf = await baixarPdf(d.url);
        const txt = await extrairTextoPdf(new Uint8Array(buf));
        ctx += `\n## ${d.rotulo}\n${txt}\n`;
      } catch (_) {
        ctx += `\n## ${d.rotulo}\n(não foi possível ler este documento)\n`;
      }
    }
  }
  const truncado = ctx.length > CHAT_CTX_MAX;
  return { contexto: truncado ? ctx.slice(0, CHAT_CTX_MAX) : ctx, truncado };
}

// ============================================================
//  Modo "pauta inteira" (sem item ativo nem citação de proposição):
//  contexto compacto = itens da pauta atual + quais têm análise. Sem PDF.
// ============================================================
async function pautaMaisRecente() {
  const ids = await fbGet('/pautas', { shallow: 'true' });
  if (!ids) return null;
  const metas = await Promise.all(Object.keys(ids).map(async id => {
    let uploadedAt = null;
    try { uploadedAt = await fbGet(`/pautas/${encodeURIComponent(id)}/uploadedAt`); } catch (_) {}
    return { id, uploadedAt: String(uploadedAt || '') };
  }));
  metas.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  if (!metas.length) return null;
  return fbGet(`/pautas/${encodeURIComponent(metas[0].id)}`);
}

async function montarContextoPauta() {
  const pauta = await pautaMaisRecente();
  if (!pauta || !Array.isArray(pauta.itens) || !pauta.itens.length) return null;

  // Quais itens já têm análise salva (checagem shallow, barata)
  const temAnalise = await Promise.all(pauta.itens.map(async it => {
    if (!it.chave) return false;
    try {
      return (await fbGet(`/analises_pauta/${encodeURIComponent(it.chave)}`, { shallow: 'true' })) != null;
    } catch (_) { return false; }
  }));

  const linhas = pauta.itens.map((it, i) => {
    const em = String(it.ementa || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    return `- [${it.tipoCategoria || 'projeto'}] ${it.sigla} ${it.numero}/${it.ano}` +
      `${it.autorTexto ? ` (${it.autorTexto})` : ''}${em ? ` — ${em}` : ''}` +
      `${temAnalise[i] ? ' [tem nota técnica no SisPode]' : ''}`;
  });

  return {
    label: pauta.periodo ? `pauta de ${pauta.periodo}` : (pauta.nome || pauta.titulo || 'pauta atual'),
    contexto:
      `PAUTA ATUAL: ${pauta.nome || pauta.titulo || ''}${pauta.periodo ? ` (${pauta.periodo})` : ''}\n` +
      `ITENS DA PAUTA (${pauta.itens.length}):\n${linhas.join('\n')}\n\n` +
      `Itens marcados com [tem nota técnica no SisPode] possuem análise que pode ser consultada com /perguntar <sigla> <número>/<ano>.`,
  };
}

// ============================================================
//  Prompt — porte de montarPromptChat (regras anti-alucinação + histórico)
// ============================================================
function montarPrompt(chat, novaPergunta) {
  const hist = (chat.mensagens || [])
    .map(m => `${m.role === 'user' ? 'PERGUNTA' : 'RESPOSTA'}: ${m.content}`).join('\n\n');
  const alvo = chat.modo === 'item'
    ? `sobre a proposição **${chat.itemLabel}**`
    : `sobre a ${chat.itemLabel || 'pauta da semana'}`;
  return `Você é assessor(a) técnico(a) legislativo(a) da Liderança do Podemos na Câmara dos Deputados. Responda à NOVA PERGUNTA do(a) assessor(a) ${alvo}, baseando-se PRIORITARIAMENTE no material fornecido abaixo.

REGRAS:
- Cite o dispositivo, artigo ou trecho do documento quando possível.
- Se a resposta NÃO constar nos documentos/nota, diga "não consta nos documentos" e, se útil, ofereça uma ponderação deixando claro que é inferência, não fato do documento.
- Não invente números de lei, dispositivos, datas, valores ou nomes.
- Responda em Português do Brasil, de forma direta e objetiva. A resposta será lida no Telegram: use texto corrido e listas simples, sem tabelas.${chat.truncado ? '\n- Observação: os documentos foram truncados por tamanho; se algo não aparecer, registre que pode estar fora do trecho disponível.' : ''}

=== MATERIAL ===
${chat.contexto}
${hist ? `\n=== CONVERSA ATÉ AQUI ===\n${hist}\n` : ''}
=== NOVA PERGUNTA ===
${novaPergunta}`;
}

// ============================================================
//  Fluxo principal do /perguntar
//  Retorna { resposta } ou { erro } — quem formata para o Telegram é o index.
//  `onStatus` é chamado com mensagens de progresso (ex.: "baixando documentos").
// ============================================================
async function perguntar({ userId, texto, perfil, onStatus }) {
  limparChatsExpirados();
  const uid = String(userId);
  const ref = extrairReferenciaItem(texto);
  let chat = _chats.get(uid);

  // Primeira pergunta define o item ativo; citar outra proposição troca o item.
  if (ref) {
    if (!ref.resto) return { erro: `Faltou a pergunta. Ex.: /perguntar ${ref.label} qual o objetivo do projeto?` };
    if (!chat || chat.modo !== 'item' || chat.chave !== ref.chave) {
      await onStatus?.(`Buscando a análise de ${ref.label} e preparando os documentos…`);
      const entrada = await analiseMaisRecente(ref.chave);
      if (!entrada) {
        return { erro: `Não há nota técnica salva para ${ref.label} no SisPode. Gere a análise no painel "Análise de Pauta" primeiro (o /analisar pelo bot vem numa próxima fase).` };
      }
      const { contexto, truncado } = await montarContextoItem(entrada.analise);
      chat = { modo: 'item', chave: ref.chave, itemLabel: ref.label, mensagens: [], contexto, truncado, ts: Date.now() };
      _chats.set(uid, chat);
    }
    texto = ref.resto;
  } else if (!chat) {
    // Sem item ativo e sem citação → modo pauta inteira (contexto compacto).
    await onStatus?.('Carregando a pauta atual…');
    const p = await montarContextoPauta();
    if (!p) return { erro: 'Não encontrei nenhuma pauta salva no SisPode. Importe uma com /importar, ou cite a proposição: /perguntar PL 1234/2026 <pergunta>.' };
    chat = { modo: 'pauta', chave: null, itemLabel: p.label, mensagens: [], contexto: p.contexto, truncado: false, ts: Date.now() };
    _chats.set(uid, chat);
  }

  chat.ts = Date.now();
  await onStatus?.('Consultando a IA…');
  const prompt = montarPrompt(chat, texto);
  const resposta = (await chamarIAtexto({
    provedor: perfil.provedor,
    apiKey:   perfil.apiKey,
    modelo:   perfil.modelo,
    prompt,
  })).trim() || '(a IA não retornou resposta)';

  chat.mensagens.push({ role: 'user', content: texto });
  chat.mensagens.push({ role: 'assistant', content: resposta });
  // Mantém o histórico curto (o contexto completo já vai a cada chamada).
  if (chat.mensagens.length > 12) chat.mensagens.splice(0, chat.mensagens.length - 12);

  return { resposta, itemLabel: chat.itemLabel, modo: chat.modo };
}

module.exports = { perguntar, getChat, limparChat, extrairReferenciaItem, analiseMaisRecente, notaTextoPlano, pautaMaisRecente };
