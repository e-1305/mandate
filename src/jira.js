'use strict';

const enc = encodeURIComponent;

class UserError extends Error {}

async function call(client, method, path, body, product = 'jira') {
  const res = await client[product](method, path, body);
  if (res.status >= 400) {
    const detail = res.data && (res.data.errorMessages || res.data.errors || res.data.message);
    const err = new Error(`${product} ${method} ${path} failed (${res.status}): ${JSON.stringify(detail || res.data).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res.data;
}

function projectKeyOf(input) {
  const k = String(input || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(k)) throw new UserError(`"${input}" is not a valid Jira project key (example: MND).`);
  return k;
}

async function getProject(client, key) {
  try {
    return await call(client, 'GET', `/rest/api/3/project/${enc(key)}`);
  } catch (e) {
    if (e.status === 404) throw new UserError(`Jira project ${key} was not found, or MANDATE cannot see it. Check the key and that the app is installed on this site.`);
    throw e;
  }
}

// Creates a company-managed Kanban software project (the caller must be a Jira admin).
async function createProject(client, key, name, leadAccountId) {
  let lead = leadAccountId;
  if (!lead) {
    const me = await call(client, 'GET', '/rest/api/3/myself');
    lead = me.accountId;
  }
  try {
    await call(client, 'POST', '/rest/api/3/project', {
      key,
      name,
      projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: lead,
      assigneeType: 'UNASSIGNED',
    });
  } catch (e) {
    if (e.status === 400 && /key|exist/i.test(e.message)) {
      throw new UserError(`Jira project ${key} exists but MANDATE cannot see it, or the key is taken. Use another project key.`);
    }
    if (e.status === 401 || e.status === 403) {
      throw new UserError(`MANDATE could not create Jira project ${key}: you need to be a Jira admin. Create it yourself (Software > Kanban, key ${key}) and run setup again.`);
    }
    throw e;
  }
  return getProject(client, key);
}

async function searchAll(client, jql, fields, cap = 500) {
  const out = [];
  let nextPageToken;
  do {
    const body = { jql, fields, maxResults: 100 };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const data = await call(client, 'POST', '/rest/api/3/search/jql', body);
    out.push(...(data.issues || []));
    nextPageToken = data.nextPageToken;
  } while (nextPageToken && out.length < cap);
  return out;
}

function toLite(i) {
  const f = i.fields || {};
  return {
    key: i.key,
    summary: f.summary || '',
    labels: f.labels || [],
    parentKey: f.parent ? f.parent.key : null,
    type: f.issuetype ? f.issuetype.name : '',
    status: f.status ? f.status.name : '',
  };
}

async function getIssue(client, key) {
  try {
    const i = await call(client, 'GET', `/rest/api/3/issue/${enc(key)}?fields=summary,labels,parent,issuetype,status,project`);
    const lite = toLite(i);
    lite.projectKey = i.fields && i.fields.project ? i.fields.project.key : null;
    if (lite.parentKey) {
      try {
        const p = await call(client, 'GET', `/rest/api/3/issue/${enc(lite.parentKey)}?fields=labels,summary`);
        lite.parentLabels = (p.fields && p.fields.labels) || [];
      } catch (_) {
        lite.parentLabels = [];
      }
    } else lite.parentLabels = [];
    return lite;
  } catch (e) {
    if (e.status === 404) throw new UserError(`Issue ${key} was not found.`);
    throw e;
  }
}

// issueUpdates: [{ fields }] → keys in the same order. Bulk endpoint, 50 per call.
async function bulkCreate(client, issueUpdates) {
  const keys = [];
  for (let i = 0; i < issueUpdates.length; i += 50) {
    const data = await call(client, 'POST', '/rest/api/3/issue/bulk', { issueUpdates: issueUpdates.slice(i, i + 50) });
    if (data.errors && data.errors.length) {
      throw new Error(`Bulk create failed: ${JSON.stringify(data.errors[0]).slice(0, 300)}`);
    }
    keys.push(...(data.issues || []).map((x) => x.key));
  }
  return keys;
}

async function createIssue(client, fields) {
  const data = await call(client, 'POST', '/rest/api/3/issue', { fields });
  return data.key;
}

async function link(client, fromKey, toKey, type = 'Relates') {
  await call(client, 'POST', '/rest/api/3/issueLink', { type: { name: type }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } });
}

function adf(text) {
  return { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: String(text) }] }] };
}

async function addComment(client, key, text) {
  const data = await call(client, 'POST', `/rest/api/3/issue/${enc(key)}/comment`, { body: adf(text) });
  return data.id;
}

async function addLabel(client, key, label) {
  await call(client, 'PUT', `/rest/api/3/issue/${enc(key)}`, { update: { labels: [{ add: label }] } });
}

module.exports = { call, UserError, projectKeyOf, getProject, createProject, searchAll, toLite, getIssue, bulkCreate, createIssue, link, addComment, addLabel, adf };
