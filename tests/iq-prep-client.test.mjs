import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../iq-prep-client.js',import.meta.url),'utf8');
function context(){const elements={};return vm.createContext({window:{OMSAZE_ADVANCED70_CONFIG:{enabled:false}},document:{getElementById:id=>elements[id]??={innerHTML:'',onclick:null,addEventListener(){}}},sessionStorage:{getItem(){return null},removeItem(){},setItem(){}},clearInterval(){},setInterval(){},console});}
// 80 questions, 8 domains (incl. 'critical'), 10 each — the active exam_settings
// shape for university-iq-preparation as of 2026-12-13 (version 2).
const DOMAIN_LIST=['numerical','analytical','visual','spatial','logical','linguistic','creative','critical'];
const valid=()=>({examTag:'university-iq-preparation',policy:{id:'university-iq-preparation-v2',questionCount:80,durationSeconds:4200},questions:DOMAIN_LIST.flatMap(domain=>Array.from({length:10},(_,i)=>({itemCode:domain+'-'+i,prompt:'A revised test question.',difficulty:i<6?4:5,domain,options:['a','b','c','d']}))),answers:Array(80).fill(null),expiresAt:'2026-12-13T12:00:00Z',serverNow:'2026-12-13T10:15:00Z'});

test('accepts the current 80-question/8-domain iq-prep session (incl. critical domain)',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();
 assert.doesNotThrow(()=>vm.runInContext('validateSession(sample)',c));
});

test('rejects a session for the wrong exam tag (never routes to another exam silently)',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();c.sample.examTag='university-cognitive-skills';
 assert.throws(()=>vm.runInContext('validateSession(sample)',c),/not the University IQ Preparation exam/);
});

test('rejects a question/answer-array length mismatched with the declared policy count',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();c.sample.questions.length=70;
 assert.throws(()=>vm.runInContext('validateSession(sample)',c),/not the University IQ Preparation exam/);
});

test('rejects an unknown domain and a lopsided domain split beyond the +/-1 remainder rule',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();c.sample.questions[0].domain='unknown_domain';
 assert.throws(()=>vm.runInContext('validateSession(sample)',c),/not the University IQ Preparation exam/);
 const c2=context();vm.runInContext(source,c2);c2.sample=valid();
 // Move 3 'critical' questions onto 'numerical': numerical=13, critical=7 — outside base(10)/base+1(11).
 c2.sample.questions.filter(q=>q.domain==='critical').slice(0,3).forEach(q=>q.domain='numerical');
 assert.throws(()=>vm.runInContext('validateSession(sample)',c2),/not the University IQ Preparation exam/);
});

test('allows the server\'s own +1 remainder split (e.g. 81 questions over 8 domains)',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();
 c.sample.policy.questionCount=81;
 c.sample.questions.push({itemCode:'numerical-extra',prompt:'Extra remainder question.',difficulty:4,domain:'numerical',options:['a','b','c','d']});
 c.sample.answers.push(null);
 assert.doesNotThrow(()=>vm.runInContext('validateSession(sample)',c));
});

test('deadline is server-authoritative; marking questions cannot extend it',()=>{
 const c=context();vm.runInContext(source,c);c.sample=valid();vm.runInContext('session=sample;offset=0',c);
 const before=vm.runInContext('session.expiresAt',c);vm.runInContext('flags.add(4);flags.delete(4)',c);
 assert.equal(vm.runInContext('session.expiresAt',c),before);
 assert.equal(source.includes('deadline[index]'),false);
});

test('uses its own dedicated endpoint/config and never a hardcoded "70" display for this exam',()=>{
 assert.ok(source.includes("+'/university-challenge'"));
 assert.equal(source.includes("questionCount:70"),false);
 assert.equal(source.includes('/ 70'),false);
 assert.equal(source.includes('index===69'),false);
 assert.ok(source.includes("examTag:'university-iq-preparation'"));
 assert.ok(source.includes("settingsPolicy:true"));
});

test('sessionStorage keys are isolated from the shared university-client.js ("omsaze70-*")',()=>{
 assert.equal(source.includes("'omsaze70-"),false);
 assert.ok(source.includes("'omsazeiqprep-session'"));
});
