'use strict';
const crypto = require('crypto');
const { Bot, InlineKeyboard } = require('grammy');
const { BOT_TOKEN, GRUPO_CHAT_ID, ADMIN_USER_ID, CRON_MINUTOS } = require('./src/config');
const { verificarPautaNova, resumoPauta } = require('./src/pauta');
const { prepararImportacao, gravarPauta } = require('./src/importar');
const usuarios = require('./src/usuarios');
const { testarProvedor, MODELOS_PADRAO } = require('./src/ia');
const { perguntar, limparChat, getChat, pautaMaisRecente } = require('./src/perguntar');
const { rotear } = require('./src/roteador');
const { transcrever } = require('./src/voz');

const bot = new Bot(BOT_TOKEN);

// ============================================================
//  Estados efêmeros (expiram — ver faxina no fim do arquivo)
// ============================================================
const importsPendentes = new Map();  // token → { pauta, ts }
const estadoConfig     = new Map();  // userId → { provedor, ts } (esperando a chave em DM)
const pedidosAcesso    = new Map();  // userId → { nome, ts } (para o botão Autorizar)

const IMPORT_TTL_MS = 15 * 60 * 1000;
const CONFIG_TTL_MS = 15 * 60 * 1000;

function nomeDe(from) {
  return [from?.first_name, from?.last_name].filter(Boolean).join(' ').trim() || 'analista';
}

// Telegram limita mensagens a 4096 chars — respostas de IA podem passar disso.
async function responderLongo(ctx, texto) {
  const MAX = 4000;
  let resto = String(texto || '');
  while (resto.length) {
    let corte = resto.length <= MAX ? resto.length
      : (resto.lastIndexOf('\n', MAX) > MAX * 0.5 ? resto.lastIndexOf('\n', MAX) : MAX);
    await ctx.reply(resto.slice(0, corte));
    resto = resto.slice(corte).trimStart();
  }
}

function textoAjuda(userId) {
  const perfil = usuarios.getPerfil(userId);
  return 'SisPode Bot — Liderança do Podemos na Câmara\n\n' +
    'Comandos:\n' +
    '/pauta — verifica se há Pauta da Semana nova no site da Câmara\n' +
    '/importar — importa a pauta atual para o painel “Análise de Pauta” (pede confirmação)\n' +
    '/perguntar [proposição] <pergunta> — pergunta à IA sobre uma nota técnica salva no SisPode.\n' +
    '   Ex.: /perguntar PL 1234/2026 o que muda na lei atual?\n' +
    '   Sem citar proposição, a pergunta vale para a pauta atual como um todo.\n' +
    '/limpar — zera a conversa do /perguntar\n' +
    '/config — configura sua chave de IA (somente no privado)\n' +
    '/minhachave — mostra qual chave está configurada\n' +
    '/removerchave — apaga sua chave desta máquina\n' +
    '/ajuda — esta mensagem\n\n' +
    (perfil
      ? `Sua IA: ${perfil.provedor} (${perfil.modelo}).\n`
      : 'Você ainda não configurou uma chave de IA — o /perguntar e a conversa livre precisam dela. Me chame no privado e envie /config.\n') +
    '\nNo privado você também pode falar comigo em LINGUAGEM NATURAL (texto ou áudio 🎙), sem comandos: ' +
    '“saiu pauta nova?”, “importa a pauta”, “o que o PL 1234/2026 muda?”. ' +
    'Os comandos continuam funcionando como atalho.\n' +
    '\nO bot também avisa o grupo automaticamente quando sai pauta nova.';
}

// ============================================================
//  Allowlist: só analistas autorizados usam o bot
//  (.env ALLOWED_USER_IDS + dados/allowlist.json via botão do admin)
// ============================================================
bot.use(async (ctx, next) => {
  const id = String(ctx.from?.id || '');
  if (usuarios.estaAutorizado(id)) return next();

  if (ctx.callbackQuery) return ctx.answerCallbackQuery({ text: 'Este bot é de uso interno.' });
  if (ctx.message?.text?.startsWith('/start')) {
    const nome = nomeDe(ctx.from);
    await ctx.reply(
      'Este bot é de uso interno da Liderança do Podemos.\n' +
      `Seu ID do Telegram é: ${id}\n` +
      (ADMIN_USER_ID
        ? 'Seu pedido de acesso foi encaminhado ao administrador.'
        : 'Peça ao administrador para adicioná-lo ao ALLOWED_USER_IDS do bot.'));
    if (ADMIN_USER_ID) {
      pedidosAcesso.set(id, { nome, ts: Date.now() });
      const kb = new InlineKeyboard().text('✅ Autorizar', `aut:${id}`);
      await bot.api.sendMessage(
        ADMIN_USER_ID,
        `Pedido de acesso ao bot:\n${nome}${ctx.from.username ? ` (@${ctx.from.username})` : ''} — ID ${id}`,
        { reply_markup: kb },
      ).catch(e => console.warn('Não consegui avisar o admin:', e.message));
    }
  }
  // Demais mensagens de não autorizados são ignoradas em silêncio.
});

bot.command('start', ctx => ctx.reply(textoAjuda(ctx.from.id)));
bot.command('ajuda', ctx => ctx.reply(textoAjuda(ctx.from.id)));

// ============================================================
//  /pauta — checagem manual
// ============================================================
async function cmdPauta(ctx) {
  await ctx.reply('Verificando a Pauta da Semana…');
  try {
    const r = await verificarPautaNova();
    if (r.status === 'sem_pauta') {
      return ctx.reply('Nenhuma pauta publicada no momento (o PDF oficial não está disponível).');
    }
    const p   = r.pauta;
    const cab = `📋 Pauta ${p.periodo ? `de ${p.periodo}` : '(período não identificado)'} — ${p.itens.length} itens`;
    if (r.status === 'nova') {
      return ctx.reply(`🆕 PAUTA NOVA!\n${cab}\n\n${resumoPauta(p)}\n\nUse /importar para levá-la ao painel “Análise de Pauta”.`,
        { reply_markup: new InlineKeyboard().text('📥 Importar para o SisPode', 'imp:new') });
    }
    return ctx.reply(`${cab}\nSem pauta de semana nova desde a última verificação.`);
  } catch (e) {
    console.error('/pauta falhou:', e);
    return ctx.reply(`Erro ao verificar a pauta: ${e.message}`);
  }
}
bot.command('pauta', cmdPauta);

// Lista os itens da pauta mais recente salva no SisPode (roteador da fase 4).
async function listarItens(ctx) {
  let pauta;
  try { pauta = await pautaMaisRecente(); }
  catch (e) { return ctx.reply(`Erro ao consultar o SisPode: ${e.message}`); }
  if (!pauta || !Array.isArray(pauta.itens) || !pauta.itens.length) {
    return ctx.reply('Não encontrei nenhuma pauta salva no SisPode — use /importar (ou peça “importa a pauta”).');
  }
  const linhas = pauta.itens.map(it => {
    const em = String(it.ementa || '').replace(/\s+/g, ' ').trim();
    return `• ${it.sigla} ${it.numero}/${it.ano}${em ? ` — ${em.length > 80 ? em.slice(0, 80) + '…' : em}` : ''}`;
  });
  return responderLongo(ctx,
    `📋 ${pauta.nome || pauta.titulo || 'Pauta'}${pauta.periodo ? ` (${pauta.periodo})` : ''} — ${pauta.itens.length} itens\n\n${linhas.join('\n')}`);
}

// ============================================================
//  /importar — FASE 2 (sempre com confirmação por botão)
// ============================================================
async function iniciarImportacao(ctx) {
  await ctx.reply('Baixando e lendo a Pauta da Semana…');
  try {
    const r = await prepararImportacao(nomeDe(ctx.from));
    if (r.status === 'sem_pauta') {
      return ctx.reply('Nenhuma pauta publicada no momento (o PDF oficial não está disponível).');
    }
    if (r.status === 'vazia') {
      return ctx.reply('O PDF foi baixado, mas nenhum item foi identificado — o formato da pauta pode ter mudado. Importação recusada; avise quem mantém o SisPode.');
    }
    const token = crypto.randomBytes(6).toString('hex');
    importsPendentes.set(token, { pauta: r.pauta, ts: Date.now() });

    const p  = r.pauta;
    const kb = new InlineKeyboard()
      .text(r.jaExiste ? '⚠️ Sobrescrever' : '✅ Importar', `imp:go:${token}`)
      .text('Cancelar', `imp:no:${token}`);
    const aviso = r.jaExiste
      ? '\n\n⚠️ Esta pauta JÁ EXISTE no SisPode e pode ter edições da equipe (itens adicionados, renomeação, responsáveis). Sobrescrever substitui essas edições.'
      : '';
    await ctx.reply(
      `📋 ${p.titulo}${p.periodo ? ` (${p.periodo})` : ''} — ${p.itens.length} itens\n` +
      `id no SisPode: ${p.id}${aviso}\n\nConfirma a importação para o painel “Análise de Pauta”?`,
      { reply_markup: kb });
  } catch (e) {
    console.error('/importar falhou:', e);
    return ctx.reply(`Erro ao preparar a importação: ${e.message}`);
  }
}
bot.command('importar', iniciarImportacao);

// ============================================================
//  /config, /modelo, /minhachave, /removerchave — FASE 3a (perfis)
// ============================================================
bot.command('config', async ctx => {
  if (ctx.chat.type !== 'private') {
    return ctx.reply('Por segurança, a chave é configurada em conversa privada. Me chame no privado e envie /config lá.');
  }
  const kb = new InlineKeyboard()
    .text('Gemini (Google)', 'cfg:prov:gemini').row()
    .text('OpenAI (ChatGPT)', 'cfg:prov:openai').row()
    .text('Anthropic (Claude)', 'cfg:prov:anthropic').row()
    .text('Cancelar', 'cfg:cancel');
  await ctx.reply(
    'Vamos configurar sua chave de IA. Ela fica salva SOMENTE nesta máquina da equipe — nunca vai para o Firebase nem para a internet (além do próprio provedor).\n\n' +
    'Escolha o provedor da sua chave:',
    { reply_markup: kb });
});

bot.command('modelo', async ctx => {
  const perfil = usuarios.getPerfil(ctx.from.id);
  if (!perfil) return ctx.reply('Configure sua chave primeiro: /config (no privado).');
  const modelo = (ctx.match || '').trim();
  if (!modelo) {
    return ctx.reply(`Modelo atual: ${perfil.modelo}\nPara trocar: /modelo <nome do modelo>\nEx.: /modelo ${MODELOS_PADRAO[perfil.provedor]}`);
  }
  await ctx.reply(`Testando o modelo ${modelo}…`);
  try {
    await testarProvedor(perfil.provedor, perfil.apiKey, modelo);
  } catch (e) {
    return ctx.reply(`✗ O modelo não passou no teste: ${e.message}`);
  }
  usuarios.setPerfil(ctx.from.id, { ...perfil, modelo });
  return ctx.reply(`✓ Modelo trocado para ${modelo}.`);
});

bot.command('minhachave', ctx => {
  const perfil = usuarios.getPerfil(ctx.from.id);
  if (!perfil) return ctx.reply('Nenhuma chave configurada. Me chame no privado e envie /config.');
  return ctx.reply(
    `Provedor: ${perfil.provedor}\nModelo: ${perfil.modelo}\nChave: ${usuarios.mascararChave(perfil.apiKey)}\nConfigurada em: ${perfil.configuradoEm || '?'}`);
});

bot.command('removerchave', ctx => {
  const removeu = usuarios.removerPerfil(ctx.from.id);
  return ctx.reply(removeu
    ? '✓ Sua chave foi apagada desta máquina.'
    : 'Você não tinha chave configurada.');
});

// ============================================================
//  /perguntar e /limpar — FASE 3a (Pergunte ao revisor via bot)
// ============================================================
async function cmdPerguntar(ctx, texto, perfil) {
  const msgStatus = await ctx.reply('Preparando…');
  const onStatus = t => ctx.api.editMessageText(ctx.chat.id, msgStatus.message_id, t).catch(() => {});
  try {
    const r = await perguntar({ userId: ctx.from.id, texto, perfil, onStatus });
    await ctx.api.deleteMessage(ctx.chat.id, msgStatus.message_id).catch(() => {});
    if (r.erro) return ctx.reply(r.erro);
    return responderLongo(ctx, `💬 ${r.itemLabel ? `[${r.itemLabel}]\n` : ''}${r.resposta}`);
  } catch (e) {
    console.error('/perguntar falhou:', e);
    await ctx.api.deleteMessage(ctx.chat.id, msgStatus.message_id).catch(() => {});
    return ctx.reply(`Erro ao consultar a IA: ${e.message}`);
  }
}

bot.command('perguntar', async ctx => {
  const perfil = usuarios.getPerfil(ctx.from.id);
  if (!perfil) {
    return ctx.reply('O /perguntar usa a SUA chave de IA e você ainda não configurou uma. Me chame no privado e envie /config.');
  }
  const texto = (ctx.match || '').trim();
  if (!texto) {
    return ctx.reply(
      'Uso: /perguntar [proposição] <pergunta>\n' +
      'Ex.: /perguntar PL 1234/2026 o que muda na lei atual?\n' +
      'Depois da primeira pergunta, o item fica ativo e você pode perguntar direto: /perguntar e o prazo de vigência?\n' +
      'Sem citar proposição (e sem item ativo), a pergunta vale para a pauta atual como um todo.\n' +
      'No privado, dá para perguntar sem comando nenhum — só mandar a pergunta (ou um áudio 🎙).');
  }
  return cmdPerguntar(ctx, texto, perfil);
});

bot.command('limpar', ctx => {
  limparChat(ctx.from.id);
  return ctx.reply('✓ Conversa zerada. A próxima pergunta começa do zero (cite a proposição ou pergunte sobre a pauta).');
});

// ============================================================
//  Botões inline (callback queries)
// ============================================================
bot.on('callback_query:data', async ctx => {
  const data = ctx.callbackQuery.data || '';
  try {
    // ---- Importação ----
    if (data === 'imp:new') {
      await ctx.answerCallbackQuery();
      return iniciarImportacao(ctx);
    }
    if (data.startsWith('imp:go:') || data.startsWith('imp:no:')) {
      const token = data.slice(7);
      const pend = importsPendentes.get(token);
      if (data.startsWith('imp:no:')) {
        importsPendentes.delete(token);
        await ctx.answerCallbackQuery({ text: 'Cancelado.' });
        return ctx.editMessageText('Importação cancelada.');
      }
      if (!pend) {
        await ctx.answerCallbackQuery({ text: 'Este pedido expirou.' });
        return ctx.editMessageText('Este pedido de importação expirou — envie /importar de novo.');
      }
      importsPendentes.delete(token);
      await ctx.answerCallbackQuery({ text: 'Importando…' });
      await gravarPauta(pend.pauta);
      return ctx.editMessageText(
        `✓ Pauta importada para o SisPode (${pend.pauta.itens.length} itens, id ${pend.pauta.id}).\n` +
        'Abra o painel “Análise de Pauta” da extensão — ela aparece na lista de pautas salvas.');
    }

    // ---- Autorização de analista (só o admin) ----
    if (data.startsWith('aut:')) {
      if (String(ctx.from.id) !== ADMIN_USER_ID) {
        return ctx.answerCallbackQuery({ text: 'Somente o administrador pode autorizar.' });
      }
      const novoId = data.slice(4);
      const pedido = pedidosAcesso.get(novoId);
      usuarios.autorizar(novoId, pedido?.nome || '');
      pedidosAcesso.delete(novoId);
      await ctx.answerCallbackQuery({ text: 'Autorizado!' });
      await ctx.editMessageText(`✅ Acesso liberado para ${pedido?.nome || 'o usuário'} (ID ${novoId}).`);
      await bot.api.sendMessage(novoId,
        'Seu acesso ao SisPode Bot foi liberado! 🎉\nEnvie /ajuda para ver os comandos e /config (aqui no privado) para cadastrar sua chave de IA.')
        .catch(() => {});
      return;
    }

    // ---- Configuração de chave ----
    if (data === 'cfg:cancel') {
      estadoConfig.delete(String(ctx.from.id));
      await ctx.answerCallbackQuery();
      return ctx.editMessageText('Configuração cancelada.');
    }
    if (data.startsWith('cfg:prov:')) {
      const provedor = data.slice(9);
      if (!(provedor in MODELOS_PADRAO)) return ctx.answerCallbackQuery({ text: 'Provedor inválido.' });
      estadoConfig.set(String(ctx.from.id), { provedor, ts: Date.now() });
      await ctx.answerCallbackQuery();
      return ctx.editMessageText(
        `Provedor: ${provedor} (modelo padrão ${MODELOS_PADRAO[provedor]} — dá para trocar depois com /modelo).\n\n` +
        '👉 Agora COLE AQUI a sua chave de API, numa mensagem só com a chave.\n' +
        'Vou testá-la e apagar a sua mensagem em seguida, por segurança.');
    }

    await ctx.answerCallbackQuery();
  } catch (e) {
    console.error('callback falhou:', e);
    await ctx.answerCallbackQuery({ text: `Erro: ${e.message}`.slice(0, 190) }).catch(() => {});
  }
});

// ============================================================
//  Texto livre em DM — 1) captura da chave do fluxo /config;
//  2) FASE 4: roteador de linguagem natural na chave do usuário.
// ============================================================

// Classifica a mensagem via LLM e executa a ação. Ações que gravam
// (importar) continuam passando pela confirmação por botão — o roteador
// nunca grava nada diretamente.
async function executarMensagemLivre(ctx, textoLivre) {
  const perfil = usuarios.getPerfil(ctx.from.id);
  if (!perfil) {
    return ctx.reply(
      'Para conversar comigo em linguagem natural eu uso a SUA chave de IA — e você ainda não configurou uma. ' +
      'Envie /config aqui no privado (leva 2 minutos). Enquanto isso, os comandos funcionam: /ajuda.');
  }
  let intent;
  try {
    const chatAtivo = getChat(ctx.from.id);
    intent = await rotear({
      perfil,
      mensagem: textoLivre,
      itemAtivo: chatAtivo?.modo === 'item' ? chatAtivo.itemLabel : null,
    });
  } catch (e) {
    console.error('roteador falhou:', e);
    return ctx.reply(`Não consegui interpretar via IA (${e.message}). Os comandos continuam valendo: /ajuda.`);
  }
  switch (intent.acao) {
    case 'verificar_pauta': return cmdPauta(ctx);
    case 'importar_pauta':  return iniciarImportacao(ctx);
    case 'listar_itens':    return listarItens(ctx);
    case 'responder':       return responderLongo(ctx, intent.resposta || 'Certo!');
    case 'perguntar':
    default: {
      const texto = intent.proposicao ? `${intent.proposicao} ${intent.pergunta}` : intent.pergunta;
      return cmdPerguntar(ctx, texto, perfil);
    }
  }
}

bot.on('message:text', async ctx => {
  if (ctx.chat.type !== 'private') return;
  const id = String(ctx.from.id);
  const texto = ctx.message.text.trim();

  // ---- Fluxo /config: a próxima mensagem é a chave de API ----
  const st = estadoConfig.get(id);
  if (st) {
    if (texto.startsWith('/')) return;   // comando no meio do fluxo — ignora aqui
    // Apaga a mensagem com a chave ANTES de qualquer coisa (segurança).
    await ctx.api.deleteMessage(ctx.chat.id, ctx.message.message_id).catch(() => {});
    await ctx.reply('🔑 Recebi a chave (apaguei sua mensagem). Validando com o provedor…');
    try {
      await testarProvedor(st.provedor, texto);
    } catch (e) {
      return ctx.reply(`✗ A chave não passou no teste do provedor: ${e.message}\nConfira e cole de novo, ou use /config para recomeçar.`);
    }
    estadoConfig.delete(id);
    usuarios.setPerfil(id, {
      nome: nomeDe(ctx.from),
      provedor: st.provedor,
      modelo: MODELOS_PADRAO[st.provedor],
      apiKey: texto,
    });
    return ctx.reply(
      `✓ Chave validada e salva (${st.provedor}, modelo ${MODELOS_PADRAO[st.provedor]}).\n` +
      'Ela fica apenas nesta máquina. Veja com /minhachave, troque o modelo com /modelo, apague com /removerchave.\n\n' +
      'Pronto! Agora é só conversar comigo — por texto ou áudio 🎙. Ex.: “o que o PL 1234/2026 muda na lei atual?”');
  }

  // ---- Comando desconhecido: não vai ao LLM ----
  if (texto.startsWith('/')) {
    return ctx.reply('Não conheço esse comando — veja /ajuda. (Dica: no privado dá para escrever sem comando, em linguagem natural.)');
  }

  // ---- FASE 4: linguagem natural ----
  return executarMensagemLivre(ctx, texto);
});

// ============================================================
//  Voz (FASE 4) — transcreve no provedor do próprio usuário
//  (usuários Anthropic: transcritor padrão do bot) e roteia como texto.
// ============================================================
bot.on(['message:voice', 'message:audio'], async ctx => {
  if (ctx.chat.type !== 'private') return;
  const perfil = usuarios.getPerfil(ctx.from.id);
  if (!perfil) {
    return ctx.reply('Para eu entender áudio, configure sua chave de IA primeiro: /config (a transcrição roda na sua chave).');
  }
  const media = ctx.message.voice || ctx.message.audio;
  if ((media.file_size || 0) > 19 * 1024 * 1024) {
    return ctx.reply('Áudio grande demais (limite ~20 MB do Telegram). Grave uma mensagem mais curta.');
  }
  const msgStatus = await ctx.reply('🎙 Transcrevendo…');
  try {
    const file = await ctx.getFile();
    const res = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${file.file_path}`);
    if (!res.ok) throw new Error(`download do áudio falhou (HTTP ${res.status})`);
    const buf = await res.arrayBuffer();
    const texto = await transcrever(perfil, buf, media.mime_type || 'audio/ogg');
    await ctx.api.deleteMessage(ctx.chat.id, msgStatus.message_id).catch(() => {});
    if (!texto) return ctx.reply('Não consegui entender o áudio — tente de novo ou mande por texto.');
    await ctx.reply(`🎙 Entendi: “${texto}”`);
    return executarMensagemLivre(ctx, texto);
  } catch (e) {
    console.error('transcrição falhou:', e);
    await ctx.api.deleteMessage(ctx.chat.id, msgStatus.message_id).catch(() => {});
    return ctx.reply(`Erro na transcrição: ${e.message}`);
  }
});

// ============================================================
//  Cron interno: seg–sex, 7h–21h (Brasília), a cada CRON_MINUTOS
// ============================================================
function horarioUtilBrasilia() {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Sao_Paulo', weekday: 'short', hour: 'numeric', hour12: false,
  }).formatToParts(new Date());
  const dia  = partes.find(p => p.type === 'weekday').value;          // 'Mon' … 'Sun'
  const hora = parseInt(partes.find(p => p.type === 'hour').value, 10);
  return !['Sat', 'Sun'].includes(dia) && hora >= 7 && hora <= 21;
}

async function tickCron() {
  if (!GRUPO_CHAT_ID || !horarioUtilBrasilia()) return;
  try {
    const r = await verificarPautaNova();
    if (r.status === 'nova') {
      const p = r.pauta;
      await bot.api.sendMessage(
        GRUPO_CHAT_ID,
        `🆕 📋 Pauta nova da semana${p.periodo ? ` — ${p.periodo}` : ''}\n` +
        `${p.itens.length} itens identificados\n\n${resumoPauta(p)}`,
        { reply_markup: new InlineKeyboard().text('📥 Importar para o SisPode', 'imp:new') });
    }
  } catch (e) {
    // Falha transitória (Câmara fora do ar etc.): só loga; o próximo tick tenta de novo.
    console.warn('cron da pauta falhou:', e.message);
  }
}

setInterval(tickCron, CRON_MINUTOS * 60 * 1000);
tickCron(); // primeira checagem ao subir

// Faxina dos estados efêmeros
setInterval(() => {
  const agora = Date.now();
  for (const [k, v] of importsPendentes) if (agora - v.ts > IMPORT_TTL_MS) importsPendentes.delete(k);
  for (const [k, v] of estadoConfig)     if (agora - v.ts > CONFIG_TTL_MS) estadoConfig.delete(k);
  for (const [k, v] of pedidosAcesso)    if (agora - v.ts > 7 * 24 * 3600 * 1000) pedidosAcesso.delete(k);
}, 10 * 60 * 1000);

if (!GRUPO_CHAT_ID) {
  console.warn('GRUPO_CHAT_ID vazio — o aviso automático de pauta nova está DESLIGADO (o /pauta continua funcionando).');
}
if (!ADMIN_USER_ID) {
  console.warn('ADMIN_USER_ID vazio — pedidos de acesso não serão encaminhados (use ALLOWED_USER_IDS no .env).');
}

bot.catch(err => console.error('Erro no bot:', err));

const COMANDOS = [
  { command: 'pauta',        description: 'Verificar se há Pauta da Semana nova' },
  { command: 'importar',     description: 'Importar a pauta para o SisPode (com confirmação)' },
  { command: 'perguntar',    description: 'Perguntar à IA sobre uma nota técnica ou a pauta' },
  { command: 'limpar',       description: 'Zerar a conversa do /perguntar' },
  { command: 'config',       description: 'Configurar sua chave de IA (no privado)' },
  { command: 'minhachave',   description: 'Ver a chave configurada' },
  { command: 'removerchave', description: 'Apagar sua chave desta máquina' },
  { command: 'ajuda',        description: 'Ajuda' },
];

bot.api.setMyCommands(COMANDOS).catch(e => console.warn('setMyCommands falhou:', e.message));
bot.start({
  onStart: me => console.log(`SisPode Bot online como @${me.username} — monitor a cada ${CRON_MINUTOS} min`),
});
