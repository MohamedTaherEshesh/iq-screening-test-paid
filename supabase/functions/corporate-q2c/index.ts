// OMS-DEV-084..094, 099, 100: corporate quotation-to-cash API.
//  * Administrator actions: the admin's 30-minute token from admin-analytics (header x-omsaze-admin-token), DEV and Preview only.
//  * Company actions: the company admin session token from the email-code sign-in (header x-omsaze-company-token).
//  * Scheduled jobs: header x-omsaze-cron-secret = secret Q2C_CRON_SECRET (pg_cron, 202611300013).
//      body {"job":"daily"}    expire quotations, queue and send reminders, then deliver emails and ERP messages
//      body {"job":"delivery"} deliver due quotation/invoice emails and ERP messages (retries), every 15 minutes
//  * Paymob (OMS-DEV-095): POST ?paymob=callback, signed by Paymob (HMAC), SANDBOX transactions only.
//  * Service request lifecycle (OMS-MND-261201-21..28): staff, assignment, messages, assessment invitations, delivery, per-request
//    reconciliation, closure (admin); messages, invitations, lifecycle view (company); invitation lookup by code (candidate page, no token).
// The database does every check and every amount; this function validates shapes, stores PO files and renders PDFs.
// Deploy (owner, after the database file is applied):
//   npx supabase functions deploy corporate-q2c --project-ref cbklbucvidcutshhmwjy --no-verify-jwt
import { requireStaging, stagingDb, timingSafeEqual } from './_shared/staging-db.ts';
import { resolveVerificationSecret, verificationHash } from './_shared/email-verification.ts';
import { ADMIN_EMAIL, TOKEN_SCOPE } from './_shared/admin-identity.ts';
import { Bad, counterInput, email, inviteCode, itemCode, id, invoiceNo, PO_MAX_BYTES, poFields, quoteInput, quoteNo, reference, reminderMail, revision, safeName, sha256Hex, sniffMime, text } from './validate.ts';
import { money, q2cPdf } from './q2c-pdf.ts';
import { deliverErp, Deps, sendDocumentEmails, Settings } from './delivery.ts';
import { callbackEvent, corporatePaymobConfig, createInvoiceIntention } from './paymob.ts';

const ALLOWED_ORIGINS = new Set(['https://dev.omsaze.com', 'https://preview.omsaze.com']);
const PO_BUCKET = 'corporate-po';
const isoDate = (v: unknown, field: string) => {
  const t = String(v ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(t + 'T00:00:00Z'))) throw new Bad(`${field} must be a date (YYYY-MM-DD)`);
  return t;
};
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function adminOk(raw: string | null): Promise<boolean> {
  if (!raw || raw.length > 600) return false;
  const [encoded, sig, ...extra] = raw.split('.');
  if (extra.length || !encoded || !sig) return false;
  if (!timingSafeEqual(sig, await verificationHash(await resolveVerificationSecret(), TOKEN_SCOPE, encoded))) return false;
  try {
    const p = JSON.parse(unb64(encoded));
    return p?.v === 1 && p.scope === TOKEN_SCOPE && p.email === ADMIN_EMAIL && Number.isSafeInteger(p.exp) && p.exp * 1000 > Date.now();
  } catch { return false; }
}

/** Refusals written for people pass through; anything else becomes a generic message. */
export function friendly(m: string): string {
  const clean = m.replace(/^.*?ERROR:\s*/, '');
  if (/required|Unknown|must|cannot|already|only|Only|No |not |Maximum|newer revision|expired|locked|checks failed|more than|is (draft|sent|countered|accepted|declined|withdrawn|expired|paid|void|approved|rejected|submitted)|belong|under review|has payments|Exchange rate|questions|enabled|range|between|whole minor|exceptions are open|Choose a period|differs|being prepared|Online payment|closed|booked|open invitation|paid seat|Too many|reason|override|delivered|Invitation|Staff|staff|note is/.test(clean)) return clean;
  return 'The action could not be completed.';
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  const browser = ALLOWED_ORIGINS.has(origin);
  const cors: Record<string, string> = browser ? {
    'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type,x-omsaze-admin-token,x-omsaze-company-token', 'access-control-max-age': '600',
    'access-control-expose-headers': 'content-disposition',
  } : {};
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', vary: 'origin', ...cors },
  });
  if (req.method === 'OPTIONS') return new Response(null, { status: browser ? 204 : 403, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);

  try {
    requireStaging();
    const sb = stagingDb();
    const rpc = async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw new Bad(friendly(String(error.message ?? '')));
      return data;
    };
    const pdfReply = async (doc: Record<string, any>) => {
      const bytes = await q2cPdf(doc);
      const no = doc.kind === 'quotation' ? `${doc.quotation.quote_no}-R${doc.quotation.revision}` : doc.invoice.invoice_no;
      return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="OMSAZE-${no}.pdf"`,
        'cache-control': 'no-store', vary: 'origin', ...cors } });
    };

    // ---------------- delivery workers (emails with PDF, ERP) shared by the jobs and the admin "send now" button
    const rawRpc = async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw new Error(String(error.message ?? 'database error'));
      return data;
    };
    const deliver = async () => {
      const deps: Deps = { rpc: rawRpc, fetch, env: (n) => Deno.env.get(n),
        pdf: async (kind, no, rev) => { const doc = await rawRpc('q2c_document', { p_kind: kind, p_no: no, p_revision: rev }); return { doc, bytes: await q2cPdf(doc) }; } };
      const s = (await rawRpc('q2c_settings_get', {})) as Settings;
      return { email: await sendDocumentEmails(deps, s, money), erp: await deliverErp(deps, s) };
    };

    // ---------------- Paymob callback (OMS-DEV-095): signed server-to-server call, no browser origin
    if (new URL(req.url).searchParams.get('paymob') === 'callback') {
      const c = corporatePaymobConfig((n) => Deno.env.get(n));
      if (!c.enabled || !c.configured) return reply({ error: 'Payments disabled' }, 503);
      let ev;
      try { ev = await callbackEvent(c, await req.text(), new URL(req.url).searchParams.get('hmac')); }
      catch (e) { return reply({ error: (e as Error).message }, (e as { status?: number }).status ?? 400); }
      const state = await rawRpc('q2c_checkout_event', ev);
      if (state === 'paid') { try { await deliver(); } catch { /* the 15-minute job sends the confirmation */ } }
      return reply({ ok: state !== 'conflict', state }, state === 'conflict' ? 409 : 200);
    }

    // ---------------- scheduled jobs (no browser)
    const cron = req.headers.get('x-omsaze-cron-secret');
    if (cron !== null) {
      const secret = Deno.env.get('Q2C_CRON_SECRET') ?? '';
      if (secret.length < 32 || !timingSafeEqual(cron, secret)) return reply({ error: 'Not allowed' }, 401);
      const job = await req.json().then((j) => j?.job).catch(() => 'daily');
      if (job === 'delivery') return reply({ job, ...(await deliver()) });
      if (job !== 'daily') return reply({ error: 'Unknown job' }, 400);
      const expired = await rpc('q2c_expire_quotations', {});
      const invitesExpired = await rawRpc('q2c_invites_expire', {}).catch(() => null);   // OMS-MND-261201-23 (null before 202611300030)
      const queued = await rpc('q2c_reminders_enqueue', { p_today: null });
      const claimed = (await rpc('q2c_reminder_claim', { p_limit: 25 })) as Record<string, any>[];
      const key = Deno.env.get('RESEND_API_KEY'); const from = Deno.env.get('OMSAZE_VERIFICATION_FROM');
      let sent = 0, failed = 0;
      for (const r of claimed) {
        let ok = false, providerId: string | null = null, err: string | null = null;
        try {
          if (!key || !from) throw new Error('Mail sender is not configured');
          if (!r.to) throw new Error('No billing email');
          const m = reminderMail({ stage: r.stage, invoice_no: r.invoice_no, company_name: r.company_name, due_date: String(r.due_date),
                                   amount: money(r.outstanding_minor, r.currency), language: r.language });
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            // the idempotency key makes a retry after a lost response a no-op at the provider: one mail per invoice and stage
            headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'idempotency-key': `omsaze-q2c-${r.invoice_no}-${r.stage}` },
            body: JSON.stringify({ from, to: [r.to], subject: m.subject, html: m.html }), signal: AbortSignal.timeout(12000),
          });
          ok = res.ok; const j = await res.json().catch(() => ({}));
          providerId = j?.id ?? null; if (!ok) err = `HTTP ${res.status}`;
        } catch (e) { err = String((e as Error).message ?? e).slice(0, 300); }
        await rpc('q2c_reminder_done', { p_id: r.reminder_id, p_ok: ok, p_provider_id: providerId, p_error: err });
        ok ? sent++ : failed++;
      }
      return reply({ job, expired, invitesExpired, reminders: { queued, claimed: claimed.length, sent, failed }, ...(await deliver()) });
    }

    if (!browser) return reply({ error: 'Origin not permitted' }, 403);
    const companyToken = req.headers.get('x-omsaze-company-token');
    const ctype = req.headers.get('content-type') ?? '';

    // ---------------- company: purchase order upload (multipart)
    if (companyToken && ctype.startsWith('multipart/form-data')) {
      if (Number(req.headers.get('content-length') ?? 0) > PO_MAX_BYTES + 64 * 1024) return reply({ error: 'File is larger than 10 MB' }, 413);
      if (!/^[0-9a-f]{64}$/.test(companyToken)) return reply({ error: 'Sign-in required or expired.' }, 401);
      const form = await req.formData();
      const file = form.get('file');
      if (!(file instanceof File)) throw new Bad('Attach the purchase order file');
      if (file.size < 1 || file.size > PO_MAX_BYTES) throw new Bad('File must be up to 10 MB');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mime = sniffMime(bytes);
      if (!mime) throw new Bad('Only PDF, PNG or JPEG files are accepted');
      const fields: Record<string, string> = {};
      for (const k of ['quote_no', 'po_number', 'po_date', 'amount_minor', 'currency']) fields[k] = String(form.get(k) ?? '');
      const qn = quoteNo(fields.quote_no);
      const f = poFields(fields);
      const cid = await rpc('corporate_company_for_token', { p_token: companyToken });
      if (!cid) return reply({ error: 'Sign-in required or expired.' }, 401);
      const path = `po/${cid}/${crypto.randomUUID().slice(0, 8)}-${safeName(file.name)}`;
      const up = await sb.storage.from(PO_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
      if (up.error) throw new Error('storage: ' + up.error.message);
      try {
        const res = await rpc('corporate_po_submit', { p_token: companyToken, p_quote_no: qn, p: { ...f, file_path: path, file_name: safeName(file.name),
          file_mime: mime, file_size: bytes.length, file_sha256: await sha256Hex(bytes) } });
        return reply(res);
      } catch (e) { await sb.storage.from(PO_BUCKET).remove([path]); throw e; }
    }

    const raw = await req.text();
    if (raw.length > 16384) return reply({ error: 'Request too large' }, 413);
    let b: Record<string, any>;
    try { b = raw ? JSON.parse(raw) : {}; } catch { return reply({ error: 'Invalid request' }, 400); }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return reply({ error: 'Invalid request' }, 400);

    // ---------------- candidate page (OMS-MND-261201-23): what an invitation code is for; no token, nothing else is shown
    if (!companyToken && b.action === 'inviteLookup') {
      const code = String(b.code ?? '').trim().toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) throw new Bad('Invitation code must be 10 letters and digits');
      const inv = await rpc('corporate_invite_lookup', { p_code: code });
      return inv ? reply(inv) : reply({ error: 'Unknown invitation code' }, 404);
    }

    // ---------------- company actions
    if (companyToken) {
      if (!/^[0-9a-f]{64}$/.test(companyToken)) return reply({ error: 'Sign-in required or expired.' }, 401);
      const t = { p_token: companyToken };
      switch (b.action) {
        case 'view': return reply(await rpc('corporate_q2c_view', t));
        case 'answer': return reply(await rpc('corporate_clarification_answer', { ...t, p_reference: reference(b.reference), p_question: id(b.question, 'Question'), p_answer: text(b.answer, 4000, 'Answer') }));
        case 'counter': return reply(await rpc('corporate_quote_counter', { ...t, p_quote_no: quoteNo(b.quote_no), p: counterInput(b) }));
        case 'accept': return reply(await rpc('corporate_quote_accept', { ...t, p_quote_no: quoteNo(b.quote_no), p_revision: revision(b.revision),
          p_signer_name: text(b.signer_name, 120, 'Name'), p_signer_title: text(b.signer_title, 120, 'Title', false) }));
        case 'decline': return reply(await rpc('corporate_quote_decline', { ...t, p_quote_no: quoteNo(b.quote_no), p_revision: revision(b.revision), p_reason: text(b.reason, 500, 'Reason', false) }));
        case 'payInvoice': {   // OMS-DEV-095: start (or reuse) the online payment of an invoice
          const c = corporatePaymobConfig((n) => Deno.env.get(n));
          if (!c.enabled || !c.configured) return reply({ error: 'Online payment is not enabled yet.' }, 503);
          const s = await rpc('corporate_invoice_checkout_start', { ...t, p_invoice_no: invoiceNo(b.invoice_no) });
          if (s.reuse) return reply({ checkoutUrl: s.checkout_url, amountEgpCents: s.amount_egp_cents, reused: true, mode: 'sandbox' });
          try {
            const it = await createInvoiceIntention(c, s, origin);
            const a = await rpc('q2c_checkout_attach', { p_id: s.checkout_id, p_order: it.orderId, p_integration: c.integration, p_url: it.url });
            return reply({ checkoutUrl: a.checkout_url, amountEgpCents: a.amount_egp_cents, reused: false, mode: 'sandbox' });
          } catch (e) {
            await rawRpc('q2c_checkout_fail', { p_id: s.checkout_id, p_error: String((e as Error).message ?? e) }).catch(() => {});
            return reply({ error: 'Online payment could not be started. Please try again later.' }, 502);
          }
        }
        // ---- OMS-MND-261201-22/23 service request lifecycle
        case 'srView': return reply(await rpc('corporate_sr_view', t));
        case 'message': return reply(await rpc('corporate_message_post', { ...t, p_reference: reference(b.reference), p_body: text(b.body, 4000, 'Message') }));
        case 'assessments': return reply(await rpc('corporate_assessments_view', t));
        case 'invite': return reply(await rpc('corporate_invite_candidate', { ...t, p_item: itemCode(b.item), p_name: text(b.name, 120, 'Candidate name'),
          p_email: email(b.email, 'Candidate email'), p_language: b.language === 'ar' ? 'ar' : 'en' }));
        case 'inviteCancel': return reply(await rpc('corporate_invite_cancel', { ...t, p_code: inviteCode(b.code) }));
        case 'checkoutStatus': return reply(await rpc('corporate_invoice_checkout_status', { ...t, p_invoice_no: invoiceNo(b.invoice_no) }));
        case 'pdf': {
          const kind = b.kind === 'invoice' ? 'invoice' : 'quotation';
          return await pdfReply(await rpc('corporate_document', { ...t, p_kind: kind, p_no: kind === 'invoice' ? invoiceNo(b.no) : quoteNo(b.no),
            p_revision: b.revision === undefined ? null : revision(b.revision) }));
        }
      }
      return reply({ error: 'Unknown action' }, 400);
    }

    // ---------------- administrator actions
    if (!await adminOk(req.headers.get('x-omsaze-admin-token'))) return reply({ error: 'Sign-in required or expired.' }, 401);
    const by = ADMIN_EMAIL;
    switch (b.action) {
      case 'overview': {
        const ov = await sb.rpc('q2c_admin_overview');
        if (ov.error) return reply({ available: false, error: 'Quotation-to-cash is not available yet (database change not applied).' }, 503);
        const audit = await sb.from('corporate_q2c_audit').select('entity,entity_no,action,detail,changed_by,changed_at').order('changed_at', { ascending: false }).limit(150);
        return reply({ available: true, ...ov.data, audit: audit.data ?? [], serverNow: new Date().toISOString() });
      }
      case 'ask': return reply(await rpc('q2c_clarification_ask', { p_reference: reference(b.reference), p_question: text(b.question, 4000, 'Question'), p_by: by }));
      case 'quoteCreate': return reply(await rpc('q2c_quote_create', { p_reference: reference(b.reference), p: quoteInput(b, false), p_by: by }));
      case 'quoteRevise': return reply(await rpc('q2c_quote_revise', { p_quote_no: quoteNo(b.quote_no), p: quoteInput(b, true), p_by: by }));
      case 'quoteSend': return reply(await rpc('q2c_quote_send', { p_quote_no: quoteNo(b.quote_no), p_by: by }));
      case 'quoteWithdraw': return reply(await rpc('q2c_quote_withdraw', { p_quote_no: quoteNo(b.quote_no), p_by: by, p_note: text(b.note, 500, 'Note', false) }));
      case 'counterRespond': {
        if (b.decision !== 'accept' && b.decision !== 'reject') throw new Bad('Decision must be accept or reject');
        return reply(await rpc('q2c_counter_respond', { p_quote_no: quoteNo(b.quote_no), p_decision: b.decision, p_note: text(b.note, 1000, 'Note', false), p_by: by }));
      }
      case 'poReview': {
        if (b.decision !== 'approve' && b.decision !== 'reject') throw new Bad('Decision must be approve or reject');
        return reply(await rpc('q2c_po_review', { p_po: id(b.po_id, 'PO'), p_decision: b.decision, p_note: text(b.note, 1000, 'Note', false), p_by: by, p_override: b.override === true }));
      }
      case 'poFile': {
        const { data, error } = await sb.from('corporate_purchase_orders').select('file_path').eq('id', id(b.po_id, 'PO')).single();
        if (error || !data) throw new Bad('Unknown purchase order');
        const s = await sb.storage.from(PO_BUCKET).createSignedUrl(data.file_path, 120);
        if (s.error) throw new Error('storage: ' + s.error.message);
        return reply({ url: s.data.signedUrl, expires_in: 120 });
      }
      case 'invoiceIssue': return reply(await rpc('q2c_invoice_issue', { p_quote_no: quoteNo(b.quote_no), p_by: by, p_po_waiver_note: text(b.po_waiver_note, 500, 'PO waiver note', false) }));
      case 'paymentRecord': {
        if (!['bank_transfer', 'paymob', 'cheque', 'cash', 'other'].includes(b.method)) throw new Bad('Unknown payment method');
        const at = text(b.received_at, 40, 'Received date')!;
        if (Number.isNaN(Date.parse(at))) throw new Bad('Received date is not a date');
        return reply(await rpc('q2c_invoice_record_payment', { p_invoice_no: invoiceNo(b.invoice_no), p_amount_minor: id(b.amount_minor, 'Amount'),
          p_method: b.method, p_ref: text(b.payment_ref, 120, 'Payment reference'), p_received_at: at, p_by: by }));
      }
      case 'invoiceVoid': return reply(await rpc('q2c_invoice_void', { p_invoice_no: invoiceNo(b.invoice_no), p_reason: text(b.reason, 500, 'Reason'), p_by: by }));
      case 'collectionNote': {
        const d = text(b.promised_date, 10, 'Promised date', false);
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Bad('Promised date must be YYYY-MM-DD');
        return reply(await rpc('q2c_collection_note', { p_invoice_no: invoiceNo(b.invoice_no), p_note: text(b.note, 2000, 'Note'), p_promised_date: d, p_by: by }));
      }
      // ---- OMS-DEV-098 reconciliation (OMS-MND-261130-37)
      case 'reconciliation': {
        const from = isoDate(b.from, 'From'), to = isoDate(b.to, 'To');
        return reply({ report: await rpc('q2c_reconciliation', { p_from: from, p_to: to }), overview: await rpc('q2c_reconciliation_overview', {}) });
      }
      case 'bankImport': {
        if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > 500) throw new Bad('Add between 1 and 500 statement lines');
        const lines = b.lines.map((l: Record<string, unknown>, i: number) => {
          const amount = String(l?.amount_minor ?? '');
          if (!/^[0-9]{1,12}$/.test(amount)) throw new Bad(`Line ${i + 1}: amount must be digits only, in minor units`);
          const cur = String(l?.currency ?? '').toUpperCase();
          if (!/^[A-Z]{3}$/.test(cur)) throw new Bad(`Line ${i + 1}: currency must be 3 letters`);
          return { value_date: isoDate(l?.value_date, `Line ${i + 1} date`), amount_minor: amount, currency: cur,
                   bank_ref: text(l?.bank_ref, 120, `Line ${i + 1} reference`), description: text(l?.description, 300, 'Description', false) ?? null,
                   account: /^[a-z0-9_-]{2,30}$/.test(String(l?.account ?? '')) ? l.account : 'main' };
        });
        return reply(await rpc('q2c_bank_lines_import', { p_lines: lines, p_by: by }));
      }
      case 'bankMatch': return reply(await rpc('q2c_bank_match', { p_line: id(b.line, 'Statement line'), p_payment: id(b.payment, 'Payment'), p_by: by }));
      case 'bankUnmatch': return reply(await rpc('q2c_bank_unmatch', { p_line: id(b.line, 'Statement line'), p_by: by, p_note: text(b.note, 300, 'Note') }));
      case 'bankIgnore': return reply(await rpc('q2c_bank_ignore', { p_line: id(b.line, 'Statement line'), p_by: by, p_note: text(b.note, 300, 'Note') }));
      case 'reconSignOff': return reply(await rpc('q2c_reconciliation_sign_off', { p_from: isoDate(b.from, 'From'), p_to: isoDate(b.to, 'To'), p_by: by,
        p_note: text(b.note, 1000, 'Note', false) ?? null }));
      case 'reconExport': return reply(await rpc('q2c_reconciliation_export', { p_run: id(b.run, 'Run') }));
      // ---- OMS-MND-261201-21..28 service request lifecycle
      case 'srDashboard': return reply(await rpc('q2c_sr_dashboard', {}));
      case 'srDetail': return reply(await rpc('q2c_sr_detail', { p_reference: reference(b.reference) }));
      case 'staffSet': {
        if (!['admin', 'sales', 'finance', 'delivery'].includes(b.role)) throw new Bad('Staff role must be admin, sales, finance or delivery');
        return reply(await rpc('q2c_staff_set', { p: { email: email(b.email, 'Staff email'), name: text(b.name, 120, 'Name'), role: b.role, active: b.active !== false }, p_by: by }));
      }
      case 'assign': return reply(await rpc('q2c_request_assign', { p_reference: reference(b.reference),
        p_assignee: b.assignee ? email(b.assignee, 'Staff email') : null, p_by: by, p_note: text(b.note, 500, 'Note', false) ?? null }));
      case 'message': return reply(await rpc('q2c_message_post', { p_reference: reference(b.reference), p_body: text(b.body, 4000, 'Message'), p_by: by }));
      case 'markDelivered': return reply(await rpc('q2c_request_mark_delivered', { p_reference: reference(b.reference), p_by: by, p_note: text(b.note, 500, 'Delivery note') }));
      case 'reconcileRequest': return reply(await rpc('q2c_request_reconcile', { p_reference: reference(b.reference) }));
      case 'close': return reply(await rpc('q2c_request_close', { p_reference: reference(b.reference), p_by: by, p_note: text(b.note, 500, 'Note', false) ?? null,
        p_override: b.override === true }));
      case 'reopen': return reply(await rpc('q2c_request_reopen', { p_reference: reference(b.reference), p_by: by, p_reason: text(b.reason, 500, 'Reason') }));
      case 'delivery': return reply(await rpc('q2c_delivery_overview', {}));
      case 'deliverNow': return reply(await deliver());
      case 'settingsSet': {
        if (!b.settings || typeof b.settings !== 'object' || Array.isArray(b.settings)) throw new Bad('Settings must be an object');
        return reply(await rpc('q2c_settings_set', { p: b.settings, p_by: by }));
      }
      case 'emailRequeue': return reply(await rpc('q2c_email_requeue', { p_id: id(b.id, 'Email'), p_by: by, p_to_email: text(b.to_email, 200, 'Email address', false) }));
      case 'erpRequeue': return reply(await rpc('q2c_erp_requeue', { p_id: id(b.id, 'ERP message'), p_by: by }));
      case 'pdf': {
        const kind = b.kind === 'invoice' ? 'invoice' : 'quotation';
        return await pdfReply(await rpc('q2c_document', { p_kind: kind, p_no: kind === 'invoice' ? invoiceNo(b.no) : quoteNo(b.no),
          p_revision: b.revision === undefined ? null : revision(b.revision) }));
      }
    }
    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    if (e instanceof Bad) return reply({ error: e.message }, 400);
    console.error('corporate-q2c', e);
    return reply({ error: 'The action could not be completed.' }, 500);
  }
});
