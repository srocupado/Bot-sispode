'use strict';
const { Bot } = require('grammy');
const { BOT_TOKEN, GRUPO_CHAT_ID, ALLOWED_USER_IDS, CRON_MINUTOS } = require('./src/config');
const { verificarPautaNova, resumoPauta } = require('./src/pauta');

const bot = new Bot(BOT_TOKEN);

const TEXTO_AJUDA =
  'SisPode Bot — Liderança do Podemos na Câmara\n\n' +
  'Comandos disponíveis:\n' +
  '/pauta — verifica se há Pauta da Semana nova no site da Câmara\n' +
  '/ajuda — esta mensagem\n\n' +
  'O bot também avisa o grupo automaticamente quando sai pauta nova.';

// ---- Allowlist: só analistas autorizados usam o bot ----
bot.use(async (ctx, next) => {
  const id = String(ctx.from?.id || '');
  if (ALLOWED_USER_IDS.includes(id)) return next();
  // Quem não está na lista recebe o próprio ID no /start, para pedir acesso.
  if (ctx.message?.text?.startsWith('/start')) {
    await ctx.reply(
      'Este bot é de uso interno da Liderança do Podemos.\n' +
      `Seu ID do Telegram é: ${id}\n` +
      'Peça ao administrador para adicioná-lo ao ALLOWED_USER_IDS do bot.');
  }
  // Demais mensagens de não autorizados são ignoradas em silêncio.
});

bot.command('start', ctx => ctx.reply(TEXTO_AJUDA));
bot.command('ajuda', ctx => ctx.reply(TEXTO_AJUDA));

bot.command('pauta', async ctx => {
  await ctx.reply('Verificando a Pauta da Semana…');
  try {
    const r = await verificarPautaNova();
    if (r.status === 'sem_pauta') {
      return ctx.reply('Nenhuma pauta publicada no momento (o PDF oficial não está disponível).');
    }
    const p   = r.pauta;
    const cab = `📋 Pauta ${p.periodo ? `de ${p.periodo}` : '(período não identificado)'} — ${p.itens.length} itens`;
    if (r.status === 'nova') {
      return ctx.reply(`🆕 PAUTA NOVA!\n${cab}\n\n${resumoPauta(p)}\n\nImporte no painel “Análise de Pauta” do SisPode.`);
    }
    return ctx.reply(`${cab}\nSem pauta de semana nova desde a última verificação.`);
  } catch (e) {
    console.error('/pauta falhou:', e);
    return ctx.reply(`Erro ao verificar a pauta: ${e.message}`);
  }
});

// ---- Cron interno: seg–sex, 7h–21h (Brasília), a cada CRON_MINUTOS ----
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
        `${p.itens.length} itens identificados\n\n${resumoPauta(p)}\n\n` +
        'Importe no painel “Análise de Pauta” do SisPode.');
    }
  } catch (e) {
    // Falha transitória (Câmara fora do ar etc.): só loga; o próximo tick tenta de novo.
    console.warn('cron da pauta falhou:', e.message);
  }
}

setInterval(tickCron, CRON_MINUTOS * 60 * 1000);
tickCron(); // primeira checagem ao subir

if (!GRUPO_CHAT_ID) {
  console.warn('GRUPO_CHAT_ID vazio — o aviso automático de pauta nova está DESLIGADO (o /pauta continua funcionando).');
}

bot.catch(err => console.error('Erro no bot:', err));
bot.start({
  onStart: me => console.log(`SisPode Bot online como @${me.username} — monitor a cada ${CRON_MINUTOS} min`),
});
