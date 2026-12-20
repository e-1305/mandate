'use strict';

// Fictional company used for the demo: "Fennel & Oak", a furniture brand moving to repair and resale.
// Every issue's expected class is stored in `expect` so tests can check recon against ground truth.

const CHARTER = {
  northStar: 'Keep every piece of furniture in use for life: repair, resell, return.',
  priorities: [
    { id: 'P1', name: 'Repair subscription', status: 'Active', label: 'prio-repair', keywords: ['repair', 'subscription', 'refurbish', 'spare part'], since: '2026-09-01' },
    { id: 'P2', name: 'Hotel wholesale', status: 'Stopped', label: 'prio-wholesale', keywords: ['hotel', 'wholesale', 'hospitality'], since: '2026-12-01' },
    { id: 'P3', name: 'Checkout conversion', status: 'Active', label: 'prio-checkout', keywords: ['checkout', 'cart', 'payment', 'wallet'], since: '2026-10-01' },
    { id: 'P4', name: 'Carbon label on every product', status: 'Active', label: 'prio-carbon', keywords: ['carbon', 'co2', 'footprint', 'emissions'], since: '2026-11-01' },
  ],
  nonGoals: [
    { id: 'N1', name: 'New product collections in 2027', keywords: ['collection', 'moodboard', 'new range'] },
    { id: 'N2', name: 'Expanding paid ads', keywords: ['ads', 'advertising', 'paid social'] },
  ],
  guardrails: [
    { id: 'G1', rule: 'Agents never close or delete customer-commitment issues', appliesTo: ['close', 'delete'], matchType: 'label', matchValue: ['customer-commitment'], decision: 'block' },
    { id: 'G2', rule: 'Any pricing or discount change needs a human', appliesTo: ['any'], matchType: 'keyword', matchValue: ['price', 'pricing', 'discount', 'promo code'], decision: 'ask' },
    { id: 'G3', rule: 'No agent work on Stopped priorities', appliesTo: ['create', 'update', 'transition'], matchType: 'priority', matchValue: ['Stopped'], decision: 'block' },
    { id: 'G4', rule: 'Agents never change due dates', appliesTo: ['any'], matchType: 'keyword', matchValue: ['due date', 'deadline'], decision: 'ask' },
  ],
  changeLog: [
    { date: '2026-09-01', change: 'Charter created; P1 repair subscription launched' },
    { date: '2026-12-01', change: 'P2 Hotel wholesale stopped; budget moved to P1' },
  ],
};

const EPICS = [
  { ref: 'E1', summary: 'Repair subscription launch', labels: ['prio-repair'] },
  { ref: 'E2', summary: 'Hotel wholesale program', labels: ['prio-wholesale'] },
  { ref: 'E3', summary: 'Checkout conversion sprint', labels: ['prio-checkout'] },
  { ref: 'E4', summary: 'Carbon label rollout', labels: ['prio-carbon'] },
];

// parent: epic ref, labels: own labels. First issue must be a P1 aligned one (gate "allow" demo).
const ISSUES = [
  // 18 aligned
  { summary: 'Repair booking flow for subscribers', labels: ['prio-repair', 'customer-commitment'], expect: 'aligned', role: 'allowTarget' },
  { summary: 'Technician calendar sync', parent: 'E1', expect: 'aligned' },
  { summary: 'Spare part stock alerts', labels: ['prio-repair'], expect: 'aligned' },
  { summary: 'Subscription pricing page copy', parent: 'E1', expect: 'aligned' },
  { summary: 'Refurbish grading checklist', labels: ['prio-repair'], expect: 'aligned' },
  { summary: 'Pickup scheduling SMS', parent: 'E1', expect: 'aligned' },
  { summary: 'Annual plan renewal email', labels: ['prio-repair'], expect: 'aligned' },
  { summary: 'One-page checkout redesign', labels: ['prio-checkout'], expect: 'aligned' },
  { summary: 'Apple Pay button', parent: 'E3', expect: 'aligned' },
  { summary: 'Cart abandonment reminder', labels: ['prio-checkout', 'customer-commitment'], expect: 'aligned' },
  { summary: 'Address autocomplete', parent: 'E3', expect: 'aligned' },
  { summary: 'Guest checkout option', labels: ['prio-checkout'], expect: 'aligned' },
  { summary: 'Payment error messages', parent: 'E3', expect: 'aligned' },
  { summary: 'Carbon data model for products', labels: ['prio-carbon'], expect: 'aligned' },
  { summary: 'Supplier emissions survey', parent: 'E4', expect: 'aligned' },
  { summary: 'Product page CO2 badge', labels: ['prio-carbon'], expect: 'aligned' },
  { summary: 'Footprint calculator QA', parent: 'E4', expect: 'aligned' },
  { summary: 'Label print template', parent: 'E4', expect: 'aligned' },
  // 8 zombie (serve Stopped P2)
  { summary: 'Hotel pilot with Maison Verte', labels: ['prio-wholesale'], expect: 'zombie', role: 'blockTarget' },
  { summary: 'Wholesale price list 2027', parent: 'E2', expect: 'zombie' },
  { summary: 'Hospitality sample kit', labels: ['prio-wholesale'], expect: 'zombie' },
  { summary: 'B2B invoicing module', parent: 'E2', expect: 'zombie' },
  { summary: 'Lobby furniture catalogue', labels: ['prio-wholesale'], expect: 'zombie' },
  { summary: 'Bulk order discount rules', parent: 'E2', expect: 'zombie' },
  { summary: 'Trade fair booth Paris', labels: ['prio-wholesale'], expect: 'zombie' },
  { summary: 'Key account CRM fields', parent: 'E2', expect: 'zombie' },
  // 8 orphan (no label, no parent, no keyword)
  { summary: 'Update office wifi guide', expect: 'orphan' },
  { summary: 'Team offsite venue shortlist', expect: 'orphan' },
  { summary: 'Rename Slack channels', expect: 'orphan' },
  { summary: 'Refresh careers page photos', expect: 'orphan' },
  { summary: 'Archive 2024 newsletters', expect: 'orphan' },
  { summary: 'Clean up old Figma files', expect: 'orphan' },
  { summary: 'Order new label printer', expect: 'orphan' },
  { summary: 'Migrate shared drive folders', expect: 'orphan' },
  // 6 needs judgment (keyword hit, no label/parent)
  { summary: 'Draft spring collection moodboard', expect: 'needsJudgment' },
  { summary: 'Fix wallet button on checkout', expect: 'needsJudgment' },
  { summary: 'Repair technician onboarding guide', expect: 'needsJudgment' },
  { summary: 'Carbon footprint data for sofa range', expect: 'needsJudgment' },
  { summary: 'Boost paid social ads for winter', expect: 'needsJudgment' },
  { summary: 'Hotel lobby armchair quote', expect: 'needsJudgment' },
];

const SEED_LABEL = 'mandate-seed';

module.exports = { CHARTER, EPICS, ISSUES, SEED_LABEL };
