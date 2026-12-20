'use strict';

// In-memory Jira + Confluence that answers the REST calls MANDATE makes. Test-only.

function makeFake({ projectKey = 'MND', spaceKey = 'MAND', empty = false } = {}) {
  const issues = new Map();
  const links = [];
  const comments = [];
  const pages = new Map();
  let seq = 0;
  let pageSeq = 100;
  const TYPES = [{ name: 'Epic', hierarchyLevel: 1 }, { name: 'Task', hierarchyLevel: 0 }, { name: 'Subtask', subtask: true, hierarchyLevel: -1 }];
  const spaces = empty ? [] : [{ id: '9001', key: spaceKey, name: 'Mandate' }];
  const projects = empty ? {} : { [projectKey]: { key: projectKey, issueTypes: TYPES } };

  const ok = (data, status = 200) => ({ status, data });
  const nf = () => ({ status: 404, data: { errorMessages: ['not found'] } });

  function create(fields) {
    const pk = fields.project.key;
    if (!projects[pk]) throw new Error('no project');
    const key = `${pk}-${++seq}`;
    const type = fields.issuetype.name;
    issues.set(key, {
      key,
      fields: {
        summary: fields.summary,
        labels: [...(fields.labels || [])],
        issuetype: { name: type, subtask: type === 'Subtask' },
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        parent: fields.parent ? { key: fields.parent.key } : undefined,
        project: { key: pk },
      },
    });
    return key;
  }

  function matchJql(jql, i) {
    const f = i.fields;
    const pm = /project = "([^"]+)"/.exec(jql);
    if (pm && f.project.key !== pm[1]) return false;
    const lm = /labels = "([^"]+)"/.exec(jql);
    if (lm && !f.labels.includes(lm[1])) return false;
    if (/issuetype = Epic/.test(jql) && f.issuetype.name !== 'Epic') return false;
    if (/issuetype != Epic/.test(jql) && f.issuetype.name === 'Epic') return false;
    if (/statusCategory != Done/.test(jql) && f.status.statusCategory.key === 'done') return false;
    return true;
  }

  async function jira(method, path, body) {
    let m;
    if (method === 'GET' && (m = /^\/rest\/api\/3\/project\/([^/?]+)$/.exec(path))) {
      const p = projects[decodeURIComponent(m[1])];
      return p ? ok(p) : nf();
    }
    if (method === 'GET' && path === '/rest/api/3/myself') return ok({ accountId: 'acc-me' });
    if (method === 'POST' && path === '/rest/api/3/project') {
      if (projects[body.key]) return { status: 400, data: { errors: { projectKey: 'A project with that key already exists.' } } };
      if (!body.leadAccountId) return { status: 400, data: { errors: { lead: 'required' } } };
      projects[body.key] = { key: body.key, name: body.name, issueTypes: TYPES };
      return ok({ key: body.key }, 201);
    }
    if (method === 'POST' && path === '/rest/api/3/search/jql') {
      const all = [...issues.values()].filter((i) => matchJql(body.jql, i));
      const start = body.nextPageToken ? Number(body.nextPageToken) : 0;
      const page = all.slice(start, start + body.maxResults);
      const next = start + body.maxResults < all.length ? String(start + body.maxResults) : undefined;
      return ok({ issues: page.map((i) => ({ key: i.key, fields: i.fields })), nextPageToken: next });
    }
    if (method === 'POST' && path === '/rest/api/3/issue/bulk') {
      return ok({ issues: body.issueUpdates.map((u) => ({ key: create(u.fields) })), errors: [] }, 201);
    }
    if (method === 'POST' && path === '/rest/api/3/issue') return ok({ key: create(body.fields) }, 201);
    if (method === 'GET' && (m = /^\/rest\/api\/3\/issue\/([^/?]+)/.exec(path))) {
      const i = issues.get(decodeURIComponent(m[1]));
      return i ? ok({ key: i.key, fields: i.fields }) : nf();
    }
    if (method === 'PUT' && (m = /^\/rest\/api\/3\/issue\/([^/?]+)$/.exec(path))) {
      const i = issues.get(decodeURIComponent(m[1]));
      if (!i) return nf();
      (body.update.labels || []).forEach((op) => op.add && i.fields.labels.push(op.add));
      return ok(null, 204);
    }
    if (method === 'POST' && path === '/rest/api/3/issueLink') {
      links.push([body.inwardIssue.key, body.outwardIssue.key]);
      return ok(null, 201);
    }
    if (method === 'POST' && (m = /^\/rest\/api\/3\/issue\/([^/]+)\/comment$/.exec(path))) {
      comments.push([decodeURIComponent(m[1]), body.body]);
      return ok({ id: String(comments.length) }, 201);
    }
    return { status: 400, data: { errorMessages: [`fake: unhandled ${method} ${path}`] } };
  }

  async function confluence(method, path, body) {
    let m;
    if (method === 'GET' && (m = /^\/wiki\/api\/v2\/spaces\?keys=([^&]+)/.exec(path))) {
      return ok({ results: spaces.filter((s) => s.key === decodeURIComponent(m[1])) });
    }
    if (method === 'POST' && path === '/wiki/rest/api/space') {
      spaces.push({ id: String(9000 + spaces.length + 2), key: body.key, name: body.name });
      return ok({ key: body.key });
    }
    if (method === 'GET' && (m = /^\/wiki\/api\/v2\/pages\?title=([^&]+)/.exec(path))) {
      const title = decodeURIComponent(m[1]);
      const sm = /space-id=([^&]+)/.exec(path);
      return ok({ results: [...pages.values()].filter((p) => p.title === title && (!sm || p.spaceId === decodeURIComponent(sm[1]))).map((p) => ({ id: p.id, title: p.title })) });
    }
    if (method === 'GET' && (m = /^\/wiki\/api\/v2\/pages\/([^?]+)\?body-format=storage$/.exec(path))) {
      const p = pages.get(decodeURIComponent(m[1]));
      return p ? ok({ id: p.id, title: p.title, spaceId: p.spaceId, version: { number: p.version }, body: { storage: { value: p.html } } }) : nf();
    }
    if (method === 'POST' && path === '/wiki/api/v2/pages') {
      const id = String(++pageSeq);
      pages.set(id, { id, title: body.title, spaceId: body.spaceId, html: body.body.value, version: 1 });
      return ok({ id, title: body.title });
    }
    return { status: 400, data: { message: `fake: unhandled ${method} ${path}` } };
  }

  return { client: { jira, confluence }, issues, links, comments, pages, create };
}

function makeStore() {
  const m = new Map();
  return { get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), set: async (k, v) => void m.set(k, JSON.parse(JSON.stringify(v))), m };
}

module.exports = { makeFake, makeStore };
