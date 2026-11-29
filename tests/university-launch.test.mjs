// OMS-MND-261129-10 unit tests: University IQ 80 / Cognitive 70 policy, Arabic text integrity,
// one idea per exam, difficulty mix, and the browser session validator. Run: node --test tests/university-launch.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {policyFor, policyForSession, domainsFor, usableInLanguage, pickSection, conceptKey} from '../supabase/functions/university-challenge/_shared/university-policy.ts';

const q = (o={}) => ({legacy_id:'Q'+Math.random(), domain:'numerical', difficulty:'medium', english_only:false, correct_index:1,
  prompt_en:'What is 2+2?', prompt_ar:'كم يساوي 2+2؟', options_en:['3','4','5','6'], options_ar:['3','4','5','6'], idea_fingerprint:null, ...o});

test('University IQ issues 80 questions in 8 sections at 90 s each; Cognitive stays 70 in 7', () => {
  assert.deepEqual(policyFor('university-iq-preparation'), {id:'university-iq-80-v1', questionCount:80, durationSeconds:7200});
  assert.deepEqual(policyFor('university-cognitive-skills'), {id:'university-advanced-70-v1', questionCount:70, durationSeconds:6300});
  assert.equal(domainsFor('university-iq-preparation').length, 8);
  assert.ok(domainsFor('university-iq-preparation').includes('critical'));
  assert.equal(domainsFor('university-cognitive-skills').includes('critical'), false);
  assert.equal(policyForSession(70).questionCount, 70); // old IQ sessions keep 70 on resume
  assert.equal(policyForSession(80).questionCount, 80);
});

test('Arabic exam never shows an English non-verbal question', () => {
  assert.equal(usableInLanguage(q(), 'ar'), true);
  assert.equal(usableInLanguage(q({prompt_ar:'What is 2+2?'}), 'ar'), false);           // copy of English
  assert.equal(usableInLanguage(q({prompt_ar:'What is 2 plus 2?'}), 'ar'), false);      // no Arabic letters
  assert.equal(usableInLanguage(q({prompt_ar:null}), 'ar'), false);
  assert.equal(usableInLanguage(q({domain:'linguistic', english_only:true, prompt_ar:'What is 2+2?'}), 'ar'), true); // verbal rule 261126-02
  assert.equal(usableInLanguage(q({domain:'numerical', english_only:true, prompt_ar:'What is 2+2?'}), 'ar'), false); // untranslated, not English-ability
  assert.equal(usableInLanguage(q({prompt_ar:'What is 2+2?'}), 'en'), true);
});

test('broken answer keys and repeated options are never issued', () => {
  assert.equal(usableInLanguage(q({correct_index:4}), 'en'), false);
  assert.equal(usableInLanguage(q({correct_index:null}), 'en'), false);
  assert.equal(usableInLanguage(q({options_en:['4','4','5','6']}), 'en'), false);
  assert.equal(usableInLanguage(q({options_en:['3','4','5']}), 'en'), false);
});

test('one idea per exam, balanced difficulty, full section', () => {
  const pool = [
    ...Array.from({length:6}, (_,i)=>q({difficulty:'easy', idea_fingerprint:'e'+i})),
    ...Array.from({length:6}, (_,i)=>q({difficulty:'hard', idea_fingerprint:'h'+i})),
    ...Array.from({length:6}, (_,i)=>q({difficulty:'medium', idea_fingerprint:'m'+i})),
    q({difficulty:'medium', idea_fingerprint:'m0'}), q({difficulty:'medium', idea_fingerprint:'m1'}),
  ];
  const used = new Set();
  const pick = pickSection(pool, 10, used);
  assert.equal(pick.length, 10);
  assert.equal(new Set(pick.map(conceptKey)).size, 10);
  assert.ok(pick.filter(p=>p.difficulty==='easy').length <= 2);
  assert.ok(pick.filter(p=>p.difficulty==='hard').length <= 3);
  // a later section cannot reuse an idea already used
  const again = pickSection([q({idea_fingerprint:'m0'}), q({idea_fingerprint:'new'})], 10, used);
  assert.deepEqual(again.map(a=>a.idea_fingerprint), ['new']);
  // questions without a fingerprint are compared by wording
  assert.equal(conceptKey(q({prompt_en:'What is  2+2?'})), conceptKey(q({prompt_en:'what is 2+2'})));
});

function clientContext(examTag) {
  const source = fs.readFileSync(new URL('../university-client.js', import.meta.url), 'utf8').replace(/^import .*$/m, 'class EmailVerificationClient{constructor(){}}');
  const elements = {};
  const c = vm.createContext({window:{OMSAZE_ADVANCED70_CONFIG:{enabled:false, examTag}}, location:{search:''}, URLSearchParams,
    document:{getElementById:id=>elements[id]??={innerHTML:'',onclick:null,addEventListener(){}}, querySelectorAll:()=>[], addEventListener(){}},
    sessionStorage:{getItem(){return null},removeItem(){},setItem(){}}, localStorage:{getItem(){return null},setItem(){}},
    clearInterval(){}, setInterval(){}, setTimeout(){}, console, crypto});
  vm.runInContext(source, c);
  return c;
}
const session = (id, count) => {
  const doms = ['numerical','analytical','visual','spatial','logical','linguistic','creative', ...(count===80?['critical']:[])];
  return {policy:{id, questionCount:count, durationSeconds:count===80?7200:6300},
    questions:doms.flatMap(d=>Array.from({length:10},(_,i)=>({itemCode:d+i, prompt:'Q', difficulty:4, domain:d, options:['a','b','c','d']}))),
    answers:Array(count).fill(null), expiresAt:'2026-11-30T12:00:00Z', serverNow:'2026-11-30T10:00:00Z'};
};

test('browser accepts the 80-question IQ session and old 70-question sessions', () => {
  const c = clientContext('university-iq-preparation');
  c.s80 = session('university-iq-80-v1', 80); c.s70 = session('university-advanced-70-v1', 70);
  assert.doesNotThrow(()=>vm.runInContext('validateSession(s80)', c));
  assert.doesNotThrow(()=>vm.runInContext('validateSession(s70)', c));
  assert.equal(vm.runInContext('POLICY.questionCount', c), 80);
  assert.equal(vm.runInContext('session=s80;QN()', c), 80);
  assert.equal(vm.runInContext('session=s80;examDomains().length', c), 8);
});

test('browser rejects an 80-question session without the critical thinking section or with a wrong timer', () => {
  const c = clientContext('university-iq-preparation');
  c.bad = session('university-iq-80-v1', 80); c.bad.questions.forEach(x=>{ if (x.domain==='critical') x.domain='numerical'; });
  assert.throws(()=>vm.runInContext('validateSession(bad)', c));
  c.bad2 = session('university-iq-80-v1', 80); c.bad2.policy.durationSeconds = 6300;
  assert.throws(()=>vm.runInContext('validateSession(bad2)', c));
});

test('Cognitive page still starts 70-question exams', () => {
  const c = clientContext('university-cognitive-skills');
  assert.equal(vm.runInContext('POLICY.questionCount', c), 70);
  assert.equal(vm.runInContext('POLICY.durationSeconds', c), 6300);
});
