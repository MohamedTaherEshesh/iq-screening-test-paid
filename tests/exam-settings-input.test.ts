// OMS-MND-261129-14: admin input checks. Run: deno test tests/exam-settings-input.test.ts
import { parseChange } from '../supabase/functions/exam-settings/validate.ts';
const ok = (b: Record<string, unknown>) => { const r = parseChange(b); if (typeof r === 'string') throw new Error(r); return r; };
const bad = (b: Record<string, unknown>) => { if (typeof parseChange(b) !== 'string') throw new Error('accepted ' + JSON.stringify(b)); };
const base = { exam: 'university-iq-preparation', questionCount: 80, durationMinutes: 40, active: true };
Deno.test('MRS pilot 80 questions in 40 minutes', () => { const r = ok(base); if (r.count !== 80 || r.seconds !== 2400 || r.passing !== null) throw new Error(JSON.stringify(r)); });
Deno.test('independent combinations 70/60 and 100/50', () => {
  if (ok({ ...base, questionCount: 70, durationMinutes: 60 }).seconds !== 3600) throw new Error('70/60');
  if (ok({ ...base, questionCount: 100, durationMinutes: 50 }).count !== 100) throw new Error('100/50');
});
Deno.test('half minutes allowed, fractions of a second refused', () => { if (ok({ ...base, durationMinutes: 40.5 }).seconds !== 2430) throw new Error('40.5'); bad({ ...base, durationMinutes: 40.001 }); });
Deno.test('limits', () => {
  bad({ ...base, exam: 'x' }); bad({ ...base, questionCount: 9 }); bad({ ...base, questionCount: 301 }); bad({ ...base, questionCount: 80.5 });
  bad({ ...base, durationMinutes: 0 }); bad({ ...base, durationMinutes: 361 }); bad({ ...base, active: 'yes' });
  bad({ ...base, passingPercent: 0 }); bad({ ...base, passingPercent: 101 }); bad({ ...base, questionCount: '80; drop table' });
});
Deno.test('passing score optional, note trimmed to 300', () => {
  if (ok({ ...base, passingPercent: '' }).passing !== null) throw new Error('empty');
  if (ok({ ...base, passingPercent: 60 }).passing !== 60) throw new Error('60');
  if (ok({ ...base, note: ' x'.repeat(400) }).note!.length !== 300) throw new Error('note');
});
