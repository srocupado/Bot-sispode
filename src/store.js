'use strict';
const fs = require('fs');
const path = require('path');

// Armazenamento local em JSON na pasta dados/ (no .gitignore) — é onde ficam
// as chaves de API dos analistas e a allowlist dinâmica. NUNCA vai para o
// Firebase (o RTDB é aberto) nem para o git.
const DADOS_DIR = path.join(__dirname, '..', 'dados');

function caminho(nome) {
  return path.join(DADOS_DIR, nome);
}

function lerJson(nome, fallback) {
  try {
    return JSON.parse(fs.readFileSync(caminho(nome), 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function salvarJson(nome, data) {
  fs.mkdirSync(DADOS_DIR, { recursive: true });
  // Escrita atômica: grava num temporário e renomeia, para uma queda no meio
  // da escrita não corromper o arquivo (que guarda chaves de API).
  const tmp = caminho(nome + '.tmp');
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, caminho(nome));
}

module.exports = { lerJson, salvarJson };
