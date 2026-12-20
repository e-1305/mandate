'use strict';

const { stripTags, splitList, norm, esc } = require('./text');

const SECTIONS = ['north star', 'priorities', 'non-goals', 'guardrails', 'change log'];

function charterTitle(projectKey) {
  return `Intent Charter - ${String(projectKey).toUpperCase()}`;
}

// Split Confluence storage HTML into { headingText: htmlUntilNextHeading }.
function sectionsOf(html) {
  const out = {};
  const re = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(html))) marks.push({ title: norm(stripTags(m[2])), start: m.index, end: re.lastIndex });
  marks.forEach((mk, i) => {
    const body = html.slice(mk.end, i + 1 < marks.length ? marks[i + 1].start : html.length);
    const key = SECTIONS.find((s) => mk.title.replace(/[^a-z -]/g, '').trim().startsWith(s));
    if (key && !(key in out)) out[key] = body;
  });
  return out;
}

function rowsOf(html) {
  const rows = [];
  const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr;
  while ((tr = trRe.exec(html || ''))) {
    const cells = [];
    const cRe = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi;
    let c;
    while ((c = cRe.exec(tr[1]))) cells.push(stripTags(c[1]));
    if (cells.length) rows.push(cells);
  }
  if (!rows.length) return [];
  const header = rows[0].map((h) => norm(h).replace(/[^a-z ]/g, '').trim());
  return rows.slice(1).map((r) => {
    const o = {};
    header.forEach((h, i) => {
      o[h] = (r[i] || '').trim();
    });
    return o;
  });
}

function pick(row, ...names) {
  for (const n of names) if (row[n] != null && row[n] !== '') return row[n];
  return '';
}

function parseCharter(html) {
  const s = sectionsOf(String(html || ''));
  const errors = [];
  for (const need of ['priorities', 'guardrails']) if (!(need in s)) errors.push(`missing "${need}" section`);

  const priorities = rowsOf(s.priorities)
    .map((r) => ({
      id: pick(r, 'id').toUpperCase(),
      name: pick(r, 'priority', 'name'),
      status: /stop/i.test(pick(r, 'status')) ? 'Stopped' : 'Active',
      label: pick(r, 'jira label', 'label').toLowerCase(),
      keywords: splitList(pick(r, 'keywords')),
      since: pick(r, 'since'),
    }))
    .filter((p) => p.id);

  const nonGoals = rowsOf(s['non-goals'])
    .map((r) => ({ id: pick(r, 'id').toUpperCase(), name: pick(r, 'nongoal', 'non goal', 'name'), keywords: splitList(pick(r, 'keywords')) }))
    .filter((n) => n.id);

  const guardrails = rowsOf(s.guardrails)
    .map((r) => ({
      id: pick(r, 'id').toUpperCase(),
      rule: pick(r, 'rule'),
      appliesTo: splitList(pick(r, 'applies to')).map((x) => x.toLowerCase()),
      matchType: norm(pick(r, 'match type')).trim(),
      matchValue: splitList(pick(r, 'match value')),
      decision: /block/i.test(pick(r, 'decision')) ? 'block' : 'ask',
    }))
    .filter((g) => g.id);

  const changeLog = rowsOf(s['change log']).map((r) => ({ date: pick(r, 'date'), change: pick(r, 'change') }));

  return { northStar: stripTags(s['north star'] || ''), priorities, nonGoals, guardrails, changeLog, errors };
}

function table(headers, rows) {
  const th = headers.map((h) => `<th><p>${esc(h)}</p></th>`).join('');
  const trs = rows.map((r) => `<tr>${r.map((c) => `<td><p>${esc(c)}</p></td>`).join('')}</tr>`).join('');
  return `<table><tbody><tr>${th}</tr>${trs}</tbody></table>`;
}

function renderCharter(c) {
  return [
    '<h2>North Star</h2>',
    `<p>${esc(c.northStar)}</p>`,
    '<h2>Priorities</h2>',
    table(['ID', 'Priority', 'Status', 'Jira label', 'Keywords', 'Since'], c.priorities.map((p) => [p.id, p.name, p.status, p.label, p.keywords.join(', '), p.since])),
    '<h2>Non-goals</h2>',
    table(['ID', 'Non-goal', 'Keywords'], c.nonGoals.map((n) => [n.id, n.name, n.keywords.join(', ')])),
    '<h2>Guardrails</h2>',
    table(['ID', 'Rule', 'Applies to', 'Match type', 'Match value', 'Decision'], c.guardrails.map((g) => [g.id, g.rule, g.appliesTo.join(', '), g.matchType, g.matchValue.join(', '), g.decision])),
    '<h2>Change log</h2>',
    table(['Date', 'Change'], c.changeLog.map((l) => [l.date, l.change])),
  ].join('\n');
}

module.exports = { parseCharter, renderCharter, charterTitle };
