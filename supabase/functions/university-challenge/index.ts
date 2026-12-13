import {requireVerifiedEmailStart, requireVerifiedSession, EmailVerificationRequired} from './_shared/verified-email-gate.ts';
import {requireStaging, stagingDb} from './_shared/staging-db.ts';
import {isKnownStagingOrigin} from './_shared/staging-origins.ts';
import {verifyChallengeTestToken} from './_shared/university-challenge-test-access.ts';
import {deliverStartLinks, hashResumeToken, makeResumeToken, matchingToken} from './_shared/resume-link.ts';
import {queueSittingDelivery} from './_shared/sitting-notice.ts';
import {optionOrder, shuffledOptions, shownCorrectIndex} from './_shared/option-order.ts';

const KNOWN_EXAM_TAGS = ['university-cognitive-skills', 'university-iq-preparation',
  'junior-reasoning-score', 'junior-cognitive-assessment',
  'manager-reasoning-score', 'manager-cognitive-assessment',
  'senior-manager-reasoning-score', 'senior-manager-cognitive-assessment',
  'c-level-reasoning-score', 'c-level-cognitive-assessment'] as const;
type ExamTag = typeof KNOWN_EXAM_TAGS[number];
function resolveExamTag(raw: unknown): ExamTag {
  return (KNOWN_EXAM_TAGS as readonly string[]).includes(raw as string) ? (raw as ExamTag) : 'university-cognitive-skills';
}
const POLICY = {id:'university-advanced-70-v1', questionCount:70, durationSeconds:6300} as const;
const DOMAINS = ['numerical','analytical','visual','spatial','logical','linguistic','creative'] as const;
const PER_DOMAIN = 10;

function sessionPolicy(row: Record<string, any>) {
  const durationSeconds = Math.round((Date.parse(row.expires_at) - Date.parse(row.started_at)) / 1000);
  return {
    id: row.settings_version ? row.exam_tag + '-v' + row.settings_version : POLICY.id,
    questionCount: Array.isArray(row.item_codes) ? row.item_codes.length : POLICY.questionCount,
    durationSeconds: durationSeconds > 0 ? durationSeconds : POLICY.durationSeconds,
    settingsVersion: row.settings_version ?? null,
  };
}

function json(body: unknown, status: number, cors: Record<string,string>) {
  return new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json','cache-control':'no-store','vary':'origin',...cors}});
}

function shuffle<T>(arr: T[]): T[] {
  const a=[...arr];
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}

function ageYearsOf(isoDate: string, nowMs: number): number {
  const birthMs = Date.parse(isoDate + 'T00:00:00Z');
  return (nowMs - birthMs) / (365.25 * 24 * 3600 * 1000);
}

function cleanOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed.length ? trimmed : null;
}

// Pay-to-reveal (owner decision 2026-11-25): the score is never sent to the browser until the
// exam's payment is confirmed as paid. Before that, only completion facts are returned.
async function isPaid(sb: ReturnType<typeof stagingDb>, testId: string, candidateId: string): Promise<boolean> {
  const { data, error } = await sb.from('exam_payments').select('state')
    .eq('test_id', testId).eq('candidate_id', candidateId).maybeSingle();
  return !error && data?.state === 'paid';
}
function lockedResult(result: Record<string, any>, total: number) {
  const unanswered = Number(result?.unanswered ?? 0);
  return {locked: true, answered: total - unanswered, total, unanswered, timedOut: !!result?.timedOut};
}
async function visibleResult(sb: ReturnType<typeof stagingDb>, testId: string, candidateId: string, result: Record<string, any> | null, total: number, withhold = false) {
  if (!result) return null;
  if (withhold && !await isPaid(sb,testId,candidateId)) return lockedResult(result,total);
  // Owner decision 2026-12-09: the score, accuracy and domain profile are shown the moment the
  // sitting ends. The 10 USD sandbox payment still gates the certificate and the full report.
  return {...result, total, locked: false};
}

class ArabicSittingNeedsRestart extends Error {}

async function buildQuestionsFor(sb: ReturnType<typeof stagingDb>, existing: Record<string, any>, language: string) {
  let lookup = sb.from('question_bank')
    .select('legacy_id, domain, correct_index, options_en, options_ar, prompt_en, prompt_ar, visual_grid')
    .in('legacy_id', existing.item_codes);
  if (language === 'ar') lookup = lookup.eq('english_only', false);
  const { data: items, error: itemsErr } = await lookup;
  if (itemsErr || !items) return null;
  if (items.length !== existing.item_codes.length) {
    if (language === 'ar' && !existing.submitted) throw new ArabicSittingNeedsRestart();
    return null;
  }
  const byCode = new Map(items.map((it: any) => [it.legacy_id, it]));
  // OMS-MND-261126-03: sessions created before option shuffling stored the bank's answer positions.
  // If every stored key equals the bank key, the session is unshuffled and keeps the bank order on resume.
  const codes = existing.item_codes as string[];
  const key = (existing.answer_key ?? []) as number[];
  const shuffled = codes.some((c, i) => key[i] !== (byCode.get(c) as any)?.correct_index);
  return (existing.item_codes as string[]).map((code: string) => {
    const it: any = byCode.get(code);
    const prompt = language === 'ar' ? it?.prompt_ar : it?.prompt_en;
    const bankOptions = language === 'ar' ? it?.options_ar : it?.options_en;
    const options = shuffled ? shuffledOptions(bankOptions, optionOrder(existing.id, code, bankOptions?.length ?? 4)) : bankOptions;
    return {itemCode: code, domain: it?.domain, difficulty: 4, prompt, options, grid: it?.visual_grid ?? undefined};
  });
}

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

function keepRunning(task: Promise<void> | undefined) {
  const runtime = (globalThis as typeof globalThis & {EdgeRuntime?: {waitUntil(p:Promise<void>):void}}).EdgeRuntime;
  if (task) runtime?.waitUntil(task);
}
function notice(db: ReturnType<typeof stagingDb>, sitting: {id:string; exam_tag:string; language:string}, email: string|null, kind: 'recovery'|'payment') {
  keepRunning(queueSittingDelivery(db, sitting, email, kind));
}

async function sittingView(db: ReturnType<typeof stagingDb>, row: Record<string, any>, candidateId: string, recovery = false) {
  const language = row.language === 'ar' ? 'ar' : 'en';
  const questions = row.submitted && recovery ? [] : await buildQuestionsFor(db, row, language);
  if (!questions) return null;
  return {
    testId:row.id, examTag:row.exam_tag, candidate_no:row.candidate_no,
    candidateNameAr:row.candidate_name_ar ?? null, policy:sessionPolicy(row),
    questions, answers:row.answers, language, startedAt:row.started_at, expiresAt:row.expires_at,
    attemptState:'continuing',
    serverNow:new Date().toISOString(), remainingMs:row.remaining_ms, questionIndex:row.question_index,
    submitted:row.submitted === true,
    result:row.submitted ? await visibleResult(db,row.id,candidateId,row.result,row.item_codes.length,!!row.resume_token_hash) : null,
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  // v27 (2026-12-10, owner: fix all instances): the site origins and the project's Vercel previews are
  // allowed alongside dev and the staging hosts, so the browser preflight succeeds on every deployment.
  const SITE_ORIGINS = ['https://omsaze.com','https://www.omsaze.com','https://dev.omsaze.com'];
  const isSiteOrigin = (o: string) => SITE_ORIGINS.includes(o) || (o.startsWith('https://') && o.endsWith('-distressed-units.vercel.app')) ||
    isKnownStagingOrigin(o);
  const originAllowed = isSiteOrigin(origin);
  const settingsOrigin = isSiteOrigin(origin);
  const cors: Record<string,string> = originAllowed ? {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,authorization,apikey,x-omsaze-email-proof,x-omsaze-challenge-test-token',
  } : {};
  const reply = (body: unknown, status: number) => json(body, status, cors);
  if (req.method === 'OPTIONS') return new Response(null, {status: originAllowed?204:403, headers:{'cache-control':'no-store','vary':'origin',...cors}});
  if (req.method !== 'POST') return reply({error:'Method not allowed'}, 405);
  if (!originAllowed) return reply({error:'Staging origin not permitted'}, 403);

  try {
    requireStaging();

    const size = Number(req.headers.get('content-length') ?? 0);
    if (size > 2048) return reply({error:'Request too large'}, 413);
    const raw = await req.text();
    if (raw.length > 2048) return reply({error:'Request too large'}, 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return reply({error:'Invalid JSON'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({error:'Invalid request'}, 400);
    const b = body as Record<string, unknown>;
    const action = b.action;
    const dev = origin === 'https://dev.omsaze.com';
    const linkStart = b.linkVersion === 1 && b.recovery === true && dev;
    if ((b.linkVersion !== undefined || action === 'resume-link' || ['payment-return','candidate-lookup','abandon-sitting'].includes(String(action))) && !dev) {
      return reply({error:'Sitting links are available on Dev.'},403);
    }
    const recoveryOrigin = origin === 'https://staging.omsaze.com' || origin === 'https://dev.omsaze.com' ||
      (origin.startsWith('https://mindproof-staging-') && origin.endsWith('-distressed-units.vercel.app'));
    const recoveryAction = b.recovery === true || b.lease !== undefined ||
      ['open','checkpoint','pause','timeout'].includes(String(action));
    if (recoveryAction && !recoveryOrigin) return reply({error:'Sitting recovery is unavailable on this site.'},403);
    const EXAM_TAG = resolveExamTag(b.examTag);

    let candidateId: string; let emailVerificationId: string | null = null;
    let email: string | null = null;
    const testToken = req.headers.get('x-omsaze-challenge-test-token');
    const configuredTestToken = Deno.env.get('OMSAZE_UNIVERSITY_CHALLENGE_TEST_TOKEN');
    const testOk = !!(testToken && configuredTestToken && verifyChallengeTestToken(testToken, configuredTestToken));
    try {
      if (action === 'start') {
        const verified = await requireVerifiedEmailStart(req);
        email = verified.email; candidateId = verified.candidateId; emailVerificationId = verified.verificationId;
      } else {
        const verified = await requireVerifiedSession(req);
        email = verified.email; candidateId = verified.candidateId;
      }
    } catch (gateErr) {
      if (testOk && !b.recovery && !b.lease && !['resume','resume-link','payment-return','candidate-lookup','abandon-sitting'].includes(String(action))) {
        candidateId = '00000000-0000-4000-8000-000000000001';
      } else if (gateErr instanceof EmailVerificationRequired) {
        return reply({error: gateErr.message}, 403);
      } else {
        throw gateErr;
      }
    }

    const sb = stagingDb();
    const abandonedReply=()=>reply({error:'This attempt was interrupted. Start a new attempt on the website.',code:'SITTING_ABANDONED'},409);
    const activeReply=()=>reply({error:'An attempt is open. Close its page or wait for its connection to time out.',code:'SITTING_ACTIVE'},409);
    async function abandon(row: {id:string;exam_tag:string}, lease:string|null, reason:'page_closed'|'heartbeat_lost'){
      const {data,error}=await sb.rpc('mindproof_abandon_sitting',{p_id:row.id,p_candidate:candidateId,p_exam:row.exam_tag,p_lease:lease,p_reason:reason});
      if(error)throw Error('Unable to record interrupted sitting');
      return data;
    }
    async function interrupted(row: Record<string, any>) {
      if(row.abandoned_at)return abandonedReply();
      const state=await abandon({id:row.id,exam_tag:row.exam_tag},null,'heartbeat_lost');
      if(state==='abandoned')return abandonedReply();
      if(state==='submitted')return reply({error:'This attempt was submitted. Open payment to continue.',code:'SITTING_SUBMITTED'},409);
      return activeReply();
    }

    if(action==='abandon-sitting'){
      if(!isUuid(b.testId)||!isUuid(b.lease)||b.examTag!==EXAM_TAG)return reply({error:'Invalid sitting operation'},400);
      const state=await abandon({id:b.testId,exam_tag:EXAM_TAG},b.lease,'page_closed');
      return reply({state},state==='not_found'?404:200);
    }

    if(action==='candidate-lookup'){
      const number=typeof b.candidateNo==='string'?b.candidateNo.trim().toUpperCase():'';
      if(!/^MP-[0-9]{4}-[0-9]{6}$/.test(number))return reply({error:'Enter a candidate number in MP-YYYY-NNNNNN format.'},400);
      const {data:sittings,error}=await sb.from('university_challenge_sessions')
        .select('id,exam_tag,started_at,submitted').eq('candidate_id',candidateId).eq('candidate_no',number)
        .order('submitted',{ascending:false}).order('started_at',{ascending:false}).order('id',{ascending:false}).limit(21);
      if(error)return reply({error:'Could not look up the candidate number.'},503);
      if(!sittings?.length)return reply({state:'unknown',sittings:[]},200);
      const completed=sittings.filter(row=>row.submitted).slice(0,20);
      if(!completed.length)return reply({state:'no_completed_sitting',sittings:[]},200);
      const {data:payments,error:paymentError}=await sb.from('exam_payments').select('test_id,state,report_emailed_at')
        .eq('candidate_id',candidateId).in('test_id',completed.map(row=>row.id));
      if(paymentError)return reply({error:'Could not check payment status.'},503);
      const bySitting=new Map((payments??[]).map(payment=>[payment.test_id,payment]));
      return reply({state:'found',hasMore:sittings.filter(row=>row.submitted).length>20,sittings:completed.map(row=>{
        const payment=bySitting.get(row.id);
        return {testId:row.id,examTag:row.exam_tag,startedAt:row.started_at,paid:payment?.state==='paid',emailedAt:payment?.report_emailed_at??null};
      })},200);
    }

    const logLink = async (id: string, raw: unknown) => {
      const hash=typeof raw==='string' && /^[0-9a-f]{64}$/.test(raw) ? await hashResumeToken(raw) : null;
      const {data,error}=await sb.rpc('check_mindproof_resume_link',{p_id:id,p_account:candidateId,p_hash:hash});
      if (error) throw Error('Could not validate sitting link');
      return data;
    };
    const rememberLink = async (row: Record<string, any>, sendEmail: boolean) => {
      if (!row.resume_token_hash || row.resume_token_revoked_at || Date.parse(row.resume_token_expires_at)<=Date.now()) return null;
      const sitting={id:row.id,candidate_id:row.candidate_id,candidate_no:row.candidate_no,
        exam_tag:row.exam_tag,language:row.language,resume_token_hash:row.resume_token_hash};
      const token=await matchingToken(sitting);
      if (sendEmail && email && token) {
        keepRunning(deliverStartLinks(sb,sitting,email,token).catch(()=>console.error('Unable to dispatch sitting links')));
      }
      return token;
    };

    if (action === 'candidate') {
      const { data, error } = await sb.from('university_challenge_sessions').select('candidate_no')
        .eq('candidate_id', candidateId).order('started_at', {ascending: false}).limit(1).maybeSingle();
      if (error) return reply({error:'Unable to load candidate number'}, 503);
      return reply({candidate_no: data?.candidate_no ?? null}, 200);
    }

    if (action === 'start') {
      const language = b.language;
      if (language !== 'en' && language !== 'ar') return reply({error:'Invalid language'}, 400);
      const forceNew = b.forceNew === true;
      const requestId = b.recovery === true && isUuid(b.requestId) ? b.requestId : null;
      if (b.recovery === true && !requestId) return reply({error:'Invalid sitting request'}, 400);
      async function requestedSitting() {
        const {data,error} = await sb.from('university_challenge_sessions').select('*')
          .eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).eq('recovery_request_id',requestId).maybeSingle();
        if (error) throw Error('Unable to read sitting request');
        return data;
      }

      let existing: Record<string, any> | null = requestId ? await requestedSitting() : null;
      if (dev && !existing) {
        const {data:latest,error}=await sb.from('university_challenge_sessions').select('*')
          .eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG)
          .order('started_at',{ascending:false}).order('id',{ascending:false}).limit(1).maybeSingle();
        if(error)return reply({error:'Unable to read previous sitting'},503);
        if(latest&&!latest.submitted&&!latest.abandoned_at){
          const state=await abandon(latest,null,'heartbeat_lost');
          if(state==='submitted')return reply({error:'This attempt was submitted. Open payment to continue.',code:'SITTING_SUBMITTED'},409);
          if(state!=='abandoned')return activeReply();
        }else if(latest?.submitted&&!forceNew){
          const snapshot=await sittingView(sb,latest,candidateId,true);
          return snapshot?reply(snapshot,200):reply({error:'Unable to load the exam result'},503);
        }
      }
      if (!dev && !existing && !forceNew) {
        // First: an in-progress, unexpired session for this candidate+exam resumes as before.
        const { data: inProgress } = await sb.from('university_challenge_sessions')
          .select('*')
          .eq('candidate_id', candidateId)
          .eq('exam_tag', EXAM_TAG)
          .eq('submitted', false)
          .or('remaining_ms.gt.0,and(remaining_ms.is.null,expires_at.gt.' + new Date().toISOString() + ')')
          .order('started_at', {ascending:false})
          .limit(1)
          .maybeSingle();

        existing = inProgress;
        // Otherwise: fall back to the candidate's most recently SUBMITTED session for this
        // exam, regardless of expiry, so a closed tab (which drops sessionStorage) still
        // leads back to the result/certificate/payment screen instead of a dead end or an
        // accidental new attempt. A submitted session's timer no longer matters for viewing.
        if (!existing) {
          const { data: completed } = await sb.from('university_challenge_sessions')
            .select('*')
            .eq('candidate_id', candidateId)
            .eq('exam_tag', EXAM_TAG)
            .eq('submitted', true)
            .order('started_at', {ascending:false})
            .limit(1)
            .maybeSingle();
          existing = completed;
        }
      }
      // forceNew===true deliberately skips both lookups above, so a candidate who
      // explicitly asked for a brand-new attempt always gets a freshly generated
      // session instead of being routed back to a prior in-progress or completed one.
      // This never bypasses payment: a new session still has its own report lock.

      if (existing) {
        if(existing.abandoned_at)return abandonedReply();
        if(dev&&!existing.submitted&&existing.clock_lease)return activeReply();
        const snapshot = await sittingView(sb, existing, candidateId, b.recovery === true);
        if (!snapshot) return reply({error:'Unable to resume session'}, 503);
        if (existing.resume_token_hash) {
          if (!linkStart || !requestId || requestId !== existing.recovery_request_id) {
            return reply({error:'Open the secure link sent when this sitting began.'},409);
          }
          return reply({...snapshot,resumeToken:await rememberLink(existing,!existing.submitted)},200);
        }
        if (!existing.submitted) notice(sb, {id:existing.id,exam_tag:EXAM_TAG,language:existing.language},email,'recovery');
        return reply(snapshot, 200);
      }

      const candidateName = typeof b.candidateName === 'string' ? b.candidateName.trim() : '';
      if (candidateName.length < 2 || candidateName.length > 120) return reply({error:'Enter your full name.'}, 400);
      const candidateNameAr = typeof b.candidateNameAr === 'string' ? b.candidateNameAr.trim() : '';
      if (candidateNameAr && (candidateNameAr.length < 2 || candidateNameAr.length > 120 || !/[\u0600-\u06FF]/.test(candidateNameAr))) {
        return reply({error: language === 'ar' ? 'أدخل اسمك بالعربية كما يظهر في هويتك.' : 'Enter the Arabic name as it appears on your ID.'}, 400);
      }
      const candidateBirthdate = typeof b.candidateBirthdate === 'string' ? b.candidateBirthdate : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(candidateBirthdate)) return reply({error:'Enter a valid date of birth.'}, 400);
      const nowMs = Date.now();
      const age = ageYearsOf(candidateBirthdate, nowMs);
      if (!Number.isFinite(age) || age < 5 || age > 100) return reply({error:'Age must be between 5 and 100 years.'}, 400);
      // Optional pilot demographics only - never used for scoring, access control, or question selection.
      const candidateCountry = cleanOptionalText(b.candidateCountry, 64);
      const candidateCity = cleanOptionalText(b.candidateCity, 80);

      // OMS-MND-261126-03: questions this candidate already received in ANY earlier exam (IQ Preparation or
      // Cognitive Skills, finished or not), and questions with the same idea fingerprint,
      // are never issued again.
      const { data: pastSessions } = await sb.from('university_challenge_sessions')
        .select('item_codes').eq('candidate_id', candidateId);
      const seen = new Set<string>((pastSessions ?? []).flatMap((p: any) => Array.isArray(p.item_codes) ? p.item_codes : []));
      const seenIdeas = new Set<string>();
      const seenList = [...seen];
      for (let i = 0; i < seenList.length; i += 300) {
        const { data: fps } = await sb.from('question_bank').select('idea_fingerprint').in('legacy_id', seenList.slice(i, i + 300));
        (fps ?? []).forEach((f: any) => { if (f.idea_fingerprint) seenIdeas.add(f.idea_fingerprint); });
      }
      const wasSeen = (q: any) => seen.has(q.legacy_id) || (!!q.idea_fingerprint && seenIdeas.has(q.idea_fingerprint));
      let policy: { id: string; questionCount: number; durationSeconds: number; settingsVersion?: number } = POLICY;
      let sections: string[] = [...DOMAINS];
      if ((settingsOrigin || (origin === 'https://staging.omsaze.com' && b.recovery === true)) && b.settingsPolicy === true) {
        const settings = await sb.rpc('exam_settings_current', { p_exam_tag: EXAM_TAG });
        const cfg = settings.data;
        if (settings.error || !cfg || cfg.active !== true || !Array.isArray(cfg.domains) ||
            !cfg.domains.length || cfg.domains.length !== new Set(cfg.domains).size ||
            !cfg.domains.every((domain: unknown) => [...DOMAINS, 'critical'].includes(domain as any)) ||
            !Number.isInteger(cfg.version) || !Number.isInteger(cfg.question_count) ||
            cfg.question_count < Math.max(10, cfg.domains.length) || cfg.question_count > 300 ||
            !Number.isInteger(cfg.duration_seconds) || cfg.duration_seconds < 60 || cfg.duration_seconds > 21600) {
          return reply({error:'Exam settings unavailable or inactive.'}, 503);
        }
        policy = { id: EXAM_TAG + '-v' + cfg.version, questionCount: cfg.question_count,
          durationSeconds: cfg.duration_seconds, settingsVersion: cfg.version };
        sections = shuffle(cfg.domains);
      }
      // Owner decision 2026-12-10: the per-section counts are no longer tied to the shuffled section
      // order. Every section takes the base count, and the remainder goes to the sections that hold
      // that many approved items this candidate has not seen, largest capacity first. An 80-question
      // paper therefore never asks a section for 12 when the bank holds 11 there.
      const baseCount = Math.floor(policy.questionCount / sections.length);
      const extraCount = policy.questionCount % sections.length;
      const approvedPool: Record<string, any[]> = {};
      const unseenPool: Record<string, any[]> = {};
      for (const domain of sections) {
        // legacy_id doubles as this session's item code, so rows without one
        // (a data-entry gap in the approved pool) must be excluded here -
        // otherwise two different questions collapse to the same "null" code,
        // corrupting both the 70-unique-item invariant and session resume.
        const { data: pool, error: poolErr } = await sb.rpc('mindproof_question_pool', {
          p_exam_tag: EXAM_TAG, p_domain: domain, p_lang: language,
        }).select('legacy_id, domain, correct_index, options_en, options_ar, prompt_en, prompt_ar, visual_grid, idea_fingerprint');
        if (poolErr || !Array.isArray(pool)) return reply({error:'Question bank unavailable'}, 503);
        approvedPool[domain] = pool;
        unseenPool[domain] = shuffle(approvedPool[domain].filter((q: any) => !wasSeen(q)));
      }
      const byCapacity = [...sections].sort((a, b) =>
        unseenPool[b].length - unseenPool[a].length || String(a).localeCompare(String(b)));
      const bumped = new Set(byCapacity.slice(0, extraCount));
      const selectedByDomain: Record<string, any[]> = {};
      for (const domain of sections) {
        const required = baseCount + (bumped.has(domain) ? 1 : 0);
        if (approvedPool[domain].length < required) {
          return reply({error: `Insufficient approved ${language} content for domain ${domain}: ${approvedPool[domain].length} available, ${required} required`}, 503);
        }
        // Owner rule 2026-11-26: no repeats at all. If a section holds fewer unseen questions than
        // the paper needs, no new exam is issued (the page already says so) instead of repeating.
        const unseen = unseenPool[domain];
        if (unseen.length < required) {
          return reply({error: language === 'ar'
            ? 'لا توجد أسئلة جديدة كافية لك الآن. ستتوفر امتحانات جديدة مع إضافة أسئلة جديدة إلى البنك.'
            : 'There are not enough new questions for you right now. New exams will open as new questions are added.'}, 409);
        }
        selectedByDomain[domain] = unseen.slice(0, required);
      }
      const allSelected = shuffle(sections.flatMap((d) => selectedByDomain[d]));
      const itemCodes = allSelected.map((q) => q.legacy_id);
      const domainsArr = allSelected.map((q) => q.domain);
      // Session id is created here so the option order (seeded by it) is known before saving the answer key.
      const sessionId = crypto.randomUUID();
      const orders = allSelected.map((q) => optionOrder(sessionId, q.legacy_id, (language === 'ar' ? q.options_ar : q.options_en)?.length ?? 4));
      const answerKey = allSelected.map((q, i) => shownCorrectIndex(q.correct_index, orders[i]));
      const expiresAt = new Date(nowMs + policy.durationSeconds * 1000).toISOString();
      const answersInit = new Array(policy.questionCount).fill(null);

      if (new Set(itemCodes).size !== policy.questionCount) {
        return reply({error:'Question bank integrity check failed: duplicate item codes selected'}, 503);
      }

      const resumeToken=linkStart ? await makeResumeToken(sessionId,candidateId) : null;
      const tokenHash=resumeToken ? await hashResumeToken(resumeToken) : null;
      const { data: inserted, error: insertErr } = await sb.from('university_challenge_sessions')
        .insert({
          id: sessionId,
          started_at: new Date(nowMs).toISOString(),
          candidate_id: candidateId,
          email_verification_id: emailVerificationId,
          recovery_request_id: requestId,
          ...(dev?{single_page_attempt:true}:{}),
          ...(tokenHash ? {resume_token_hash:tokenHash,resume_token_expires_at:new Date(nowMs+30*86400000).toISOString()} : {}),
          remaining_ms: requestId ? policy.durationSeconds * 1000 : null,
          exam_tag: EXAM_TAG,
          language,
          candidate_name: candidateName,
          candidate_name_ar: candidateNameAr || null,
          ...(policy.settingsVersion ? { settings_version: policy.settingsVersion } : {}),
          candidate_birthdate: candidateBirthdate,
          candidate_country: candidateCountry,
          candidate_city: candidateCity,
          item_codes: itemCodes,
          domains: domainsArr,
          answer_key: answerKey,
          answers: answersInit,
          expires_at: expiresAt,
        })
        .select('id,candidate_no')
        .single();
      if (insertErr?.code === '23505' && requestId) {
        const prior = await requestedSitting();
        if(prior?.abandoned_at)return abandonedReply();
        if(dev&&!prior?.submitted&&prior?.clock_lease)return activeReply();
        const snapshot = prior && await sittingView(sb, prior, candidateId, b.recovery === true);
        if (snapshot) {
          const priorToken=prior.resume_token_hash&&linkStart ? await rememberLink(prior,!prior.submitted) : null;
          return reply({...snapshot,resumeToken:priorToken},200);
        }
      }
      if(dev&&insertErr?.code==='23505')return activeReply();
      if (insertErr || !inserted) return reply({error:'Unable to create session'}, 503);
      if (resumeToken && tokenHash && email) {
        keepRunning(deliverStartLinks(sb,{id:inserted.id,candidate_id:candidateId,candidate_no:inserted.candidate_no,
          exam_tag:EXAM_TAG,language,resume_token_hash:tokenHash},email,resumeToken)
          .catch(()=>console.error('Unable to dispatch sitting links')));
      } else if (requestId) notice(sb,{id:inserted.id,exam_tag:EXAM_TAG,language},email,'recovery');

      const questions = allSelected.map((q) => ({
        itemCode: q.legacy_id,
        domain: q.domain,
        difficulty: 4,
        prompt: language === 'ar' ? q.prompt_ar : q.prompt_en,
        options: shuffledOptions(language === 'ar' ? q.options_ar : q.options_en, orders[allSelected.indexOf(q)]),
        grid: q.visual_grid ?? undefined,
      }));

      return reply({
        testId: inserted.id, examTag:EXAM_TAG, language, submitted:false, resumeToken,
        remainingMs:requestId ? policy.durationSeconds*1000 : null, questionIndex:0,
        candidate_no: inserted.candidate_no,
        candidateNameAr: candidateNameAr || null,
        policy,
        questions,
        answers: answersInit,
        startedAt: new Date(nowMs).toISOString(),
        expiresAt,
        attemptState:'new',
        serverNow: new Date(nowMs).toISOString(),
      }, 200);
    }

    if (action === 'resume-link') {
      if (!isUuid(b.testId)) {
        console.warn('Sitting link refused: invalid sitting ID');
        return reply({error:'This sitting link is invalid or unavailable.'},400);
      }
      const decision=await logLink(b.testId,b.token);
      if (decision==='rate_limited') return reply({error:'Too many sitting link attempts. Try again in an hour.'},429);
      if (decision==='expired') return reply({error:'This sitting link has expired.',code:'SITTING_LINK_EXPIRED'},410);
      if (decision!=='ok' && decision!=='certificate_issued') return reply({error:'This sitting link is invalid or unavailable.'},403);
      const {data:row,error}=await sb.from('university_challenge_sessions').select('*')
        .eq('id',b.testId).eq('candidate_id',candidateId).maybeSingle();
      if (error || !row) return reply({error:'This sitting link is invalid or unavailable.'},403);
      if(!row.submitted)return interrupted(row);
      const snapshot=await sittingView(sb,row,candidateId,true);
      if (!snapshot) return reply({error:'Unable to load this sitting'},503);
      return reply({...snapshot,screen:!row.submitted?'exam':snapshot.result?.locked?'pay':'result'},200);
    }

    if (action === 'resume') {
      const legacyDev = origin === 'https://dev.omsaze.com' && b.examTag === undefined && b.recovery !== true;
      if (!recoveryOrigin || !isUuid(b.testId) || (!legacyDev && b.examTag !== EXAM_TAG)) return reply({error:'Invalid sitting reference'}, 400);
      let lookup = sb.from('university_challenge_sessions').select('*').eq('id',b.testId).eq('candidate_id',candidateId);
      if (!legacyDev) lookup = lookup.eq('exam_tag',EXAM_TAG);
      const {data:row,error} = await lookup.maybeSingle();
      if (error) return reply({error:'Unable to resume this sitting'}, 503);
      if (!row) return reply({error:'This sitting is unavailable for this account and exam.'}, 404);
      if(row.abandoned_at)return abandonedReply();
      if(dev&&!row.submitted)return interrupted(row);
      if (row.resume_token_hash) return reply({error:'Open the secure link sent when this sitting began.'},409);
      const snapshot = await sittingView(sb,row,candidateId,b.recovery === true);
      return snapshot ? reply(snapshot,200) : reply({error:'Unable to resume this sitting'},503);
    }

    if(dev&&action==='pause')return reply({error:'Pause is unavailable for this attempt.'},409);
    if (action === 'open' || action === 'checkpoint' || action === 'pause' || action === 'timeout' ||
      (b.lease !== undefined && (action === 'answer' || action === 'finish'))) {
      if (!isUuid(b.testId) || !isUuid(b.lease) || b.examTag !== EXAM_TAG ||
        (b.index !== undefined && !Number.isInteger(b.index)) ||
        (action === 'answer' && b.answer !== null && !Number.isInteger(b.answer))) {
        return reply({error:'Invalid sitting operation'},400);
      }
      if (action === 'open') {
        const {data:session,error:lookupError}=await sb.from('university_challenge_sessions')
          .select('resume_token_hash,resume_token_expires_at,resume_token_revoked_at,abandoned_at')
          .eq('id',b.testId).eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).maybeSingle();
        if (lookupError) return reply({error:'Unable to open this sitting'},503);
        if(session?.abandoned_at)return abandonedReply();
        if (session?.resume_token_hash) {
          const matches=typeof b.token==='string' && /^[0-9a-f]{64}$/.test(b.token) &&
            await hashResumeToken(b.token)===session.resume_token_hash;
          if (!matches || session.resume_token_revoked_at || Date.parse(session.resume_token_expires_at)<=Date.now()) {
            const decision=await logLink(b.testId,b.token);
            return reply({error:'This sitting link is invalid or unavailable.'},decision==='rate_limited'?429:403);
          }
        }
      }
      const {data,error} = await sb.rpc(dev?'mindproof_single_page_clock':'mindproof_sitting_clock', {
        p_id:b.testId,p_candidate:candidateId,p_exam:EXAM_TAG,p_lease:b.lease,
        p_action:action,p_index:b.index ?? null,p_answer:b.answer ?? null,
      });
      if (error || !data) return reply({error:'Unable to save sitting progress'},503);
      if (data.status === 'not_found') return reply({error:'This sitting is unavailable for this account and exam.'},404);
      if (data.status === 'invalid') return reply({error:'Invalid sitting operation'},400);
      if (data.status === 'abandoned') return abandonedReply();
      if (data.status === 'inactive') return reply({error:'This sitting is open in another tab. Reload to continue here.'},409);
      if (data.status === 'expired') return reply({error:'The sitting time has expired.'},410);
      if (data.status === 'submitted' && data.result) {
        const {data:row,error:readError} = await sb.from('university_challenge_sessions').select('language,resume_token_hash')
          .eq('id',b.testId).eq('candidate_id',candidateId).maybeSingle();
        if (readError || !row) return reply({error:'The sitting was submitted. Reopen it to load the result.'},503);
        if (!row.resume_token_hash) notice(sb,{id:b.testId,exam_tag:EXAM_TAG,language:row.language},email,'payment');
        return reply({...data,result:await visibleResult(sb,b.testId,candidateId,data.result,data.total,!!row.resume_token_hash)},200);
      }
      if (data.status === 'submitted') return reply({error:'This sitting has already been submitted.'},409);
      return reply({...data,saved:action === 'answer' && data.status === 'ok'},200);
    }

    if (action === 'answer') {
      const testId = b.testId; const index = b.index; const answer = b.answer;
      if (typeof testId !== 'string' || !Number.isInteger(index) || (index as number) < 0) {
        return reply({error:'Invalid answer request'}, 400);
      }
      if (answer !== null && (!Number.isInteger(answer) || (answer as number) < 0 || (answer as number) > 3)) {
        return reply({error:'Invalid answer value'}, 400);
      }
      const { data: sess, error: sessErr } = await sb.from('university_challenge_sessions')
        .select('id, candidate_id, submitted, expires_at, answers,item_codes,remaining_ms')
        .eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
      if (sessErr || !sess) return reply({error:'Session not found'}, 404);
      if (sess.remaining_ms !== null) return reply({saved:false,error:'Reopen this sitting in the current exam runner.'},409);
      if (sess.submitted) return reply({saved:false, error:'Session already submitted'}, 409);
      if (new Date(sess.expires_at).getTime() <= Date.now()) return reply({saved:false, error:'Session expired'}, 410);
      if ((index as number) >= sess.item_codes.length) return reply({error:'Invalid answer request'}, 400);
      const answers = Array.isArray(sess.answers) ? [...sess.answers] : new Array(sess.item_codes.length).fill(null);
      answers[index as number] = answer;
      const { error: updErr } = await sb.from('university_challenge_sessions').update({answers}).eq('id', testId);
      if (updErr) return reply({saved:false}, 503);
      return reply({saved:true}, 200);
    }

    if (action === 'payment-return') {
      if (!isUuid(b.testId)) return reply({error:'Invalid sitting reference'},400);
      const {data:row,error}=await sb.from('university_challenge_sessions').select('*')
        .eq('id',b.testId).eq('candidate_id',candidateId).eq('submitted',true).maybeSingle();
      if (error) return reply({error:'Unable to load the exam result'},503);
      if (!row?.result) return reply({error:'This result is unavailable for this account'},404);
      const snapshot=await sittingView(sb,row,candidateId,true);
      return snapshot ? reply(snapshot,200) : reply({error:'Unable to load the exam result'},503);
    }

    if (action === 'result') {
      // Re-read the result after payment. Returns the full score only once the payment is paid.
      const testId = b.testId;
      if (typeof testId !== 'string') return reply({error:'Invalid result request'}, 400);
      const { data: sess, error: sessErr } = await sb.from('university_challenge_sessions')
        .select('id, submitted, result, item_codes, candidate_no, resume_token_hash').eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
      if (sessErr || !sess || !sess.submitted || !sess.result) return reply({error:'Result not found'}, 404);
      return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, sess.result, sess.item_codes.length,!!sess.resume_token_hash)}, 200);
    }

    if (action === 'finish') {
      const testId = b.testId;
      if (typeof testId !== 'string') return reply({error:'Invalid finish request'}, 400);
      const { data: sess, error: sessErr } = await sb.from('university_challenge_sessions')
        .select('*').eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
      if (sessErr || !sess) return reply({error:'Session not found'}, 404);
      if (origin === 'https://staging.omsaze.com' || sess.remaining_ms !== null) return reply({error:'Reopen this sitting and submit from the exam runner.'},409);
      if (sess.submitted && sess.result) return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, sess.result, sess.item_codes.length,!!sess.resume_token_hash)}, 200);

      const answers: (number|null)[] = Array.isArray(sess.answers) ? sess.answers : [];
      const answerKey: number[] = sess.answer_key;
      const domains: string[] = sess.domains;
      let correct = 0; let unanswered = 0;
      const perDomain: Record<string, {correct:number}> = {};
      for (const d of domains) perDomain[d] = {correct:0};
      for (let i=0;i<answerKey.length;i++){
        if (answers[i] === null || answers[i] === undefined) { unanswered++; continue; }
        if (answers[i] === answerKey[i]) { correct++; perDomain[domains[i]].correct++; }
      }
      const timedOut = new Date(sess.expires_at).getTime() <= Date.now();
      const result = {
        correct, unanswered,
        percentCorrect: Math.round((correct / answerKey.length) * 100),
        perDomain, timedOut,
      };
      const { error: updErr } = await sb.from('university_challenge_sessions')
        .update({submitted:true, result, submitted_at: new Date().toISOString()}).eq('id', testId);
      if (updErr) return reply({error:'Unable to save result'}, 503);
      return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, result, answerKey.length)}, 200);
    }

    return reply({error:'Unknown action'}, 400);
  } catch (err) {
    if (err instanceof ArabicSittingNeedsRestart) {
      return reply({code:'ARABIC_SITTING_RESTART_REQUIRED',error:'This sitting contains items unavailable in Arabic.'},409);
    }
    if (err instanceof EmailVerificationRequired) return reply({error: err.message}, 403);
    console.error('university-challenge error', err instanceof Error ? err.message : 'unknown');
    return reply({error:'University challenge unavailable'}, 503);
  }
});
