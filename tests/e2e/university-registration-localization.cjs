
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');
const server = http.createServer((req,res)=>{
  const file = path.join(process.cwd(),path.basename(new URL(req.url,'http://localhost').pathname));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css','.png':'image/png'};
  res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for (const [pageName,examTag] of [['iq-prep','university-iq-preparation'],['university','university-cognitive-skills']]) {
      for (const locale of ['ar','en']) {
        const context=await browser.newContext({viewport:{width:390,height:850}});
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror', e=>errors.push(e.message));
        await context.route('**/*', async route=>{
          const request=route.request(), url=new URL(request.url());
          if(url.origin===origin)return route.continue();
          if(!url.pathname.startsWith('/functions/v1/'))return route.abort();
          const now=new Date(), expiry=new Date(+now+2400000).toISOString();
          const body=request.postDataJSON();
          const data=(()=>{
            if(url.pathname.endsWith('/human-check')) {
              if(body.action==='issue')return {challengeId:'fixture-challenge',a:2,b:3};
              assert.equal(body.challengeId,'fixture-challenge');
              assert.equal(body.answer,5);
              return {verified:true,token:'fixture-human'};
            }
            if(url.pathname.endsWith('/email-verification')) {
              if(body.action==='request') {
                assert.equal(body.language,locale);
                assert.equal(body.humanCheckToken,'fixture-human');
                assert.equal(body.accepted,true);
                return {requestId:'fixture-otp',expiresAt:expiry,resendsRemaining:3};
              }
              assert.equal(body.code,'123456');
              return {verified:true,proof:'fixture-proof',proofExpiresAt:expiry,session:{access_token:'fixture-session'},email:'synthetic@example.test'};
            }
            if(url.pathname.endsWith('/university-challenge')) {
              assert.equal(body.examTag,examTag);
              const sections=['numerical','analytical','visual','spatial','logical','linguistic','creative',...(pageName==='iq-prep'?['critical']:[])];
              if(body.action==='settings')return {questionCount:80,durationSeconds:2400,sections};
              assert.equal(body.action,'start');
              assert.equal(request.headers()['x-omsaze-email-proof'],'fixture-proof');
              assert.equal(body.language,locale);
              assert.equal(body.candidateCountry,'EG');
              assert.equal(body.candidateCity,'Cairo');
              assert.equal(body.forceNew,undefined);
              return {testId:'fixture-exam',language:locale,serverNow:now.toISOString(),expiresAt:expiry,
                policy:{id:'fixture-policy',questionCount:80,durationSeconds:2400,sections},
                questions:Array.from({length:80},(_,i)=>({itemCode:'fixture-'+i,prompt:locale==='ar'?'نص تجريبي':'Fixture question',options:['1','2','3','4'],difficulty:4+i%2,domain:sections[i%sections.length]})),
                answers:Array(80).fill(null)};
            }
            throw Error('Unexpected network destination '+url.pathname);
          })();
          return route.fulfill({json:data,headers:{'access-control-allow-origin':'*'}});
        });
        await page.goto(origin+'/'+pageName+'.html?lang='+locale);
        await page.locator('.humantile[data-n="5"]').click();
        assert.equal(await page.locator('html').getAttribute('lang'),locale);
        assert.equal(await page.locator('html').getAttribute('dir'),locale==='ar'?'rtl':'ltr');
        const get=(en,ar)=>locale==='ar'?ar:en;
        assert.equal(await page.locator('label[for="candidateName"]').innerText(),get('Full name','الاسم الكامل'));
        await page.locator('#candidateName').fill('Synthetic Candidate');
        await page.locator('#candidateBirthdate').fill('1995-01-01');
        await page.locator('#candidateGender').selectOption('female');
        await page.locator('#candidateCountry').selectOption('EG');
        assert.equal(await page.locator('#candidateCity option[value="Cairo"]').innerText(),get('Cairo','القاهرة'));
        await page.locator('#candidateCity').selectOption('Cairo');
        await page.locator('#email').fill('synthetic@example.test');
        await page.locator('#ack').check();
        await page.locator('#language').selectOption(locale==='ar'?'en':'ar');
        await page.locator('#language').selectOption(locale);
        assert.equal(await page.locator('#candidateName').inputValue(),'Synthetic Candidate');
        assert.equal(await page.locator('#candidateCity').inputValue(),'Cairo');
        assert.ok(await page.locator('#ack').isChecked());
        await page.locator('#sendCode').click();
        await page.locator('#otp').waitFor({timeout:4000}).catch(async err=>{console.error(await page.locator('#message').innerText(), errors);throw err});
        assert.equal(await page.locator('#app h2').innerText(),get('Check your email','تحقق من بريدك الإلكتروني'));
        await page.locator('#verify').click();
        assert.equal(await page.locator('#message').innerText(),get('Enter the six-digit code.','أدخل الرمز المكوّن من ستة أرقام.'));
        await page.locator('#otp').fill('123456');
        await page.locator('#verify').click();
        await page.locator('#start').click();
        await page.locator('#timer').waitFor({timeout:3500}).catch(async err=>{console.error(await page.locator('#message').innerText(),errors);throw err});
        assert.match(await page.locator('#timer').innerText(),/^(40:00|39:[0-5][0-9])$/);
        assert.equal(await page.locator('.reviewgrid button[data-go]').count(),80);
        assert.deepEqual(errors,[]);
        console.log('PASS', pageName, locale, 'registration → synthetic OTP → 80-item session / 40 minutes');
        await context.close();
      }
    }
  } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});





