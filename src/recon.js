'use strict';

const { keywordHits, cut } = require('./text');

// issues: [{ key, summary, labels: [], parentKey }]
// epics:  { [key]: { labels: [] , summary } }
function classify(issues, epics, charter) {
  const byLabel = new Map(charter.priorities.filter((p) => p.label).map((p) => [p.label, p]));
  const out = { aligned: [], zombie: [], orphan: [], needsJudgment: [] };

  for (const is of issues) {
    const own = (is.labels || []).map((l) => l.toLowerCase());
    const parentLabels = is.parentKey && epics[is.parentKey] ? epics[is.parentKey].labels.map((l) => l.toLowerCase()) : [];
    const viaOwn = own.map((l) => byLabel.get(l)).filter(Boolean);
    const viaParent = parentLabels.map((l) => byLabel.get(l)).filter(Boolean);
    const linked = [...viaOwn, ...viaParent];
    const summary = cut(is.summary);

    const stopped = linked.find((p) => p.status === 'Stopped');
    if (stopped) {
      const how = viaOwn.includes(stopped) ? `label ${stopped.label}` : `parent ${is.parentKey}`;
      out.zombie.push({ key: is.key, summary, why: `${stopped.id} ${stopped.name} is Stopped${stopped.since ? ` since ${stopped.since}` : ''} (${how})` });
      continue;
    }
    const active = linked.find((p) => p.status === 'Active');
    if (active) {
      out.aligned.push({ key: is.key, summary, priority: active.id });
      continue;
    }

    const candidates = [];
    for (const p of charter.priorities) {
      const hits = keywordHits(is.summary, p.keywords);
      if (hits.length) candidates.push({ id: p.id, kind: 'priority', status: p.status, name: p.name, hits });
    }
    for (const n of charter.nonGoals) {
      const hits = keywordHits(is.summary, n.keywords);
      if (hits.length) candidates.push({ id: n.id, kind: 'non-goal', name: n.name, hits });
    }
    if (candidates.length) out.needsJudgment.push({ key: is.key, summary, candidates });
    else out.orphan.push({ key: is.key, summary, why: 'no priority label, no parent, no charter keyword' });
  }

  out.counts = {
    total: issues.length,
    aligned: out.aligned.length,
    zombie: out.zombie.length,
    orphan: out.orphan.length,
    needsJudgment: out.needsJudgment.length,
  };
  return out;
}

module.exports = { classify };
