import puppeteer from 'puppeteer-core';
const base='https://pl.khaib.ru/';
const resources=['','index.php','deploy-version.txt','script.js','studio-next.js','studio-vision.js','studio-center.js','studio-sidebar-modern.css','studio-vision.css','style.css','sw.js','manifest.json','api.php'];
for(const path of resources) {
  try {
    const signal=AbortSignal.timeout(14000);
    const res=await fetch(base+path+(path.includes('?')?'&':'?')+'diag='+Date.now(),{signal,cache:'no-store',headers:{'Cache-Control':'no-cache'}});
    const body=await res.text();
    const head=body.slice(0,170).replace(/\s+/g,' ');
    console.log('PUBLIC_RESOURCE',JSON.stringify({path:path||'/',status:res.status,type:res.headers.get('content-type'),length:body.length,head}));
  } catch(e) {console.log('PUBLIC_RESOURCE_ERROR',JSON.stringify({path:path||'/',error:String(e.message||e)}));}
}
const browser=await puppeteer.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 for(const viewport of [{width:390,height:844,isMobile:true,deviceScaleFactor:3},{width:320,height:640,isMobile:true,deviceScaleFactor:2},{width:1366,height:768}]) {
  const page=await browser.newPage();
  const errs=[],fail=[],statuses=[];
  page.on('pageerror',e=>errs.push(String(e.message||e)));
  page.on('console',m=>{if(m.type()==='error')errs.push('console:'+m.text().slice(0,300));});
  page.on('requestfailed',r=>fail.push({url:r.url().slice(0,150),error:r.failure()?.errorText}));
  page.on('response',r=>{if(r.status()>=400&&r.url().startsWith(base)) statuses.push({url:r.url().slice(0,150),status:r.status()});});
  await page.setViewport(viewport);
  try {
   const response=await page.goto(base+'?mobile_diagnostic='+Date.now(),{waitUntil:'domcontentloaded',timeout:35000});
   await new Promise(resolve=>setTimeout(resolve,6500));
   const report=await page.evaluate(()=>{
    const root=document.querySelector('.main-container');
    const left=document.querySelector('.left-col');
    const right=document.querySelector('.right-col');
    const nav=document.querySelector('#studio-navigation');
    const splash=document.querySelector('#studio-boot-splash');
    const rect=el=>{const r=el?.getBoundingClientRect();return r&&[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]};
    const state=el=>el?{display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,opacity:getComputedStyle(el).opacity,rect:rect(el)}:null;
    return {title:document.title,htmlClass:document.documentElement.className,bodyClass:document.body.className,
     bodyBg:getComputedStyle(document.body).backgroundColor,htmlBg:getComputedStyle(document.documentElement).backgroundColor,
     root:state(root),left:state(left),right:state(right),nav:state(nav),splash:state(splash),
     ready:!!nav,vision:document.querySelector('.main-container')?.className,
     scriptTags:[...document.scripts].filter(s=>s.src).map(s=>({name:s.src.split('/').pop(),ready:s.readyState})).slice(-18),
     sheets:[...document.styleSheets].map(s=>s.href?.split('/').pop()||'inline').slice(-15),
     loaded:document.readyState,scroll:[document.documentElement.scrollWidth,document.documentElement.clientWidth],
     sample:document.body?.innerText?.slice(0,300)};
   });
   console.log('MOBILE_BROWSER',JSON.stringify({viewport,status:response?.status(),report,errs,fail:fail.slice(0,20),statuses}));
  } catch(e){console.log('MOBILE_BROWSER_ERROR',JSON.stringify({viewport,error:String(e.message||e),errs,fail:fail.slice(0,20),statuses}));}
  finally{await page.close();}
 }
}finally{await browser.close();}
