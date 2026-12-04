import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const js=read('studio-vision.js'),html=read('index.php'),css=read('studio-vision.css');
const sound=read('script.js'),sw=read('sw.js');
const modeStart=html.indexOf('<select id="vision-viz-mode">');
assert.ok(modeStart>0);
const modeMarkup=html.slice(modeStart,html.indexOf('</select>',modeStart)+9);
const options=[...modeMarkup.matchAll(/<option value="(auto|bars|wave|circle|pulse|particles|neon|minimal|impulse|off)">([^<]+)<\/option>/g)]
  .map(v=>v[1]);
assert.deepEqual(options,['bars','auto','wave','circle','pulse','particles','neon','minimal','impulse','off']);
assert.match(html,/Цвет как у плеера/);
assert.match(html,/id="vision-viz-theme-name"/);
assert.match(html,/id="vision-viz-mode-hint"/);
assert.doesNotMatch(html,/data-viz-palette|vision-viz-custom-color|id="vision-viz-color"/);
assert.doesNotMatch(js,/vizColorButtons|vizCustomColor|VISUALIZER_COLORS/);
assert.match(js,/const visualizerDefaults = \{mode:'bars',intensity:'normal',quality:'auto'\}/);
assert.match(js,/getPropertyValue\('--theme-bright'\)/);
assert.match(css,/--viz-selected-color:var\(--theme-bright,#FFB978\)!important/);
for(const mode of ['bars','wave','circle','pulse','particles','neon','minimal','impulse'])
  assert.match(js,new RegExp("mode==='"+mode+"'"),mode+' must have distinct Canvas drawing');
for(const mode of ['neon','minimal','impulse'])
  assert.match(css,new RegExp('data-viz-mode="'+mode+'"'),mode+' must have a preview');
assert.match(js,/const visualizerFrameRate =/);
assert.match(js,/quality === 'economy'/);
assert.match(js,/if \(!vizContext \|\| !visualizerActive\(\)/);
assert.match(sw,/dagstudio-player-shell-v2426/);
assert.match(html,/studio-vision\.js\?v=19/);
assert.match(html,/studio-vision\.css\?v=\d+/);
assert.match(sound,/WEB_BUILD_LABEL = '2406'/);

// Exercise real theme -> automatic mode and theme token reads without audio.
const from=js.indexOf('  const VISUALIZER_THEME_NAMES =');
const to=js.indexOf('  const roundedVisualizerRect =',from);
assert.ok(from>0&&to>from);
const state={
  document:{documentElement:{dataset:{dagTheme:'khaib'}}},
  localStorage:{getItem:()=>null},
  window:{getComputedStyle:()=>({getPropertyValue:()=> '#B77380'})}
};
runInNewContext('let visualizerSettings={mode:"auto"};\n'+js.slice(from,to)+
 '\nglobalThis.test={activeVisualizerTheme,effectiveVisualizerMode,visualizerColor,'
 +'manual(mode){visualizerSettings.mode=mode;}};',state);
const choices={khaib:'bars',red:'pulse',green:'wave',blue:'circle',purple:'neon',rainbow:'neon'};
for(const [theme,mode] of Object.entries(choices)){
  state.document.documentElement.dataset.dagTheme=theme;
  assert.equal(state.test.effectiveVisualizerMode(),mode,'Auto theme '+theme);
  assert.equal(state.test.visualizerColor(),'#B77380');
}
state.test.manual('minimal');
assert.equal(state.test.effectiveVisualizerMode(),'minimal','Manual choice survives theme');
const normFrom=js.indexOf('  const VISUALIZER_OPTIONS =');
const normTo=js.indexOf('  let visualizerSettings =',normFrom);
assert.ok(normFrom>0&&normTo>normFrom);
const normalize={};
runInNewContext(js.slice(normFrom,normTo)+
 '\nglobalThis.normalize=normalizeVisualizerSettings;',normalize);
const previous=normalize.normalize({mode:'wave',color:'custom',
  customColor:'#FF0000',quality:'economy',intensity:'strong'});
assert.equal(previous.mode,'wave');
assert.equal(previous.quality,'economy');
assert.equal(previous.intensity,'strong');
assert.equal(previous.color,undefined,'Legacy independent color must be ignored');
assert.equal(previous.customColor,undefined,'Legacy custom color must be ignored');
console.log('VISUALIZER_SINGLE_PLAYER_PALETTE_AUTO_THEME_EIGHT_ANIMATIONS_EQ_UNTOUCHED_OK');
