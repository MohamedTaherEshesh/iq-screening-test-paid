// Q2C round 2 (202611300012): quotation/invoice emails and ERP delivery workers.
// The database decides what is due, counts attempts, schedules retries and writes the audit log; this module only sends.
// Everything outside (database, PDF renderer, HTTP, secrets, clock) is passed in, so the workers are tested without a network.

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<any>;
export interface Deps {
  rpc: Rpc;
  fetch: typeof fetch;
  env: (name: string) => string | undefined;
  pdf: (kind: 'quotation' | 'invoice', no: string, revision: number | null) => Promise<{ bytes: Uint8Array; doc: Record<string, any> }>;
  now?: () => number;
}

/** 2xx = sent; 408/425/429 and 5xx/network = try again later; any other 4xx = the receiver refused for good. */
export function classify(status: number): 'ok' | 'retry' | 'permanent' {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 408 || status === 425 || status === 429 || status >= 500) return 'retry';
  return 'permanent';
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Email text (English first, Arabic below) for a sent quotation or an issued invoice. Amounts arrive formatted. */
export function documentMail(kind: 'quotation_sent' | 'invoice_issued', d: { no: string; company: string; amount: string; date: string; language: string }) {
  const q = kind === 'quotation_sent';
  const subject = q ? `OMSAZE quotation ${d.no}` : `OMSAZE invoice ${d.no}`;
  const subjectAr = q ? `عرض سعر من OMSAZE رقم ${d.no}` : `فاتورة OMSAZE رقم ${d.no}`;
  const en = q
    ? `Please find attached our quotation <b>${esc(d.no)}</b> for <b>${esc(d.amount)}</b>, valid until ${esc(d.date)}. You can accept it, ask for changes or decline it from your company page on omsaze.com.`
    : `Please find attached invoice <b>${esc(d.no)}</b> for <b>${esc(d.amount)}</b>, due on ${esc(d.date)}. Payment details are on the invoice.`;
  const ar = q
    ? `مرفق عرض السعر <b>${esc(d.no)}</b> بمبلغ <b>${esc(d.amount)}</b>، وهو ساري حتى ${esc(d.date)}. يمكنكم قبوله أو طلب تعديل أو رفضه من صفحة شركتكم على omsaze.com.`
    : `مرفق الفاتورة <b>${esc(d.no)}</b> بمبلغ <b>${esc(d.amount)}</b>، وتستحق في ${esc(d.date)}. بيانات السداد موجودة في الفاتورة.`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;max-width:560px">
<p>Dear ${esc(d.company)},</p><p>${en}</p>
<hr style="border:0;border-top:1px solid #d7b56d"><div dir="rtl" style="text-align:right"><p>السادة ${esc(d.company)}،</p><p>${ar}</p></div>
<p style="color:#5b6b7b">OMSAZE Customer Service Team<br>فريق خدمة عملاء OMSAZE</p></div>`;
  return { subject: d.language === 'ar' ? `${subjectAr} | ${subject}` : subject, html };
}

/** OMS-DEV-083 (OMS-MND-261130-35): acknowledgment of a new service request, English and Arabic in one email (company language first). */
export function requestMail(d: { reference: string; company: string; created_at: string; service_en: string; service_ar: string; total: number;
  lines: { name_en: string; name_ar: string; qty: number }[] }, language: string) {
  const date = String(d.created_at ?? '').slice(0, 10);
  const rowsEn = d.lines.map((l) => `<tr><td style="padding:4px 8px;border-bottom:1px solid #eee">${esc(l.name_en)}</td><td style="padding:4px 8px;border-bottom:1px solid #eee;text-align:right">${esc(l.qty)}</td></tr>`).join('');
  const rowsAr = d.lines.map((l) => `<tr><td style="padding:4px 8px;border-bottom:1px solid #eee">${esc(l.name_ar)}</td><td style="padding:4px 8px;border-bottom:1px solid #eee;text-align:left">${esc(l.qty)}</td></tr>`).join('');
  const en = `<div dir="ltr" style="text-align:left"><p>Dear ${esc(d.company)},</p>
<p>Thank you. We received your service request <b>${esc(d.reference)}</b> on ${esc(date)} for <b>${esc(d.service_en)}</b> (${esc(d.total)} in total).</p>
<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th style="text-align:left;padding:4px 8px">Item</th><th style="text-align:right;padding:4px 8px">Quantity</th></tr>${rowsEn}</table>
<p>Our team will review it and contact you within 2 working days. You can follow its status on your company page on omsaze.com. Please keep the reference ${esc(d.reference)} for any question.</p></div>`;
  const ar = `<div dir="rtl" style="text-align:right"><p>السادة ${esc(d.company)}،</p>
<p>شكرا لكم. استلمنا طلب الخدمة رقم <b>${esc(d.reference)}</b> بتاريخ ${esc(date)} لخدمة <b>${esc(d.service_ar)}</b> (الإجمالي ${esc(d.total)}).</p>
<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th style="text-align:right;padding:4px 8px">البند</th><th style="text-align:left;padding:4px 8px">الكمية</th></tr>${rowsAr}</table>
<p>سيراجع فريقنا الطلب ويتواصل معكم خلال يومي عمل. يمكنكم متابعة حالة الطلب من صفحة شركتكم على omsaze.com. يرجى الاحتفاظ بالرقم ${esc(d.reference)} لأي استفسار.</p></div>`;
  const sep = '<hr style="border:0;border-top:1px solid #d7b56d">';
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;max-width:560px">${language === 'ar' ? ar + sep + en : en + sep + ar}
<p style="color:#5b6b7b">OMSAZE Customer Service Team<br>فريق خدمة عملاء OMSAZE</p></div>`;
  const subject = `OMSAZE: we received your service request ${d.reference}`, subjectAr = `OMSAZE: استلمنا طلب الخدمة ${d.reference}`;
  return { subject: language === 'ar' ? `${subjectAr} | ${subject}` : `${subject} | ${subjectAr}`, html };
}

/** OMS-DEV-095 (OMS-MND-261130-36): payment confirmation (any method), English and Arabic, company language first. */
export function paymentMail(d: { invoice_no: string; company: string; amount: string; outstanding: string; method: string; payment_ref: string; date: string; paid_in_full: boolean }, language: string) {
  const methodEn: Record<string, string> = { paymob: 'online card payment (Paymob)', bank_transfer: 'bank transfer', cheque: 'cheque', cash: 'cash', other: 'payment' };
  const methodAr: Record<string, string> = { paymob: 'دفع إلكتروني بالبطاقة (Paymob)', bank_transfer: 'تحويل بنكي', cheque: 'شيك', cash: 'نقدا', other: 'دفعة' };
  const en = `<div dir="ltr" style="text-align:left"><p>Dear ${esc(d.company)},</p>
<p>We confirm that we received <b>${esc(d.amount)}</b> by ${esc(methodEn[d.method] ?? 'payment')} on ${esc(d.date)} for invoice <b>${esc(d.invoice_no)}</b> (reference ${esc(d.payment_ref)}).</p>
<p>${d.paid_in_full ? 'The invoice is now paid in full. Thank you.' : `Amount still outstanding: <b>${esc(d.outstanding)}</b>.`}</p></div>`;
  const ar = `<div dir="rtl" style="text-align:right"><p>السادة ${esc(d.company)}،</p>
<p>نؤكد استلام مبلغ <b>${esc(d.amount)}</b> عن طريق ${esc(methodAr[d.method] ?? 'دفعة')} بتاريخ ${esc(d.date)} للفاتورة <b>${esc(d.invoice_no)}</b> (المرجع ${esc(d.payment_ref)}).</p>
<p>${d.paid_in_full ? 'تم سداد الفاتورة بالكامل. شكرا لكم.' : `المبلغ المتبقي: <b>${esc(d.outstanding)}</b>.`}</p></div>`;
  const sep = '<hr style="border:0;border-top:1px solid #d7b56d">';
  const html = `<div style="font-family:Arial,sans-serif;color:#1d2939;max-width:560px">${language === 'ar' ? ar + sep + en : en + sep + ar}
<p style="color:#5b6b7b">OMSAZE Finance Team<br>فريق المالية في OMSAZE</p></div>`;
  const subject = `OMSAZE: payment received for invoice ${d.invoice_no}`, subjectAr = `OMSAZE: استلام دفعة للفاتورة ${d.invoice_no}`;
  return { subject: language === 'ar' ? `${subjectAr} | ${subject}` : `${subject} | ${subjectAr}`, html };
}

export interface Settings { email_enabled: boolean; email_reply_to: string | null; email_bcc: string | null;
  erp_mode: 'internal' | 'webhook' | 'off'; erp_url: string | null; erp_auth: 'hmac_sha256' | 'bearer'; erp_secret_name: string; erp_timeout_ms: number }

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return [...sig].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Send due quotation/invoice emails with the PDF attached, and service request acknowledgments (no attachment). Returns counts; every outcome is recorded by q2c_email_done. */
export async function sendDocumentEmails(deps: Deps, s: Settings, money: (minor: number, cur: string) => string, limit = 10) {
  const out = { claimed: 0, sent: 0, retry: 0, dead: 0, held: false };
  if (!s.email_enabled) { out.held = true; return out; }
  const rows = (await deps.rpc('q2c_email_claim', { p_limit: limit })) as Record<string, any>[] ?? [];
  out.claimed = rows.length;
  const key = deps.env('RESEND_API_KEY'), from = deps.env('OMSAZE_VERIFICATION_FROM');
  for (const r of rows) {
    let ok = false, permanent = false, providerId: string | null = null, err: string | null = null;
    try {
      if (!key || !from) throw new Error('Mail sender is not configured (RESEND_API_KEY / OMSAZE_VERIFICATION_FROM)');
      let body: Record<string, unknown>;
      if (r.kind === 'request_received') {
        // OMS-DEV-083: no attachment; the content is read from the request at send time
        const doc = await deps.rpc('q2c_request_ack_doc', { p_ref: r.doc_no });
        if (!doc) throw new Error('Service request not found');
        const m = requestMail(doc, r.language);
        body = { from, to: [r.to_email], subject: m.subject, html: m.html };
      } else if (r.kind === 'payment_received') {
        const doc = await deps.rpc('q2c_payment_mail_doc', { p_doc_no: r.doc_no });
        if (!doc) throw new Error('Payment not found');
        const m = paymentMail({ invoice_no: doc.invoice_no, company: doc.company ?? '', amount: money(doc.amount_minor, doc.currency),
          outstanding: money(doc.total_minor - doc.paid_minor, doc.currency), method: doc.method, payment_ref: doc.payment_ref,
          date: String(doc.received_at).slice(0, 10), paid_in_full: doc.invoice_status === 'paid' }, r.language);
        body = { from, to: [r.to_email], subject: m.subject, html: m.html };
      } else {
        const isQ = r.kind === 'quotation_sent';
        const { bytes, doc } = await deps.pdf(isQ ? 'quotation' : 'invoice', isQ ? r.quote_no : r.invoice_no, isQ ? r.revision : null);
        const company = doc.company?.company_name ?? doc.invoice?.bill_to?.company_name ?? '';
        const m = isQ
          ? documentMail('quotation_sent', { no: r.doc_no, company, amount: money(doc.quotation.total_minor, doc.quotation.currency),
              date: String(doc.quotation.valid_until).slice(0, 10), language: r.language })
          : documentMail('invoice_issued', { no: r.doc_no, company, amount: money(doc.invoice.total_minor, doc.invoice.currency),
              date: String(doc.invoice.due_date).slice(0, 10), language: r.language });
        body = { from, to: [r.to_email], subject: m.subject, html: m.html,
          attachments: [{ filename: `OMSAZE-${r.doc_no}.pdf`, content: b64(bytes) }] };
      }
      if (s.email_reply_to) body.reply_to = s.email_reply_to;
      if (s.email_bcc) body.bcc = [s.email_bcc];
      const res = await deps.fetch('https://api.resend.com/emails', {
        method: 'POST',
        // same key on every retry: if a response was lost, the provider does not send a second copy
        headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'idempotency-key': `omsaze-q2c-mail-${r.kind}-${r.doc_no}-${r.id}` },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      const verdict = classify(res.status);
      const j = await res.json().catch(() => ({}));
      ok = verdict === 'ok'; permanent = verdict === 'permanent';
      providerId = j?.id ?? null;
      if (!ok) err = `HTTP ${res.status}${j?.message ? ': ' + String(j.message).slice(0, 200) : ''}`;
    } catch (e) { err = String((e as Error).message ?? e).slice(0, 300); }
    const d = await deps.rpc('q2c_email_done', { p_id: r.id, p_ok: ok, p_provider_id: providerId, p_error: err, p_permanent: permanent });
    if (ok) out.sent++; else if (d?.status === 'dead') out.dead++; else out.retry++;
  }
  return out;
}

/** Deliver due ERP messages to the configured destination. */
export async function deliverErp(deps: Deps, s: Settings, limit = 20) {
  const out = { mode: s.erp_mode, claimed: 0, sent: 0, retry: 0, dead: 0 };
  if (s.erp_mode === 'off') return out;
  const rows = (await deps.rpc('q2c_erp_claim', { p_limit: limit })) as Record<string, any>[] ?? [];
  out.claimed = rows.length;
  for (const o of rows) {
    let ok = false, permanent = false, ref: string | null = null, err: string | null = null;
    try {
      if (s.erp_mode === 'internal') {
        ref = await deps.rpc('q2c_erp_post_internal', { p_id: o.id });
        ok = true;
      } else {
        if (!s.erp_url) throw new Error('ERP address is not set');
        // only secrets named Q2C_* can be used (also enforced by the settings table), so no other secret can be sent out
        if (!/^Q2C_[A-Z0-9_]{2,40}$/.test(s.erp_secret_name)) throw new Error('ERP secret name is not allowed');
        const secret = deps.env(s.erp_secret_name) ?? '';
        if (secret.length < 32) throw new Error(`ERP secret ${s.erp_secret_name} is not set (needs 32+ characters)`);
        const body = JSON.stringify({ id: o.id, kind: o.kind, doc_no: o.doc_no, attempt: o.attempts, payload: o.payload });
        const ts = String(Math.floor((deps.now?.() ?? Date.now()) / 1000));
        const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': 'omsaze-q2c/1',
          'idempotency-key': `omsaze-erp-${o.kind}-${o.doc_no}`, 'x-omsaze-timestamp': ts };
        if (s.erp_auth === 'bearer') headers.authorization = 'Bearer ' + secret;
        else headers['x-omsaze-signature'] = 'sha256=' + await hmacHex(secret, `${ts}.${body}`);
        const res = await deps.fetch(s.erp_url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(s.erp_timeout_ms) });
        const verdict = classify(res.status);
        const j = await res.json().catch(() => ({}));
        ok = verdict === 'ok'; permanent = verdict === 'permanent';
        ref = ok ? String(j?.erp_ref ?? j?.id ?? res.headers.get('x-erp-ref') ?? 'accepted').slice(0, 120) : null;
        if (!ok) err = `HTTP ${res.status}${j?.error ? ': ' + String(j.error).slice(0, 200) : ''}`;
      }
    } catch (e) { err = String((e as Error).message ?? e).replace(/^.*ERROR:\s*/, '').slice(0, 300); }
    const d = await deps.rpc('q2c_erp_done', { p_id: o.id, p_ok: ok, p_erp_ref: ref, p_error: err, p_permanent: permanent });
    if (ok) out.sent++; else if (d?.status === 'dead') out.dead++; else out.retry++;
  }
  return out;
}
