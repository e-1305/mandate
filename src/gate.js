'use strict';

const { keywordHits } = require('./text');

const ACTION_TYPES = ['create', 'update', 'transition', 'close', 'delete', 'comment'];
const WRITES = ['create', 'update', 'transition'];

function normAction(a) {
  const x = String(a || '').toLowerCase().trim();
  if (ACTION_TYPES.includes(x)) return x;
  if (/reopen|move|status/.test(x)) return 'transition';
  if (/edit|change|set|label/.test(x)) return 'update';
  if (/add|new|subtask/.test(x)) return 'create';
  if (/resolve|done|archive/.test(x)) return 'close';
  if (/remove/.test(x)) return 'delete';
  return 'update';
}

function applies(g, actionType) {
  return !g.appliesTo.length || g.appliesTo.includes('any') || g.appliesTo.includes('all') || g.appliesTo.includes(actionType);
}

// target: { key, summary, labels, parentLabels } | null
function decide({ charter, actionType, proposedChange, target }) {
  const action = normAction(actionType);
  const text = `${proposedChange || ''} ${target ? target.summary || '' : ''}`;
  const labels = target ? [...(target.labels || []), ...(target.parentLabels || [])].map((l) => l.toLowerCase()) : [];

  const priorities = charter.priorities.filter((p) => (p.label && labels.includes(p.label)) || keywordHits(text, p.keywords).length);
  // A label link is stronger than a keyword: if the target is labelled, keyword hits on other priorities don't count.
  const labelled = charter.priorities.filter((p) => p.label && labels.includes(p.label));
  const matchedPriorities = labelled.length ? labelled : priorities;
  const nonGoals = charter.nonGoals.filter((n) => keywordHits(proposedChange, n.keywords).length);

  const guardrails = charter.guardrails.filter((g) => {
    if (!applies(g, action)) return false;
    if (g.matchType === 'label') return g.matchValue.some((v) => labels.includes(v.toLowerCase()));
    if (g.matchType === 'keyword') return keywordHits(proposedChange, g.matchValue).length > 0;
    if (g.matchType === 'priority') {
      return g.matchValue.some((v) => {
        const t = v.toLowerCase();
        return matchedPriorities.some((p) => p.id.toLowerCase() === t || p.status.toLowerCase() === t);
      });
    }
    return false;
  });

  const reasons = [];
  const stopped = matchedPriorities.filter((p) => p.status === 'Stopped');
  const active = matchedPriorities.filter((p) => p.status === 'Active');
  let decision;

  const blockG = guardrails.filter((g) => g.decision === 'block');
  if (blockG.length) {
    decision = 'block';
    blockG.forEach((g) => reasons.push({ rule: g.id, text: g.rule }));
  } else if (stopped.length && WRITES.includes(action)) {
    decision = 'block';
    const g3 = charter.guardrails.find((g) => g.matchType === 'priority' && g.matchValue.some((v) => /stopped/i.test(v)));
    stopped.forEach((p) => reasons.push({ rule: g3 ? g3.id : p.id, text: `${p.id} ${p.name} is Stopped${p.since ? ` since ${p.since}` : ''}; no new work on it` }));
  } else {
    const askG = guardrails.filter((g) => g.decision === 'ask');
    askG.forEach((g) => reasons.push({ rule: g.id, text: g.rule }));
    nonGoals.forEach((n) => reasons.push({ rule: n.id, text: `Touches non-goal: ${n.name}` }));
    stopped.forEach((p) => reasons.push({ rule: p.id, text: `${p.id} ${p.name} is Stopped` }));
    if (reasons.length) decision = 'ask';
    else if (active.length) {
      decision = 'allow';
      active.forEach((p) => reasons.push({ rule: p.id, text: `Serves active priority ${p.id} ${p.name}` }));
    } else {
      decision = 'ask';
      reasons.push({ rule: 'UNKNOWN', text: 'No charter priority matches this change; a human must confirm the intent' });
    }
  }

  const nextStep =
    decision === 'allow'
      ? 'Proceed: call apply-change with this logId within 5 minutes.'
      : decision === 'ask'
        ? 'Stop and ask a human to decide. Do not apply this change.'
        : 'Do not apply. Tell the user which rule blocks it.';

  return {
    decision,
    actionType: action,
    reasons,
    matched: {
      priorities: matchedPriorities.map((p) => `${p.id} (${p.status})`),
      nonGoals: nonGoals.map((n) => n.id),
      guardrails: guardrails.map((g) => g.id),
    },
    nextStep,
  };
}

module.exports = { decide, normAction };
