'use strict';
// FASE 4 — transcrição de mensagens de voz do Telegram (OGG/Opus).
// Regra do plano: cada analista transcreve pelo PRÓPRIO provedor (Gemini e
// OpenAI aceitam áudio). Usuários Anthropic usam o transcritor padrão do bot
// (chave Gemini de cota gratuita em TRANSCRIBE_GEMINI_KEY), porque a API da
// Anthropic não aceita áudio — a RESPOSTA em si continua na chave do usuário.

const { TRANSCRIBE_GEMINI_KEY } = require('./config');

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GEMINI_TRANSCRIBE_MODEL = 'gemini-2.5-flash';

async function transcreverGemini(apiKey, buf, mimeType) {
  const res = await fetch(`${GEMINI_BASE}/${GEMINI_TRANSCRIBE_MODEL}:generateContent?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType, data: Buffer.from(buf).toString('base64') } },
          { text: 'Transcreva este áudio em português do Brasil. Responda APENAS com a transcrição, sem comentários.' },
        ],
      }],
      generationConfig: { temperature: 0 },
    }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  return (j.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
}

async function transcreverOpenAI(apiKey, buf, mimeType) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: mimeType }), 'voz.ogg');
  fd.append('model', 'whisper-1');
  fd.append('language', 'pt');
  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}` },
    body: fd,
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  return (j.text || '').trim();
}

/**
 * Transcreve o áudio conforme o provedor do perfil.
 * `buf` = ArrayBuffer/Buffer do arquivo OGG baixado do Telegram.
 */
async function transcrever(perfil, buf, mimeType = 'audio/ogg') {
  if (perfil.provedor === 'gemini') return transcreverGemini(perfil.apiKey, buf, mimeType);
  if (perfil.provedor === 'openai') return transcreverOpenAI(perfil.apiKey, buf, mimeType);
  // anthropic (ou provedor futuro sem áudio) → transcritor padrão do bot
  if (!TRANSCRIBE_GEMINI_KEY) {
    throw new Error(
      'Seu provedor (Anthropic) não aceita áudio e o transcritor padrão do bot não está configurado. ' +
      'Peça ao administrador para preencher TRANSCRIBE_GEMINI_KEY no .env, ou envie a pergunta por texto.');
  }
  return transcreverGemini(TRANSCRIBE_GEMINI_KEY, buf, mimeType);
}

module.exports = { transcrever };
