import assert from 'node:assert/strict';
import { reportVerification as direct } from '../../supabase/functions/exam-payment/_shared/certificate-verify.ts';
import { reportVerification as webhook } from '../../supabase/functions/exam-payment-webhook/_shared/certificate-verify.ts';

const testId = 'synthetic-run';
const legacy = { code: 'MP-ABCD-EFGH-JKLM', url: 'https://staging.omsaze.com/verify.html?c=MP-ABCD-EFGH-JKLM' };
const reportCode = 'RP-ABCD-EFGH-JKLM-NPQR';
Deno.env.set('OMSAZE_REPORT_VERIFY_URL', 'https://dev.omsaze.com/verify.html');

function db(result: { data?: { report_verification_code: string | null }; error?: { code: string } }) {
  return {
    from(table: string) {
      assert.equal(table, 'exam_results');
      return { select(column: string) {
        assert.equal(column, 'report_verification_code');
        return { eq(key: string, value: string) {
          assert.equal(key, 'session_id');
          assert.equal(value, testId);
          return { maybeSingle: () => Promise.resolve(result) };
        } };
      } };
    },
  };
}

for (const [path, resolve] of Object.entries({ direct, webhook })) {
  Deno.test(`${path} preserves legacy IDs and pre-migration retries`, async () => {
    assert.deepEqual(await resolve(db({ data: { report_verification_code: null } }), testId, legacy), legacy);
    assert.deepEqual(await resolve(db({ error: {code: '42703'} }), testId, legacy), legacy);
  });
  Deno.test(`${path} emits the stored report ID and leaves the certificate ID unchanged`, async () => {
    const source = db({ data: { report_verification_code: reportCode } });
    const first = await resolve(source, testId, legacy);
    assert.deepEqual(first, { code: reportCode, url: `https://dev.omsaze.com/verify.html?c=${reportCode}` });
    assert.deepEqual(await resolve(source, testId, legacy), first);
    assert.equal(legacy.code, 'MP-ABCD-EFGH-JKLM');
  });
  Deno.test(`${path} stops on a failed lookup rather than changing a previously issued ID`, async () => {
    await assert.rejects(resolve(db({ error: {code: '42501'} }), testId, legacy), /lookup failed/);
    await assert.rejects(resolve(db({ data: { report_verification_code: legacy.code } }), testId, legacy), /Invalid stored/);
  });
}
