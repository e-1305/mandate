'use strict';

const jira = require('./jira');
const conf = require('./confluence');
const { parseCharter, renderCharter, charterTitle } = require('./charter');
const { classify } = require('./recon');
const { decide, normAction } = require('./gate');
const log = require('./log');
const { CHARTER, EPICS, ISSUES, SEED_LABEL } = require('./seed/data');
const { cut, splitList } = require('./text');

const { UserError } = jira;
const GATE_TTL_MS = 5 * 60 * 1000;
const FIX_LABEL = 'mandate-fix';

function q(s) {
  return `"${String(s).replace(/"/g, '\\"')}"`;
}

function pickTypes(project) {
  const types = project.issueTypes || [];
  const name = (n) => types.find((t) => t.name && t.name.toLowerCase() === n);
  const task = name('task') || types.find((t) => !t.subtask && !/epic/i.test(t.name || ''));
  const epic = name('epic') || types.find((t) => t.hierarchyLevel === 1);
  const sub = types.find((t) => t.subtask);
  return { task: task && task.name, epic: epic && epic.name, subtask: sub && sub.name };
}

// ---------- charter ----------
async function loadCharter(deps, projectKey) {
  const title = charterTitle(projectKey);
  const page = await conf.findPageByTitle(deps.client, title);
  if (!page) {
    throw new UserError(`No Intent Charter found. Create a Confluence page titled exactly "${title}" (or run "Set up the MANDATE demo") and try again.`);
  }
  const full = await conf.getPageStorage(deps.client, page.id);
  const charter = parseCharter(full.html);
  if (!charter.priorities.length) {
    throw new UserError(`The page "${title}" has no readable Priorities table. Keep the headings North Star, Priorities, Non-goals, Guardrails, Change log and the table columns as in the template.`);
  }
  charter.page = { pageId: full.id, title: full.title, version: full.version };
  return charter;
}

// ---------- setup-demo ----------
async function setupDemo(deps, input) {
  const pk = jira.projectKeyOf(input.projectKey || 'MND');
  const sk = String(input.spaceKey || 'MAND').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{1,254}$/.test(sk)) throw new UserError(`"${input.spaceKey}" is not a valid Confluence space key (letters and digits, example: MAND).`);
  let projectCreated = false;
  let spaceCreated = false;
  let project;
  try {
    project = await jira.getProject(deps.client, pk);
  } catch (e) {
    if (!(e instanceof UserError)) throw e;
    project = await jira.createProject(deps.client, pk, 'Fennel & Oak', deps.accountId);
    projectCreated = true;
  }
  let space = await conf.findSpace(deps.client, sk);
  if (!space) {
    space = await conf.createSpace(deps.client, sk, 'Mandate');
    spaceCreated = true;
  }
  const types = pickTypes(project);
  if (!types.task) throw new UserError(`Project ${pk} has no Task issue type. Use a Software or Business project.`);

  const existing = await jira.searchAll(deps.client, `project = ${q(pk)} AND labels = ${q(SEED_LABEL)} ORDER BY key ASC`, ['summary', 'labels', 'issuetype', 'parent']);
  let created = 0;
  let bySummary = new Map(existing.map((i) => [i.fields.summary, i.key]));

  if (!existing.length) {
    if (!types.epic) throw new UserError(`Project ${pk} has no Epic issue type. Create a Software project (Kanban or Scrum) and try again.`);
    const epicKeys = await jira.bulkCreate(
      deps.client,
      EPICS.map((e) => ({ fields: { project: { key: pk }, issuetype: { name: types.epic }, summary: e.summary, labels: [...e.labels, SEED_LABEL] } })),
    );
    const epicByRef = Object.fromEntries(EPICS.map((e, i) => [e.ref, epicKeys[i]]));
    const issueKeys = await jira.bulkCreate(
      deps.client,
      ISSUES.map((it) => {
        const fields = { project: { key: pk }, issuetype: { name: types.task }, summary: it.summary, labels: [...(it.labels || []), SEED_LABEL] };
        if (it.parent) fields.parent = { key: epicByRef[it.parent] };
        return { fields };
      }),
    );
    created = epicKeys.length + issueKeys.length;
    bySummary = new Map([...EPICS.map((e, i) => [e.summary, epicKeys[i]]), ...ISSUES.map((it, i) => [it.summary, issueKeys[i]])]);
  }

  const title = charterTitle(pk);
  let page = await conf.findPageByTitle(deps.client, title, space.id);
  let pageCreated = false;
  if (!page) {
    try {
      page = await conf.createPage(deps.client, space.id, title, renderCharter(CHARTER));
      pageCreated = true;
    } catch (e) {
      // A parallel or earlier run may have just created it: reuse it.
      if (!(e.status === 400 && /already exists/i.test(e.message))) throw e;
      page = (await conf.findPageByTitle(deps.client, title, space.id)) || (await conf.findPageByTitle(deps.client, title)) || { id: null };
    }
  }

  const allowKey = bySummary.get(ISSUES.find((i) => i.role === 'allowTarget').summary);
  const blockKey = bySummary.get(ISSUES.find((i) => i.role === 'blockTarget').summary);

  return {
    projectKey: pk,
    spaceKey: space.key,
    projectCreated,
    spaceCreated,
    company: 'Fennel & Oak (fictional)',
    issuesCreated: created,
    alreadySeeded: created === 0,
    charterPage: { id: page.id, title, created: pageCreated },
    expectedRecon: { aligned: 18, zombie: 8, orphan: 8, needsJudgment: 6 },
    gateDemo: {
      allow: `Add a subtask "Repair booking reminder email" to ${allowKey}`,
      ask: `Set the checkout banner discount to 20% in project ${pk}`,
      block: `Reopen the hotel pilot ${blockKey} and move it to In Progress`,
    },
    nextStep: `Run intent recon on project ${pk}. Then switch to the Sprint Helper agent and try the three gateDemo sentences.`,
  };
}

// ---------- run-recon ----------
async function runRecon(deps, input) {
  const pk = jira.projectKeyOf(input.projectKey);
  await jira.getProject(deps.client, pk);
  const charter = await loadCharter(deps, pk);
  const epicsRaw = await jira.searchAll(deps.client, `project = ${q(pk)} AND issuetype = Epic`, ['summary', 'labels']);
  const epics = Object.fromEntries(epicsRaw.map((e) => [e.key, { labels: e.fields.labels || [], summary: e.fields.summary }]));
  const raw = await jira.searchAll(deps.client, `project = ${q(pk)} AND issuetype != Epic AND statusCategory != Done ORDER BY key ASC`, ['summary', 'labels', 'parent', 'issuetype', 'status']);
  const issues = raw
    .filter((i) => !(i.fields.issuetype && i.fields.issuetype.subtask))
    .map(jira.toLite)
    .filter((i) => !i.labels.includes(FIX_LABEL));

  if (!issues.length) {
    return { projectKey: pk, counts: { total: 0, aligned: 0, zombie: 0, orphan: 0, needsJudgment: 0 }, message: `Project ${pk} has no open issues to check.`, charter: charter.page };
  }
  const r = classify(issues, epics, charter);
  return {
    projectKey: pk,
    charter: charter.page,
    northStar: charter.northStar,
    stoppedPriorities: charter.priorities.filter((p) => p.status === 'Stopped').map((p) => `${p.id} ${p.name}`),
    counts: r.counts,
    zombie: r.zombie,
    orphan: r.orphan,
    needsJudgment: r.needsJudgment,
    aligned: r.aligned.map((a) => a.key),
    nextStep: 'Judge each needsJudgment issue against its candidates, then offer to create fix tasks for zombie and orphan issues.',
  };
}

// ---------- create-fix-tasks ----------
async function createFixTasks(deps, input) {
  const pk = jira.projectKeyOf(input.projectKey);
  const project = await jira.getProject(deps.client, pk);
  const types = pickTypes(project);
  const recon = await runRecon(deps, { projectKey: pk });
  const only = splitList(input.issueKeys).map((k) => k.toUpperCase());

  let targets = [...(recon.zombie || []).map((z) => ({ ...z, kind: 'zombie' })), ...(recon.orphan || []).map((o) => ({ ...o, kind: 'orphan' }))];
  if (only.length) targets = targets.filter((t) => only.includes(t.key));
  if (!targets.length) return { projectKey: pk, created: [], skipped: [], message: 'No zombie or orphan issues to fix.' };

  const existing = await jira.searchAll(deps.client, `project = ${q(pk)} AND labels = ${q(FIX_LABEL)} AND statusCategory != Done`, ['summary']);
  const done = new Set();
  existing.forEach((e) => {
    const m = /\[([A-Z][A-Z0-9_]+-\d+)\]/.exec(e.fields.summary || '');
    if (m) done.add(m[1]);
  });

  const todo = targets.filter((t) => !done.has(t.key));
  const skipped = targets.filter((t) => done.has(t.key)).map((t) => t.key);
  const updates = todo.map((t) => ({
    fields: {
      project: { key: pk },
      issuetype: { name: types.task },
      summary: t.kind === 'zombie' ? `MANDATE fix [${t.key}]: stop or re-scope (${cut(t.why, 60)})` : `MANDATE fix [${t.key}]: link to a priority or close`,
      labels: [FIX_LABEL],
      description: jira.adf(`${t.key} "${t.summary}" was flagged ${t.kind} by MANDATE intent recon. Reason: ${t.why}. Decide: link it to an active charter priority, re-scope it, or close it.`),
    },
  }));
  const keys = updates.length ? await jira.bulkCreate(deps.client, updates) : [];
  const created = [];
  for (let i = 0; i < keys.length; i++) {
    await jira.link(deps.client, keys[i], todo[i].key);
    created.push({ fixKey: keys[i], source: todo[i].key, kind: todo[i].kind });
  }
  return { projectKey: pk, created, skipped, message: `${created.length} fix tasks created (label ${FIX_LABEL}), ${skipped.length} already had one.` };
}

// ---------- check-intent ----------
async function checkIntent(deps, input) {
  const pk = jira.projectKeyOf(input.projectKey);
  if (!String(input.proposedChange || '').trim()) throw new UserError('Describe the proposed change in one sentence.');
  const charter = await loadCharter(deps, pk);
  let target = null;
  if (input.targetIssueKey) {
    target = await jira.getIssue(deps.client, String(input.targetIssueKey).trim().toUpperCase());
  }
  const result = decide({ charter, actionType: input.actionType, proposedChange: input.proposedChange, target });
  const entry = await log.append(deps.store, {
    at: deps.now().toISOString(),
    project: pk,
    agentName: input.agentName || 'unknown agent',
    actionType: result.actionType,
    target: target ? target.key : null,
    proposedChange: cut(input.proposedChange, 300),
    decision: result.decision,
    reasons: result.reasons,
    charterVersion: charter.page.version,
  });
  return { ...result, target: target ? { key: target.key, summary: target.summary } : null, charter: charter.page, logId: entry.logId };
}

// ---------- apply-change (only after an allow) ----------
async function applyChange(deps, input) {
  const entry = await log.get(deps.store, input.gateLogId);
  const refuse = (why) => ({ applied: false, refused: why });
  if (!entry) return refuse('No MANDATE gate decision with this logId. Call check-intent first.');
  if (entry.decision !== 'allow') return refuse(`The gate said "${entry.decision}" for this change (${entry.reasons.map((r) => r.rule).join(', ')}). It cannot be applied by an agent.`);
  if (entry.applied) return refuse('This gate decision was already used. Call check-intent again for a new change.');
  if (deps.now().getTime() - Date.parse(entry.at) > GATE_TTL_MS) return refuse('The gate decision is older than 5 minutes. Call check-intent again.');
  const target = String(input.targetIssueKey || '').trim().toUpperCase();
  if ((entry.target || '') !== target) return refuse(`The gate decision was for ${entry.target || 'no issue'}, not ${target || 'no issue'}.`);

  const kind = String(input.changeType || '').toLowerCase();
  const text = String(input.text || '').trim();
  if (!text) return refuse('Give the text of the change (summary, comment or label).');
  let result;
  if (kind === 'subtask' || kind === 'create') {
    if (!target) return refuse('A subtask needs a targetIssueKey.');
    const issue = await jira.getIssue(deps.client, target);
    const project = await jira.getProject(deps.client, issue.projectKey);
    const types = pickTypes(project);
    const fields = { project: { key: issue.projectKey }, summary: text };
    if (types.subtask) {
      fields.issuetype = { name: types.subtask };
      fields.parent = { key: target };
      result = { created: await jira.createIssue(deps.client, fields) };
    } else {
      fields.issuetype = { name: types.task };
      const k = await jira.createIssue(deps.client, fields);
      await jira.link(deps.client, k, target);
      result = { created: k };
    }
  } else if (kind === 'comment') {
    result = { commentId: await jira.addComment(deps.client, target, text) };
  } else if (kind === 'label') {
    await jira.addLabel(deps.client, target, text.replace(/\s+/g, '-').toLowerCase());
    result = { labelled: target };
  } else {
    return refuse(`Unsupported changeType "${input.changeType}". Use subtask, comment or label.`);
  }
  await log.markApplied(deps.store, entry.logId, result);
  return { applied: true, logId: entry.logId, ...result };
}

// ---------- get-decision-log ----------
async function getDecisionLog(deps, input) {
  const pk = jira.projectKeyOf(input.projectKey);
  const n = Math.max(1, Math.min(50, parseInt(input.limit, 10) || 10));
  const entries = await log.list(deps.store, pk, n);
  return {
    projectKey: pk,
    count: entries.length,
    entries: entries.map((e) => ({
      logId: e.logId,
      at: e.at,
      agent: e.agentName,
      action: e.actionType,
      target: e.target,
      change: e.proposedChange,
      decision: e.decision,
      rules: e.reasons.map((r) => r.rule).join(', '),
      applied: e.applied,
    })),
    message: entries.length ? undefined : `No gate decisions yet for ${pk}.`,
  };
}

module.exports = { setupDemo, runRecon, createFixTasks, checkIntent, applyChange, getDecisionLog, loadCharter, normAction };
