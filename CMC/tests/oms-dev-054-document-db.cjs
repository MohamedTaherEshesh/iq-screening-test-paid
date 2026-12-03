const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { Client } = require('pg');

const client = new Client({ host: '127.0.0.1', port: 56347, database: 'postgres', user: 'postgres' });
const original = 'supabase/migrations/202611260004_certificate_verification.sql';
const proposal = 'CMC/proposals/20261203155219_separate_document_verification.sql';
const activation = 'CMC/proposals/20261203155223_activate_report_identifiers.sql';
const certs = { legacy: 'MP-ABCD-EFGH-JKLM', warmup: 'MP-ABCD-EFGH-JKLN', next: 'MP-ABCD-EFGH-JKLP' };
const sqlFile = (path) => client.query(readFileSync(path, 'utf8'));

async function status(role, kind, code, expected) {
  await client.query('set role ' + role);
  try {
    const { rows } = await client.query('select public.verify_' + kind + '($1) as result', [code]);
    assert.deepEqual(rows[0].result, { status: expected });
  } finally {
    await client.query('reset role');
  }
}

async function main() {
  await client.connect();
  try {
    await client.query(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin;
      create role other_role nologin;
      create schema extensions;
      create extension pgcrypto with schema extensions;
      create table public.exam_results (
        session_id text primary key, candidate_name text, exam_tag text,
        correct integer, total_items integer, percent_correct numeric, submitted_at timestamptz
      );
      alter table public.exam_results enable row level security;
      create table public.exam_payments (test_id text primary key, state text, updated_at timestamptz default now());
    `);
    await sqlFile(original);
    await client.query(`insert into public.exam_results (session_id, candidate_name, verification_code) values ('legacy','Synthetic candidate',$1)`, [certs.legacy]);
    await client.query(`insert into public.exam_payments (test_id, state) values ('legacy','paid')`);
    await sqlFile(proposal);
    await client.query(`insert into public.exam_results (session_id, verification_code) values ('warmup',$1)`, [certs.warmup]);
    assert.deepEqual((await client.query('select report_verification_code from public.exam_results order by session_id')).rows, [{report_verification_code:null}, {report_verification_code:null}]);
    await sqlFile(activation);
    const { rows } = await client.query(`insert into public.exam_results (session_id, verification_code) values ('next',$1) returning report_verification_code`, [certs.next]);
    const report = rows[0].report_verification_code;
    assert.match(report, /^RP(-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}){4}$/);
    assert.notEqual(report, certs.next);
    await status('anon','certificate',certs.legacy.toLowerCase(),'valid');
    await status('anon','report',certs.legacy,'not_found');
    await status('anon','certificate',report,'not_found');
    await status('anon','report',report,'not_found');
    await status('anon','report','RP-AAAA-AAAA-AAAA-AAAA','not_found');
    await status('anon','report',null,'not_found');
    await client.query(`insert into public.exam_payments (test_id, state) values ('next','paid')`);
    await status('anon','report',report.toLowerCase(),'valid');
    await status('authenticated','certificate',certs.next,'valid');
    await status('authenticated','report',report,'valid');
    await client.query(`update public.exam_results set certificate_valid_until = now()-interval '1 day' where session_id='next'`);
    await status('anon','report',report,'expired');
    await status('anon','certificate',certs.next,'expired');
    await client.query(`update public.exam_payments set state='refunded' where test_id='next'`);
    await status('anon','report',report,'revoked');
    await status('anon','certificate',certs.next,'revoked');
    await assert.rejects(client.query(`insert into public.exam_results (session_id, report_verification_code) values ('dup',$1)`, [report]), {code:'23505'});
    const permissions = await client.query(`select
      has_table_privilege('anon','public.exam_results','select') as read_rows,
      has_function_privilege('anon','public.new_report_verification_code()','execute') as generate,
      has_function_privilege('other_role','public.verify_report(text)','execute') as verify`);
    assert.deepEqual(permissions.rows[0], {read_rows:false, generate:false, verify:false});
    await client.query('alter table public.exam_results alter column report_verification_code drop default');
    assert.equal((await client.query(`insert into public.exam_results (session_id) values ('paused') returning report_verification_code`)).rows[0].report_verification_code, null);
    assert.equal((await client.query(`select report_verification_code from public.exam_results where session_id='next'`)).rows[0].report_verification_code, report);
    await status('anon','report',report,'revoked');
    console.log('PASS migration, pre-activation, legacy ID, RP generation/uniqueness, 14 status-only lookups, role checks and rollback');
  } finally {
    await client.end();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
