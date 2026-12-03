// OMS-MND-261129-10/-14 unit tests: database-driven exam settings (count, time, sections), Arabic text integrity,
// one idea per exam, difficulty mix, and the browser session validator. Run: node --test tests/university-launch.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {alreadyIssued, defaultSettings, settingsFromRow, policyFromSettings, sectionQuotas, policyForSession, usableInLanguage, pickSection, conceptKey, selectExamQuestions} from '../supabase/functions/university-challenge/_shared/university-policy.ts';
import {optionOrder, shownCorrectIndex, shuffledOptions} from '../supabase/functions/university-challenge/_shared/option-order.ts';

const q = (o={}) => ({legacy_id:'Q'+Math.random(), domain:'numerical', difficulty:'medium', english_only:false, correct_index:1,
  prompt_en:'What is 2+2?', prompt_ar:'كم يساوي 2+2؟', options_en:['3','4','5','6'], options_ar:['3','4','5','6'], idea_fingerprint:null, ...o});

test('past item codes, fingerprints and fingerprint-less prompts exclude repeats across languages', () => {
  const seen = alreadyIssued(new Set(['prior-demo', 'prior-exam']), [
    q({legacy_id:'prior-demo', idea_fingerprint:'shared-idea', prompt_en:'Which shape comes next?'}),
    q({legacy_id:'prior-exam', prompt_en:'What is 2+2?'}),
  ]);
  assert.equal(seen(q({legacy_id:'prior-demo', prompt_en:null})), true);
  assert.equal(seen(q({legacy_id:'new-code', idea_fingerprint:'shared-idea', prompt_en:'A reworded prompt'})), true);
  assert.equal(seen(q({legacy_id:'new-code', prompt_en:'WHAT is 2 + 2!', prompt_ar:'ما مجموع اثنين واثنين؟'})), true);
  assert.equal(seen(q({legacy_id:'new-code', idea_fingerprint:'added-later', prompt_en:'What is 2+2?'})), true);
  assert.equal(seen(q({legacy_id:'new-code', prompt_en:'What is 2+3?'})), false);
  assert.equal(seen(q({legacy_id:'new-code', prompt_en:'What is 2-2?'})), false);
});

const row = (o={}) => ({exam_tag:'university-iq-preparation', version:3, question_count:80, duration_seconds:2400,
  domains:['numerical','analytical','visual','spatial','logical','linguistic','creative','critical'], active:true, passing_percent:null, ...o});

test('settings come from the database row; MRS and UCS default to 80 questions in 40 minutes', () => {
  const s = settingsFromRow('university-iq-preparation', row());
  assert.deepEqual(policyFromSettings(s), {id:'university-iq-preparation-v3', questionCount:80, durationSeconds:2400, settingsVersion:3});
  assert.equal(s.domains.length, 8);
  const d = defaultSettings('university-iq-preparation');
  assert.equal(d.questionCount, 80); assert.equal(d.durationSeconds, 2400); assert.equal(d.source, 'default');
  const c = defaultSettings('university-cognitive-skills');
  assert.equal(c.questionCount, 80); assert.equal(c.durationSeconds, 2400); assert.equal(c.domains.length, 7);
  assert.equal(c.domains.includes('critical'), false);
});

test('UCS starts in either language with 80 questions across its seven sections', () => {
  const settings = defaultSettings('university-cognitive-skills');
  const quotas = sectionQuotas(settings.domains, settings.questionCount);
  assert.deepEqual(Object.values(quotas), [12,12,12,11,11,11,11]);
  const pools = Object.fromEntries(settings.domains.map(domain => [domain, Array.from({length:12}, (_, index) =>
    q({legacy_id:`${domain}-${index}`, domain, idea_fingerprint:`${domain}-${index}`}))]));
  for (const language of ['en', 'ar']) {
    const eligible = Object.fromEntries(Object.entries(pools).map(([domain, rows]) =>
      [domain, rows.filter(row => usableInLanguage(row, language))]));
    const chosen = selectExamQuestions(eligible, quotas);
    assert.equal(chosen.length, settings.questionCount);
    assert.equal(new Set(chosen.map(conceptKey)).size, settings.questionCount);
  }
});

test('count and time are independent: 70 in 60 min, 100 in 50 min', () => {
  assert.equal(settingsFromRow('university-iq-preparation', row({question_count:70, duration_seconds:3600})).questionCount, 70);
  const s = settingsFromRow('university-iq-preparation', row({question_count:100, duration_seconds:3000}));
  assert.equal(s.questionCount, 100); assert.equal(s.durationSeconds, 3000);
});

test('a malformed or foreign settings row is never used', () => {
  for (const bad of [row({question_count:5}), row({question_count:301}), row({duration_seconds:30}), row({duration_seconds:'x'}),
    row({domains:[]}), row({domains:['numerical','numerical']}), row({exam_tag:'other'}), row({version:0}), row({question_count:4, domains:['a','b','c','d','e']}), null])
    assert.equal(settingsFromRow('university-iq-preparation', bad), null);
  assert.equal(settingsFromRow('university-iq-preparation', row({active:false})).active, false);
  assert.equal(settingsFromRow('university-iq-preparation', row({passing_percent:'60.00'})).passingPercent, 60);
});

test('questions are spread evenly over sections for any total', () => {
  const doms = ['a','b','c','d','e','f','g','h'];
  assert.deepEqual(Object.values(sectionQuotas(doms, 80)), Array(8).fill(10));
  const q100 = sectionQuotas(doms, 100, ['c','a','h','b','d','e','f','g']);
  assert.equal(Object.values(q100).reduce((x,y)=>x+y,0), 100);
  assert.deepEqual([q100.c,q100.a,q100.h,q100.b,q100.d], [13,13,13,13,12]);
  const q70 = sectionQuotas(doms, 70);
  assert.equal(Object.values(q70).reduce((x,y)=>x+y,0), 70);
  assert.ok(Math.max(...Object.values(q70)) - Math.min(...Object.values(q70)) <= 1);
});

test('an existing session keeps the count and time it was issued with', () => {
  const p = policyForSession({item_codes:Array(80).fill('x'), started_at:'2026-11-30T10:00:00Z', expires_at:'2026-11-30T12:00:00Z', exam_tag:'university-iq-preparation'});
  assert.deepEqual(p, {id:'university-iq-80-v1', questionCount:80, durationSeconds:7200, settingsVersion:null}); // issued before the change: 120 min kept
  const p2 = policyForSession({item_codes:Array(70).fill('x'), started_at:'2026-11-30T10:00:00Z', expires_at:'2026-11-30T11:45:00Z', exam_tag:'university-cognitive-skills'});
  assert.equal(p2.id, 'university-advanced-70-v1'); assert.equal(p2.durationSeconds, 6300);
  const p3 = policyForSession({item_codes:Array(96).fill('x'), started_at:'2026-11-30T10:00:00Z', expires_at:'2026-11-30T10:50:00Z', exam_tag:'university-iq-preparation', settings_version:4});
  assert.deepEqual(p3, {id:'university-iq-preparation-v4', questionCount:96, durationSeconds:3000, settingsVersion:4});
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

test('answer order varies across starts and stays stable on resume in both languages', () => {
  const orders = new Set();
  const item = q({legacy_id:'fixture-bilingual-item',options_ar:['ألف','باء','جيم','دال']});
  for (let attempt = 0; attempt < 32; attempt++) {
    const session = `fixture-session-${attempt}`;
    const order = optionOrder(session, item.legacy_id);
    assert.deepEqual(optionOrder(session, item.legacy_id), order);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3]);
    for (const options of [item.options_en, item.options_ar]) {
      assert.equal(shuffledOptions(options, order)[shownCorrectIndex(item.correct_index, order)], options[item.correct_index]);
    }
    orders.add(order.join(','));
  }
  assert.ok(orders.size > 1);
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

test('all 80 MRS slots fill when early sections can free shared concepts for critical thinking', () => {
  const {domains, questionCount} = defaultSettings('university-iq-preparation');
  const quotas = sectionQuotas(domains, questionCount);
  const pools = Object.fromEntries(domains.map(domain => [
    domain, Array.from({length:10}, (_, i) => q({domain, idea_fingerprint:domain+'-'+i}))
  ]));
  pools.numerical.unshift(...pools.critical.map(item => q({domain:'numerical', idea_fingerprint:item.idea_fingerprint})));
  const selected = selectExamQuestions(pools, quotas);
  assert.equal(selected.length, 80);
  assert.equal(new Set(selected.map(conceptKey)).size, 80);
  assert.deepEqual(Object.fromEntries(domains.map(domain => [domain, selected.filter(item => item.domain === domain).length])), quotas);
  pools.numerical.pop();
  assert.equal(selectExamQuestions(pools, quotas), null, 'a genuine unique-concept shortage cannot issue a partial exam');
});

test('quota matching can move shared concepts through multiple sections', () => {
  const rows = (domain, concepts) => concepts.map(idea_fingerprint => q({domain, idea_fingerprint}));
  const picked = selectExamQuestions({a:rows('a',['x','y']), b:rows('b',['y','z']), c:rows('c',['x'])}, {a:1,b:1,c:1});
  assert.deepEqual(Object.fromEntries(picked.map(item => [item.domain,item.idea_fingerprint])), {a:'y',b:'z',c:'x'});
});

function clientContext(examTag) {
  const source = fs.readFileSync(new URL('../university-client.js', import.meta.url), 'utf8').replace(/^import .*$/m, 'class EmailVerificationClient{constructor(){}}');
  const elements = {};
  const c = vm.createContext({window:{OMSAZE_ADVANCED70_CONFIG:{enabled:false, examTag}}, location:{search:''}, URLSearchParams,
    document:{documentElement:{}, getElementById:id=>elements[id]??={innerHTML:'',onclick:null,addEventListener(){}}, querySelectorAll:()=>[], addEventListener(){}},
    sessionStorage:{getItem(){return null},removeItem(){},setItem(){}}, localStorage:{getItem(){return null},setItem(){}},
    clearInterval(){}, setInterval(){}, setTimeout(){}, console, crypto});
  vm.runInContext(source, c);
  return c;
}
const session = (id, count, secs=count*30, doms=['numerical','analytical','visual','spatial','logical','linguistic','creative','critical']) => {
  const quota = Object.fromEntries(doms.map(d=>[d,0])); for (let i=0;i<count;i++) quota[doms[i%doms.length]]++;
  return {policy:{id, questionCount:count, durationSeconds:secs},
    questions:doms.flatMap(d=>Array.from({length:quota[d]},(_,i)=>({itemCode:d+i, prompt:'Q', difficulty:4, domain:d, options:['a','b','c','d']}))),
    answers:Array(count).fill(null), expiresAt:'2026-11-30T12:00:00Z', serverNow:'2026-11-30T10:00:00Z'};
};

test('browser accepts any server policy within limits: 80/40 min, 100/50 min, old 70/105 min', () => {
  const c = clientContext('university-iq-preparation');
  c.s80 = session('university-iq-preparation-v1', 80, 2400); c.s100 = session('university-iq-preparation-v2', 100, 3000);
  c.s70 = session('university-advanced-70-v1', 70, 6300, ['numerical','analytical','visual','spatial','logical','linguistic','creative']);
  for (const k of ['s80','s100','s70']) assert.doesNotThrow(()=>vm.runInContext(`validateSession(${k})`, c), k);
  assert.equal(vm.runInContext('session=s100;QN()', c), 100);
  assert.equal(vm.runInContext('session=s80;examDomains().length', c), 8);
  assert.equal(vm.runInContext('session=s70;examDomains().length', c), 7);
  assert.equal(vm.runInContext('session=s100;sectionTotal("numerical")', c), 13);
});

test('browser rejects sessions that do not match their own policy', () => {
  const c = clientContext('university-iq-preparation');
  c.b1 = session('x', 80, 2400); c.b1.questions.pop(); // fewer questions than the count
  c.b2 = session('x', 80, 30);                          // timer below 1 minute
  c.b3 = session('x', 400, 2400);                       // count above the limit
  c.b4 = session('x', 80, 2400); c.b4.questions[0].domain = 'unknown';
  c.b5 = session('x', 80, 2400); c.b5.questions[1].itemCode = c.b5.questions[0].itemCode;
  for (const k of ['b1','b2','b3','b4','b5']) assert.throws(()=>vm.runInContext(`validateSession(${k})`, c), undefined, k);
});

test('page shows the server settings; engine defaults only when settings cannot be read', () => {
  const c = clientContext('university-cognitive-skills'); // no network here: settings cannot be read
  assert.equal(vm.runInContext('QN()', c), 80);
  assert.equal(vm.runInContext('SETTINGS.durationSeconds', c), 2400);
  assert.equal(vm.runInContext('examDomains().length', c), 7);
  assert.equal(vm.runInContext('SETTINGS.version', c), null);
  vm.runInContext("SETTINGS={questionCount:60,durationSeconds:3000,sections:['numerical','analytical','visual','spatial','logical','linguistic'],active:true,version:4}", c);
  assert.equal(vm.runInContext('QN()', c), 60);
  assert.equal(vm.runInContext('examDomains().length', c), 6);
});

test('OMS-MND-261130-01: merged settings from assessment_resolve, availability and category distribution', () => {
  const r = row({version: undefined, settings_version: 4, available_now: true, active: true,
    section_counts: {numerical:17, analytical:9, visual:9, spatial:9, logical:9, linguistic:9, creative:9, critical:9}});
  const s = settingsFromRow('university-iq-preparation', r);
  assert.equal(s.version, 4); assert.equal(s.active, true); assert.equal(s.sectionCounts.numerical, 17);
  assert.deepEqual(sectionQuotas(s.domains, 80, s.domains, s.sectionCounts), s.sectionCounts);
  assert.equal(settingsFromRow('university-iq-preparation', row({available_now: false})).active, false);       // outside availability dates
  assert.equal(settingsFromRow('university-iq-preparation', row({section_counts: {numerical: 80}})), null);     // broken distribution refused
  const even = sectionQuotas(s.domains, 80, s.domains, null);
  assert.equal(Object.values(even).every((n) => n === 10), true);
});
