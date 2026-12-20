'use strict';

const api = require('@forge/api');
const { kvs } = require('@forge/kvs');
const service = require('./service');
const { UserError } = require('./jira');

const { assumeTrustedRoute } = api;

// Calls Jira/Confluence as the app; falls back to the calling user when the app lacks access.
function makeClient() {
  async function send(product, method, path, body) {
    const opts = { method, headers: { Accept: 'application/json' } };
    if (body != null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const fn = product === 'jira' ? 'requestJira' : 'requestConfluence';
    let res = await api.asApp()[fn](assumeTrustedRoute(path), opts);
    if (res.status === 401 || res.status === 403) {
      try {
        const asUser = await api.asUser()[fn](assumeTrustedRoute(path), opts);
        if (asUser.status < 400) res = asUser;
      } catch (_) {
        /* keep the app response */
      }
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = { message: text.slice(0, 300) };
    }
    return { status: res.status, data };
  }
  return {
    jira: (m, p, b) => send('jira', m, p, b),
    confluence: (m, p, b) => send('confluence', m, p, b),
  };
}

const store = {
  get: async (k) => {
    const v = await kvs.get(k);
    return v === undefined ? null : v;
  },
  set: (k, v) => kvs.set(k, v),
};

function accountIdOf(payload, context) {
  return (
    (context && (context.accountId || (context.principal && context.principal.accountId))) ||
    (payload && payload.context && payload.context.accountId) ||
    null
  );
}

function wrap(name, fn) {
  return async (payload = {}, context = {}) => {
    const deps = { client: makeClient(), store, now: () => new Date(), accountId: accountIdOf(payload, context) };
    try {
      return await fn(deps, payload);
    } catch (e) {
      if (e instanceof UserError) return { ok: false, error: e.message };
      console.error(`[MANDATE] ${name} failed`, e && e.stack ? e.stack : e);
      const hint = e && (e.status === 401 || e.status === 403) ? ' MANDATE lacks permission here: check the app is installed on both Jira and Confluence of this site.' : '';
      return { ok: false, error: `MANDATE could not finish ${name}.${hint} Details: ${String((e && e.message) || e).slice(0, 300)}` };
    }
  };
}

module.exports = {
  setupDemo: wrap('setup-demo', service.setupDemo),
  runRecon: wrap('run-recon', service.runRecon),
  createFixTasks: wrap('create-fix-tasks', service.createFixTasks),
  checkIntent: wrap('check-intent', service.checkIntent),
  applyChange: wrap('apply-change', service.applyChange),
  getDecisionLog: wrap('get-decision-log', service.getDecisionLog),
};
