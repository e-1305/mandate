'use strict';

const { call, UserError } = require('./jira');

const enc = encodeURIComponent;

async function getSpace(client, key) {
  const k = String(key || '').trim();
  if (!k) throw new UserError('Please give a Confluence space key (example: MAND).');
  const data = await call(client, 'GET', `/wiki/api/v2/spaces?keys=${enc(k)}&limit=1`, null, 'confluence');
  const s = (data.results || [])[0];
  if (!s) throw new UserError(`Confluence space ${k} was not found, or MANDATE cannot see it. Check the key (Space settings > Space details).`);
  return s;
}

async function findSpace(client, key) {
  const data = await call(client, 'GET', `/wiki/api/v2/spaces?keys=${enc(key)}&limit=1`, null, 'confluence');
  return (data.results || [])[0] || null;
}

// Creates a space (the caller needs the Create Space permission).
async function createSpace(client, key, name) {
  try {
    await call(client, 'POST', '/wiki/rest/api/space', { key, name, description: { plain: { value: 'MANDATE Intent Charter space', representation: 'plain' } } }, 'confluence');
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      throw new UserError(`MANDATE could not create Confluence space ${key}: you need the Create Space permission. Create it yourself (blank space, key ${key}) and run setup again.`);
    }
    throw e;
  }
  const s = await findSpace(client, key);
  if (!s) throw new UserError(`Confluence space ${key} was created but is not visible yet. Wait a few seconds and run setup again.`);
  return s;
}

async function findPageByTitle(client, title, spaceId) {
  const q = `/wiki/api/v2/pages?title=${enc(title)}&status=current&limit=5${spaceId ? `&space-id=${enc(spaceId)}` : ''}`;
  const data = await call(client, 'GET', q, null, 'confluence');
  return (data.results || [])[0] || null;
}

async function getPageStorage(client, id) {
  const p = await call(client, 'GET', `/wiki/api/v2/pages/${enc(id)}?body-format=storage`, null, 'confluence');
  return {
    id: p.id,
    title: p.title,
    version: p.version ? p.version.number : null,
    html: (p.body && p.body.storage && p.body.storage.value) || '',
    spaceId: p.spaceId,
  };
}

async function createPage(client, spaceId, title, html) {
  const p = await call(client, 'POST', '/wiki/api/v2/pages', { spaceId, status: 'current', title, body: { representation: 'storage', value: html } }, 'confluence');
  return { id: p.id, title: p.title };
}

module.exports = { getSpace, findSpace, createSpace, findPageByTitle, getPageStorage, createPage };
