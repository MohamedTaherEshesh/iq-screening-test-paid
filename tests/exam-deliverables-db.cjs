const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require(process.env.OMS_PGLITE_MODULE || '@electric-sql/pglite');
const setup = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema storage; create schema vault; create schema cron; create schema net;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (bucket_id text);
  create table vault.decrypted_secrets (name text, decrypted_secret text);
  create table cron.jobs (name text, schedule text, command text);
  create function cron.schedule(text, text, text) returns bigint language sql as
    'insert into cron.jobs values ($1, $2, $3) returning 1';
  create table net.requests (url text, headers jsonb, body jsonb, timeout_ms integer);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
    returns bigint language sql as 'insert into net.requests values ($1,$2,$3,$4) returning 1';
  create table public.university_challenge_sessions (id uuid primary key);
  create table public.exam_payments (id uuid primary key, test_id uuid, paymob_order_id bigint, state text, report_emailed_at timestamptz);
  create function public.record_exam_payment_event(bigint,bigint,bigint,integer,text,text)
    returns text language sql as 'update public.exam_payments set state=$6 where paymob_order_id=$2 returning state';
  grant all on public.exam_payments to service_role;
`;
const sitting = '00000000-0000-4000-8000-000000000003';
const payment = '00000000-0000-4000-8000-000000000002';
const nextSitting = '00000000-0000-4000-8000-000000000005';
const nextPayment = '00000000-0000-4000-8000-000000000006';

(async () => {
  const db = new PGlite();
  try {
    await db.exec(setup);
    await db.exec(fs.readFileSync('supabase/migrations/20261217190000_exam_deliverables.sql', 'utf8'));
    await db.query('insert into university_challenge_sessions values ($1), ($2)', [sitting, nextSitting]);
    await db.query("insert into exam_payments values ($1,$2,654,'ready',null), ($3,$4,655,'ready',null)", [payment,sitting,nextPayment,nextSitting]);
    const permissions = await db.query(`select
      has_table_privilege('anon', 'public.exam_deliverables','SELECT') anon_table,
      has_function_privilege('authenticated', 'public.claim_exam_deliverable(uuid,text)','EXECUTE') client_claim,
      has_function_privilege('service_role', 'public.claim_exam_deliverable(uuid,text)','EXECUTE') worker_claim,
      (select not public from storage.buckets where id='exam-deliverables') private_bucket,
      (select schedule from cron.jobs where name='retry-exam-deliverables') schedule`);
    assert.deepEqual(permissions.rows[0], {anon_table:false, client_claim:false, worker_claim:true, private_bucket:true, schedule:'*/5 * * * *'});
    const call = (client, order) => client.query("select record_exam_payment_and_enqueue(321,$1,123,54258,'EGP','paid') event", [order]);
    await db.query('set role service_role');
    const events = [await call(db,654), await call(db,654)];
    assert.equal(events.filter(({rows}) => rows[0].event.sitting_id === sitting).length, 1);
    assert.equal(events.filter(({rows}) => rows[0].event.sitting_id === null).length, 1);
    const claim = (client,id,stage) => client.query('select * from claim_exam_deliverable($1,$2)', [id,stage]);
    const renders = [await claim(db,sitting,'render'), await claim(db,sitting,'render')];
    const job = renders.flatMap((r) => r.rows)[0];
    assert.equal(renders.flatMap((r) => r.rows).length, 1);
    assert.equal(job.attempts, 1);
    await db.query("update exam_deliverables set status='rendered', rendered_at=now(), report_path=$2, certificate_path=$3, lease=null, lease_until=null where id=$1",
      [job.id, sitting + '/report.pdf', sitting + '/certificate.pdf']);
    const sends = [await claim(db,sitting,'send'), await claim(db,sitting,'send')];
    assert.equal(sends.flatMap((r) => r.rows).length, 1);
    const send = sends.flatMap((r) => r.rows)[0];
    const receipt = await db.query('select finish_exam_deliverable($1,$2,$3) completed', [sitting,send.lease,'fixture-provider']);
    assert.equal(receipt.rows[0].completed, true);
    assert.equal((await claim(db,sitting,'send')).rows.length, 0);
    assert.equal((await call(db,654)).rows[0].event.sitting_id, null);
    const saved = await db.query('select status, rendered_at, sent_at, report_emailed_at, provider_message_id from exam_deliverables join exam_payments on payment_id=exam_payments.id where sitting_id=$1', [sitting]);
    assert.equal(saved.rows[0].status, 'sent');
    assert.equal(saved.rows[0].provider_message_id, 'fixture-provider');
    assert.deepEqual(saved.rows[0].sent_at, saved.rows[0].report_emailed_at);
    assert(saved.rows[0].rendered_at <= saved.rows[0].sent_at);
    await call(db,655);
    for (let attempt=1; attempt<=3; attempt++) {
      const result = await claim(db,nextSitting,'render');
      assert.equal(result.rows[0].attempts, attempt);
      await db.query("update exam_deliverables set status='failed', last_error='fixture_failure', lease=null, lease_until=null where sitting_id=$1", [nextSitting]);
    }
    assert.equal((await claim(db,nextSitting,'render')).rows.length, 0);
    await db.query('reset role');
    await db.query("insert into vault.decrypted_secrets values ('exam_delivery_staging_url','https://cbklbucvidcutshhmwjy.supabase.co'), ('exam_delivery_worker_secret','fixture-secret-over-thirty-two-characters')");
    await db.query("update exam_deliverables set attempts=2, created_at=now()-interval '3 minutes' where sitting_id=$1", [nextSitting]);
    await db.query('select retry_exam_deliverables()');
    const queued = await db.query('select url, body from net.requests');
    assert.deepEqual(queued.rows, [{url:'https://cbklbucvidcutshhmwjy.supabase.co/functions/v1/exam-render',body:{sitting_id:nextSitting}}]);
    console.log('Disposable PostgreSQL passed permissions, callback replay, claim exclusion, atomic receipt, retry cap and schedule dispatch.');
  } finally {
    await db.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
