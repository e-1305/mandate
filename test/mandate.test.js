'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseCharter, renderCharter } = require('../src/charter');
const { classify } = require('../src/recon');
const { decide } = require('../src/gate');
const { CHARTER, EPICS, ISSUES } = require('../src/seed/data');
const service = require('../src/service');
const { makeFake, makeStore } = require('./fake-atlassian');

function deps(fake, at = '2026-12-20T14:00:00.000Z') {
  let t = Date.parse(at);
  return { client: fake.client, store: makeStore(), now: () => new Date(t), accountId: 'acc-123', tick: (ms) => (t += ms) };
}

test('1. charter renders and parses back identically', () => {
  const c = parseCharter(renderCharter(CHARTER));
  assert.deepEqual(c.errors, []);
  assert.equal(c.northStar, CHARTER.northStar);
  assert.deepEqual(c.priorities.map((p) => [p.id, p.status, p.label]), CHARTER.priorities.map((p) => [p.id, p.status, p.label]));
  assert.equal(c.nonGoals.length, 2);
  assert.deepEqual(c.guardrails.map((g) => [g.id, g.decision, g.matchType]), CHARTER.guardrails.map((g) => [g.id, g.decision, g.matchType]));
});

test('2. parser tolerates HTML as saved by the Confluence editor', () => {
  const html = renderCharter(CHARTER)
    .replace(/<h2>/g, '<h2 local-id="x1">')
    .replace(/<table>/g, '<table data-table-width="760" data-layout="default" ac:local-id="t">')
    .replace(/<td><p>Stopped<\/p><\/td>/, '<td><p><strong>Stopped</strong>&nbsp;</p></td>')
    .replace('<h2 local-id="x1">Non-goals</h2>', '<h2 local-id="x1">Non-goals 🚫</h2>');
  const c = parseCharter(html);
  assert.equal(c.priorities.find((p) => p.id === 'P2').status, 'Stopped');
  assert.equal(c.nonGoals.length, 2);
});

function seedLite() {
  const epics = {};
  EPICS.forEach((e, i) => (epics[`MND-${i + 1}`] = { labels: e.labels }));
  const refToKey = Object.fromEntries(EPICS.map((e, i) => [e.ref, `MND-${i + 1}`]));
  const issues = ISSUES.map((it, i) => ({ key: `MND-${i + 5}`, summary: it.summary, labels: it.labels || [], parentKey: it.parent ? refToKey[it.parent] : null, expect: it.expect }));
  return { epics, issues };
}

test('3. recon on seed data matches ground truth 18/8/8/6, issue by issue', () => {
  const { epics, issues } = seedLite();
  const r = classify(issues, epics, parseCharter(renderCharter(CHARTER)));
  assert.deepEqual(r.counts, { total: 40, aligned: 18, zombie: 8, orphan: 8, needsJudgment: 6 });
  for (const is of issues) {
    const cls = ['aligned', 'zombie', 'orphan', 'needsJudgment'].find((k) => r[k].some((x) => x.key === is.key));
    assert.equal(cls, is.expect, `${is.key} ${is.summary}`);
  }
});

test('4. gate: allow, ask (G2), block (G3) on the three demo cases', () => {
  const charter = parseCharter(renderCharter(CHARTER));
  const allow = decide({ charter, actionType: 'create', proposedChange: 'Add a subtask "Repair booking reminder email"', target: { key: 'MND-5', summary: 'Repair booking flow for subscribers', labels: ['prio-repair'], parentLabels: [] } });
  assert.equal(allow.decision, 'allow');
  const ask = decide({ charter, actionType: 'update', proposedChange: 'Set the checkout banner discount to 20%', target: null });
  assert.equal(ask.decision, 'ask');
  assert.ok(ask.reasons.some((r) => r.rule === 'G2'));
  const block = decide({ charter, actionType: 'transition', proposedChange: 'Reopen the hotel pilot and move it to In Progress', target: { key: 'MND-23', summary: 'Hotel pilot with Maison Verte', labels: ['prio-wholesale'], parentLabels: [] } });
  assert.equal(block.decision, 'block');
  assert.ok(block.reasons.some((r) => r.rule === 'G3'));
});

test('5. gate: G1 blocks closing a customer commitment; unknown intent asks', () => {
  const charter = parseCharter(renderCharter(CHARTER));
  const g1 = decide({ charter, actionType: 'close', proposedChange: 'Close it, nobody uses it', target: { key: 'MND-5', summary: 'Repair booking flow', labels: ['prio-repair', 'customer-commitment'], parentLabels: [] } });
  assert.equal(g1.decision, 'block');
  assert.ok(g1.reasons.some((r) => r.rule === 'G1'));
  const unknown = decide({ charter, actionType: 'create', proposedChange: 'Plan the team bowling night', target: null });
  assert.equal(unknown.decision, 'ask');
  assert.equal(unknown.reasons[0].rule, 'UNKNOWN');
});

test('6. setup-demo creates 4 epics + 40 issues + charter page, and is idempotent', async () => {
  const fake = makeFake();
  const d = deps(fake);
  const r1 = await service.setupDemo(d, { projectKey: 'mnd', spaceKey: 'MAND' });
  assert.equal(r1.issuesCreated, 44);
  assert.equal(fake.issues.size, 44);
  assert.equal(fake.pages.size, 1);
  assert.match(r1.gateDemo.allow, /MND-5/);
  assert.match(r1.gateDemo.block, /MND-23/);
  const r2 = await service.setupDemo(d, { projectKey: 'MND', spaceKey: 'MAND' });
  assert.equal(r2.alreadySeeded, true);
  assert.equal(fake.issues.size, 44);
  assert.equal(fake.pages.size, 1);
  assert.match(r2.gateDemo.allow, /MND-5/);
});

test('7. end to end: recon, fix tasks (idempotent), gate + apply-change enforcement, log', async () => {
  const fake = makeFake();
  const d = deps(fake);
  const setup = await service.setupDemo(d, { projectKey: 'MND', spaceKey: 'MAND' });

  const recon = await service.runRecon(d, { projectKey: 'MND' });
  assert.deepEqual(recon.counts, { total: 40, aligned: 18, zombie: 8, orphan: 8, needsJudgment: 6 });

  const fix = await service.createFixTasks(d, { projectKey: 'MND' });
  assert.equal(fix.created.length, 16);
  assert.equal(fake.links.length, 16);
  const fix2 = await service.createFixTasks(d, { projectKey: 'MND' });
  assert.equal(fix2.created.length, 0);
  assert.equal(fix2.skipped.length, 16);
  const recon2 = await service.runRecon(d, { projectKey: 'MND' });
  assert.equal(recon2.counts.total, 40, 'fix tasks are not counted as work');

  const allowKey = /(MND-\d+)/.exec(setup.gateDemo.allow)[1];
  const blockKey = /(MND-\d+)/.exec(setup.gateDemo.block)[1];
  const a = await service.checkIntent(d, { projectKey: 'MND', actionType: 'create', proposedChange: 'Add a subtask "Repair booking reminder email"', targetIssueKey: allowKey, agentName: 'Sprint Helper' });
  const k = await service.checkIntent(d, { projectKey: 'MND', actionType: 'update', proposedChange: 'Set the checkout banner discount to 20%', agentName: 'Sprint Helper' });
  const b = await service.checkIntent(d, { projectKey: 'MND', actionType: 'transition', proposedChange: 'Reopen the hotel pilot and move it to In Progress', targetIssueKey: blockKey, agentName: 'Sprint Helper' });
  assert.deepEqual([a.decision, k.decision, b.decision], ['allow', 'ask', 'block']);

  // enforcement in code
  assert.equal((await service.applyChange(d, { gateLogId: b.logId, changeType: 'comment', targetIssueKey: blockKey, text: 'restart' })).applied, false);
  assert.equal((await service.applyChange(d, { gateLogId: k.logId, changeType: 'comment', targetIssueKey: 'MND-5', text: 'x' })).applied, false);
  assert.equal((await service.applyChange(d, { gateLogId: 'MND-000-fake', changeType: 'comment', targetIssueKey: 'MND-5', text: 'x' })).applied, false);
  assert.equal((await service.applyChange(d, { gateLogId: a.logId, changeType: 'subtask', targetIssueKey: 'MND-6', text: 'wrong target' })).applied, false);
  const ok = await service.applyChange(d, { gateLogId: a.logId, changeType: 'subtask', targetIssueKey: allowKey, text: 'Repair booking reminder email' });
  assert.equal(ok.applied, true);
  assert.equal(fake.issues.get(ok.created).fields.parent.key, allowKey);
  assert.equal((await service.applyChange(d, { gateLogId: a.logId, changeType: 'subtask', targetIssueKey: allowKey, text: 'again' })).applied, false, 'one use only');

  const a2 = await service.checkIntent(d, { projectKey: 'MND', actionType: 'comment', proposedChange: 'Comment: repair slots open for January', targetIssueKey: allowKey });
  d.tick(6 * 60 * 1000);
  assert.equal((await service.applyChange(d, { gateLogId: a2.logId, changeType: 'comment', targetIssueKey: allowKey, text: 'late' })).applied, false, 'expired');

  const logR = await service.getDecisionLog(d, { projectKey: 'MND', limit: 10 });
  assert.equal(logR.count, 4);
  assert.equal(logR.entries.filter((e) => e.applied).length, 1);
  assert.equal(logR.entries[0].decision, 'allow');
  assert.equal(logR.entries[3].agent, 'Sprint Helper');
});

test('8. not hardcoded: a hand-made issue and a charter edit change the result', async () => {
  const fake = makeFake();
  const d = deps(fake);
  await service.setupDemo(d, { projectKey: 'MND', spaceKey: 'MAND' });
  fake.create({ project: { key: 'MND' }, issuetype: { name: 'Task' }, summary: 'Hotel welcome pack for spring' });
  const r1 = await service.runRecon(d, { projectKey: 'MND' });
  assert.ok(r1.needsJudgment.some((x) => x.summary === 'Hotel welcome pack for spring'));
  assert.equal(r1.counts.zombie, 8);

  const page = [...fake.pages.values()][0];
  page.html = page.html.replace(/(<td><p>P2<\/p><\/td><td><p>Hotel wholesale<\/p><\/td><td><p>)Stopped/, '$1Active');
  page.version += 1;
  const r2 = await service.runRecon(d, { projectKey: 'MND' });
  assert.equal(r2.counts.zombie, 0);
  assert.equal(r2.counts.aligned, 26);
  assert.equal(r2.charter.version, 2);
});

test('9. bad inputs return readable errors, not stack traces', async () => {
  const fake = makeFake();
  const d = deps(fake);
  await assert.rejects(service.runRecon(d, { projectKey: 'not a key!' }), /not a valid Jira project key/);
  await assert.rejects(service.runRecon(d, { projectKey: 'ZZZ' }), /was not found/);
  await assert.rejects(service.runRecon(d, { projectKey: 'MND' }), /No Intent Charter found/);
  await assert.rejects(service.setupDemo(d, { projectKey: 'MND', spaceKey: 'no way!' }), /not a valid Confluence space key/);
  await service.setupDemo(d, { projectKey: 'MND', spaceKey: 'MAND' });
  await assert.rejects(service.checkIntent(d, { projectKey: 'MND', actionType: 'update', proposedChange: '  ' }), /Describe the proposed change/);
  const log = await service.getDecisionLog(d, { projectKey: 'MND' });
  assert.match(log.message, /No gate decisions yet/);
});

test('10. setup-demo on an empty site creates the Jira project and the Confluence space', async () => {
  const fake = makeFake({ empty: true });
  const d = deps(fake);
  const r = await service.setupDemo(d, {});
  assert.equal(r.projectCreated, true);
  assert.equal(r.spaceCreated, true);
  assert.equal(r.projectKey, 'MND');
  assert.equal(r.spaceKey, 'MAND');
  assert.equal(r.issuesCreated, 44);
  const recon = await service.runRecon(d, { projectKey: 'MND' });
  assert.deepEqual(recon.counts, { total: 40, aligned: 18, zombie: 8, orphan: 8, needsJudgment: 6 });
  const again = await service.setupDemo(d, { projectKey: 'MND', spaceKey: 'MAND' });
  assert.equal(again.projectCreated, false);
  assert.equal(again.alreadySeeded, true);
});
