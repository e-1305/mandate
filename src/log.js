'use strict';

// Decision log on top of a tiny key-value store: { get(key), set(key, value) }.
// Entries live under log:<PROJECT>:<id>; an index list keeps the newest ids first.

const MAX_INDEX = 200;

function idxKey(project) {
  return `logidx:${project}`;
}

async function append(store, entry) {
  const project = entry.project;
  const logId = `${project}-${entry.at.replace(/[^0-9]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 7)}`;
  const full = { logId, applied: false, ...entry };
  await store.set(`log:${project}:${logId}`, full);
  const idx = (await store.get(idxKey(project))) || [];
  idx.unshift(logId);
  await store.set(idxKey(project), idx.slice(0, MAX_INDEX));
  return full;
}

function projectOf(logId) {
  return String(logId || '').split('-')[0];
}

async function get(store, logId) {
  if (!logId) return null;
  return (await store.get(`log:${projectOf(logId)}:${logId}`)) || null;
}

async function markApplied(store, logId, result) {
  const e = await get(store, logId);
  if (!e) return null;
  const upd = { ...e, applied: true, appliedResult: result };
  await store.set(`log:${e.project}:${logId}`, upd);
  return upd;
}

async function list(store, project, limit = 10) {
  const idx = (await store.get(idxKey(project))) || [];
  const out = [];
  for (const id of idx.slice(0, Math.max(1, Math.min(50, limit)))) {
    const e = await store.get(`log:${project}:${id}`);
    if (e) out.push(e);
  }
  return out;
}

module.exports = { append, get, markApplied, list };
