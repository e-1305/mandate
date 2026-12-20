'use strict';

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&apos;': "'" };

function decode(s) {
  return String(s || '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp|apos);/g, (m) => ENTITIES[m] || m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function stripTags(html) {
  return decode(String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function norm(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function splitList(s) {
  return String(s || '')
    .split(/[,;|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Whole-word (or whole-phrase) match, tolerant of a plural "s"/"es".
function hasKeyword(text, keyword) {
  const k = norm(keyword).trim();
  if (!k) return false;
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(k)}(s|es)?([^a-z0-9]|$)`);
  return re.test(norm(text));
}

function keywordHits(text, keywords) {
  return (keywords || []).filter((k) => hasKeyword(text, k));
}

function cut(s, n = 120) {
  const t = String(s || '');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

module.exports = { decode, stripTags, norm, splitList, hasKeyword, keywordHits, cut, esc };
