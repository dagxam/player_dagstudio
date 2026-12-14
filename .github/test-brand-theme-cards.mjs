import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('index.php'),css=read('khaib-theme.css'),vision=read('studio-vision.js');
const sw=read('sw.js'),script=read('script.js'),native=read('scripts/build-native-web.mjs');
const names={khaib:'Khaib',red:'Рубин',green:'Шалфей',blue:'Сталь',purple:'Слива',rainbow:'Радуга'};
assert.match(html,/id="player-theme-current"/);
assert.match(html,/class="theme-current-summary"/);
assert.match(html,/class="theme-current-orb"/);
assert.match(html,/class="theme-options" role="group" aria-label="Цветовая тема плеера"/);
const cards=[...html.matchAll(/<button type="button" class="theme-dot theme-choice theme-choice-([^"]+)" data-theme="([^"]+)" onclick="setTheme\('([^']+)'\)" aria-label="([^"]+)" aria-pressed="false">([\s\S]*?)<\/button>/g)];
assert.equal(cards.length,6,'Exactly six theme choices');
for(const [,klass,theme,action,aria,inside] of cards){
  assert.equal(klass,theme);assert.equal(action,theme);
  assert.ok(aria.length>10,'Accessible name for '+theme);
  assert.match(inside, new RegExp('<strong class="theme-choice-name">'+names[theme]+'</strong>'));
  assert.match(inside,/class="theme-choice-mark" src="images\/khaib-mark(?:-(?:red|green|blue|purple))?\.svg"/);
  assert.match(inside,/class="theme-choice-wave"/);
}
assert.match(vision,/const heroLogo = el\('img', 'vision-hero-logo'\)/);
assert.match(vision,/heroLogo\.dataset\.khaibBrand = '1'/);
assert.match(vision,/vision-hero-identity/);
assert.match(vision,/vision-hero-title-main/);
assert.match(vision,/vision-hero-title-accent/);
assert.match(vision,/button\('vision-hero-settings', 'Выбрать цвет плеера', 'palette', openSettings\)/);
assert.match(vision,/window\.addEventListener\('dag-theme-applied', syncThemeDisplay/);
assert.match(vision,/const target = document\.getElementById\('player-theme-current'\)/);
for(const selector of ['.theme-choice-visual','.theme-choice-mark','.theme-current-summary',
 '.vision-hero-identity','.vision-hero-logo','.vision-hero-title-accent'])
 assert.ok(css.includes(selector),'Missing style '+selector);
assert.match(css,/color:var\(--theme-bright/,'Hero emphasis must follow theme');
assert.match(css,/@media\(max-width:380px\)/,'Tight viewport requires compact layout');
assert.match(css,/2406 — Mobile Wave stations are single-row chips/);
assert.match(css,/scroll-snap-type:x proximity/);
assert.match(css,/padding-top:calc\(113px \+ var\(--dag-status-inset-top,env\(safe-area-inset-top,0px\)\)\)/,
  'The song title must receive more viewport height than the old large station rail');
assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
assert.match(html,/khaib-theme\.css\?v=6/);
assert.match(html,/studio-vision\.js\?v=19/);
assert.match(html,/script\.js\?v=2406/);
assert.match(sw,/dagstudio-player-shell-v2426/);
assert.match(sw,/khaib-theme\.css\?v=6/);
assert.match(sw,/studio-vision\.js\?v=19/);
assert.match(script,/WEB_BUILD_LABEL = '2406'/);
assert.match(script,/\.register\('\/sw\.js\?v=2426'/);
assert.match(native,/copyFile\(join\(root, 'khaib-theme\.css'\)/);
assert.match(native,/copyFile\(join\(root, 'studio-vision\.js'\)/);
assert.match(native,/copyFile\(join\(root, 'studio-vision\.css'\)/);
console.log('KHAIB_BRANDED_HERO_SIX_THEME_PREVIEWS_SYNCED_LOGO_MOBILE_PWA_APK_OK');
const activity=read('native/android/MainActivity.java');
assert.match(activity,/public void onResume\(\)/);
assert.match(activity,/setStatusBarColor\(Color\.TRANSPARENT\)/);
assert.match(activity,/setStatusBarContrastEnforced\(false\)/);
assert.match(activity,/view\.setPadding\(safe\.left, top, safe\.right/);
assert.match(activity,/getInsetsIgnoringVisibility\(/);
assert.match(activity,/setAttribute\('data-dag-native-top-reserved','1'\)/);
assert.match(html,/--dag-legacy-top: max\(32px,/);
assert.match(activity,/onPageCommitVisible\(WebView view/);
assert.equal(JSON.parse(read('capacitor.config.json')).plugins.SystemBars.insetsHandling,'disable');
