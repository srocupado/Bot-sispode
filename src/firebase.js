'use strict';
const { FIREBASE_URL } = require('./config');

// Helpers REST mínimos — mesmo padrão dos módulos da extensão.
// `params` opcional vira query string (ex.: { shallow: 'true' }).
async function fbGet(path, params) {
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const r = await fetch(`${FIREBASE_URL}${path}.json${qs}`);
  if (!r.ok) throw new Error(`Firebase GET ${r.status}`);
  return r.json();
}

async function fbPut(path, data) {
  const r = await fetch(`${FIREBASE_URL}${path}.json`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!r.ok) throw new Error(`Firebase PUT ${r.status}`);
  return r.json();
}

async function fbPatch(path, data) {
  const r = await fetch(`${FIREBASE_URL}${path}.json`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!r.ok) throw new Error(`Firebase PATCH ${r.status}`);
  return r.json();
}

module.exports = { fbGet, fbPut, fbPatch };
