// OMS-MND-261129-10: simulate 500 exams per exam/language against a bank snapshot (JSON from the read-only export query in CMC/changes/OMS-MND-261129-10.md).
// Run from the repo root: node tests/university-bank-simulation.mjs /path/to/bank.json
import fs from 'node:fs';
import {policyFor, domainsFor, usableInLanguage, pickSection, conceptKey, PER_DOMAIN} from '../supabase/functions/university-challenge/_shared/university-policy.ts';
const bank = JSON.parse(fs.readFileSync(process.argv[2],'utf8')).map(r=>({legacy_id:r.id, exam_tags:r.t, domain:r.d, difficulty:r.f, idea_fingerprint:r.fp, english_only:r.eo, prompt_en:r.en, prompt_ar:r.ar, options_en:r.oe, options_ar:r.oa, correct_index:r.c}));
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const AR=/[؀-ۿ]/;
const out={};
for (const tag of ['university-iq-preparation','university-cognitive-skills']) for (const lang of ['en','ar']) {
  const pol=policyFor(tag), doms=domainsFor(tag); const key=`${tag}/${lang}`;
  const pools={}; for(const d of doms){pools[d]=bank.filter(q=>q.legacy_id&&q.exam_tags.includes(tag)&&q.domain===d&&usableInLanguage(q,lang));}
  const r={policy:pol, usablePerDomain:Object.fromEntries(doms.map(d=>[d,pools[d].length])), runs:0, failures:0, englishInArabic:0, dupConcepts:0, dupCodes:0, diff:{}};
  for(let k=0;k<500;k++){
    const used=new Set(); let all=[]; let ok=true;
    for(const d of doms){const p=pickSection(shuffle(pools[d]),PER_DOMAIN,used); if(p.length<PER_DOMAIN){ok=false;break} all.push(...p)}
    r.runs++; if(!ok){r.failures++;continue}
    if(all.length!==pol.questionCount) r.failures++;
    if(new Set(all.map(q=>q.legacy_id)).size!==all.length) r.dupCodes++;
    if(new Set(all.map(conceptKey)).size!==all.length) r.dupConcepts++;
    if(lang==='ar') r.englishInArabic+=all.filter(q=>!q.english_only&&!AR.test(q.prompt_ar)).length;
    for(const q of all) r.diff[q.difficulty]=(r.diff[q.difficulty]||0)+1;
  }
  for(const d in r.diff) r.diff[d]=+(r.diff[d]/ (r.runs-r.failures)).toFixed(1);
  out[key]=r;
}
console.log(JSON.stringify(out,null,1));
