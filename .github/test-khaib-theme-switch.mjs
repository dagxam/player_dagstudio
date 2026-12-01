import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const js=read('script.js'),html=read('index.php'),sw=read('sw.js'),
      nav=read('studio-next.js'),vision=read('studio-vision.js');
const css=read('khaib-theme.css'),builder=read('scripts/build-native-web.mjs');
const themes={
 khaib:['#B77380','images/cover.png','images/khaib-mark.svg'],
 red:['#B96371','images/r.png','images/khaib-mark-red.svg'],
 green:['#729C83','images/z.png','images/khaib-mark-green.svg'],
 blue:['#7394B8','images/s.png','images/khaib-mark-blue.svg'],
 purple:['#9D85B5','images/f.png','images/khaib-mark-purple.svg']
};
for(const [name,[accent,png,logo]] of Object.entries(themes)){
 assert.ok(js.includes("main:'"+accent+"'"),name+' color missing');
 assert.ok(js.includes("img:'"+png+"'"),name+' PNG alias missing');
 assert.ok(js.includes("logo:'"+logo+"'"),name+' icon missing');
 assert.ok(read(logo).includes('<svg'),name+' vector missing');
 assert.ok(sw.includes("'/"+logo+"'"),name+' icon not offline');
 if(name!=='khaib'){
   assert.ok(sw.includes("'/"+png+"'"),name+' PNG not offline');
   assert.ok(builder.includes("'"+name+"','"+png.slice(7)+"'"),name+' PNG not built');
 }
}
for(const [asset,version] of [['khaib-theme.css','3'],['script.js','2402'],['studio.js','9'],['studio-next.js','23'],['studio-vision.js','18']]){
 assert.ok(html.includes(asset+'?v='+version),'HTML version mismatch '+asset);
 assert.ok(sw.includes('/'+asset+'?v='+version),'SW version mismatch '+asset);
}
assert.match(js,/window\.applyThemeLogos = applyThemeLogos/);
assert.match(js,/root\.style\.setProperty\(key,value\)/);
assert.match(js,/const placeholders = Object\.values\(colorThemes\)/);
assert.match(css,/--kh-rgb/);
assert.match(css,/html\[data-dag-theme="rainbow"\]/);
assert.match(nav,/getKhaibThemeLogo/);
assert.match(nav,/colorThemes\[name\]\?\.logo/);
assert.doesNotMatch(nav,/brandIcon\.src\s*=\s*img\b/);
assert.doesNotMatch(read('studio.js'),/studio-header-logo/);
assert.match(vision,/mobileBrandImage\.dataset\.khaibBrand/);

// Run the real color-theme selection code against a DOM-like image collection.
const brand={tagName:'IMG',dataset:{},src:'images/khaib-mark.svg',
 getAttribute(k){return this[k]??null},setAttribute(k,v){this[k]=v}};
const placeholder={tagName:'IMG',dataset:{},src:'images/cover.png',
 getAttribute(k){return this[k]??null},setAttribute(k,v){this[k]=v}};
const cover={tagName:'IMG',dataset:{},src:'https://example.org/actual-track-art.jpg',
 getAttribute(k){return this[k]??null},setAttribute(k,v){this[k]=v}};
const icon={href:'/images/faviconch.png',setAttribute(k,v){this[k]=v}};
const touch={href:'/images/faviconch.png',setAttribute(k,v){this[k]=v}};
const store=new Map([['dag_theme','khaib']]);
const document={
 documentElement:{style:{setProperty(){}},dataset:{}},
 getElementById(id){return id==='cover-img'?cover:null},
 querySelectorAll(sel) {
  if(sel.includes('img[data-khaib-brand]'))return [brand];
  if(sel==='img.theme-aware-thumb')return [placeholder];
  if(sel==='link[rel="icon"]')return [icon];
  return [];
 },
 querySelector(sel){
  if(sel==='#cover-img')return cover;
  if(sel==='link[rel="apple-touch-icon"]')return touch;
  return null;
 }
};
const localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};
const themeStart=js.indexOf('const colorThemes = {');
const themeEnd=js.indexOf('};',themeStart);
const helpersStart=js.indexOf('function getKhaibThemeLogo()');
const helpersEnd=js.indexOf('\nfunction loadTheme()',helpersStart);
assert.ok(themeStart>0&&themeEnd>themeStart&&helpersStart>0&&helpersEnd>helpersStart);
const mock={
 document,localStorage,console,currentUser:null,
 applyThemePalette(name){document.documentElement.dataset.dagTheme=name},
 startRainbowCycle(){},window:null
};
mock.window=mock;
runInNewContext(js.slice(themeStart,themeEnd+2)+'\n'+js.slice(helpersStart,helpersEnd),mock);
for(const [name,[accent,png,logo]] of Object.entries(themes)){
 mock.setTheme(name,false);
 assert.equal(brand.src,logo,'sidebar icon mismatch '+name);
 assert.equal(placeholder.src,png,'track placeholder mismatch '+name);
 assert.equal(icon.href,'/'+logo,'browser favicon mismatch '+name);
 assert.equal(localStorage.getItem('dag_theme'),name,'theme not saved '+name);
 assert.equal(cover.src,'https://example.org/actual-track-art.jpg','actual album art was overwritten');
 assert.equal(mock.getKhaibThemeLogo(),logo,'logo not restored '+name);
}
console.log('KHAIB_THEME_BRAND_PNG_FAVICON_PALETTE_ALBUM_ART_PERSISTENCE_OK');
