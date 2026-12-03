import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../university-client.js', import.meta.url), 'utf8');
const script = source.replace(/^import .*$/m, 'class EmailVerificationClient { constructor() { this.verified = false; this.state = {session:{access_token:"native-session"}}; } }')
  .replace('boot();loadSettings();', '');

function context() {
  const storage = new Map();
  const elements = new Map();
  const c = vm.createContext({
    window: {OMSAZE_ADVANCED70_CONFIG:{enabled:true, examTag:'university-iq-preparation'}},
    location: {search:''},
    URLSearchParams,
    document: {
      documentElement: {},
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {innerHTML:'', onclick:null, addEventListener(){}});
        return elements.get(id);
      },
      querySelectorAll() { return []; },
      addEventListener() {},
    },
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      removeItem: key => storage.delete(key),
      setItem: (key, value) => storage.set(key, value),
    },
    clearInterval(){},
    setInterval(){},
    console,
  });
  vm.runInContext(script, c);
  return c;
}

function session(count = 80) {
  return {
    testId: 'candidate-session',
    language: 'en',
    policy: {id:'university-iq-preparation-default', questionCount:count, durationSeconds:2400},
    questions: Array.from({length:count}, (_, i) => ({
      itemCode: 'candidate-' + i, prompt:'A sample question', difficulty:4, domain:'numerical', options:['a','b','c','d'],
    })),
    answers: Array(count).fill(null),
    expiresAt: '2026-12-02T11:00:00Z',
    serverNow: '2026-12-02T10:20:00Z',
  };
}

test('UI rejects a truncated session and never routes to the legacy assessment API', () => {
  const c = context();
  c.sample = session();
  assert.doesNotThrow(() => vm.runInContext('validateSession(sample)', c));
  c.sample.questions.length = 70;
  assert.throws(() => vm.runInContext('validateSession(sample)', c), /session could not be checked/);
  assert.equal(source.includes("+'/start-test'"), false);
  assert.ok(source.includes("+'/university-challenge'"));
});

test('marking questions cannot extend the server deadline', () => {
  const c = context();
  c.sample = session();
  vm.runInContext('session=sample;offset=0', c);
  const before = vm.runInContext('session.expiresAt', c);
  vm.runInContext('flags.add(4);flags.delete(4)', c);
  assert.equal(vm.runInContext('session.expiresAt', c), before);
});

test('reload uses the native session after the start proof expires and does not submit the exam', async () => {
  const c = context();
  c.sample = session();
  const actions = [];
  c.capture = request => { actions.push({...request}); return c.sample; };
  await vm.runInContext(`
    sessionStorage.setItem('omsaze70-session','candidate-session');
    api=async request=>capture(request);
    renderQuestion=()=>{};
    boot();
  `, c);
  assert.deepEqual(actions, [{action:'resume',testId:'candidate-session',examTag:'university-iq-preparation'}]);
  assert.equal(vm.runInContext('QN()', c), 80);
});

test('a paid legacy attempt stays at 70 questions on the MRS page', async () => {
  const c = context();
  c.result = {
    testId:'prior-session', language:'en', policy:{questionCount:70}, domains:Array(70).fill('numerical'),
    result:{locked:false,questionCount:70},
  };
  const calls = [];
  c.capture = (testId, count) => calls.push([testId, count]);
  await vm.runInContext(`
    SETTINGS={questionCount:80};
    checkPaymentAndShow=(r,testId)=>capture(testId,resultCount(r));
    showSession(result);
  `, c);
  assert.deepEqual(calls, [['prior-session',70]]);
});

test('a legacy backend payment return only reads the already submitted result', async () => {
  const c = context();
  const actions = [];
  c.capture = request => {
    actions.push(request.action);
    if (request.action === 'resume') throw Error('Unknown action');
    return {result:{locked:false,questionCount:70}};
  };
  c.show = (result, testId) => {
    assert.equal(testId, 'pending-session');
    assert.equal(result.questionCount, 70);
  };
  await vm.runInContext(`
    sessionStorage.setItem('omsaze70-session','pending-session');
    sessionStorage.setItem('omsaze70-pending-test','pending-session');
    sessionStorage.setItem('omsaze70-pending-exam','university-iq-preparation');
    api=async request=>capture(request);
    checkPaymentAndShow=(result,testId)=>show(result,testId);
    boot();
  `, c);
  assert.deepEqual(actions, ['resume','result']);
});

test('checkout retries with the refreshed engine quote and preserves the MRS return route', async () => {
  const c = context();
  c.window.location = {};
  const prices = [{quote:{scope:'omsaze-commerce-quote-v1',quoteId:'before'}},{quote:{scope:'omsaze-commerce-quote-v1',quoteId:'after'}}];
  const used = [];
  c.checkout = request => {
    if (request.action === 'quote') return {price:prices[used.length]};
    used.push(request.price);
    if (used.length === 1) throw Error('Price was updated');
    return {checkoutUrl:'https://example.invalid/sandbox/checkout'};
  };
  await vm.runInContext(`payApi=async request=>checkout(request);payNow('paid-session',null);`, c);
  assert.deepEqual(used, prices);
  assert.equal(vm.runInContext("sessionStorage.getItem('omsaze70-pending-exam')", c), 'university-iq-preparation');
  assert.equal(c.window.location.href, 'https://example.invalid/sandbox/checkout');
});
