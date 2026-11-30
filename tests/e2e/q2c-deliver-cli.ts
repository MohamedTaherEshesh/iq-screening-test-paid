// Local e2e helper: run the corporate-q2c delivery workers once against a DISPOSABLE database (PGURL), with a fake Resend
// that accepts every email. Prints the worker result plus what Resend received. Never point PGURL at omsaze-staging.
import { deliverErp, sendDocumentEmails, type Settings } from '../../supabase/functions/corporate-q2c/delivery.ts';
import { money, q2cPdf } from '../../supabase/functions/corporate-q2c/q2c-pdf.ts';
import pg from 'npm:pg@8.13.1';
const url = Deno.env.get('PGURL')!;
if (/supabase\.co|cbklbucvidcutshhmwjy/.test(url)) throw new Error('refusing a hosted database');
const c = new pg.Client({ connectionString: url }); await c.connect();
const setof = new Map<string, boolean>();
const rpc = async (fn: string, args: Record<string, unknown>) => {
  if (!setof.has(fn)) setof.set(fn, (await c.query('select bool_or(proretset) r from pg_proc where proname = $1', [fn])).rows[0].r);
  const k = Object.keys(args), call = `public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')})`;
  const v = k.map((x) => (args[x] !== null && typeof args[x] === 'object') ? JSON.stringify(args[x]) : args[x]);
  return (await c.query(setof.get(fn) ? `select coalesce(jsonb_agg(to_jsonb(x)), '[]') v from ${call} x` : `select ${call} v`, v)).rows[0].v;
};
const mails: { to: string[]; subject: string; attachment: string; bytes: number }[] = [];
const fakeFetch = (async (_u: string, init: RequestInit) => {
  const b = JSON.parse(String(init.body));
  mails.push({ to: b.to, subject: b.subject, attachment: b.attachments?.[0]?.filename, bytes: Math.floor((b.attachments?.[0]?.content.length ?? 0) * 3 / 4) });
  return new Response(JSON.stringify({ id: 'e2e_' + mails.length }), { status: 200 });
}) as unknown as typeof fetch;
const env = (n: string) => ({ RESEND_API_KEY: 're_e2e', OMSAZE_VERIFICATION_FROM: 'OMSAZE <management@omsaze.com>' } as Record<string, string>)[n];
const pdf = async (kind: 'quotation' | 'invoice', no: string, rev: number | null) => {
  const doc = await rpc('q2c_document', { p_kind: kind, p_no: no, p_revision: rev });
  return { doc, bytes: await q2cPdf(doc) };
};
const s = await rpc('q2c_settings_get', {}) as Settings;
const out = { email: await sendDocumentEmails({ rpc, fetch: fakeFetch, env, pdf }, s, money), erp: await deliverErp({ rpc, fetch: fakeFetch, env, pdf }, s), mails };
await c.end();
console.log(JSON.stringify(out));
