'use strict';
const crypto = require('crypto');
const { PAUTA_URL } = require('./config');
const { fbGet, fbPut } = require('./firebase');
const { parsearPauta, extrairTextoPdf } = require('./parser');

const MONITOR_PATH = '/bot/pauta_monitor';

/**
 * Baixa e parseia a Pauta da Semana oficial.
 * Retorna null se não houver pauta publicada (404) — comum fora das
 * semanas de sessão.
 */
async function baixarPautaAtual() {
  const res = await fetch(PAUTA_URL, { redirect: 'follow' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar o PDF da pauta`);

  const buf   = new Uint8Array(await res.arrayBuffer());
  const texto = await extrairTextoPdf(buf);
  const parsed = parsearPauta(texto);

  // Identidade de reserva: quando o parser não acha o período (formato novo
  // do PDF), o hash do texto evita re-anunciar a mesma pauta a cada tick.
  const hash = crypto.createHash('sha256').update(texto).digest('hex').slice(0, 16);
  return { ...parsed, hash };
}

/**
 * Verifica se há pauta de semana NOVA (período diferente do último visto).
 * Atualizações dentro da MESMA semana não contam — decisão de projeto.
 * Retorna { status: 'nova' | 'sem_mudanca' | 'sem_pauta', pauta?, anterior? }.
 */
async function verificarPautaNova() {
  const pauta = await baixarPautaAtual();
  if (!pauta) return { status: 'sem_pauta' };

  let anterior = null;
  try { anterior = await fbGet(MONITOR_PATH); } catch (_) { /* primeiro uso/offline */ }

  const idAtual    = pauta.periodo || pauta.hash;
  const idAnterior = anterior ? (anterior.periodo || anterior.hash) : null;

  if (idAtual === idAnterior) return { status: 'sem_mudanca', pauta, anterior };

  await fbPut(MONITOR_PATH, {
    periodo:  pauta.periodo || '',
    hash:     pauta.hash,
    titulo:   pauta.titulo || '',
    numItens: pauta.itens.length,
    vistoEm:  new Date().toISOString(),
  });
  return { status: 'nova', pauta, anterior };
}

/** Resumo dos primeiros itens para a mensagem do Telegram. */
function resumoPauta(pauta, max = 8) {
  const linhas = pauta.itens.slice(0, max).map(it => {
    const em = String(it.ementa || '').replace(/\s+/g, ' ').trim();
    const emCurta = em.length > 80 ? em.slice(0, 80) + '…' : em;
    return `• ${it.sigla} ${it.numero}/${it.ano}${emCurta ? ` — ${emCurta}` : ''}`;
  });
  const resto = pauta.itens.length > max
    ? `\n… e mais ${pauta.itens.length - max} itens.` : '';
  return linhas.join('\n') + resto;
}

module.exports = { verificarPautaNova, resumoPauta, baixarPautaAtual };
