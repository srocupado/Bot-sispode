'use strict';
// FASE 4 — roteador de linguagem natural. Texto livre (não-comando) de um
// analista com chave configurada vai ao LLM DO PRÓPRIO USUÁRIO, que devolve a
// intenção num JSON. Quem executa é o bot — e ações que gravam (importar)
// continuam passando pela confirmação por botão inline; o roteador nunca
// grava nada diretamente.
//
// Nota de implementação: o plano falava em "function calling"; usamos o
// padrão equivalente (e único para os 3 provedores) de pedir um JSON de
// intenção e extraí-lo com tolerância a cercas de código — mesmo padrão do
// extrairJson de congresso.js na extensão.

const { chamarIAtexto } = require('./ia');

const ACOES = ['verificar_pauta', 'importar_pauta', 'listar_itens', 'perguntar', 'responder'];

/** Extrai o objeto JSON da resposta da IA, tolerando texto/cercas ao redor. */
function extrairJson(texto) {
  if (!texto) return null;
  let t = String(texto).replace(/```json/gi, '').replace(/```/g, '').trim();
  const ini = t.indexOf('{'), fim = t.lastIndexOf('}');
  if (ini >= 0 && fim > ini) t = t.slice(ini, fim + 1);
  try { return JSON.parse(t); } catch (_) { return null; }
}

function montarPromptRoteador(mensagem, itemAtivo) {
  return `Você é o roteador de intenções do SisPode Bot (Telegram), assistente interno da Liderança do Podemos na Câmara dos Deputados. Classifique a MENSAGEM do analista e responda APENAS com um JSON válido, sem cercas de código e sem nenhum texto fora dele, no formato:
{"acao": "...", "proposicao": "...", "pergunta": "...", "resposta": "..."}

Valores possíveis de "acao":
- "verificar_pauta" — quer saber se saiu/há Pauta da Semana nova no site da Câmara.
- "importar_pauta" — quer importar/trazer a pauta para o SisPode (a execução pedirá confirmação por botão; você só classifica).
- "listar_itens" — quer ver a lista de itens/proposições da pauta atual.
- "perguntar" — pergunta de CONTEÚDO sobre uma proposição ou sobre a pauta (o que é, o que muda, urgência, relator, argumentos etc.). Preencha "proposicao" com a citação normalizada (ex.: "PL 1234/2026") se houver, senão deixe vazia; preencha "pergunta" com a pergunta completa e autossuficiente.
- "responder" — o resto: saudação, agradecimento, dúvida sobre o próprio bot, pedido fora do alcance. Preencha "resposta" com uma resposta breve, cordial e útil em português do Brasil.

Regras:
- GERAR/criar análise ou nota técnica nova pelo bot ainda NÃO é possível: nesse caso use "responder" e oriente a gerar no painel "Análise de Pauta" do SisPode (o /perguntar consulta notas já existentes).
- Campos não usados vão como string vazia.
${itemAtivo ? `- Contexto: o analista está no meio de uma conversa sobre ${itemAtivo}; perguntas de acompanhamento ("e o prazo?", "quem é o relator?") são "perguntar" com "proposicao" vazia (o item ativo continua valendo).` : ''}

MENSAGEM:
"""${mensagem}"""`;
}

/**
 * Classifica a mensagem na chave do usuário.
 * Retorna sempre um objeto { acao, proposicao, pergunta, resposta } válido —
 * em caso de resposta malformada do LLM, cai para "perguntar" (comportamento
 * mais útil: a mensagem vira pergunta sobre o item ativo/pauta).
 */
async function rotear({ perfil, mensagem, itemAtivo }) {
  const bruto = await chamarIAtexto({
    provedor: perfil.provedor,
    apiKey:   perfil.apiKey,
    modelo:   perfil.modelo,
    prompt:   montarPromptRoteador(mensagem, itemAtivo),
  });
  const j = extrairJson(bruto);
  if (!j || !ACOES.includes(j.acao)) {
    return { acao: 'perguntar', proposicao: '', pergunta: mensagem, resposta: '' };
  }
  return {
    acao:       j.acao,
    proposicao: String(j.proposicao || '').trim(),
    pergunta:   String(j.pergunta || '').trim() || mensagem,
    resposta:   String(j.resposta || '').trim(),
  };
}

module.exports = { rotear, extrairJson };
