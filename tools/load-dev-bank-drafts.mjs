import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { generateDraft, normalizeDraftText } from './generate-dev-bank-drafts.mjs';

const [mode, inventoryPath, envPath, psqlPath, logPath] = process.argv.slice(2);
if (!['--check', '--trial', '--local-trial', '--apply'].includes(mode) || !inventoryPath ||
    (mode !== '--check' && (!envPath || !psqlPath || !logPath))) {
  throw Error('Supply --check INVENTORY or --trial/--local-trial/--apply INVENTORY ENV PSQL LOG');
}
const batchSize = 500;
const project = 'rluubfkzsjglbjalogar';
const provenance = 'dev-50-papers-261229';
const rows = readFileSync(inventoryPath, 'utf8').trim().split(/\r?\n/).slice(1).map(line => {
  const [exam, domain, , , , , gap] = line.split(',');
  if (!/^[a-z-]+$/.test(exam) || !/^[a-z-]+$/.test(domain) || !/^\d+$/.test(gap)) throw Error('Invalid DEV inventory row');
  return { exam, domain, target: Number(gap), inserted: 0 };
});
if (new Set(rows.map(row => row.exam)).size !== 10 || new Set(rows.map(row => row.exam + '/' + row.domain)).size !== 71) {
  throw Error('Expected an inventory covering ten exams and 71 exam-domain pairs');
}

function connection() {
  const setting = readFileSync(envPath, 'utf8').split(/\r?\n/).find(line => /^DATABASE_URL=/.test(line));
  if (!setting) throw Error('Missing DATABASE_URL');
  const url = new URL(setting.slice('DATABASE_URL='.length).trim().replace(/^(['"])(.*)\1$/, '$2'));
  if (mode === '--local-trial') {
    if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || !url.port ||
        !/^\/mindproof_bank_trial(?:_\d+)?$/.test(url.pathname) || url.username !== 'postgres') {
      throw Error('Expected the disposable loopback bank fixture');
    }
    return { PGHOST: url.hostname, PGUSER: url.username, PGPORT: url.port,
      PGDATABASE: url.pathname.slice(1), PGSSLMODE: 'disable', PGCLIENTENCODING: 'UTF8' };
  }
  const direct = url.hostname === 'db.' + project + '.supabase.co' && url.username === 'postgres';
  const pooler = url.hostname === 'aws-0-eu-central-1.pooler.supabase.com' && url.username === 'postgres.' + project;
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !(direct || pooler) ||
      url.port !== '5432' || url.pathname !== '/postgres' || url.searchParams.get('sslmode') !== 'require' || !url.password) {
    throw Error('Expected isolated DEV PostgreSQL connection with required TLS');
  }
  return { PGHOST: url.hostname, PGUSER: url.username, PGPORT: '5432', PGDATABASE: 'postgres',
    PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: 'require', PGCLIENTENCODING: 'UTF8' };
}

const pg = mode === '--check' ? null : connection();
function execute(sql) {
  const result = spawnSync(psqlPath, ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate'], {
    env: { ...process.env, ...pg, PGOPTIONS: '-c statement_timeout=120000 -c lock_timeout=10000' },
    input: sql,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    const code = result.stderr?.match(/ERROR:\s+([0-9A-Z]{5})/)?.[1];
    throw Error('DEV batch transaction failed' + (code ? ' with SQLSTATE ' + code : ''));
  }
  return JSON.parse(result.stdout.trim());
}

function existingDrafts() {
  if (!pg) return [];
  return execute(`
    begin read only;
    select coalesce(json_agg(counts), '[]') from (
      select exam_tags[1] exam, domain, status, count(*)::int total,
             max((item_meta->>'batch')::int) last_batch
      from public.question_bank where provenance = '${provenance}'
      group by exam_tags[1], domain, status
    ) counts;
    rollback;`);
}

const existing = existingDrafts();
let batch = 1 + Math.max(0, ...existing.map(row => row.last_batch));
for (const prior of existing) {
  const row = rows.find(item => item.exam === prior.exam && item.domain === prior.domain);
  if (!row || prior.status !== 'draft' || prior.total > row.target) throw Error('Existing drafts do not match this expansion plan');
  row.inserted = prior.total;
}

function payload(row, candidate) {
  const id = randomUUID();
  return {
    id, exam: row.exam, domain: row.domain, ...candidate,
    fingerprint: createHash('sha256').update(normalizeDraftText(candidate.promptEn)).digest('hex'),
  };
}

function writeBatch(candidates) {
  if (mode === '--check') return candidates.map(row => row.id);
  const encoded = Buffer.from(JSON.stringify(candidates)).toString('base64');
  return execute(`
    begin;
    lock table public.question_bank in share row exclusive mode;
    create temporary table batch_writes (id uuid, status text not null check (status = 'draft')) on commit drop;
    with proposed as materialized (
      select value item, public.admin_bank_stem(value->>'promptEn') en, public.admin_bank_stem(value->>'promptAr') ar
      from jsonb_array_elements(convert_from(decode('${encoded}', 'base64'), 'UTF8')::jsonb)
    ), ranked as (
      select item, en, ar,
        row_number() over (partition by en order by item->>'id') en_rank,
        row_number() over (partition by ar order by item->>'id') ar_rank
      from proposed
    ), eligible as (
      select ranked.item from ranked where en_rank = 1 and ar_rank = 1
        and not exists (select 1 from public.question_bank where public.admin_bank_stem(prompt_en) = ranked.en)
        and not exists (select 1 from public.question_bank where public.admin_bank_stem(prompt_ar) = ranked.ar)
        and not exists (select 1 from public.question_bank where idea_fingerprint = ranked.item->>'fingerprint')
    ), inserted as (
      insert into public.question_bank (
        id, legacy_id, exam_tags, domain, pattern, difficulty, status, provenance,
        prompt_en, prompt_ar, options_en, options_ar, correct_index, idea_fingerprint,
        english_only, item_meta, level
      )
      select (item->>'id')::uuid, 'mp50-' || (item->>'id'), array[item->>'exam'],
             item->>'domain', item->>'structure', 'unrated', 'draft', '${provenance}',
             item->>'promptEn', item->>'promptAr', item->'optionsEn', item->'optionsAr',
             (item->>'correctIndex')::int, item->>'fingerprint', false,
             jsonb_build_object('structure_id', item->>'structure', 'batch', ${batch}),
             (select level from public.admin_bank_exams where exam = item->>'exam')
      from eligible
      returning id, status
    )
    insert into batch_writes select id, status from inserted;
    select coalesce(json_agg(id), '[]') from batch_writes;
    ${mode === '--apply' ? 'commit' : 'rollback'};`);
}

const seenEn = new Set();
const seenAr = new Set();
const targets = rows.reduce((total, row) => total + row.target, 0);
let rejects = {};
function reject(reason) {
  rejects[reason] = (rejects[reason] ?? 0) + 1;
}

while (rows.some(row => row.inserted < row.target)) {
  const candidates = [];
  for (const row of rows) {
    let remaining = row.target - row.inserted;
    let attempts = 0;
    while (remaining > 0 && candidates.length < batchSize) {
      if (++attempts > batchSize * 25) throw Error(`Could not fill ${row.exam}/${row.domain}: ${JSON.stringify(rejects)}`);
      const item = generateDraft(row.domain);
      if (item.rejected) {
        reject(item.rejected);
        continue;
      }
      const en = normalizeDraftText(item.promptEn);
      const ar = normalizeDraftText(item.promptAr);
      if (seenEn.has(en) || seenAr.has(ar)) {
        reject('duplicate_generated_prompt');
        continue;
      }
      seenEn.add(en);
      seenAr.add(ar);
      candidates.push(payload(row, item));
      remaining--;
    }
    if (candidates.length === batchSize) break;
  }
  const inserted = new Set(writeBatch(candidates));
  const structures = new Set();
  for (const candidate of candidates) {
    if (!inserted.has(candidate.id)) {
      reject('duplicate_existing_item');
      continue;
    }
    structures.add(candidate.structure);
    rows.find(row => row.exam === candidate.exam && row.domain === candidate.domain).inserted++;
  }
  const totals = Object.groupBy(rows, row => row.exam);
  const record = {
    mode, batch, inserted: mode === '--apply' ? inserted.size : 0, valid: inserted.size,
    rejected: rejects, structures: [...structures].sort(), targets,
    runningTotals: Object.fromEntries(Object.entries(totals).map(([exam, domains]) =>
      [exam, { total: domains.reduce((sum, row) => sum + row.inserted, 0),
        domains: Object.fromEntries(domains.map(row => [row.domain, row.inserted])) }])),
  };
  const line = JSON.stringify(record);
  if (logPath) appendFileSync(logPath, line + '\n');
  console.log(line);
  if (mode === '--trial' || mode === '--local-trial') break;
  if (inserted.size === 0) throw Error('Batch contained only existing items. Inspect overlap before continuing.');
  batch++;
  rejects = {};
}
if (mode === '--apply') {
  const verified = existingDrafts();
  if (verified.some(row => row.status !== 'draft') || verified.reduce((sum, row) => sum + row.total, 0) !== targets) {
    throw Error('Committed draft counts do not match the expansion plan');
  }
}
