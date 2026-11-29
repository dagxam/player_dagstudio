import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const site='https://pl.khaib.ru/';
const expected={
  khaib:['#B77380','images/khaib-mark.svg'],
  red:['#B96371','images/khaib-mark-red.svg'],
  green:['#729C83','images/khaib-mark-green.svg'],
  blue:['#7394B8','images/khaib-mark-blue.svg'],
  purple:['#9D85B5','images/khaib-mark-purple.svg']
};
const browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',
  headless:true,
  args:['--no-sandbox','--disable-dev-shm-usage']
});
try {
 for(const viewport of [{width:390,height:844,isMobile:true,deviceScaleFactor:2},
                          {width:320,height:640,isMobile:true,deviceScaleFactor:2},
                          {width:1366,height:768,deviceScaleFactor:1}]){
   const page=await browser.newPage();
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.setViewport(viewport);
   try {
     const response=await page.goto(site+'?khaib-theme-smoke='+Date.now(),{
       waitUntil:'domcontentloaded',timeout:35000
     });
     assert.equal(response?.status(),200,'Page did not load');
     await page.waitForFunction(
       ()=>typeof window.setTheme==='function' && document.querySelector('.showcase-brand-icon'),
       {timeout:15000}
     );
     for(const [name,[accent,logo]] of Object.entries(expected)){
       const result=await page.evaluate((theme)=>{
         const button=document.querySelector('.theme-dot[data-theme="'+theme+'"]');
         if(!button)return {error:'theme control not found'};
         button.click(); // Use actual settings button, not only setTheme().
         const brand=document.querySelector('.showcase-brand-icon');
         const mobile=document.querySelector('.vision-top-brand-art');
         return {
           selected:localStorage.getItem('dag_theme'),
           rootTheme:document.documentElement.dataset.dagTheme,
           icon:brand?.getAttribute('src'),
           mobileIcon:mobile?.getAttribute('src'),
           favicon:document.querySelector('link[rel="icon"]')?.getAttribute('href'),
           accent:document.documentElement.style.getPropertyValue('--kh-rose'),
           rgb:document.documentElement.style.getPropertyValue('--kh-rgb'),
           classApplied:document.querySelector('.main-container')?.classList.contains('vision-ui'),
           horizontalOverflow:document.documentElement.scrollWidth>innerWidth+3
         };
       },name);
       assert.equal(result.selected,name, 'Theme was not saved');
       assert.equal(result.rootTheme,name,'UI theme token did not switch');
       assert.equal(result.icon,logo,'Sidebar logo did not switch');
       assert.equal(result.mobileIcon,logo,'Mobile logo did not switch');
       assert.equal(result.favicon,'/'+logo,'Favicon did not switch');
       assert.equal(result.accent,accent,'Dynamic UI palette did not switch');
       assert.equal(result.classApplied,true,'Player UI not initialized');
       assert.equal(result.horizontalOverflow,false,'Mobile overflow');
       console.log('LIVE_KHAIB_THEME',viewport.width,name,JSON.stringify(result));
     }
     await page.reload({waitUntil:'domcontentloaded'});
     await page.waitForFunction(()=>document.querySelector('.showcase-brand-icon'),{timeout:15000});
     const restored=await page.evaluate(()=>({
       selected:localStorage.getItem('dag_theme'),
       icon:document.querySelector('.showcase-brand-icon')?.getAttribute('src')
     }));
     assert.equal(restored.selected,'purple','Theme did not persist after reload');
     assert.equal(restored.icon,expected.purple[1],'Logo did not persist after reload');
     assert.deepEqual(errors,[],'JavaScript errors');
     console.log('LIVE_KHAIB_THEME_MOBILE_AND_DESKTOP_OK',viewport.width,viewport.height);
   } finally {await page.close();}
 }
}finally{await browser.close();}
