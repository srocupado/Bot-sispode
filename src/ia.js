'use strict';
// Chamadas de IA somente-texto — porte de chamarIAtexto/fetchIA (congresso.js)
// e _testarProvedor (ccjc.js) da extensão SisPode. Cada chamada roda na chave
// do usuário que pediu (perfil local, nunca no Firebase).

const GEMINI_BASE    = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENAI_BASE    = 'https://api.openai.com/v1/responses';
const ANTHROPIC_BASE = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VER  = '2023-06-01';

const MODELOS_PADRAO = {
  gemini:    'gemini-2.5-flash',
  openai:    'gpt-4o',
  anthropic: 'claude-sonnet-4-6',
};

const PROVEDORES = Object.keys(MODELOS_PADRAO);

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** fetch para IA com retry/backoff em 429 e 5xx (5s/15s/30s) — como na extensão. */
async function fetchIA(url, init) {
  const delays = [0, 5000, 15000, 30000];
  let ultima = null;
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]) await sleep(delays[i]);
    let res;
    try { res = await fetch(url, init); }
    catch (e) { ultima = e; continue; }               // erro de rede → retry
    if (res.ok) return await res.json();
    if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
      ultima = new Error(`HTTP ${res.status}`); continue;
    }
    // 4xx (exceto 429): erro permanente
    let det; try { det = await res.json(); } catch (_) { det = null; }
    throw new Error(det?.error?.message || det?.error?.type || `HTTP ${res.status}`);
  }
  throw ultima || new Error('Falha após várias tentativas.');
}

/** Chamada de IA somente-texto, com a mesma matriz de 3 provedores da extensão. */
async function chamarIAtexto({ provedor, apiKey, modelo, prompt }) {
  if (provedor === 'gemini') {
    const m = modelo || MODELOS_PADRAO.gemini;
    const url = `${GEMINI_BASE}/${m}:generateContent?key=${apiKey}`;
    const body = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 8000 } };
    const j = await fetchIA(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return j.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  }
  if (provedor === 'openai') {
    const m = modelo || MODELOS_PADRAO.openai;
    const body = { model: m, input: [{ role: 'user', content: [{ type: 'input_text', text: prompt }] }], temperature: 0.2, max_output_tokens: 8000 };
    const j = await fetchIA(OPENAI_BASE, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (j.output_text) return j.output_text.trim();
    for (const item of (j.output || [])) for (const c of (item.content || [])) if (c.type === 'output_text' && c.text) return c.text.trim();
    return '';
  }
  if (provedor === 'anthropic') {
    const m = modelo || MODELOS_PADRAO.anthropic;
    const body = { model: m, max_tokens: 8000, messages: [{ role: 'user', content: prompt }] };
    const j = await fetchIA(ANTHROPIC_BASE, {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VER, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    for (const item of (j.content || [])) if (item.type === 'text' && item.text) return item.text.trim();
    return '';
  }
  throw new Error(`Provedor desconhecido: ${provedor}`);
}

/**
 * Valida uma chave com uma chamada mínima de teste ("Responda apenas: OK").
 * Lança erro com a mensagem do provedor se a chave for inválida.
 */
async function testarProvedor(provedor, apiKey, modelo) {
  if (provedor === 'gemini') {
    const res = await fetch(`${GEMINI_BASE}/${modelo || MODELOS_PADRAO.gemini}:generateContent?key=${apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Responda apenas: OK' }] }] }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  } else if (provedor === 'anthropic') {
    const res = await fetch(ANTHROPIC_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': ANTHROPIC_VER },
      body: JSON.stringify({ model: modelo || MODELOS_PADRAO.anthropic, max_tokens: 16, messages: [{ role: 'user', content: 'Responda apenas: OK' }] }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  } else if (provedor === 'openai') {
    const res = await fetch(OPENAI_BASE, {
      method: 'POST', headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo || MODELOS_PADRAO.openai, input: 'Responda apenas: OK', max_output_tokens: 64 }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error?.message || `HTTP ${res.status}`);
  } else {
    throw new Error(`Provedor desconhecido: ${provedor}`);
  }
}

module.exports = { chamarIAtexto, testarProvedor, fetchIA, MODELOS_PADRAO, PROVEDORES };
