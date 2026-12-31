import { PDFDocument } from 'npm:pdf-lib@1.17.1';
import { reportPdfBytes } from '../supabase/functions/exam-payment/_shared/report-mail.ts';
import { domainStatsFromOfficialResult, reportEvidence } from '../supabase/functions/exam-payment/_shared/report-evidence.ts';

function check(condition: unknown, message: string) {
  if (!condition) throw Error(message);
}
const domainNames=['numerical','analytical','visual','spatial','logical','linguistic','creative','critical'];

for (const attempts of [0,1,40]) {
  for (const lang of ['en','ar'] as const) {
    Deno.test(`official ${lang} report has 15 pages for ${attempts}/40 attempted`,async()=>{
      const result={perDomain:Object.fromEntries(domainNames.map((domain,i)=>{
        const attempted=attempts===40?5:attempts===1&&i===0?1:0;
        const correct=attempts===40?(i<4?5:2):0;
        return [domain,{correct,incorrect:attempted-correct,unanswered:5-attempted,total:5}];
      }))};
      const domains=domainStatsFromOfficialResult(result);
      const evidence=reportEvidence(domains);
      check(evidence.totals.attempted===attempts,'Attempted count drifted');
      check(evidence.totals.total===40,'Total count drifted');
      check(evidence.totals.incorrect===(attempts===40?12:attempts),'Incorrect count drifted');
      check(evidence.totals.skipped===40-attempts,'Skipped count drifted');
      check(evidence.lowCoverage===(attempts<40),'Coverage classification drifted');
      if(attempts<40){
        check(!evidence.strengths.length&&!evidence.gaps.length,'Low coverage became a skill interpretation');
      }else{
        check(evidence.strengths.length===3&&evidence.gaps.length===3,'Expected evidence-based priorities');
      }
      const bytes=await reportPdfBytes({
        email:'fixture@example.test',name:lang==='ar'?'مريم حسن':'DEV Synthetic Candidate',runId:'fixture',
        ...evidence.totals,submittedAt:'2026-12-31T00:00:00Z',domainStats:domains,lang,
        candidateNo:'MP-2026-000001',examTag:'junior-cognitive-assessment',verifyCode:'MP-TEST-TEST-TEST',
        verifyUrl:'https://dev.omsaze.com/mindproof/verify-certificate.html?code=MP-TEST-TEST-TEST',
      });
      check((await PDFDocument.load(bytes)).getPageCount()===15,'Report pagination changed');
    });
  }
}
