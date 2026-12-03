// Run against a disposable PostgreSQL cluster on localhost with the pg client installed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { Client } = require(process.env.OMSAZE_PG_CLIENT || 'pg');

async function connect(database, applicationName) {
  const client = new Client({host:'127.0.0.1', port:Number(process.env.PGPORT || 5432),
    user:process.env.PGUSER || 'postgres', database, application_name:applicationName});
  await client.connect();
  return client;
}

const candidate = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const attempt = (db, who, code) => db.query(
  'insert into public.university_challenge_sessions(candidate_id,item_codes) values ($1,$2)', [who,[code]]);
const demo = (db, who, code) => db.query('insert into public.demo_runs(user_id,item_ids) values ($1,$2)', [who,[code]]);

async function awaitAdvisoryWait(observer, name) {
  for (let step = 0; step < 100; step++) {
    const result = await observer.query(
      "select 1 from pg_stat_activity where application_name=$1 and wait_event_type='Lock' and wait_event='advisory'", [name]);
    if (result.rowCount === 1) return;
    await delay(20);
  }
  throw Error('The simultaneous start did not wait on the candidate lock');
}

(async () => {
  const name = `omsaze_concurrent_${randomBytes(6).toString('hex')}`;
  const admin = await connect('postgres', `${name}_admin`);
  const sessions = [];
  let created = false;
  try {
    await admin.query(`create database ${name} template template0 encoding 'UTF8'`);
    created = true;
    const observer = await connect(name, `${name}_observer`);
    sessions.push(observer);
    await observer.query(`
      do $$ begin
        if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
        if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
        if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
      end $$;
      create table public.university_challenge_sessions (candidate_id uuid, item_codes text[]);
      create table public.demo_runs (user_id uuid, item_ids text[]);
      create table public.question_bank (legacy_id text primary key, idea_fingerprint text);
      grant select, insert on public.university_challenge_sessions, public.demo_runs to service_role;
      grant select on public.question_bank to service_role;
      insert into public.question_bank values ('Q1','F1'),('Q2','F1'),('Q3','F3'),('Q4',null);
    `);
    await observer.query(fs.readFileSync('supabase/migrations/20261203155001_atomic_assessment_question_history.sql','utf8'));
    const first = await connect(name, `${name}_first`);
    sessions.push(first);
    const second = await connect(name, `${name}_second`);
    sessions.push(second);
    await first.query('set role service_role');
    await second.query('set role service_role');

    await first.query('begin');
    await attempt(first, candidate(1), 'Q1');
    const repeatCode = attempt(second, candidate(1), 'Q1').then(() => null, error => error);
    await awaitAdvisoryWait(observer, `${name}_second`);
    await attempt(observer, candidate(2), 'Q1');
    await first.query('commit');
    assert.match((await repeatCode)?.message ?? '', /^assessment_question_already_issued$/);
    console.log('PASS simultaneous attempts reject a repeated code without blocking another candidate');

    await first.query('begin');
    await demo(first, candidate(3), 'Q2');
    const repeatIdea = attempt(second, candidate(3), 'Q1').then(() => null, error => error);
    await awaitAdvisoryWait(observer, `${name}_second`);
    await first.query('commit');
    assert.equal((await repeatIdea)?.code, '23514');
    await assert.rejects(demo(second, candidate(1), 'Q2'), {code:'23514'});
    console.log('PASS a committed demo blocks a concurrent exam with the same idea and vice versa');

    await first.query('begin');
    await attempt(first, candidate(4), 'Q4');
    const retry = demo(second, candidate(4), 'Q4');
    await awaitAdvisoryWait(observer, `${name}_second`);
    await first.query('rollback');
    await retry;
    await attempt(first, candidate(4), 'Q3');
    console.log('PASS a rolled-back attempt does not consume its questions; a fresh question remains eligible');

    await observer.query(fs.readFileSync('CMC/rollback/20261203155001_atomic_assessment_question_history_rollback.sql','utf8'));
    await observer.query('select count(*) from public.university_challenge_sessions');
    assert.equal((await observer.query("select to_regprocedure('public.check_assessment_question_history()') as guard")).rows[0].guard, null);
    console.log('PASS rollback removes the guard while retaining existing exam and demo rows');
  } finally {
    await Promise.allSettled(sessions.map(client => client.end()));
    if (created) await admin.query(`drop database ${name}`);
    await admin.end();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
