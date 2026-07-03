'use strict';
// FASE 2 — importação da Pauta da Semana para o painel "Análise de Pauta".
// Escreve em /pautas/{id} no MESMO schema da extensão (fbSalvarPauta em
// analise.js); o id segue a MESMA regra de gerarIdPauta, para que o bot e o
// painel apontem para a mesma pauta.

const { fbGet, fbPut } = require('./firebase');
const { baixarPautaAtual } = require('./pauta');

// Porte fiel de gerarIdPauta (analise.js): slug do período, minúsculo, sem
// acentos, [^a-z0-9]+ → '-', máx. 80 chars.
function gerarIdPauta(periodo, fileName) {
  const semId = (periodo || fileName || 'pauta').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return semId || 'pauta-' + Date.now();
}

// Itens enxutos para o Firebase — mesma lista de campos de fbSalvarPauta.
// Campos transientes (enriquecimento, analise, analiseStatus) NÃO são gravados;
// a extensão os repõe ao carregar (carregarPautaPorId).
function normalizarItens(itens) {
  return itens.map(it => ({
    ordem:             it.ordem ?? null,
    tipoCategoria:     it.tipoCategoria || 'projeto',
    sigla:             it.sigla,
    numero:            it.numero,
    ano:               it.ano,
    ementa:            it.ementa || '',
    autorTexto:        it.autorTexto || '',
    apensadosTexto:    it.apensadosTexto || [],
    relator:           it.relator || null,
    temUrgencia:       !!it.temUrgencia,
    projetoUrgenciado: it.projetoUrgenciado || null,
    // Respeita chave já definida pelo parser (ex.: REQ s/nº); senão, padrão.
    chave:             it.chave || `${it.sigla}-${it.numero}-${it.ano}`,
  }));
}

/**
 * Baixa e prepara a pauta atual para importação.
 * Retorna { status: 'ok', pauta, jaExiste } ou { status: 'sem_pauta' | 'vazia' }.
 * Não grava nada — a gravação só acontece em `gravarPauta`, após confirmação
 * por botão inline (decisão de projeto: ações que gravam sempre confirmam).
 */
async function prepararImportacao(nomeAnalista) {
  const parsed = await baixarPautaAtual();
  if (!parsed) return { status: 'sem_pauta' };
  // PDF com formato novo/inesperado: recusa importação de pauta vazia (§10.2).
  if (!parsed.itens.length) return { status: 'vazia' };

  const id = gerarIdPauta(parsed.periodo, 'pauta_s.pdf');
  const pauta = {
    id,
    titulo:     parsed.titulo || 'Pauta da Semana',
    periodo:    parsed.periodo || '',
    uploadedAt: new Date().toISOString(),
    uploadedBy: `bot-telegram (${nomeAnalista || 'equipe'})`,
    pdfNome:    'pauta_s.pdf',
    itens:      normalizarItens(parsed.itens),
  };

  // A pauta pode ter edições da equipe (itens adicionados, renomeação,
  // responsáveis) — espelha a proteção de sobrescrita do painel.
  let jaExiste = false;
  try {
    jaExiste = (await fbGet(`/pautas/${encodeURIComponent(id)}`, { shallow: 'true' })) != null;
  } catch (_) { /* Firebase fora do ar: trata como inexistente; o PUT acusará */ }

  return { status: 'ok', pauta, jaExiste };
}

async function gravarPauta(pauta) {
  await fbPut(`/pautas/${encodeURIComponent(pauta.id)}`, pauta);
}

module.exports = { prepararImportacao, gravarPauta, gerarIdPauta };
