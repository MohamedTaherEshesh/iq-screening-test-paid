import { stagingDb } from '../functions/exam-payment/_shared/staging-db.ts';
import { deliverPaidReport } from '../functions/_shared/report-delivery.ts';

const PAYMENT_ID = 'ab3e68ee-c00c-4341-9fe7-d180089fe23a';
const SESSION_ID = '11274130-bf5a-42f0-8c65-ddce3ba86d92';
const CANDIDATE_ID = 'c91e86a1-61ad-4dd8-9e9e-b6a81e351a95';
const db = stagingDb();
const read = () => db.from('exam_payments')
  .select('state,report_emailed_at').eq('id', PAYMENT_ID).eq('test_id', SESSION_ID).eq('candidate_id', CANDIDATE_ID).single();

const {data: before, error} = await read();
if (error || !before) throw new Error('Approved staging payment not found');
if (before.state !== 'paid') throw new Error('The approved staging payment is not paid');
if (before.report_emailed_at) {
  console.log(JSON.stringify({sent: false, reason: 'already_sent', report_emailed_at: before.report_emailed_at}));
} else {
  const result = await deliverPaidReport(db, PAYMENT_ID);
  const {data: after, error: readError} = await read();
  if (readError || !after || after.state !== 'paid') throw new Error('Could not verify the paid record after delivery');
  console.log(JSON.stringify({result, before: before.report_emailed_at, after: after.report_emailed_at, state: after.state}));
}
