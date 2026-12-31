import {requireVerifiedEmailStart, requireVerifiedSession, EmailVerificationRequired} from './_shared/verified-email-gate.ts';
import {requireStaging, stagingDb, timingSafeEqual} from './_shared/staging-db.ts';
import {isKnownStagingOrigin} from './_shared/staging-origins.ts';
import {verifyChallengeTestToken} from './_shared/university-challenge-test-access.ts';
import {queueSittingDelivery} from './_shared/sitting-notice.ts';
import {optionOrder, shuffledOptions, shownCorrectIndex} from './_shared/option-order.ts';
import {renderableQuestion} from '../_shared/official-paper.ts';
import { examName as documentExamName } from '../_shared/exam-catalog.ts';
import qrcode from 'npm:qrcode-generator@1.4.4';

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
async function visibleResult(sb: ReturnType<typeof stagingDb>, testId: string, candidateId: string, result: Record<string, any> | null, total: number) {
  if (!result) return null;
  // Owner decision 2026-12-09: the score, accuracy and domain profile are shown the moment the
  // sitting ends. The 10 USD sandbox payment still gates the certificate and the full report.
  return {...result, total, locked: false};
}

async function buildQuestionsFor(sb: ReturnType<typeof stagingDb>, existing: Record<string, any>, language: string) {
  const { data: items, error: itemsErr } = await sb.from('question_bank')
    .select('legacy_id, domain, correct_index, options_en, options_ar, prompt_en, prompt_ar, visual_grid')
    .in('legacy_id', existing.item_codes);
  if (itemsErr || !items) return null;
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

const hasAnswer = (answers: unknown): boolean =>
  Array.isArray(answers) && answers.some(answer => Number.isInteger(answer));

function availableTime(row: Record<string, any>): number {
  const now = Date.now();
  const available = row.remaining_ms ?? (Date.parse(row.expires_at) - now);
  const running = row.clock_checkpoint_at ? Math.max(0, now - Date.parse(row.clock_checkpoint_at)) : 0;
  return available - running;
}

function abandoned(row: Record<string, any>): boolean {
  return !!row.abandoned_at || (!hasAnswer(row.answers) && (row.submitted === true || availableTime(row) <= 0));
}

function openForStart(row: Record<string, any>): boolean {
  return !row.submitted && !abandoned(row) && availableTime(row) > 0;
}

function keepRunning(task: Promise<void> | undefined) {
  const runtime = (globalThis as typeof globalThis & {EdgeRuntime?: {waitUntil(p:Promise<void>):void}}).EdgeRuntime;
  if (task) runtime?.waitUntil(task);
}

function notice(db: ReturnType<typeof stagingDb>, sitting: {id:string; exam_tag:string; language:string; candidate_no:string}, email: string|null, kind: 'recovery'|'payment') {
  keepRunning(queueSittingDelivery(db, sitting, email, kind));
}

async function sittingView(db: ReturnType<typeof stagingDb>, row: Record<string, any>, candidateId: string) {
  const language = row.language === 'ar' ? 'ar' : 'en';
  if (row.lifecycle_state) {
    const state = row.lifecycle_state;
    const screen = {REGISTERED:'pay',PAID_READY:'ready',IN_PROGRESS:'resume',SUBMITTING:'processing',COMPLETED:'result'}[state as string];
    return {
      testId:row.id, examTag:row.exam_tag, candidate_no:row.candidate_no, language, state, screen,
      startedAt:row.started_at??null,
      ...(state==='COMPLETED' ? {documentTitle:documentExamName(row.exam_tag,language)} : {}),
      paidRegistrationRequired:row.paid_registration_required===true && !row.paid_registration_at,
      policy:{...sessionPolicy(row),durationSeconds:row.lifecycle_duration_seconds},
      questions:[], submitted:state==='COMPLETED', result:state==='COMPLETED'?row.result:null,
    };
  }
  if (Deno.env.get('OMSAZE_ENVIRONMENT')==='dev' && !row.submitted) {
    return {testId:row.id,examTag:row.exam_tag,candidate_no:row.candidate_no,language,
      screen:'abandoned',submitted:false,questions:[]};
  }
  const isAbandoned = abandoned(row);
  const questions = isAbandoned || row.submitted ? [] : await buildQuestionsFor(db, row, language);
  const paid = row.submitted && !isAbandoned && await isPaid(db,row.id,candidateId);
  const result = row.submitted && !isAbandoned
    ? await visibleResult(db,row.id,candidateId,row.result,row.item_codes.length) : null;
  if (!questions) return null;
  return {
    testId:row.id, examTag:row.exam_tag, candidate_no:row.candidate_no,
    candidateNameAr:row.candidate_name_ar ?? null, policy:sessionPolicy(row),
    questions, answers:row.answers, language, expiresAt:row.expires_at,
    serverNow:new Date().toISOString(), remainingMs:row.remaining_ms, questionIndex:row.question_index,
    submitted:row.submitted === true && !isAbandoned,
    screen:isAbandoned?'abandoned':row.submitted?(paid?'result':'pay'):'exam',
    result,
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
  const freshAttempts = origin === 'https://dev.omsaze.com' && Deno.env.get('OMSAZE_ENVIRONMENT') === 'dev';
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
    const payFirst = Deno.env.get('OMSAZE_ENVIRONMENT') === 'dev';

    const size = Number(req.headers.get('content-length') ?? 0);
    if (size > 2048) return reply({error:'Request too large'}, 413);
    const raw = await req.text();
    if (raw.length > 2048) return reply({error:'Request too large'}, 413);
    let body: unknown;
    try { body = JSON.parse(raw); } catch { return reply({error:'Invalid JSON'}, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reply({error:'Invalid request'}, 400);
    const b = body as Record<string, unknown>;
    const action = b.action;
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
      if (testOk && !b.recovery && !b.lease && action !== 'resume') {
        candidateId = '00000000-0000-4000-8000-000000000001';
      } else if (gateErr instanceof EmailVerificationRequired) {
        return reply({error: gateErr.message}, 403);
      } else {
        throw gateErr;
      }
    }

    const sb = stagingDb();

    if (action==='completion-badge' && payFirst) {
      if (!isUuid(b.testId) || (b.publish !== undefined && typeof b.publish !== 'boolean')) {
        return reply({error:'Invalid badge request.'},400);
      }
      const {data,error}=await sb.rpc('mindproof_manage_completion_badge',{
        p_session:b.testId,p_candidate:candidateId,p_exam:EXAM_TAG,p_publish:b.publish??null,
        p_title_en:documentExamName(EXAM_TAG,'en'),p_title_ar:documentExamName(EXAM_TAG,'ar'),
      });
      if (error) return reply({error:'Could not update the badge.'},503);
      if (data?.status!=='published') return reply({status:data?.status??'unavailable'},200);
      const id=String(data.badgeId);
      if (!isUuid(id)) return reply({error:'Invalid badge record.'},503);
      const link=new URL('/mindproof/badge.html','https://dev.omsaze.com');
      link.searchParams.set('id',id);
      if (b.language==='ar') link.searchParams.set('lang','ar');
      const qr=qrcode(0,'M');
      qr.addData(link.href);
      qr.make();
      return reply({status:'published',url:link.href,qr:qr.createDataURL(5,20)},200);
    }

    if (action==='register-paid' && payFirst) {
      if (!isUuid(b.testId) || !isUuid(b.operationId)) return reply({error:'Invalid registration reference.'},400);
      const {data:row,error:lookupError}=await sb.from('university_challenge_sessions').select('*')
        .eq('id',b.testId).eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).maybeSingle();
      if (lookupError) return reply({error:'Unable to read registration.'},503);
      if (!row || !row.paid_registration_required) return reply({error:'Registration unavailable.'},404);
      const ar=row.language==='ar';
      const badDetails=()=>reply({error:ar?'راجع بيانات التسجيل وحاول مجددًا.':'Review your registration details and try again.'},400);
      const profile={
        name:cleanOptionalText(b.candidateName,120),nameAr:cleanOptionalText(b.candidateNameAr,120),
        date:typeof b.candidateBirthdate==='string'?b.candidateBirthdate:'',
        country:cleanOptionalText(b.candidateCountry,64),city:cleanOptionalText(b.candidateCity,80),
      };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.date))return badDetails();
      const date=new Date(profile.date+'T00:00:00Z');
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==profile.date)return badDetails();
      const {data:status,error}=await sb.rpc('mindproof_complete_paid_registration',{
        p_id:row.id,p_candidate:candidateId,p_key:b.operationId,p_name:profile.name,p_name_ar:profile.nameAr,
        p_birthdate:profile.date,p_country:profile.country,p_city:profile.city,
      });
      if (error)return reply({error:ar?'تعذّر حفظ التسجيل.':'Registration could not be saved.'},503);
      if (status==='invalid')return badDetails();
      if (status==='payment_required')return reply({error:ar?'يلزم تأكيد الدفع قبل تسجيل البيانات.':'Payment must be verified before completing registration.'},409);
      if (!['ok','replayed','already_registered'].includes(status))return reply({error:'Registration unavailable.'},404);
      const {data:updated,error:reloadError}=await sb.from('university_challenge_sessions').select('*')
        .eq('id',row.id).eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).maybeSingle();
      if (reloadError || !updated) return reply({error:'Unable to read registration.'},503);
      return reply(await sittingView(sb,updated,candidateId),200);
    }

    if (action === 'candidate') {
      const { data, error } = await sb.from('university_challenge_sessions').select('candidate_no')
        .eq('candidate_id', candidateId).order('started_at', {ascending: false}).limit(1).maybeSingle();
      if (error) return reply({error:'Unable to load candidate number'}, 503);
      return reply({candidate_no: data?.candidate_no ?? null}, 200);
    }

    if (action === 'start') {
      const language = b.language;
      if (language !== 'en' && language !== 'ar') return reply({error:'Invalid language'}, 400);
      const forceNew = freshAttempts || b.forceNew === true;
      let requestId = (payFirst || b.recovery === true) && isUuid(b.requestId) ? b.requestId : null;
      if ((payFirst || b.recovery === true) && !requestId) return reply({error:'Invalid sitting request'}, 400);
      async function requestedSitting() {
        const {data,error} = await sb.from('university_challenge_sessions').select('*')
          .eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).eq('recovery_request_id',requestId).maybeSingle();
        if (error) throw Error('Unable to read sitting request');
        return data;
      }

      let existing: Record<string, any> | null = requestId ? await requestedSitting() : null;
      if (existing && !payFirst && !openForStart(existing)) {
        // A previously used terminal request cannot block a fresh attempt.
        requestId = crypto.randomUUID();
        existing = null;
      }
      if (!existing && !forceNew && !payFirst) {
        const { data: open, error } = await sb.from('university_challenge_sessions')
          .select('*').eq('candidate_id', candidateId).eq('exam_tag', EXAM_TAG)
          .eq('submitted', false).order('started_at', {ascending:false});
        if (error) return reply({error:'Unable to read open sittings'},503);
        existing = open?.find(openForStart) ?? null;
      }

      if (existing) {
        const snapshot = await sittingView(sb, existing, candidateId);
        if (!snapshot) return reply({error:'Unable to resume session'}, 503);
        if (!payFirst && !freshAttempts && !existing.submitted) notice(sb, {id:existing.id,exam_tag:EXAM_TAG,language:existing.language,candidate_no:existing.candidate_no},email,'recovery');
        return reply(snapshot, 200);
      }

      const candidateName = typeof b.candidateName === 'string' ? b.candidateName.trim() : '';
      if (!payFirst && (candidateName.length < 2 || candidateName.length > 120)) return reply({error:'Enter your full name.'}, 400);
      const candidateNameAr = typeof b.candidateNameAr === 'string' ? b.candidateNameAr.trim() : '';
      if (!payFirst && candidateNameAr && (candidateNameAr.length < 2 || candidateNameAr.length > 120 || !/[\u0600-\u06FF]/.test(candidateNameAr))) {
        return reply({error: language === 'ar' ? 'أدخل اسمك بالعربية كما يظهر في هويتك.' : 'Enter the Arabic name as it appears on your ID.'}, 400);
      }
      const candidateBirthdate = typeof b.candidateBirthdate === 'string' ? b.candidateBirthdate : '';
      if (!payFirst && !/^\d{4}-\d{2}-\d{2}$/.test(candidateBirthdate)) return reply({error:'Enter a valid date of birth.'}, 400);
      const nowMs = Date.now();
      const age = ageYearsOf(candidateBirthdate, nowMs);
      if (!payFirst && (!Number.isFinite(age) || age < 5 || age > 100)) return reply({error:'Age must be between 5 and 100 years.'}, 400);
      // Optional pilot demographics only - never used for scoring, access control, or question selection.
      const candidateCountry = cleanOptionalText(b.candidateCountry, 64);
      const candidateCity = cleanOptionalText(b.candidateCity, 80);

      const promptCol = language === 'ar' ? 'prompt_ar' : 'prompt_en';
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
      if (payFirst || ((settingsOrigin || (origin === 'https://staging.omsaze.com' && b.recovery === true)) && b.settingsPolicy === true)) {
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
      if (payFirst && (policy.questionCount < 40 || policy.questionCount > 80))
        return reply({error:'Official assessment settings are unavailable.'},503);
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
        const { data: pool, error: poolErr } = await sb.from('question_bank')
          .select('legacy_id, domain, correct_index, options_en, options_ar, prompt_en, prompt_ar, visual_grid, idea_fingerprint')
          .eq('status', 'reviewed_approved')
          .eq('domain', domain)
          .contains('exam_tags', [EXAM_TAG])
          .not('legacy_id', 'is', null)
          .not(promptCol, 'is', null);
        if (poolErr) return reply({error:'Question bank unavailable'}, 503);
        approvedPool[domain] = (pool ?? []).filter(q => !payFirst ||
          (renderableQuestion(q[promptCol],language==='ar'?q.options_ar:q.options_en,q.visual_grid) &&
            Number.isInteger(q.correct_index) && q.correct_index>=0 && q.correct_index<=3));
        unseenPool[domain] = shuffle(approvedPool[domain].filter((q: any) => !wasSeen(q)));
      }
      const byCapacity = [...sections].sort((a, b) =>
        unseenPool[b].length - unseenPool[a].length || String(a).localeCompare(String(b)));
      const bumped = new Set(byCapacity.slice(0, extraCount));
      const selectedByDomain: Record<string, any[]> = {};
      for (const domain of sections) {
        const required = baseCount + (bumped.has(domain) ? 1 : 0);
        if (approvedPool[domain].length < required) {
          if(payFirst)return reply({error:language==='ar'
            ? 'الاختبار غير متاح مؤقتًا حتى تكتمل الأسئلة القابلة للعرض. لن يُفتح الدفع لهذه المحاولة.'
            : 'This exam is temporarily unavailable while its questions are checked. Checkout will not open for this attempt.',
            code:'PAPER_INCOMPLETE'},503);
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

      const { data: inserted, error: insertErr } = await sb.from('university_challenge_sessions')
        .insert({
          id: sessionId,
          ...(payFirst ? {lifecycle_duration_seconds:policy.durationSeconds,paid_registration_required:true} : {}),
          started_at: new Date(nowMs).toISOString(),
          candidate_id: candidateId,
          email_verification_id: emailVerificationId,
          recovery_request_id: requestId,
          remaining_ms: requestId ? policy.durationSeconds * 1000 : null,
          exam_tag: EXAM_TAG,
          language,
          candidate_name: payFirst ? null : candidateName,
          candidate_name_ar: payFirst ? null : candidateNameAr || null,
          ...(policy.settingsVersion ? { settings_version: policy.settingsVersion } : {}),
          candidate_birthdate: payFirst ? null : candidateBirthdate,
          candidate_country: payFirst ? null : candidateCountry,
          candidate_city: payFirst ? null : candidateCity,
          item_codes: itemCodes,
          domains: domainsArr,
          answer_key: answerKey,
          answers: answersInit,
          expires_at: expiresAt,
        })
        .select('*')
        .single();
      if (requestId && (insertErr?.code === '23505' || (payFirst && insertErr?.code === '23514'))) {
        const prior = await requestedSitting();
        const snapshot = prior && (payFirst || openForStart(prior)) && await sittingView(sb, prior, candidateId);
        if (snapshot) return reply(snapshot, 200);
      }
      if (insertErr || !inserted) return reply({error:'Unable to create session'}, 503);
      if (payFirst) return reply(await sittingView(sb,inserted,candidateId),200);
      if (!freshAttempts) notice(sb, {id:inserted.id,exam_tag:EXAM_TAG,language,candidate_no:inserted.candidate_no},email,'recovery');

      const questions = allSelected.map((q) => ({
        itemCode: q.legacy_id,
        domain: q.domain,
        difficulty: 4,
        prompt: language === 'ar' ? q.prompt_ar : q.prompt_en,
        options: shuffledOptions(language === 'ar' ? q.options_ar : q.options_en, orders[allSelected.indexOf(q)]),
        grid: q.visual_grid ?? undefined,
      }));

      return reply({
        testId: inserted.id, examTag:EXAM_TAG, language, submitted:false,
        remainingMs:requestId ? policy.durationSeconds*1000 : null, questionIndex:0,
        candidate_no: inserted.candidate_no,
        candidateNameAr: candidateNameAr || null,
        policy,
        questions,
        answers: answersInit,
        expiresAt,
        serverNow: new Date(nowMs).toISOString(),
      }, 200);
    }

    if (action === 'submitted-sittings' && freshAttempts) {
      let lookup = sb.from('university_challenge_sessions')
        .select(payFirst ? 'id,candidate_no,submitted_at,answers,lifecycle_state' : 'id,candidate_no,submitted_at,answers')
        .eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).is('abandoned_at',null);
      lookup = payFirst
        ? lookup.or('lifecycle_state.not.is.null,submitted.eq.true')
        : lookup.eq('submitted',true).not('result','is',null).not('submitted_at','is',null);
      const {data, error} = await lookup.order('submitted_at',{ascending:false,nullsFirst:false}).limit(20);
      if (error) return reply({error:'Unable to load submitted sittings'},503);
      const rows = (data ?? []) as unknown as {id:string;candidate_no:string;submitted_at:string;answers:unknown;lifecycle_state?:string}[];
      const sittings = rows.filter(row => row.lifecycle_state || hasAnswer(row.answers))
        .map(({id,candidate_no,submitted_at,lifecycle_state}) => ({id,candidate_no,submitted_at,state:lifecycle_state}));
      return reply({sittings},200);
    }

    if (action === 'resume') {
      const number = typeof b.candidateNo === 'string' ? b.candidateNo.trim().toUpperCase() : null;
      if (!recoveryOrigin || (number && !/^MP-[0-9]{4}-[0-9]{6}$/.test(number)) ||
          (b.testId !== undefined && !isUuid(b.testId)) || (!number && !isUuid(b.testId)) ||
          (b.examTag !== undefined && b.examTag !== EXAM_TAG)) {
        return reply({error:'Invalid sitting reference'},400);
      }
      let lookup = sb.from('university_challenge_sessions').select('*').eq('candidate_id',candidateId);
      if (number) lookup = lookup.eq('candidate_no',number);
      if (isUuid(b.testId)) lookup = lookup.eq('id',b.testId);
      if (b.examTag !== undefined) lookup = lookup.eq('exam_tag',EXAM_TAG);
      if (freshAttempts) {
        lookup = payFirst ? lookup.or('lifecycle_state.not.is.null,submitted.eq.true').is('abandoned_at',null)
          : lookup.eq('submitted',true).is('abandoned_at',null);
      }
      const {data:rows,error} = await lookup.order('started_at',{ascending:false});
      if (error) return reply({error:'Unable to resume this sitting'},503);
      const row = isUuid(b.testId) ? rows?.[0] : rows?.find(row => !abandoned(row)) ?? rows?.[0];
      if (!row) return reply({error:'This sitting is unavailable for this account and exam.'},404);
      const snapshot = await sittingView(sb,row,candidateId);
      if (snapshot?.screen === 'pay' && freshAttempts && !row.lifecycle_state) notice(sb,row,email,'payment');
      return snapshot ? reply(snapshot,200) : reply({error:'Unable to resume this sitting'},503);
    }

    if (action === 'resume-link') {
      if (!recoveryOrigin || !isUuid(b.testId) || typeof b.token !== 'string' || !/^[a-f0-9]{64}$/.test(b.token))
        return reply({error:'Invalid sitting reference'},400);
      const {data:row,error}=await sb.from('university_challenge_sessions').select('*')
        .eq('id',b.testId).eq('candidate_id',candidateId).maybeSingle();
      if (error) return reply({error:'Unable to resume this sitting'},503);
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.token))),
        byte => byte.toString(16).padStart(2,'0')).join('');
      if (payFirst && row?.lifecycle_state) {
        const redeemed = await sb.rpc('mindproof_redeem_official_link',{p_id:b.testId,p_candidate:candidateId,p_hash:hash});
        if (redeemed.error) return reply({error:'Unable to open the recovery link.'},503);
        if (redeemed.data?.status !== 'ok') return reply({error:'This sitting link has expired, was revoked or has been used.',code:'SITTING_LINK_EXPIRED'},410);
        const current=await sb.from('university_challenge_sessions').select('*')
          .eq('id',b.testId).eq('candidate_id',candidateId).single();
        if(current.error) return reply({error:'Use My sittings to open the recovered assessment.'},503);
        return reply(await sittingView(sb,current.data,candidateId),200);
      }
      if (!row || !timingSafeEqual(row.resume_token_hash ?? '', hash) || row.resume_token_revoked_at)
        return reply({error:'This sitting link is unavailable.'},404);
      if (freshAttempts && !row.submitted)
        return reply({error:'Start a new attempt from the exam page.',code:'SITTING_CLOSED'},410);
      if (Date.parse(row.resume_token_expires_at) <= Date.now())
        return reply({error:'This sitting link has expired.',code:'SITTING_LINK_EXPIRED'},410);
      const snapshot = await sittingView(sb,row,candidateId);
      if (snapshot?.screen === 'pay' && freshAttempts) notice(sb,row,email,'payment');
      return snapshot ? reply(snapshot,200) : reply({error:'Unable to resume this sitting'},503);
    }

    if (action === 'open' || action === 'checkpoint' || action === 'pause' || action === 'timeout' ||
      (b.lease !== undefined && (action === 'answer' || action === 'finish'))) {
      if (!isUuid(b.testId) || !isUuid(b.lease) || b.examTag !== EXAM_TAG ||
        (b.index !== undefined && !Number.isInteger(b.index)) ||
        (action === 'answer' && b.answer !== null && !Number.isInteger(b.answer))) {
        return reply({error:'Invalid sitting operation'},400);
      }
      if (payFirst) {
        if (!isUuid(b.operationId)) return reply({error:'Invalid sitting operation key'},400);
        const {data:row,error:lookupError}=await sb.from('university_challenge_sessions').select('*')
          .eq('id',b.testId).eq('candidate_id',candidateId).eq('exam_tag',EXAM_TAG).maybeSingle();
        if (lookupError) return reply({error:'Unable to read sitting'},503);
        if (!row?.lifecycle_state) return reply({error:'This sitting cannot be opened.'},409);
        // Load the paper before starting the server clock. It is sent only after the atomic payment gate.
        let questions: Awaited<ReturnType<typeof buildQuestionsFor>> = [];
        if (action==='open') {
          if (row.lifecycle_state==='REGISTERED') return reply({error:'Verify payment before opening the assessment.'},409);
          if (row.paid_registration_required && !row.paid_registration_at)
            return reply({error:row.language==='ar'?'أكمل بيانات التسجيل قبل فتح السؤال الأول.':'Complete registration before opening question 1.',code:'REGISTRATION_REQUIRED'},409);
          if (['SUBMITTING','COMPLETED'].includes(row.lifecycle_state))
            return reply({status:'processing',state:row.lifecycle_state},200);
          questions=await buildQuestionsFor(sb,row,row.language);
          if (!questions || questions.length!==row.item_codes.length ||
            questions.some(question=>!renderableQuestion(question.prompt,question.options,question.grid)))
            return reply({error:row.language==='ar'
              ? 'تعذّر تحميل كل الأسئلة. لم يبدأ عداد الاختبار.'
              : 'The full paper could not be loaded. The assessment clock did not start.',code:'PAPER_INCOMPLETE'},503);
        }
        const {data,error}=await sb.rpc('mindproof_official_action',{
          p_id:b.testId,p_candidate:candidateId,p_action:action==='finish'?'submit':action==='checkpoint'?'heartbeat':action,
          p_key:b.operationId,p_lease:b.lease,p_index:b.index ?? null,p_answer:b.answer ?? null,
        });
        if (error || !data) return reply({error:'Unable to save sitting progress'},503);
        if (!['ok','replayed'].includes(data.status)) return reply({error:'The sitting cannot take this action.',code:data.status,state:data.state},409);
        if (data.state==='SUBMITTING' || data.state==='COMPLETED')
          return reply({status:'processing',state:data.state},200);
        if (action==='open') {
          if (data.state!=='IN_PROGRESS') return reply({error:'Open question 1 with a new request key.'},409);
          return reply({...data,questions},200);
        }
        return reply(data,200);
      }
      const operation = Promise.resolve(sb.rpc('mindproof_sitting_clock', {
        p_id:b.testId,p_candidate:candidateId,p_exam:EXAM_TAG,p_lease:b.lease,
        p_action:action,p_index:b.index ?? null,p_answer:b.answer ?? null,
      }));
      if (freshAttempts && (action === 'finish' || action === 'timeout')) {
        // Keep the submission and its dispatch alive if the client closes before the response.
        keepRunning(operation.then(async ({data}) => {
          if (data?.status !== 'submitted' || !data.result) return;
          const {data:row} = await sb.from('university_challenge_sessions').select('language,candidate_no')
            .eq('id',b.testId).eq('candidate_id',candidateId).maybeSingle();
          if (row) await queueSittingDelivery(sb,{id:b.testId as string,exam_tag:EXAM_TAG,...row},email,'payment');
        }).catch(() => console.error('Unable to dispatch submitted sitting notice')));
      }
      const {data,error} = await operation;
      if (error || !data) return reply({error:'Unable to save sitting progress'},503);
      if (data.status === 'not_found') return reply({error:'This sitting is unavailable for this account and exam.'},404);
      if (data.status === 'invalid') return reply({error:'Invalid sitting operation'},400);
      if (data.status === 'inactive') return reply({error:'This sitting is open in another tab. Reload to continue here.'},409);
      if (data.status === 'expired') return reply({error:'The sitting time has expired.'},410);
      if (data.status === 'submitted' && data.result) {
        if (!freshAttempts) {
          const {data:row} = await sb.from('university_challenge_sessions').select('language,candidate_no')
            .eq('id',b.testId).eq('candidate_id',candidateId).maybeSingle();
          if (row) notice(sb,{id:b.testId,exam_tag:EXAM_TAG,language:row.language,candidate_no:row.candidate_no},email,'payment');
        }
        return reply({...data,result:await visibleResult(sb,b.testId,candidateId,data.result,data.total)},200);
      }
      if (data.status === 'submitted') return reply({error:'This sitting has already been submitted.'},409);
      return reply({...data,saved:action === 'answer' && data.status === 'ok'},200);
    }

    if (payFirst && (action === 'answer' || action === 'finish'))
      return reply({error:'An active official sitting lease is required.'},409);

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

    if (action === 'result') {
      // Re-read the result after payment. Returns the full score only once the payment is paid.
      const testId = b.testId;
      if (typeof testId !== 'string') return reply({error:'Invalid result request'}, 400);
      const { data: sess, error: sessErr } = await sb.from('university_challenge_sessions')
        .select('id, submitted, result, item_codes, candidate_no').eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
      if (sessErr || !sess || !sess.submitted || !sess.result) return reply({error:'Result not found'}, 404);
      return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, sess.result, sess.item_codes.length)}, 200);
    }

    if (action === 'finish') {
      const testId = b.testId;
      if (typeof testId !== 'string') return reply({error:'Invalid finish request'}, 400);
      const { data: sess, error: sessErr } = await sb.from('university_challenge_sessions')
        .select('*').eq('id', testId).eq('candidate_id', candidateId).maybeSingle();
      if (sessErr || !sess) return reply({error:'Session not found'}, 404);
      if (origin === 'https://staging.omsaze.com' || sess.remaining_ms !== null) return reply({error:'Reopen this sitting and submit from the exam runner.'},409);
      if (!hasAnswer(sess.answers)) {
        if (!sess.submitted) {
          const {error} = await sb.from('university_challenge_sessions').update({remaining_ms:0,clock_lease:null,clock_checkpoint_at:null})
            .eq('id',testId).eq('candidate_id',candidateId).eq('submitted',false).eq('answers',JSON.stringify(sess.answers));
          if (error) return reply({error:'Unable to close sitting'},503);
        }
        return reply({status:'abandoned',candidate_no:sess.candidate_no},200);
      }
      if (sess.submitted && sess.result) return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, sess.result, sess.item_codes.length)}, 200);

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
      if (freshAttempts) notice(sb,sess,email,'payment');
      return reply({candidate_no: sess.candidate_no, result: await visibleResult(sb, testId, candidateId, result, answerKey.length)}, 200);
    }

    return reply({error:'Unknown action'}, 400);
  } catch (err) {
    if (err instanceof EmailVerificationRequired) return reply({error: err.message}, 403);
    console.error('university-challenge error', err instanceof Error ? err.message : 'unknown');
    return reply({error:'University challenge unavailable'}, 503);
  }
});
