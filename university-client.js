/* Public UI only. No bank, answer key, scores or production services live here. */
import {EmailVerificationClient} from './email-verification-client.js';
const cfg=window.OMSAZE_ADVANCED70_CONFIG||{},APP=document.getElementById('app');
const DOMAINS={numerical:'Numerical reasoning',analytical:'Analytical reasoning',visual:'Visual reasoning',spatial:'Spatial imagination',logical:'Logical reasoning',linguistic:'Linguistic reasoning',creative:'Creative problem solving',critical:'Critical thinking'};
const COUNTRIES=[['EG','Egypt'],['SA','Saudi Arabia'],['AE','United Arab Emirates'],['QA','Qatar'],['KW','Kuwait'],['BH','Bahrain'],['OM','Oman'],['JO','Jordan'],['LB','Lebanon'],['IQ','Iraq'],['SY','Syria'],['YE','Yemen'],['LY','Libya'],['TN','Tunisia'],['DZ','Algeria'],['MA','Morocco'],['SD','Sudan'],['PS','Palestine'],['TR','Turkey'],['US','United States'],['GB','United Kingdom'],['CA','Canada'],['AU','Australia'],['DE','Germany'],['FR','France'],['IT','Italy'],['ES','Spain'],['NL','Netherlands'],['IN','India'],['PK','Pakistan'],['BD','Bangladesh'],['PH','Philippines'],['ID','Indonesia'],['MY','Malaysia'],['SG','Singapore'],['CN','China'],['JP','Japan'],['KR','South Korea'],['ZA','South Africa'],['NG','Nigeria'],['KE','Kenya'],['BR','Brazil'],['MX','Mexico'],['RU','Russia'],['OTHER','Other']];
const CITIES={EG:['Cairo','Alexandria','Giza','Damietta','Mansoura','Tanta','Port Said','Suez','Luxor','Aswan'],SA:['Riyadh','Jeddah','Mecca','Medina','Dammam','Khobar','Taif','Abha','Jubail','Tabuk'],AE:['Dubai','Abu Dhabi','Sharjah','Ajman','Al Ain','Ras Al Khaimah','Fujairah'],QA:['Doha','Al Rayyan','Al Wakrah'],KW:['Kuwait City','Hawalli','Salmiya'],BH:['Manama','Riffa','Muharraq'],OM:['Muscat','Salalah','Sohar'],JO:['Amman','Zarqa','Irbid'],LB:['Beirut','Tripoli','Sidon'],IQ:['Baghdad','Basra','Erbil','Mosul'],SY:['Damascus','Aleppo','Homs'],YE:['Sanaa','Aden','Taiz'],LY:['Tripoli','Benghazi','Misrata'],TN:['Tunis','Sfax','Sousse'],DZ:['Algiers','Oran','Constantine'],MA:['Casablanca','Rabat','Marrakech','Fez'],SD:['Khartoum','Omdurman','Port Sudan'],PS:['Gaza','Ramallah','Hebron','Nablus'],TR:['Istanbul','Ankara','Izmir'],US:['New York','Los Angeles','Chicago','Houston','San Francisco'],GB:['London','Manchester','Birmingham'],CA:['Toronto','Vancouver','Montreal'],AU:['Sydney','Melbourne','Brisbane'],DE:['Berlin','Munich','Frankfurt'],FR:['Paris','Lyon','Marseille'],IT:['Rome','Milan','Naples'],ES:['Madrid','Barcelona','Valencia'],NL:['Amsterdam','Rotterdam','The Hague'],IN:['Mumbai','Delhi','Bangalore','Hyderabad'],PK:['Karachi','Lahore','Islamabad'],BD:['Dhaka','Chittagong'],PH:['Manila','Cebu','Davao'],ID:['Jakarta','Surabaya','Bandung'],MY:['Kuala Lumpur','Johor Bahru','Penang'],SG:['Singapore'],CN:['Beijing','Shanghai','Shenzhen','Guangzhou'],JP:['Tokyo','Osaka','Yokohama'],KR:['Seoul','Busan'],ZA:['Johannesburg','Cape Town','Durban'],NG:['Lagos','Abuja','Kano'],KE:['Nairobi','Mombasa'],BR:['Sao Paulo','Rio de Janeiro','Brasilia'],MX:['Mexico City','Guadalajara','Monterrey'],RU:['Moscow','Saint Petersburg']};
const catalog = window.OMSAZE_T_CATALOG;
const route = new URL(location.href);
const catalogEntry = catalog.find(item => item.id === route.searchParams.get('exam'))
  ?? catalog.find(item => item.id === (cfg.examTag || 'university-cognitive-skills'));
const examTag = catalogEntry.id;
const loadingSettings = window.OMSAZE_EXAM_SETTINGS.load(cfg, examTag);
let examSettings, settingsUnavailable = false;
const sittingKey = 'omsaze70-session:' + examTag;
const requestKey = 'omsaze70-request:' + examTag;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const countQuestions = () => session.policy.questionCount;
let lease = null, clockAnchor = null, syncing = Promise.resolve(), heartbeatAt = 0, clockStartedOnPage = false;
let requestedSitting = route.searchParams.get('sitting');
let paymentLink = route.searchParams.get('pay') === '1';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const client=new EmailVerificationClient(cfg,{storage:sessionStorage});
let session=null,index=0,clock=null,pending=false,flags=new Set(),language=initialLanguage(),view='home',showFlaggedOnly=false;
// OMS-MND-261126-01: the chosen language used to be lost (select always reset to English, catalog choice ignored).
function initialLanguage(){let l=null;try{l=new URLSearchParams(location.search).get('lang')}catch{}if(l!=='ar'&&l!=='en'){try{l=sessionStorage.getItem('omsaze70-lang')||localStorage.getItem('omsaze-lang')}catch{}}return l==='ar'?'ar':'en'}
function setLanguage(l){language=l==='ar'?'ar':'en';try{sessionStorage.setItem('omsaze70-lang',language);localStorage.setItem('omsaze-lang',language)}catch{}}
const isAr=()=>(session?.language||language)==='ar';
const T=(en,ar)=>isAr()?ar:en;
let candidateNo=null;
function candidateNumber(){
 return typeof candidateNo==='string' && /^MP-[0-9]{4}-[0-9]{6}$/.test(candidateNo)
  ? `<p>${T('Candidate number','رقم المتقدم')} <bdi dir="ltr">${esc(candidateNo)}</bdi></p>` : '';
}
async function showSignedInCandidateNumber(){
 const target=document.getElementById('signedInCandidateNumber');
 if(!target)return;
 try{
  const response=await api({action:'candidate'});
  if(target.isConnected&&client.verified){candidateNo=response.candidate_no;target.innerHTML=candidateNumber()}
 }catch{}
}
const DOMAINS_AR={numerical:'الاستدلال العددي',analytical:'الاستدلال التحليلي',visual:'الاستدلال البصري',spatial:'التخيل المكاني',logical:'الاستدلال المنطقي',linguistic:'الاستدلال اللغوي',creative:'حل المشكلات الإبداعي',critical:'التفكير الناقد'};
const DN=d=>isAr()?(DOMAINS_AR[d]||DOMAINS[d]):DOMAINS[d];
setLanguage(language);
function examName() { return T(catalogEntry.en, catalogEntry.ar); }
function examDescription() {
  return T('Practice assessment for ' + examName() + '.', 'تقييم تدريبي — ' + examName() + '.');
}
function applyDir() {
  APP.dir = isAr() ? 'rtl' : 'ltr';
  APP.lang = isAr() ? 'ar' : 'en';
  document.documentElement.lang = APP.lang;
  document.title = examName() + ' | OMSAZE';
  document.querySelector('meta[name="description"]')?.setAttribute('content', examDescription());
  const badge = document.querySelector('.oms-pill');
  if (badge) {
    badge.textContent = examName();
    badge.lang = APP.lang;
    badge.dir = APP.dir;
  }
  const breadcrumb = document.querySelector('.oms-crumbs');
  if (breadcrumb) {
    let current = breadcrumb.querySelector('[aria-current="page"]');
    if (!current) {
      const separator = document.createElement('span');
      separator.setAttribute('aria-hidden', 'true');
      separator.textContent = '›';
      current = document.createElement('bdi');
      current.setAttribute('aria-current', 'page');
      breadcrumb.append(separator, current);
    }
    current.textContent = examName();
    current.lang = APP.lang;
  }
}
function renderExamIntro() {
  const intro = document.getElementById('examIntro');
  if (!intro) return;
  intro.innerHTML = `<h1>${esc(examName())}</h1><p class="lead">${esc(examDescription())}</p>`;
  if (!examSettings || !examSettings.active) {
    const notice = document.createElement('p');
    notice.setAttribute('role', 'status');
    const pending = !settingsUnavailable && !examSettings;
    notice.textContent = pending
      ? T('Loading exam settings…', 'جارٍ تحميل إعدادات الاختبار…')
      : T('Exam settings are unavailable.', 'إعدادات الاختبار غير متاحة.');
    intro.append(notice);
    return;
  }
  const {questions, minutes, domains, perDomain} = window.OMSAZE_EXAM_SETTINGS.summarize(examSettings, APP.lang);
  intro.insertAdjacentHTML('beforeend', `<div class="metrics">
    <div class="metric"><b>${esc(questions)}</b><span>${T('Questions','الأسئلة')}</span></div>
    <div class="metric"><b>${esc(minutes)}</b><span>${T('Minutes','الدقائق')}</span></div>
    <div class="metric"><b>${esc(domains)}</b><span>${T('Domains','المجالات')}</span></div>
    <div class="metric"><b>${esc(perDomain)}</b><span>${T('Questions per domain','أسئلة لكل مجال')}</span></div>
    </div><div class="domains">${examSettings.sections.map(section => `<span>${esc(DN(section) || section)}</span>`).join('')}</div>`);
}
loadingSettings.then(settings => { examSettings = settings; renderExamIntro(); })
  .catch(() => { settingsUnavailable = true; renderExamIntro(); });
function shownTotal(result) {
  return result.total ?? session?.policy?.questionCount;
}
function answeredLabel(result) {
  const total = shownTotal(result);
  if (total == null) return '—';
  return (result.answered ?? total - (result.unanswered ?? 0)) + ' / ' + total;
}
let human={challengeId:null,a:0,b:0,token:null,busy:false};
function ageOk(birth){const b=new Date(birth+"T00:00:00");if(isNaN(b))return false;const t=new Date();let age=t.getFullYear()-b.getFullYear();const m=t.getMonth()-b.getMonth();if(m<0||(m===0&&t.getDate()<b.getDate()))age--;return age>=5&&age<=100}
function shuffleArr(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
async function loadHumanCheck(){human.busy=true;try{const d=await client.issueHumanCheck();human={challengeId:d.challengeId,a:d.a,b:d.b,token:null,busy:false,options:null}}catch{human.busy=false}renderHumanCheck()}
function updateSendState(){const b=document.getElementById('sendCode');if(b)b.disabled=!human.token||!document.getElementById('ack')?.checked}
function dotsSvg(n){const c=Math.max(0,Math.min(n,20));let s='';for(let i=0;i<c;i++){s+=`<circle cx="${7+(i%5)*9}" cy="${7+Math.floor(i/5)*9}" r="3" fill="#102D46"/>`}return `<svg width="52" height="36" viewBox="0 0 52 36" aria-hidden="true">${s}</svg>`}
function renderHumanCheck(){const box=document.getElementById('humanBox');if(!box)return;if(human.token){box.innerHTML='<div class="success">✓ Human check passed.</div>';return}
 const correct=human.a+human.b;
 if(!human.options){const set=new Set([correct]);let guard=0;while(set.size<6&&guard<50){guard++;const d=correct+(Math.floor(Math.random()*9)-4);if(d>=0&&d<=24)set.add(d)}human.options=shuffleArr([...set])}
 box.innerHTML=`<p style="margin:0 0 10px">Tap the tile with <b>${human.a} + ${human.b}</b> dots</p><div class="humangrid">${human.options.map(n=>`<button type="button" class="humantile" data-n="${n}" ${human.busy?'disabled':''} aria-label="${n} dots"></button>`).join('')}</div><button type="button" id="humanRefresh" class="ghost" style="margin-top:10px" ${human.busy?'disabled':''}>New puzzle</button>`;
 box.querySelectorAll('.humantile').forEach(btn=>{btn.innerHTML=dotsSvg(Number(btn.dataset.n));btn.onclick=async()=>{box.querySelectorAll('.humantile').forEach(b=>b.disabled=true);try{human.token=await client.verifyHumanCheck(human.challengeId,Number(btn.dataset.n));home()}catch(e){showError(e.message);await loadHumanCheck()}}});
 document.getElementById('humanRefresh').onclick=()=>loadHumanCheck()}
const configured=()=>client.configured;
const foot=()=>`<footer>${T('Original MindProof practice. No diagnostic score, official exam equivalence or pass guarantee. Report unlock uses Paymob sandbox payments.', 'تدريب MindProof أصلي. لا توجد درجة تشخيصية ولا معادلة رسمية لأي امتحان ولا ضمان للنجاح. فتح التقرير يتم بمدفوعات Paymob في وضع الاختبار.')}</footer>`;
function showError(msg){let e=document.getElementById('message');if(e){e.className='error';e.textContent=msg}}
function showSittingError(error){
 if(error.code!=='ARABIC_SITTING_RESTART_REQUIRED'){showError(error.message);return}
 const message=document.getElementById('message');
 if(!message)return;
 showError(T('Some items in this sitting are unavailable in Arabic. You can start a new Arabic sitting.','بعض أسئلة هذه الجلسة غير متاحة بالعربية. يمكنك بدء جلسة عربية جديدة.'));
 const restart=document.createElement('button');
 restart.type='button';
 restart.textContent=T('Start a new Arabic sitting','ابدأ جلسة عربية جديدة');
 restart.onclick=()=>{setLanguage('ar');startNewAttempt()};
 message.append(' ',restart);
}
function home(){view='home';clearInterval(clock);applyDir();const signedIn=client.verified;APP.innerHTML=`<section id="examIntro"></section><div class="card"><h2>Registration form</h2><p>Review and revisit answers during one total countdown. Each answer is saved to the test server. Questions and answer choices are randomized. Previously issued ideas are excluded for your verified account, including abandoned exams.</p><div class="note">When fresh approved content is insufficient, a new exam is unavailable. Older questions and easier substitutes will not be used.</div>${configured()?`<div class="form"><label for="language">Question language</label><select id="language"><option value="en" ${language==='en'?'selected':''}>English</option><option value="ar" ${language==='ar'?'selected':''}>العربية</option></select>${signedIn?`<p class="note">Signed in as <b dir="ltr">${esc(client.state.email||'')}</b></p><div id="signedInCandidateNumber"></div><div><label for="candidateNameAr">Full name in Arabic · الاسم الكامل بالعربية</label><input id="candidateNameAr" dir="rtl" lang="ar" maxlength="120" placeholder="كما يظهر في هويتك" value="${esc(sessionStorage.getItem('omsaze70-name-ar')||'')}"></div><button id="start">Start test</button><button class="ghost" id="logout">Sign out</button>`:(()=>{const savedCountry=sessionStorage.getItem('omsaze70-country')||'';const savedCity=sessionStorage.getItem('omsaze70-city')||'';const cityOpts=CITIES[savedCountry]||[];const cityIsOther=!!savedCity&&!cityOpts.includes(savedCity);const verified=!!human.token;const regFields=verified?`<h3 class="formsection">About you</h3><div class="formrow"><div><label for="candidateName">Full name</label><input id="candidateName" autocomplete="name" placeholder="As on your ID" value="${esc(sessionStorage.getItem('omsaze70-name')||'')}"></div><div><label for="candidateBirthdate">Date of birth</label><input id="candidateBirthdate" type="date" value="${esc(sessionStorage.getItem('omsaze70-birthdate')||'')}"></div></div><div><label for="candidateNameAr">Full name in Arabic · الاسم الكامل بالعربية</label><input id="candidateNameAr" dir="rtl" lang="ar" maxlength="120" placeholder="كما يظهر في هويتك" value="${esc(sessionStorage.getItem('omsaze70-name-ar')||'')}"></div><div class="formrow"><div><label for="candidateCountry">Country</label><select id="candidateCountry"><option value="">Select country…</option>${COUNTRIES.map(([code,name])=>`<option value="${esc(code)}" ${code===savedCountry?'selected':''}>${esc(name)}</option>`).join('')}</select></div><div><label for="candidateCity">City</label><select id="candidateCity" ${!savedCountry?'disabled':''}><option value="">${savedCountry?'Select city…':'Select a country first'}</option>${cityOpts.map(c=>`<option value="${esc(c)}" ${c===savedCity?'selected':''}>${esc(c)}</option>`).join('')}<option value="__other__" ${cityIsOther?'selected':''}>Other (type manually)</option></select><input id="candidateCityOther" placeholder="Type your city" style="margin-top:8px;${cityIsOther?'':'display:none'}" value="${cityIsOther?esc(savedCity):''}"></div></div><label><input type="checkbox" id="ack">I have read the pricing note and understand this is a MindProof practice assessment, not a certified or accredited result.</label><h3 class="formsection">Sign-in</h3><label for="email">Invited tester email</label><input id="email" autocomplete="email" type="email" required pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}" placeholder="you@example.com" value="${esc(sessionStorage.getItem('omsaze70-email')||'')}"><button id="sendCode" disabled>Send sign-in code</button>`:'<p class="note" style="margin-top:14px">Complete the human verification above to continue with registration.</p>';return `<h3 class="formsection" style="margin-top:4px">Human verification</h3><div id="humanBox" class="note"></div>${regFields}`})()}<p id="message" role="status"></p></div>`:'<div class="note"><b>Exam awaiting approval</b><br>The revised exam is not open yet. Reviewed questions, tester access and staging verification must be completed first. This is the new exam page; it will not open production.</div>'}</div>${foot()}`;renderExamIntro();document.getElementById('language')?.addEventListener('change',e=>{setLanguage(e.target.value);applyDir();renderExamIntro()});document.getElementById('candidateCountry')?.addEventListener('change',e=>{const citySel=document.getElementById('candidateCity'),otherInput=document.getElementById('candidateCityOther');if(!citySel)return;const opts=CITIES[e.target.value]||[];citySel.disabled=false;citySel.innerHTML=`<option value="">Select city…</option>${opts.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('')}<option value="__other__">Other (type manually)</option>`;if(otherInput){otherInput.style.display='none';otherInput.value=''}sessionStorage.setItem('omsaze70-city','')});document.getElementById('candidateCity')?.addEventListener('change',e=>{const otherInput=document.getElementById('candidateCityOther');if(!otherInput)return;if(e.target.value==='__other__'){otherInput.style.display='';otherInput.focus();sessionStorage.setItem('omsaze70-city','')}else{otherInput.style.display='none';otherInput.value='';sessionStorage.setItem('omsaze70-city',e.target.value)}});document.getElementById('candidateCityOther')?.addEventListener('input',e=>sessionStorage.setItem('omsaze70-city',e.target.value));document.getElementById('ack')?.addEventListener('change',updateSendState);[['candidateName','omsaze70-name'],['candidateBirthdate','omsaze70-birthdate'],['candidateCountry','omsaze70-country'],['email','omsaze70-email']].forEach(([id,key])=>document.getElementById(id)?.addEventListener('input',e=>sessionStorage.setItem(key,e.target.value)));document.getElementById('sendCode')?.addEventListener('click',sendCode);document.getElementById('start')?.addEventListener('click',start);document.getElementById('logout')?.addEventListener('click',logout);if(signedIn)showSignedInCandidateNumber();if(!signedIn&&configured()){if(human.token)renderHumanCheck();else loadHumanCheck()}}
const EMAIL_RE=/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
async function sendCode(){const nameEl=document.getElementById('candidateName'),birthEl=document.getElementById('candidateBirthdate'),countryEl=document.getElementById('candidateCountry'),cityEl=document.getElementById('candidateCity'),cityOtherEl=document.getElementById('candidateCityOther'),emailEl=document.getElementById('email'),ackEl=document.getElementById('ack');const nameVal=nameEl.value.trim(),birthVal=birthEl.value.trim(),countryVal=countryEl.value.trim();const cityVal=(cityEl.value==='__other__'?(cityOtherEl?.value||''):cityEl.value).trim();const emailVal=emailEl.value.trim();if(nameVal.length<2){showError('Enter your full name.');return}if(!birthVal||!ageOk(birthVal)){showError('Enter a valid date of birth (age must be between 5 and 100 years).');return}if(!countryVal){showError('Select your country.');return}if(cityVal.length<2){showError(cityEl.value==='__other__'?'Type your city.':'Select your city.');return}if(!EMAIL_RE.test(emailVal)){showError('Enter a valid email address.');return}if(!ackEl?.checked){showError('Please confirm the acknowledgement first.');return}if(!human.token){showError('Please pass the human verification check first.');return}sessionStorage.setItem('omsaze70-name',nameVal);sessionStorage.setItem('omsaze70-name-ar',document.getElementById('candidateNameAr')?.value.trim()||'');sessionStorage.setItem('omsaze70-birthdate',birthVal);sessionStorage.setItem('omsaze70-country',countryVal);sessionStorage.setItem('omsaze70-city',cityVal);sessionStorage.setItem('omsaze70-email',emailVal);nameEl.disabled=true;birthEl.disabled=true;countryEl.disabled=true;cityEl.disabled=true;if(cityOtherEl)cityOtherEl.disabled=true;emailEl.disabled=true;document.getElementById('sendCode').disabled=true;try{await client.request(emailVal,true,language,human.token);human={challengeId:null,a:0,b:0,token:null,busy:false};APP.innerHTML=`<div class="card form"><h2>Check your email</h2><p>Enter the sign-in code sent to ${esc(emailVal)}.</p><label for="otp">Sign-in code</label><input id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6"><div class="actions"><button id="verify">Continue</button><button class="ghost" id="resend">Resend</button></div><p id="message" role="status"></p></div>`;document.getElementById('verify').onclick=verifyCode;document.getElementById('resend').onclick=async()=>{try{await client.resend();showError('A new code was sent.')}catch(e){showError(e.message)}}}catch(e){showError(e.message);emailEl.disabled=false;document.getElementById('sendCode').disabled=false}}
// OMS-MND-261127-20: when the visitor came from the free demo (?demo=<exam>), send them back to the demo after verification, never into the full exam.
const DEMO_RETURN=(()=>{const d=new URLSearchParams(location.search).get('demo');return d==='university-iq-preparation'||d==='university-cognitive-skills'?d:null})();
function backToDemo(){location.replace('./demo.html?exam='+encodeURIComponent(DEMO_RETURN)+'&lang='+(language==='ar'?'ar':'en'))}
async function verifyCode(){const code=document.getElementById('otp').value.trim();try{await client.verify(code);await boot()}catch(e){showError(e.message)}}
function logout(){pauseSitting();client.clear();session=null;candidateNo=null;clockAnchor=null;lease=null;home()}
async function refreshSession(){const r=await fetch(cfg.apiBase.replace('/functions/v1','')+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{'content-type':'application/json',apikey:cfg.publishableKey},body:JSON.stringify({refresh_token:client.state.session?.refresh_token||''}),signal:AbortSignal.timeout(15000)});const d=await r.json();if(!r.ok||!d.access_token)throw Error('refresh failed');client.state.session={access_token:d.access_token,refresh_token:d.refresh_token||client.state.session.refresh_token,expires_at:d.expires_at};client.persist()}
async function api(body,retried=false){if(!configured())throw Error('The revised exam is not yet enabled.');const headers={'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+(client.state.session?.access_token||'')};if(client.state.proof)headers['x-omsaze-email-proof']=client.state.proof;const r=await fetch(cfg.apiBase+'/university-challenge',{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});let d;try{d=await r.json()}catch{throw Error('Test server unavailable. Try again without leaving this page.')}if(!r.ok){if(r.status===401&&!retried&&client.state.session?.refresh_token){try{await refreshSession();return api(body,true)}catch{}}if(r.status===401||r.status===403)client.clear();throw Object.assign(Error(d.error||'Unable to save your request.'),{status:r.status,code:d.code})}return d}
async function payApi(body,retried=false){const headers={'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+(client.state.session?.access_token||'')};const r=await fetch(cfg.apiBase+'/exam-payment',{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});let d;try{d=await r.json()}catch{throw Error('Payment service unavailable. Try again.')}if(!r.ok){if(r.status===401&&!retried&&client.state.session?.refresh_token){try{await refreshSession();return payApi(body,true)}catch{}}throw Error(d.error||'Payment request failed.')}return d}
function validateSession(s, expectedId) {
 const count=s.policy?.questionCount;
 if(s.examTag!==examTag || !uuid.test(s.testId) || (expectedId && s.testId!==expectedId) ||
    !Number.isInteger(count) || count<1 || count>300 ||
    (s.submitted ? !s.result : !Array.isArray(s.questions) || s.questions.length!==count || !Array.isArray(s.answers) || s.answers.length!==count)) {
  throw Error(T('This sitting does not match this exam.','هذه الجلسة لا تخص هذا الاختبار.'));
 }
}
function sittingIdMarkup(){
 return `<p class="note" style="color:#783f04"><strong>${T('Sitting ID','رقم الجلسة')} <bdi dir="ltr">${esc(session.testId)}</bdi></strong><br>${T('Keep this ID in case you lose your connection.','احتفظ بالرقم ده، هتحتاجه لو حصل قطع.')}</p>`;
}
function useClock(data){
 if(!Number.isSafeInteger(data.remainingMs)||data.remainingMs<0)throw Error('Invalid exam timer.');
 clockAnchor={ms:data.remainingMs,at:performance.now()};
 if(Array.isArray(data.answers))session.answers=data.answers;
}
function clockRequest(action,extra={}){
 const body={action,testId:session.testId,examTag,lease,...extra};
 const request=syncing.then(()=>api(body));
 syncing=request.catch(()=>{});
 return request;
}
function pauseSitting(){
 if(!session||!lease||!clockAnchor||!['question','review'].includes(view))return;
 const body={action:'pause',testId:session.testId,examTag,lease,index};
 const access=client.state.session?.access_token;
 if(!access)return;
 fetch(cfg.apiBase+'/university-challenge',{method:'POST',keepalive:true,
  headers:{'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+access},
  body:JSON.stringify(body)}).catch(()=>{});
}
window.addEventListener('pagehide',pauseSitting);
window.addEventListener('pageshow',event=>{if(event.persisted)boot()});
function clearSittingLink(){
 requestedSitting=null;paymentLink=false;
 const url=new URL(location.href);
 url.searchParams.delete('sitting');url.searchParams.delete('pay');
 history.replaceState(null,'',url);
}
async function openSitting(s,expectedId){
 validateSession(s,expectedId);
 session=s;candidateNo=s.candidate_no??null;
 setLanguage(s.language==='ar'?'ar':'en');
 if(s.candidateNameAr)sessionStorage.setItem('omsaze70-name-ar',s.candidateNameAr);
 sessionStorage.setItem(sittingKey,s.testId);
 localStorage.setItem(sittingKey,s.testId);
 clearInterval(clock);
 clockAnchor=null;lease=null;
 if(s.submitted){await checkPaymentAndShow(s.result,s.testId);return}
 lease=crypto.randomUUID();
 const active=await clockRequest('open');
 useClock(active);index=active.questionIndex;clockStartedOnPage=active.remainingMs>0;
 pending=false;
 renderQuestion();
 if(paymentLink){
  showError(T('This exam is not finished. Continue your sitting to reach payment.','الاختبار لم ينتهِ. أكمل الجلسة للوصول إلى الدفع.'));
  const url=new URL(location.href);url.searchParams.delete('pay');history.replaceState(null,'',url);paymentLink=false;
 }
 heartbeatAt=performance.now();
 clock=setInterval(tick,500);
}
async function start(forceNew=false){
 if(pending)return;
 pending=true;
 const startBtn=document.getElementById('start')||document.getElementById('newAttempt');
 if(startBtn)startBtn.disabled=true;
 try{
  let request=sessionStorage.getItem(requestKey);
  if(!request){request=crypto.randomUUID();sessionStorage.setItem(requestKey,request)}
  const candidateName=sessionStorage.getItem('omsaze70-name')||'';
  const input=document.getElementById('candidateNameAr');
  const candidateNameAr=input?input.value.trim():sessionStorage.getItem('omsaze70-name-ar')||'';
  if(language==='ar'&&input&&!/[\u0600-\u06FF]/.test(candidateNameAr)){input.focus();throw Error('أدخل الاسم الكامل بالعربية.')}
  if(input)sessionStorage.setItem('omsaze70-name-ar',candidateNameAr);
  const result=await api({action:'start',recovery:true,requestId:request,forceNew:forceNew===true,examTag,settingsPolicy:true,language,candidateName,candidateNameAr,
   candidateBirthdate:sessionStorage.getItem('omsaze70-birthdate')||'',
   candidateCountry:sessionStorage.getItem('omsaze70-country')||'',candidateCity:sessionStorage.getItem('omsaze70-city')||''});
  await openSitting(result);
 }catch(e){showSittingError(e);if(startBtn)startBtn.disabled=false}
 finally{pending=false}
}
function startNewAttempt(){
 clearSittingLink();
 sessionStorage.removeItem(requestKey);sessionStorage.removeItem(sittingKey);localStorage.removeItem(sittingKey);
 start(true);
}
function remaining(){
 return clockAnchor?Math.max(0,Math.ceil((clockAnchor.ms-(performance.now()-clockAnchor.at))/1000)):0;
}
function timerText(){const r=remaining();return String(Math.floor(r/60)).padStart(2,'0')+':'+String(r%60).padStart(2,'0')}
function questionNavList(){const ids=session.questions.map((q,n)=>n).filter(n=>!showFlaggedOnly||flags.has(n));const toggle=`<button id="toggleFlagged" class="ghost" style="width:100%;margin-bottom:10px" ${flags.size===0?'disabled':''}>${showFlaggedOnly?T('Show all questions','عرض كل الأسئلة'):T('Show marked only','عرض المعلّمة فقط')} (${flags.size})</button>`;const grid=ids.length?`<div class="reviewgrid side">${ids.map(n=>`<button data-go="${n}" class="${n===index?'current':''} ${flags.has(n)?'flagged':session.answers[n]===null?'unanswered':'answered'}" aria-label="Question ${n+1}, ${session.answers[n]===null?'unanswered':'answered'}${flags.has(n)?', marked':''}${n===index?', current':''}">${n+1}</button>`).join('')}</div>`:`<p class="note" style="margin:0">${T('No questions are marked for review yet.','لا توجد أسئلة عليها علامة للمراجعة بعد.')}</p>`;return `<div class="navlegend"><span><i class="dot dot-answered"></i>${T('Answered','مجابة')}</span><span><i class="dot dot-flagged"></i>${T('Marked','عليها علامة')}</span><span><i class="dot dot-unanswered"></i>${T('Unanswered','غير مجابة')}</span></div>${toggle}${grid}`}
function renderQuestion(){view='question';applyDir();const q=session.questions[index];APP.innerHTML=`<div class="qhead"><div><span class="eyebrow">${esc(examName())}</span><p style="margin-bottom:0">${T('Question','السؤال')} ${index+1} ${T('of','من')} ${countQuestions()} · ${esc(DN(q.domain))}</p>${candidateNumber()}${sittingIdMarkup()}</div><div><small>${T('Total time remaining','الوقت المتبقي')}</small><div class="timer" id="timer">${timerText()}</div></div></div><div class="bar"><i style="width:${(index+1)/countQuestions()*100}%"></i></div><div class="examlayout"><section class="card examq"><div class="question" dir="${session.language==='ar'?'rtl':'ltr'}">${esc(q.prompt)}</div>${q.grid?`<table aria-label="Question visual stimulus" style="font-family:monospace;text-align:center;margin:20px 0">${q.grid.map(row=>`<tr>${row.map(cell=>`<td style="text-align:center;font-size:18px">${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>`:''}<div id="options">${q.options.map((o,n)=>`<button class="option ${session.answers[index]===n?'selected':''}" data-choice="${n}" ${pending?'disabled':''}><span class="letter">${'ABCD'[n]}</span><span dir="auto">${esc(o)}</span></button>`).join('')}</div><p id="message" class="success" role="status">${session.answers[index]===null?T('Not answered yet.','لم تتم الإجابة بعد.'):T('Answer saved.','تم حفظ الإجابة.')}</p><div class="nav"><button class="ghost" data-go="${index-1}" ${index===0?'disabled':''}>${T('Previous','السابق')}</button><button class="ghost" id="flag">${flags.has(index)?T('Unmark','إلغاء العلامة'):T('Mark for review','علامة للمراجعة')}</button><button data-go="${index+1}" ${index===countQuestions()-1?'disabled':''}>${T('Next','التالي')}</button></div><div class="actions"><button id="finish">${T('Finish test','إنهاء الاختبار')}</button></div></section><aside class="card examnav"><h3 class="formsection" style="margin-top:0">${T('Questions','الأسئلة')} · ${session.answers.filter(a=>a!==null).length}/${countQuestions()} ${T('answered','مجابة')}</h3>${questionNavList()}</aside></div>${foot()}`;bind()}
function bind(){APP.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>choose(Number(b.dataset.choice)));APP.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{if(!pending){index=Number(b.dataset.go);renderQuestion();saveProgress()}});document.getElementById('flag')?.addEventListener('click',()=>{flags.has(index)?flags.delete(index):flags.add(index);if(flags.size===0)showFlaggedOnly=false;renderQuestion()});document.getElementById('toggleFlagged')?.addEventListener('click',()=>{showFlaggedOnly=!showFlaggedOnly;renderQuestion()});document.getElementById('review')?.addEventListener('click',review);document.getElementById('finish')?.addEventListener('click',()=>{if(pending)return;const fd=document.getElementById('finishDialog');fd.dir=isAr()?'rtl':'ltr';fd.querySelector('h2').textContent=T('Finish your test?','هل تريد إنهاء الاختبار؟');document.getElementById('confirmFinish').textContent=T('Submit saved answers','تسليم الإجابات المحفوظة');document.getElementById('cancelFinish').textContent=T('Keep working','متابعة الحل');document.getElementById('finishText').textContent=T(`${session.answers.filter(a=>a!==null).length} of 70 answers are saved. Unanswered questions count as incorrect. You cannot change answers after submission.`,`تم حفظ ${session.answers.filter(a=>a!==null).length} من 70 إجابة. الأسئلة غير المجابة تحسب خطأ، ولا يمكن تغيير الإجابات بعد التسليم.`);document.getElementById('finishDialog').showModal()})}
async function choose(answer){
 if(pending||remaining()===0)return;
 pending=true;
 const current=index;
 renderQuestion();
 try{useClock(await clockRequest('answer',{index:current,answer}));pending=false;renderQuestion()}
 catch(e){pending=false;renderQuestion();showError(e.message)}
}
async function saveProgress(){
 heartbeatAt=performance.now();
 const current=index;
 try{useClock(await clockRequest('checkpoint',{index:current}))}
 catch(e){
  if(e.status===409){clearInterval(clock);clockAnchor=null;}
  showError(e.message);
 }
}
function review(){if(pending)return;view='review';applyDir();const ids=session.questions.map((q,n)=>n).filter(n=>!showFlaggedOnly||flags.has(n));const toggle=`<button id="toggleFlagged" class="ghost" style="margin-bottom:14px" ${flags.size===0?'disabled':''}>${showFlaggedOnly?T('Show all questions','عرض كل الأسئلة'):T('Show marked only','عرض المعلّمة فقط')} (${flags.size})</button>`;const grid=ids.length?`<div class="card reviewgrid">${ids.map(n=>`<button data-go="${n}" class="${flags.has(n)?'flagged':session.answers[n]===null?'unanswered':''}" aria-label="Question ${n+1}, ${session.answers[n]===null?'unanswered':'answered'}${flags.has(n)?', marked':''}">${n+1}</button>`).join('')}</div>`:`<p class="note">${T('No questions are marked for review yet.','لا توجد أسئلة عليها علامة للمراجعة بعد.')}</p>`;APP.innerHTML=`<div class="qhead"><h2>${T('Review your test','راجع اختبارك')}</h2><div class="timer" id="timer">${timerText()}</div></div><p>${session.answers.filter(a=>a!==null).length} / 70 ${T('saved. Green = answered; amber = marked; grey = unanswered.','محفوظة. الأخضر = مجابة، الأصفر = عليها علامة، الرمادي = غير مجابة.')}</p>${toggle}${grid}<button id="finish">${T('Finish test','إنهاء الاختبار')}</button><p id="message" role="status"></p>`;bind()}
function tick(){
 if(!session||!clockAnchor||!['question','review'].includes(view))return;
 const timer=document.getElementById('timer');
 if(timer)timer.textContent=timerText();
 if(pending)return;
 if(remaining()===0){if(clockStartedOnPage)finish('timeout');return}
 if(performance.now()-heartbeatAt>=3000)saveProgress();
}
async function finish(reason='finish'){
 if(pending||!session||!lease||!clockAnchor||!['question','review'].includes(view))return;
 pending=true;
 document.getElementById('finishDialog').close();
 try{
  const r=await clockRequest(reason,{index});
  if(!r.result){useClock(r);return}
  clearInterval(clock);clockAnchor=null;lease=null;
  candidateNo=r.candidate_no??candidateNo;
  sessionStorage.removeItem(requestKey);
  await checkPaymentAndShow(r.result,session.testId);
 }catch(e){if(e.status===409){clearInterval(clock);clockAnchor=null;}showError(e.message)}
 finally{pending=false}
}
// Pay-to-reveal: the server sends the score only after payment is confirmed; fetch it then.
async function fullResult(r,testId){if(r&&!r.locked&&r.correct!==undefined)return r;try{const d=await api({action:'result',testId});candidateNo=d.candidate_no??candidateNo;return d.result||r}catch{return r}}
async function checkPaymentAndShow(r,testId){
 let payment=null;
 try{payment=(await payApi({action:'status',recovery:true,testId})).payment}
 catch(e){
  lockedResultView(r,testId,null,false);
  const pay=document.getElementById('pay');
  pay.textContent=T('Retry payment status','إعادة التحقق من حالة الدفع');
  pay.disabled=false;
  pay.onclick=()=>checkPaymentAndShow(r,testId);
  document.getElementById('payMsg').textContent=e.message;
  return;
 }
 if(payment&&payment.state==='paid'){resultView(await fullResult(r,testId),testId,payment);return}
 lockedResultView(r,testId,payment);
}
function lockedResultView(r,testId,payment,loadPrice=true){view='result';applyDir();
 APP.innerHTML=isAr()?`<div class="eyebrow">اكتمل التدريب</div><h1>تم استلام اختبارك ✓</h1>${candidateNumber()}<p>أجبت عن <b>${esc(answeredLabel(r))}</b> سؤالا.${r.timedOut?' انتهى الوقت الكلي، وتحسب الإجابات المحفوظة قبل نهايته.':''}</p><div class="card lockedpreview"><h2>🔒 نتيجتك جاهزة</h2><p>أكمل الدفع لترى درجتك وملفك في مجالات ${Object.keys(DOMAINS).map(DN).join('، ')}. يصلك التقرير الكامل والشهادة بالبريد الإلكتروني مباشرة بعد الدفع.</p><div class="blurred" aria-hidden="true"><div class="metrics"><div class="metric"><b>?? / ${esc(shownTotal(r) ?? '—')}</b><span>إجابات صحيحة</span></div><div class="metric"><b>??%</b><span>الدقة</span></div><div class="metric"><b>PDF</b><span>الشهادة</span></div></div></div><p class="note">هذا دفع <b>تجريبي</b>: لا تنتقل أي أموال حقيقية أثناء الاختبار.</p><p id="payMsg" role="status"></p><button id="pay" disabled>جار تحميل السعر…</button></div><button id="newAttempt" class="ghost">ابدأ محاولة جديدة</button><button id="home" class="ghost">العودة إلى الصفحة الرئيسية</button>${foot()}`:`<div class="eyebrow">PRACTICE COMPLETE</div><h1>Your exam has been received ✓</h1>${candidateNumber()}<p>You answered <b>${esc(answeredLabel(r))}</b> questions.${r.timedOut?' The total time expired; answers saved before the deadline count.':''}</p><div class="card lockedpreview"><h2>🔒 Your result is ready</h2><p>Complete payment to see your score and your profile across ${Object.values(DOMAINS).join(', ')}. Your full report and certificate are emailed to you right after payment.</p><div class="blurred" aria-hidden="true"><div class="metrics"><div class="metric"><b>?? / ${esc(shownTotal(r) ?? '—')}</b><span>correct answers</span></div><div class="metric"><b>??%</b><span>accuracy</span></div><div class="metric"><b>PDF</b><span>certificate</span></div></div></div><p class="note">This is a <b>sandbox / test-mode</b> payment: no real money moves during testing.</p><p id="payMsg" role="status"></p><button id="pay" disabled>Loading price…</button></div><button id="newAttempt" class="ghost">Start a brand-new attempt</button><button id="home" class="ghost">Return to homepage</button>${foot()}`;

 document.getElementById('newAttempt').onclick=startNewAttempt;
 document.getElementById('home').onclick=()=>{clearSittingLink();sessionStorage.removeItem(requestKey);sessionStorage.removeItem(sittingKey);localStorage.removeItem(sittingKey);home()};
 if(loadPrice)showCheckout(testId,r,payment);
}
const egp = cents => 'EGP ' + (cents/100).toFixed(2);
function checkoutUrl(url){
 if(typeof url!=='string')return null;
 const parsed=new URL(url);
 return parsed.origin==='https://accept.paymob.com'&&parsed.pathname==='/unifiedcheckout/'?parsed.href:null;
}
async function showCheckout(testId,r,payment){
 const btn=document.getElementById('pay'),msg=document.getElementById('payMsg');
 if(!btn)return;
 try{
  if(payment?.state==='paid'){
   resultView(await fullResult(r,testId),testId,payment);return;
  }
  if(payment){
   const amount=egp(payment.amount_cents);
   const url=checkoutUrl(payment.checkout_url);
   if(url){
    btn.textContent=T('Continue payment · '+amount,'متابعة الدفع · '+amount);
    btn.disabled=false;btn.onclick=()=>goToCheckout(testId,url);
   }else if(['creating','ready','pending'].includes(payment.state)){
    btn.textContent=T('Check payment status · '+amount,'التحقق من حالة الدفع · '+amount);
    btn.disabled=false;
    btn.onclick=async()=>{btn.disabled=true;try{await showCheckout(testId,r,(await payApi({action:'status',recovery:true,testId})).payment)}catch(e){msg.textContent=e.message;btn.disabled=false}};
   }else{
    btn.textContent=T('Existing payment · '+amount,'دفعة مسجلة · '+amount);
    btn.disabled=true;
    msg.textContent=T('Payment status: '+payment.state,'حالة الدفع: '+payment.state);
   }
   return;
  }
  const {price}=await payApi({action:'quote',testId});
  const quote=price?.quote;
  if(quote?.currency!=='EGP'||!Number.isSafeInteger(quote.amountCents)||quote.amountCents<1)throw Error('EGP checkout price unavailable.');
  if(!btn.isConnected)return;
  btn.textContent=T('Pay '+egp(quote.amountCents)+' (sandbox)','ادفع '+egp(quote.amountCents)+' (تجريبي)');
  btn.disabled=false;
  btn.onclick=()=>payNow(testId,r,price);
 }catch(e){msg.textContent=e.message;btn.disabled=true}
}
function goToCheckout(testId,url){
 sessionStorage.setItem('omsaze70-pending-test',testId);
 sessionStorage.setItem('omsaze70-pending-exam',examTag);
 location.assign(url);
}
async function payNow(testId,r,price){
 const btn=document.getElementById('pay'),msg=document.getElementById('payMsg');
 if(!btn)return;
 btn.disabled=true;
 try{
  const d=await payApi({action:'create',recovery:true,testId,price});
  if(d.state==='paid'){resultView(await fullResult(r,testId),testId,{state:'paid'});return}
  const url=checkoutUrl(d.checkoutUrl);
  if(url&&d.currency==='EGP'&&d.amountCents===price.quote.amountCents){goToCheckout(testId,url);return}
  await showCheckout(testId,r,(await payApi({action:'status',recovery:true,testId})).payment);
 }catch(e){
  await showCheckout(testId,r,null);
  if(msg.isConnected)msg.textContent=e.message;
 }
}
function resultView(r,testId,payment){view='result';applyDir();const paid=payment?.state==='paid';const emailed=!!payment?.report_emailed_at;APP.innerHTML=`<div class="eyebrow">${T('PRACTICE COMPLETE','اكتمل التدريب')}</div><h1>${T('Your next step starts here.','خطوتك القادمة تبدأ من هنا.')}</h1>${candidateNumber()}<p>${T('Practice results · no diagnostic estimate.','نتائج التدريب · ليست تقديرًا تشخيصيًا.')}</p><div class="metrics"><div class="metric"><b dir="ltr">${esc(r.correct)} / ${esc(shownTotal(r) ?? '—')}</b><span>${T('correct answers','إجابات صحيحة')}</span></div><div class="metric"><b dir="ltr">${esc(r.percentCorrect)}%</b><span>${T('practice accuracy','دقة التدريب')}</span></div><div class="metric"><b>${esc(r.unanswered)}</b><span>${T('unanswered','غير مجابة')}</span></div></div>${paid?`<p class="success">${T('✓ Payment confirmed (sandbox). Full report unlocked.','✓ تم تأكيد الدفع التجريبي. التقرير الكامل متاح.')}</p>`:''}<div class="card"><h2>${T('Reasoning profile','ملف الاستدلال')}</h2><table><thead><tr><th>${T('Domain','المجال')}</th><th>${T('Correct','صحيحة')}</th></tr></thead><tbody>${Object.keys(DOMAINS).map(d=>`<tr><td>${DN(d)}</td><td>${esc(r.perDomain?.[d]?.correct??0)} / 10</td></tr>`).join('')}</tbody></table><p>${r.timedOut?T('The total time expired. Only answers saved before the deadline were scored.','انتهى الوقت الكلي. صححت فقط الإجابات المحفوظة قبل نهايته.'):T('Your saved answers were submitted.','تم تسليم إجاباتك المحفوظة.')}</p></div>${paid?`<button id="viewReport" class="ghost">${T('Download report','تنزيل التقرير')}</button><button id="viewCert" class="ghost">${T('View / print certificate','عرض / طباعة الشهادة')}</button><button id="emailReport" class="ghost">${emailed?T('Resend report & certificate by email','إعادة إرسال التقرير والشهادة بالبريد'):T('Email me my report & certificate','أرسل لي التقرير والشهادة بالبريد')}</button><p class="notifyRow"><label><input type="radio" id="notifyMissing" name="reportIssue"> ${T("Didn't receive your report &amp; certificate? Click to notify the team",'لم يصلك التقرير والشهادة؟ اضغط هنا لإبلاغ الفريق')}</label></p>`:''}<button id="newAttempt" class="ghost">${T('Start a brand-new attempt','ابدأ محاولة جديدة')}</button><button id="home">${T('Return to homepage','العودة إلى الصفحة الرئيسية')}</button><p id="message" role="status"></p>${foot()}`;document.getElementById('newAttempt').onclick=startNewAttempt;document.getElementById('home').onclick=()=>{clearSittingLink();sessionStorage.removeItem(requestKey);sessionStorage.removeItem(sittingKey);localStorage.removeItem(sittingKey);home()};document.getElementById('viewReport')?.addEventListener('click',()=>openDocument(testId,'report'));document.getElementById('viewCert')?.addEventListener('click',()=>openDocument(testId,'certificate'));document.getElementById('emailReport')?.addEventListener('click',async e=>{const btn=e.target;btn.disabled=true;const original=btn.textContent;btn.textContent=T('Sending…','جار الإرسال…');try{await payApi({action:'email',testId});const msg=document.getElementById('message');if(msg){msg.className='success';msg.textContent=T('Report and certificate sent to your email.','تم إرسال التقرير والشهادة إلى بريدك الإلكتروني.')}btn.textContent=T('Resend report & certificate by email','إعادة إرسال التقرير والشهادة بالبريد')}catch(err){showError(err.message);btn.textContent=original}finally{btn.disabled=false}});if(paid&&!emailed){const k='omsaze-auto-email-'+testId;let done=null;try{done=sessionStorage.getItem(k)}catch{}if(!done){try{sessionStorage.setItem(k,'1')}catch{}document.getElementById('emailReport')?.click()}}document.getElementById('notifyMissing')?.addEventListener('change',async e=>{const input=e.target;input.disabled=true;try{await payApi({action:'notify-missing',testId});const msg=document.getElementById('message');if(msg){msg.className='success';msg.textContent=T('The team has been notified and will follow up by email.','تم إبلاغ الفريق وسيتواصل معك بالبريد الإلكتروني.')}}catch(err){showError(err.message);input.checked=false}finally{input.disabled=false}})}
async function openDocument(testId,action){try{const headers={'content-type':'application/json',apikey:cfg.publishableKey,authorization:'Bearer '+(client.state.session?.access_token||'')};const r=await fetch(cfg.apiBase+'/exam-payment',{method:'POST',headers,body:JSON.stringify({action,testId}),signal:AbortSignal.timeout(20000)});if(!r.ok){let d;try{d=await r.json()}catch{}throw Error(d?.error||T('The selected document is not available yet.','المستند المطلوب غير متاح الآن.'))}const pdf=await r.blob();const blob=new Blob([pdf],{type:'application/pdf'});window.open(URL.createObjectURL(blob),'_blank')}catch(e){showError(e.message)}}
document.getElementById('cancelFinish').onclick=()=>document.getElementById('finishDialog').close();document.getElementById('confirmFinish').onclick=()=>finish();
async function boot(){
 if(DEMO_RETURN&&client.verified&&!requestedSitting){backToDemo();return}
 const id=requestedSitting||sessionStorage.getItem(sittingKey)||localStorage.getItem(sittingKey);
 if(!id||!client.state.session?.access_token){home();if(requestedSitting)showError(T('Sign in with the email used for this sitting.','سجّل الدخول بالبريد المستخدم في هذه الجلسة.'));return}
 try{
  if(!uuid.test(id))throw Error(T('Invalid sitting ID.','رقم الجلسة غير صالح.'));
  const snapshot=await api({action:'resume',recovery:true,testId:id,examTag});
  await openSitting(snapshot,id);
 }catch(e){
  if(!requestedSitting){sessionStorage.removeItem(sittingKey);localStorage.removeItem(sittingKey)}
  home();showSittingError(e);
 }
}
boot();
