import puppeteer from 'puppeteer-core';
import assert from 'node:assert/strict';

const browser=await puppeteer.launch({
  executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',
  headless:true,args:['--no-sandbox','--disable-dev-shm-usage']
});
try{
  for(const viewport of [
    {width:1280,height:800},{width:1024,height:600},
    {width:800,height:480},{width:390,height:844},{width:320,height:568}
  ]){
    const page=await browser.newPage();
    await page.setViewport(viewport);
    const faults=[];page.on('pageerror',err=>faults.push(err.message));
    const response=await page.goto((process.env.PLAYER_URL||'https://pl.khaib.ru/')+
      '?visualizer-smoke='+Date.now(),{waitUntil:'domcontentloaded',timeout:45000});
    await page.waitForFunction(()=>!!document.querySelector('.main-container.vision-ui')&&
      !!document.getElementById('vision-viz-mode') &&
      !!document.getElementById('vision-viz-theme-name'),{
        timeout:20000
      });
    const result=await page.evaluate(async()=>{
      const root=document.querySelector('.main-container');
      const settings=document.querySelector('.vision-viz-settings');
      const menu=document.getElementById('menu-modal');
      const preview=document.getElementById('vision-viz-preview');
      const stage=document.querySelector('.vision-viz-stage');
      const theme=localStorage.getItem('dag_theme')||'khaib';
      const state=()=>JSON.parse(localStorage.getItem('dag_visualizer_settings_v1')||'null');
      const expectedColor=()=>getComputedStyle(document.documentElement)
        .getPropertyValue('--theme-bright').trim();
      const previewColor=()=>getComputedStyle(settings)
        .getPropertyValue('--viz-selected-color').trim();
      const name=document.getElementById('vision-viz-theme-name');
      const hint=document.getElementById('vision-viz-mode-hint');
      if(!settings||!preview||!stage||!menu||!name||!hint)
        throw Error('Required visualization UI missing');
      if(document.querySelector('[data-viz-palette]') ||
         document.getElementById('vision-viz-custom-color') ||
         document.getElementById('vision-viz-color'))
         throw Error('Duplicated independent color palette is still present');
      if(previewColor()!==expectedColor())
         throw Error('Visualizer does not use the player theme');
      // Old cloud settings may contain a manual color. It cannot override
      // the user's current appearance after migrating to theme-only colors.
      window.dispatchEvent(new CustomEvent('dag-profile-visualizer',{
        detail:{value:{mode:'bars',intensity:'normal',quality:'auto',
          color:'custom',customColor:'#FF0000'}}
      }));
      if(previewColor()!==expectedColor())
        throw Error('Legacy manual color is still overriding player theme');
      const expectedNames={khaib:'Khaib',brown:'Khaib',red:'Рубин',
        green:'Шалфей',blue:'Сталь',purple:'Слива',rainbow:'Радуга'};
      const autoModes={khaib:'bars',brown:'bars',red:'pulse',green:'wave',
        blue:'circle',purple:'neon',rainbow:'neon'};
      const mode=document.getElementById('vision-viz-mode');
      mode.value='auto';mode.dispatchEvent(new Event('change',{bubbles:true}));
      for(const chosen of ['red','green','blue','purple','khaib']){
        window.setTheme(chosen,false);
        if(previewColor()!==expectedColor() ||
           preview.dataset.vizMode!==autoModes[chosen] ||
           name.textContent!==expectedNames[chosen])
           throw Error('Auto visualizer did not follow the theme '+chosen);
      }
      window.setTheme(theme,false);
      menu.classList.add('show');
      const card=settings.getBoundingClientRect(),w=window.innerWidth;
      if(card.width<160||card.left<0||card.right>w+2)
        throw Error('Settings card out of viewport '+JSON.stringify({w,card:card.toJSON()}));
      const marks=preview.querySelectorAll('.vision-viz-preview-mark').length;
      if(marks!==17)throw Error('Preview not initialized: '+marks);
      const modes=['bars','wave','circle','pulse','particles','neon','minimal','impulse','auto'];
      for(const selected of modes){
        mode.value=selected;mode.dispatchEvent(new Event('change',{bubbles:true}));
        const rendered=selected==='auto'?(autoModes[theme]||'bars'):selected;
        if(preview.dataset.vizMode!==rendered||state()?.mode!==selected)
          throw Error('Animation selection failed '+selected);
      }
      const persisted=state();
      if(persisted?.color!==undefined||persisted?.customColor!==undefined)
        throw Error('Old separate palette must not persist in new settings');
      mode.value='off';mode.dispatchEvent(new Event('change',{bubbles:true}));
      if(!preview.classList.contains('is-off') ||
         !document.getElementById('vision-viz-status').classList.contains('is-off'))
        throw Error('Off mode does not stop preview');
      mode.value='bars';mode.dispatchEvent(new Event('change',{bubbles:true}));
      // Modal and fullscreen are separate views: check the background without
      // changing the user's real play queue or triggering audio.
      menu.classList.remove('show');
      root.classList.add('vision-player-expanded');
      await new Promise(resolve=>setTimeout(resolve,180));
      if(!root.classList.contains('vision-viz-visible'))
        throw Error('Visualizer not activated in expanded player');
      const css=getComputedStyle(stage);
      if(css.backgroundImage!=='none'||
         css.backgroundColor!=='rgba(0, 0, 0, 0)'||
         css.boxShadow!=='none'||css.borderTopWidth!=='0px')
        throw Error('Black visualizer panel remains: '+JSON.stringify({
          bg:css.backgroundImage,color:css.backgroundColor,
          shadow:css.boxShadow,border:css.borderTopWidth
        }));
      const canvas=stage.querySelector('canvas');
      if(!canvas||!canvas.width||!canvas.height)
        throw Error('Visualizer canvas not rendering');
      const bounds=stage.getBoundingClientRect();
      if(bounds.width<50||bounds.height<60||bounds.right>window.innerWidth+2)
        throw Error('Expanded visualizer clipped '+JSON.stringify(bounds.toJSON()));
      root.classList.remove('vision-player-expanded');
      return {viewport:window.innerWidth+'x'+window.innerHeight,
        choices:modes.length,previewMarks:marks,themeColor:expectedColor(),
        transparent:true,stageSize:[Math.round(bounds.width),Math.round(bounds.height)],
        themeSynced:true};
    });
    assert.equal(faults.length,0,'Browser errors '+faults.join('; '));
    console.log('VISUALIZER_AUTO_THEME_AND_NEW_MODES_TRANSPARENT_STAGE_OK',JSON.stringify(result));
    await page.close();
  }
  console.log('VISUALIZER_ANDROID_TEYES_MOBILE_DESKTOP_SETTINGS_SUCCESS');
}finally{await browser.close();}
