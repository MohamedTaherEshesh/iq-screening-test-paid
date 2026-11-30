// OMS-MND-261130 deploy-order compatibility test (owner finding 1, 30 Nov 2026).
// Runs the REAL validateSession / priceLabel code of two web builds against the session and quote shapes
// of two backend versions, without network:
//   OLD page = university-client.js at 3b68e5d (what live dpl_9gPfjnNB4LQzqWGqLCejZmcNMDsd serves)
//   NEW page = university-client.js at dcef076 (dpl_4CERo9kPCMXTcyGcgf5vQxw6c7p4)
//   OLD backend = university-challenge v17 / exam-payment v22 (= 3b68e5d): fixed 70 q / 6300 s, sandbox USD 10 quote
//   NEW backend = university-challenge + exam-payment at dcef076: policy from exam settings (70 or 80 q), engine quote
// Usage: node CMC/tests/OMS-MND-261130-compat.mjs   (needs git history)
import {execSync} from 'node:child_process';
const src = c => execSync(`git show ${c}:university-client.js`, {encoding: 'utf8', maxBuffer: 1 << 24});
function grab(s, head) { // text of a top-level function/const by brace matching
  const i = s.indexOf(head); if (i < 0) return '';
  let j = s.indexOf('{', i), d = 0;
  for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) return s.slice(i, k + 1); }
  throw Error('unbalanced ' + head);
}
function load(commit) {
  const s = src(commit);
  const line = h => { const i = s.indexOf('\n' + h); return i < 0 ? '' : s.slice(i + 1, s.indexOf('\n', i + 1)); };
  const code = ['const DOMAINS=', 'const BASE_DOMAINS=', 'const LIMITS=', 'const POLICY='].map(line).join('\n') + '\n' +
    grab(s, 'function validateSession(s)') + '\n' + (s.includes('function priceLabel(q)') ? grab(s, 'function priceLabel(q)') : 'const priceLabel=null;') +
    '\nreturn {validateSession, priceLabel, DOMAINS};';
  return new Function('T', code)((en) => en);
}
function session(n, secs, domains) {
  return {policy: {id: n === 70 ? 'university-advanced-70-v1' : `university-iq-preparation-${n}`, questionCount: n, durationSeconds: secs},
    questions: Array.from({length: n}, (_, i) => ({itemCode: 'Q' + i, domain: domains[i % domains.length], prompt: 'p', difficulty: 4, options: ['a', 'b', 'c', 'd']})),
    answers: new Array(n).fill(null), expiresAt: new Date(Date.now() + secs * 1000).toISOString(), serverNow: new Date().toISOString()};
}
let fail = 0; const out = (ok, name, extra = '') => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const OLD = load('3b68e5d'), NEW = load('dcef076');
const safe = f => { try { return f(); } catch (e) { return 'THROW ' + e.message; } };
// Domain keys the page knows (read from its own DOMAINS)
const newSrc = src('dcef076');
const oldKeys = Object.keys(OLD.DOMAINS), newKeys = Object.keys(NEW.DOMAINS);  // 7 domains (70 q) / 8 domains (80 q)
const s70 = session(70, 6300, oldKeys), s80 = session(80, 2400, newKeys);
// validateSession returns undefined/true on success in some builds and throws/returns false on failure: normalise
const valid = (v, s) => { const r = safe(() => v(s)); return !(typeof r === 'string' && r.startsWith('THROW')); };
out(valid(OLD.validateSession, s70), 'OLD page + OLD backend (70 q, 6300 s): session accepted', '(today, baseline)');
out(!valid(OLD.validateSession, s80), 'OLD page + NEW backend 80-q exam: session REFUSED', '=> the web build must be switched BEFORE university-challenge is deployed');
// New backend names a new session's policy from exam settings (university-policy.ts policyFromSettings): even a 70-q exam
const s70new = {...s70, policy: {...s70.policy, id: 'university-cognitive-skills-v1'}};
out(!valid(OLD.validateSession, s70new), 'OLD page + NEW backend 70-q exam (policy id from settings): session REFUSED', '=> also refused, not only 80-q');
out(valid(NEW.validateSession, s70new), 'NEW page + NEW backend 70-q exam: session accepted');
out(valid(NEW.validateSession, s70), 'NEW page + OLD backend (70 q, 6300 s): session accepted', '=> switching the web first is safe');
out(valid(NEW.validateSession, s80), 'NEW page + NEW backend 80-q exam: session accepted');
const legacyQuote = {scope: 'omsaze-sandbox-usd-10', usdCents: 1000, rate: '49.5', asOf: '2026-11-29T00:00:00Z', source: 'x', amountCents: 49500, currency: 'EGP', expiresAt: '2026-12-01T00:00:00Z'};
const engineQuote = {scope: 'omsaze-commerce-quote-v1', quoteId: '00000000-0000-4000-8000-000000000001', listCurrency: 'USD', listMinor: 1500, discountPercent: 20, netMinor: 1200, usdCents: 1200, amountCents: 65808, currency: 'EGP'};
out(NEW.priceLabel(legacyQuote) === 'Pay 10 USD (sandbox) to see your result', 'NEW page + OLD exam-payment v22 quote: pay label', JSON.stringify(NEW.priceLabel(legacyQuote)));
out(/Pay 12 USD \(20% off\) = 658\.08 EGP/.test(NEW.priceLabel(engineQuote) || ''), 'NEW page + NEW exam-payment engine quote: pay label', JSON.stringify(NEW.priceLabel(engineQuote)));
// The page sends the quote object back unchanged (payNow: create {price}), so v22 still verifies its own signed quote.
out(/payApi\(\{action:'create',testId,price\}\)/.test(newSrc), 'NEW page returns the server quote unchanged on create (v22 signature check still works)');
console.log(fail ? `${fail} FAILED` : 'ALL COMPATIBILITY TESTS PASSED');
process.exit(fail ? 1 : 0);
