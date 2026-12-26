// Isolated playlist editor layout and interaction regression; no external media.
// CHROME_BIN=/path/to/chrome node .github/test-playlist-editor-browser.cjs
const fs=require('fs'),http=require('http'),path=require('path'),os=require('os'),{spawn}=require('child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const chrome=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>fs.existsSync(p));
if(!chrome){console.log('SKIP playlist editor browser: set CHROME_BIN');process.exit(0);}
let origin;
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1');const json=data=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(data));};
if(u.pathname==='/api.php'||u.pathname.endsWith('.php')&&u.pathname!=='/index.php'){return json({success:true,data:[],playlists:[],authenticated:false});}
const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.php':u.pathname));if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.statusCode=404;res.end();return;}
if(u.pathname==='/script.js'){res.setHeader('content-type','application/javascript');res.end(fs.readFileSync(f,'utf8').replace("const DAG_SERVER_ORIGIN = 'https://pl.khaib.ru'",`const DAG_SERVER_ORIGIN = '${origin}'`));return;}
res.setHeader('content-type',({'.php':'text/html','.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(res);});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;const userdir=fs.mkdtempSync(path.join(os.tmpdir(),'khaib-audio-browser-'));const b=spawn(chrome,['--headless=new','--disable-gpu','--disable-dev-shm-usage','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--no-first-run','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+userdir,'about:blank'],{stdio:'ignore'});let ws;try{const p=path.join(userdir,'DevToolsActivePort');for(let i=0;i<100&&!fs.existsSync(p);i++)await sleep(100);const port=Number(fs.readFileSync(p,'utf8').split('\n')[0]);const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});let seq=0;const ops=new Map(),errors=[];const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;ops.set(id,[resolve,reject]);ws.send(JSON.stringify({id,method,params}));});ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);if(m.method==='Fetch.requestPaused'){const {requestId,request}=m.params;send(request.url.startsWith(origin+'/')?'Fetch.continueRequest':'Fetch.failRequest',request.url.startsWith(origin+'/')?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});}if(ops.has(m.id)){const [ok,no]=ops.get(m.id);ops.delete(m.id);m.error?no(Error(m.error.message)):ok(m.result);}};const js=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};const until=async(expr,timeout=16000)=>{const start=Date.now();while(Date.now()-start<timeout){try{if(await js(expr))return}catch{}await sleep(150);}throw Error('Timeout '+expr+' / '+JSON.stringify(await js("({title:document.title,state:typeof mainAudio!=='undefined'?{src:mainAudio.src,time:mainAudio.currentTime,paused:mainAudio.paused}:null})"))+' / '+errors.join(';'));};await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Fetch.enable',{patterns:[{urlPattern:'http*'}]});await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await send('Page.navigate',{url:origin+'/index.php'});await until("typeof openTrackManager==='function'&&typeof window.studioCenterRender==='function'");await sleep(700);
const tracks=Array.from({length:24},(_,i)=>({id:i+1,title:'Тестовая песня '+(i+1)+' с длинным названием',artist:'Тестовый исполнитель',url:origin+'/uploads/fixture-not-played.wav'}));
await js(`currentUser='fixture'; currentTab='fixture'; playlists=[{id:701,name:'Мой плейлист',type:'standard',icon:'globe',tracks:[]},{id:702,name:'Длинный плейлист',type:'standard',icon:'music',tracks:${JSON.stringify(tracks)}}]; window.studioCenterRender('playlists'); true`);
const read=(filled)=>js(`(()=>{
const ed=document.querySelector('#track-manager-modal'),main=document.querySelector('.main-container'),back=ed.querySelector('.playlist-editor-back'),done=ed.querySelector('.playlist-editor-done'),list=ed.querySelector('#track-manage-list'),sets=ed.querySelector('.playlist-editor-settings'),right=ed.querySelector('.playlist-editor-tracks'),columns=ed.querySelector('.playlist-editor-columns');
const css=getComputedStyle(ed),b=ed.getBoundingClientRect(),hr=back.getBoundingClientRect(),dr=done.getBoundingClientRect();
const inside=(r,p)=>r.left>=p.left-1&&r.right<=p.right+1;
return {size:[innerWidth,innerHeight],fullscreen:b.left===0&&b.top===0&&Math.abs(b.width-innerWidth)<2&&Math.abs(b.height-innerHeight)<2,opaque:css.backgroundColor!=='rgba(0, 0, 0, 0)'&&css.opacity==='1',underlay:getComputedStyle(main).visibility==='hidden',hit:document.elementFromPoint(hr.left+hr.width/2,hr.top+hr.height/2)?.closest('button')===back&&document.elementFromPoint(dr.left+dr.width/2,dr.top+dr.height/2)?.closest('button')===done,noOverflow:document.documentElement.scrollWidth<=innerWidth+2&&sets.scrollWidth<=sets.clientWidth+2&&right.scrollWidth<=right.clientWidth+2&&inside(sets.getBoundingClientRect(),b)&&inside(right.getBoundingClientRect(),b),name:ed.querySelector('#tm-rename-input').value,icons:ed.querySelectorAll('.playlist-icon-choice').length,rows:list.querySelectorAll('.tm-row').length,empty:!!list.querySelector('.tm-empty-state'),scrollMax:getComputedStyle(list).maxHeight,scrolls:innerWidth<=768?columns.scrollHeight>columns.clientHeight:list.scrollHeight>list.clientHeight,linkHidden:ed.querySelector('#tm-add-link-area').hidden,coverWidth:ed.querySelector('.playlist-editor-cover').getBoundingClientRect().width,actualCoverHeight:ed.querySelector('.playlist-editor-cover').getBoundingClientRect().height,settingsScroll:sets.scrollHeight-sets.clientHeight};
})()`);
for(const [width,height] of [[1920,928],[1440,900],[1024,600],[800,480],[390,844],[320,568]]){
 await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
 await js("setTheme('blue',false);true"); await sleep(100);
 for(const filled of [false,true]){
   await js(`document.querySelectorAll('#studio-curations .showcase-playlist-edit')[${filled?1:0}].click();true`);
   await until("document.body.classList.contains('playlist-editor-open')");
   const state=await read(filled);console.log(JSON.stringify(state));
   for(const k of ['fullscreen','opaque','underlay','hit','noOverflow','linkHidden'])assert.equal(state[k],true,k+' at '+width+'x'+height);
   assert.equal(state.name,filled?'Длинный плейлист':'Мой плейлист');
   assert.equal(state.icons,18); assert.equal(state.rows,filled?24:0); assert.equal(state.empty,!filled);
   assert.equal(state.scrollMax,'none'); if(filled)assert.ok(state.scrolls,'track list can scroll');
   assert.ok(Math.abs(state.coverWidth-state.actualCoverHeight)<2,'cover must remain square');
   if(process.env.SCREENSHOT_DIR&&(width===1920||width===390||width===320)){
     const shot=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(process.env.SCREENSHOT_DIR,`editor-${width}-${filled?'filled':'empty'}.png`),Buffer.from(shot.data,'base64'));
   }
   // Adding by link reveals the form; no actual network/upload operation is requested.
   await js("document.querySelector('#track-manager-modal .tm-act-btn').click();true");
   assert.equal(await js("!document.getElementById('tm-add-link-area').hidden && getComputedStyle(document.getElementById('tm-add-link-area')).display!=='none'"),true);
   if(filled) await js("document.querySelector('.playlist-editor-done').click();true");
   else await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");
   await until("document.getElementById('track-manager-modal').hidden&&!document.body.classList.contains('playlist-editor-open')&&getComputedStyle(document.querySelector('.main-container')).visibility==='visible'");
 }
}
assert.deepEqual(errors,[],'No uncaught browser errors');
console.log('PASS playlist editor opaque isolated overlay, back/done, empty and full layouts across six viewport sizes');
}finally{ws?.close();b.kill('SIGTERM');server.close();fs.rmSync(userdir,{force:true,recursive:true});}})().catch(e=>{console.error(e);process.exitCode=1});
