'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function obrigatoria(nome) {
  const v = (process.env[nome] || '').trim();
  if (!v) {
    console.error(`Variável ${nome} ausente no .env — copie o .env.example e preencha.`);
    process.exit(1);
  }
  return v;
}

module.exports = {
  BOT_TOKEN: obrigatoria('BOT_TOKEN'),

  FIREBASE_URL: (process.env.FIREBASE_URL ||
    'https://plenario-podemos-default-rtdb.firebaseio.com').replace(/\/+$/, ''),

  GRUPO_CHAT_ID: (process.env.GRUPO_CHAT_ID || '').trim(),

  ALLOWED_USER_IDS: (process.env.ALLOWED_USER_IDS || '')
    .split(',').map(s => s.trim()).filter(Boolean),

  // Administrador: recebe pedidos de acesso e autoriza novos analistas.
  ADMIN_USER_ID: (process.env.ADMIN_USER_ID || '').trim(),

  CRON_MINUTOS: Math.max(5, parseInt(process.env.CRON_MINUTOS, 10) || 30),

  // PDF oficial da Pauta da Semana (a Câmara sobrescreve o mesmo arquivo)
  PAUTA_URL: 'https://www.camara.leg.br/internet/plenario/pautadasemana/pauta_s.pdf',
};
