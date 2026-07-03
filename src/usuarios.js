'use strict';
const { lerJson, salvarJson } = require('./store');
const { ALLOWED_USER_IDS, ADMIN_USER_ID } = require('./config');

const ARQ_PERFIS    = 'usuarios.json';
const ARQ_ALLOWLIST = 'allowlist.json';

// ============================================================
//  ALLOWLIST — união da lista fixa do .env com a dinâmica
//  (dados/allowlist.json), alimentada pelo botão "Autorizar" do admin.
// ============================================================
function allowlistDinamica() {
  return lerJson(ARQ_ALLOWLIST, {});   // { "<user_id>": { nome, autorizadoEm } }
}

function estaAutorizado(userId) {
  const id = String(userId || '');
  if (!id) return false;
  if (ADMIN_USER_ID && id === ADMIN_USER_ID) return true;
  if (ALLOWED_USER_IDS.includes(id)) return true;
  return id in allowlistDinamica();
}

function autorizar(userId, nome) {
  const lista = allowlistDinamica();
  lista[String(userId)] = { nome: nome || '', autorizadoEm: new Date().toISOString() };
  salvarJson(ARQ_ALLOWLIST, lista);
}

// ============================================================
//  PERFIS DE IA — por user_id do Telegram, em arquivo LOCAL da máquina.
//  { "<user_id>": { nome, provedor, modelo, apiKey, configuradoEm } }
// ============================================================
function getPerfil(userId) {
  return lerJson(ARQ_PERFIS, {})[String(userId)] || null;
}

function setPerfil(userId, perfil) {
  const todos = lerJson(ARQ_PERFIS, {});
  todos[String(userId)] = { ...perfil, configuradoEm: new Date().toISOString() };
  salvarJson(ARQ_PERFIS, todos);
}

function removerPerfil(userId) {
  const todos = lerJson(ARQ_PERFIS, {});
  if (!(String(userId) in todos)) return false;
  delete todos[String(userId)];
  salvarJson(ARQ_PERFIS, todos);
  return true;
}

/** Exibição segura da chave: só os 6 primeiros caracteres. */
function mascararChave(apiKey) {
  const k = String(apiKey || '');
  return k ? `${k.slice(0, 6)}…` : '(vazia)';
}

module.exports = { estaAutorizado, autorizar, getPerfil, setPerfil, removerPerfil, mascararChave };
