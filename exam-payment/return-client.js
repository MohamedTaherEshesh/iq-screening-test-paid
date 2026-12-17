/* Signed-in return page for one sandbox exam payment. The sitting UUID in
   the URL is a lookup hint; exam-payment still checks the signed-in owner. */
const cfg=window.OMSAZE_ADVANCED70_CONFIG||{};
const APP=document.getElementById('app');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ar=(new URL(location.href).searchParams.get('lang') ??
    sessionStorage.getItem('omsaze70-lang') ?? localStorage.getItem('omsaze-lang'))==='ar';
const T=(en,arText)=>ar?arText:en;
APP.dir=ar?'rtl':'ltr';
APP.lang=ar?'ar':'en';
function footer(){return '<footer>Sandbox / test-mode payment. Uses Paymob test keys. No real money moves in this environment.</footer>'}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const querySitting = new URL(location.href).searchParams.get('sitting');
function examLink(testId){
  return '/university.html' + (uuid.test(testId ?? '') ? '?sitting='+encodeURIComponent(testId)+'&amp;pay=1' : '');
}
function checkoutLink(payment) {
  if (payment.state !== 'ready' && payment.state !== 'pending') return '';
  const started = Date.parse(payment.created_at ?? '');
  if (!Number.isFinite(started) || Date.now() >= started + 30 * 60_000) return '';
  try {
    const url = new URL(payment.checkout_url);
    return url.origin === 'https://accept.paymob.com' && url.pathname === '/unifiedcheckout/' ? url.href : '';
  } catch { return ''; }
}
function session(){try{return JSON.parse(sessionStorage.getItem('omsaze-email-verification')||'null')}catch{return null}}

async function poll(){
  const testId=querySitting ?? sessionStorage.getItem('omsaze70-pending-test') ??
    localStorage.getItem('omsaze70-pending-test') ?? sessionStorage.getItem('omsaze70-session');
  const sess=session();
  if(!uuid.test(testId ?? '')){
    APP.innerHTML=`<h1>Payment result</h1><div class="card"><p>Open the payment link for your exam.</p><p><a href="/university.html">Back to MindProof</a></p></div>${footer()}`;
    return;
  }
  if(!sess?.session?.access_token){
    APP.innerHTML=`<h1>Payment result</h1><div class="card"><p>Sign in with the email used for this exam, then return here.</p><p><a href="${examLink(testId)}">Sign in to MindProof</a></p></div>${footer()}`;
    return;
  }
  APP.innerHTML=`<h1>Payment result</h1><div class="card" id="statusCard"><p>Checking…</p></div>${footer()}`;
  let attempts=0;
  const tick=async()=>{
    attempts++;
    try{
      const r=await fetch(cfg.apiBase+'/exam-payment',{
        method:'POST',
        headers:{'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+sess.session.access_token},
        body:JSON.stringify({action:'status',testId,recovery:true}),
        signal:AbortSignal.timeout(15000),
      });
      const d=await r.json();
      if(r.status===401||r.status===403){
        document.getElementById('statusCard').innerHTML=`<p>Sign in with the email used for this exam, then return here.</p><a href="${examLink(testId)}">Sign in to MindProof</a>`;
        return;
      }
      if(!r.ok)throw Error(d.error||'Could not read the payment status.');
      render(d.payment,testId,sess.session.access_token);
      if(d.payment&&(['creating','ready','pending'].includes(d.payment.state) || (d.payment.state==='paid'&&!d.payment.report_emailed_at))){
        if(attempts<41)setTimeout(tick,15000);
      }
    }catch(e){
      document.getElementById('statusCard').innerHTML=`<div class="error">${esc(e.message)}</div><div class="actions"><button class="ghost" id="retry">Retry</button></div>`;
      document.getElementById('retry').onclick=tick;
    }
  };
  tick();
}
function render(p,testId,accessToken){
  if(!p){document.getElementById('statusCard').innerHTML=`<p>No payment attempt found yet.</p><p><a href="/university.html">Back to the exam</a></p>`;return}
  if(p.state==='paid'){
    const card=document.getElementById('statusCard');
    if(card.querySelector('[data-paid]')?.dataset.emailed===String(!!p.can_resend))return;
    card.innerHTML=`<div data-paid data-emailed="${!!p.can_resend}"><h2>${T('Your exam has been submitted','تم تسليم اختبارك')}</h2><p>${T('Your report and certificate arrive by email within 10 minutes.','يصلك التقرير والشهادة بالبريد الإلكتروني خلال 10 دقائق.')}</p><button id="resend" type="button" ${p.can_resend?'':'hidden'}>${T('Resend documents by email','إعادة إرسال المستندات بالبريد')}</button><p id="resendStatus" role="status"></p></div>`;
    const button=card.querySelector('#resend'), status=card.querySelector('#resendStatus');
    button.onclick=async()=>{
      button.disabled=true;
      try{
        const response=await fetch(cfg.apiBase+'/exam-payment',{
          method:'POST',
          headers:{'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+accessToken},
          body:JSON.stringify({action:'resend',testId}),signal:AbortSignal.timeout(15000),
        });
        if(response.status===409){
          status.textContent=T('Resend is available once every 10 minutes after delivery.','يمكن إعادة الإرسال مرة كل 10 دقائق بعد التسليم.');
          button.disabled=false;
          return;
        }
        if(!response.ok)throw new Error();
        status.textContent=T('Resend requested.','تم طلب إعادة الإرسال.');
      }catch{
        status.textContent=T('Could not request a resend. Try again.','تعذّر طلب إعادة الإرسال. حاول مرة أخرى.');
        button.disabled=false;
      }
    };
    return;
  }
  const egp=Number.isFinite(p.amount_cents)?(p.amount_cents/100).toFixed(2):'—';
  const stateLabel={creating:'<span class="pending">Creating…</span>',ready:'<span class="pending">Awaiting payment</span>',pending:'<span class="pending">Pending</span>',failed:'<span class="error" style="display:inline;padding:2px 8px">Failed</span>',refunded:'Refunded',voided:'Voided'}[p.state]||esc(p.state||'unknown');
  document.getElementById('statusCard').innerHTML=`<h2 style="margin-top:0">Payment: ${stateLabel}</h2><div class="metric"><span>Amount</span><b>${egp} EGP</b></div><div class="metric"><span>Paymob order</span><b>${esc(p.paymob_order_id??'—')}</b></div><div class="metric"><span>Transaction</span><b>${esc(p.transaction_id??'—')}</b></div><div class="metric"><span>FX rate used</span><b>${esc(p.fx_rate??'—')}</b></div><p style="margin-top:16px">If you already paid, wait for confirmation here.</p><p><a href="/university.html">Back to MindProof</a></p>`;
  const card=document.getElementById('statusCard');
  const url=checkoutLink(p);
  if(url){
    const link=document.createElement('a');
    link.href=url;
    link.className='btn btn-navy';
    link.textContent='Continue existing sandbox payment';
    card.append(link);
  }

}
poll();
