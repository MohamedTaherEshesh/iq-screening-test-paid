import { equal } from "node:assert/strict";
const source = await Deno.readTextFile(new URL("../supabase/functions/university-challenge/index.ts", import.meta.url));
const start = source.indexOf("        if (existing.resume_token_hash) {");
const end = source.indexOf("        if (!existing.submitted) notice", start);
equal(start >= 0 && end > start, true);
const recover = new Function("existing", "snapshot", "linkStart", "requestId", "rememberLink", "reply",
  "return (async () => {" + source.slice(start, end) + "})()");
function simulate({submitted=false, valid=true, dev=true, request="new-browser-request"}={}) {
  const calls: boolean[] = [];
  const existing = {submitted,resume_token_hash:"stored-hash",recovery_request_id:"original-request"};
  const snapshot = {testId:"existing-sitting",submitted};
  const outcome = recover(existing,snapshot,dev,request,
    (_row: unknown, sendMail: boolean) => { calls.push(sendMail); return Promise.resolve(valid ? "same-token" : null); },
    (body: unknown, status: number) => ({body,status}));
  return {outcome,calls};
}
Deno.test("verified DEV start can open an active existing sitting with a new browser request", async ()=>{
  const x=simulate();
  equal((await x.outcome).status,200);
  equal((await x.outcome).body.resumeToken,"same-token");
  equal((await x.outcome).body.testId,"existing-sitting");
  equal(x.calls.join(),"false");
});
Deno.test("completed DEV sitting opens without needing a valid exam token or another email", async ()=>{
  const x=simulate({submitted:true,valid:false});
  equal((await x.outcome).status,200);
  equal((await x.outcome).body.submitted,true);
  equal(x.calls.length,0);
});
Deno.test("non-DEV or non-recovery clients retain the existing secure-link requirement", async ()=>{
  const x=simulate({dev:false});
  equal((await x.outcome).status,409);
  equal(x.calls.length,0);
});
Deno.test("active sitting with an invalid, expired, or revoked token stays unavailable", async ()=>{
  const x=simulate({valid:false});
  equal((await x.outcome).status,409);
  equal((await x.outcome).body.code,"SITTING_LINK_UNAVAILABLE");
});
