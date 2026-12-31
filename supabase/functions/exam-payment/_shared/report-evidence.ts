export type DomainStat = {domain:string;correct:number;attempted:number;skipped:number;total:number};

export function domainStatsFromOfficialResult(result: Record<string, unknown>): DomainStat[] {
  if (!result.perDomain || typeof result.perDomain!=='object') throw Error('Official domain counts missing');
  return Object.entries(result.perDomain).map(([domain, value])=>{
    const row = value as {correct:number;incorrect:number;unanswered:number;total:number};
    if (![row.correct,row.incorrect,row.unanswered,row.total].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      row.correct+row.incorrect+row.unanswered!==row.total || row.total<1) throw Error('Invalid official domain counts');
    return {domain,correct:row.correct,attempted:row.correct+row.incorrect,skipped:row.unanswered,total:row.total};
  });
}

export function reportEvidence(domains: DomainStat[]) {
  const totals = domains.reduce((out,domain)=>{
    const {correct,attempted,skipped,total}=domain;
    if (![correct,attempted,skipped,total].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      correct>attempted || attempted+skipped!==total) throw Error('Inconsistent report domain counts');
    return {
      correct:out.correct+correct,attempted:out.attempted+attempted,skipped:out.skipped+skipped,
      total:out.total+total,incorrect:out.incorrect+attempted-correct,
    };
  },{correct:0,attempted:0,skipped:0,total:0,incorrect:0});
  const lowCoverage = totals.attempted<Math.max(5,Math.ceil(totals.total*.6));
  const rate = (s:DomainStat)=>s.total?s.correct/s.total:0;
  const covered = lowCoverage ? [] : domains.filter(s=>s.total>=5&&s.attempted/s.total>=.6);
  const ordered = [...covered].sort((a,b)=>rate(b)-rate(a)||a.domain.localeCompare(b.domain));
  const strengths = ordered.filter(s=>rate(s)>=.75).slice(0,3);
  const gaps = [...ordered].reverse().filter(s=>rate(s)<.75).slice(0,3);
  return {totals,lowCoverage,covered,strengths,gaps,limited:domains.filter(s=>!covered.includes(s))};
}
