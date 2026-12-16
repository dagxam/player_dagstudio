import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const src=read('script.js'),vision=read('studio-vision.js'),css=read('studio-vision.css');
const html=read('index.php'),sw=read('sw.js');
const start=src.indexOf('const WAVE_GENRE_STORAGE_KEY=');
const end=src.indexOf('async function radioSearchPage(',start);
const rules=src.indexOf('const WAVE_THEME_RULES=');
const rulesEnd=src.indexOf('// Normalizes artist collaborations',rules);
const match=src.indexOf('const WAVE_NASHEED_ARTISTS=');
const matchEnd=src.indexOf('function waveReleasePriority(',match);
assert.ok(start>=0&&end>start&&rules>=0&&rulesEnd>rules&&match>=0&&matchEnd>match);

const store=new Map(),events=[];
const ctx={
 localStorage:{
  getItem:key=>store.get(key)||null,
  setItem:(key,v)=>store.set(key,String(v)),
  removeItem:key=>store.delete(key)
 },
 window:{dispatchEvent:e=>events.push(e.detail?.genre)},
 CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail}},
 waveWarmState:null,
 tasteOwnerKey:()=> 'listener',
 playlists:[],waveLibrarySeeds:()=>[],
 normalizeTrackIdentity:value=>String(value||'').toLocaleLowerCase().trim(),
 INSTANT_MIX_ARTISTS:{
  caucasus:['Ислам Итляшев','Зульфия Чотчаева'],
  russian:['JONY','Баста'],foreign:['Dua Lipa','The Weeknd']
 }
};
runInNewContext(src.slice(start,end),ctx);
runInNewContext(src.slice(rules,rulesEnd),ctx);
runInNewContext(src.slice(match,matchEnd),ctx);
assert.equal(ctx.getWaveGenre(),'all');
assert.equal(ctx.waveSearchDirections([]).slice(0,4).map(v=>v.theme).join(','),
 'russian-pop,caucasus,foreign,nasheeds');

for(const [genre,expected] of [
 ['caucasus',new Set(['caucasus','dagestan','avar','lezgin','dargin','kumyk','chechen'])],
 ['russian',new Set(['russian-pop'])],
 ['foreign',new Set(['foreign'])],
 ['nasheeds',new Set(['nasheeds'])]
]){
 assert.equal(ctx.setWaveGenre(genre),true);
 assert.equal(ctx.getWaveGenre(),genre);
 const dirs=ctx.waveSearchDirections([]);
 assert.ok(dirs.length>=8,genre+' has sufficient distinct discovery directions');
 assert.ok(dirs.every(d=>expected.has(d.theme)),genre+' must not search unrelated genres');
 assert.ok(dirs.slice(0,5).every(d=>d.query.includes(String(new Date().getFullYear()))),
  genre+' prioritizes release-year search terms');
 assert.equal(ctx.nextWaveSearchCursor(),0,genre+' starts with its own cursor');
 assert.equal(ctx.nextWaveSearchCursor(),1,genre+' keeps its station cursor');
}
assert.equal(ctx.setWaveGenre('all'),true);
assert.equal(ctx.nextWaveSearchCursor(),0,'All station cursor survives genre changes');
assert.equal(ctx.setWaveGenre('invalid'),false);
assert.deepEqual(events,['caucasus','russian','foreign','nasheeds','all']);

assert.equal(ctx.waveGenreMatchesTrack({artist:'Ислам Итляшев'},'caucasus',{fallback:'Магамет Дзыбов'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Dua Lipa'},'caucasus',{fallback:'Ислам Итляшев'}),false);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Dua Lipa'},'foreign',{fallback:'The Weeknd'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'JONY'},'russian',{fallback:'Баста'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',genre:'русская поп музыка'},'russian',{}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',genre:'Caucasian music'},'foreign',{}),false);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Ali Gashi',title:'NASHEED KHAYR'},'nasheeds',{theme:'nasheeds'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',title:'Прекрасный день',genre:'Pop'},'nasheeds',{theme:'nasheeds'}),false);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',title:'Нашид про любовь'},'all',{theme:'nasheeds'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',title:'Обычный поп-хит'},'all',{theme:'nasheeds'}),false);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',title:'nasheed 2026'},'nasheeds',{theme:'nasheeds'}),true);
assert.equal(ctx.waveGenreMatchesTrack({artist:'Неизвестно',title:'Naat',genre:'Islamic vocal'},'nasheeds',{theme:'nasheeds'}),true);
assert.ok(ctx.waveSearchDirections([]).some(d=>d.theme==='nasheeds'&&d.fallback==='Ali Gashi'));

for(const name of ['Эльбрус Джанмирзоев','Ислам Итляшев','Султан Лагучев',
 'Магамет Дзыбов','Патимат Расулова','Зульфия Чотчаева','Айна Гетагазова'])
 assert.ok(src.includes(JSON.stringify(name)),'Caucasus artist pool has '+name);
for(const key of ['all','caucasus','russian','foreign','nasheeds'])
 assert.ok(vision.includes("['"+key+"'"),'Missing selector '+key);
assert.match(vision,/vision-wave-genre-panel/);
assert.match(vision,/setWaveGenre\?\.\(key\)/);
assert.match(vision,/startQuickMix\('wave'\)/);
assert.match(css,/grid-template-columns:[^;]*clamp\(190px,21vw,286px\)/);
assert.match(css,/\.vision-ui \.vision-wave-genre-option\{[\s\S]*?background:transparent!important;/,
 'Wave station choices must be unfilled, without tile backgrounds');
assert.match(css,/\.vision-ui \.vision-wave-genre-option\.active\{[\s\S]*?box-shadow:inset 2px 0/,
 'Selected station uses a slim theme-colored accent instead of a filled tile');

assert.match(css,/@media\(max-width:768px\)/);
assert.match(html,/script\.js\?v=2406/);
assert.match(html,/studio-vision\.js\?v=19/);
assert.match(html,/studio-vision\.css\?v=\d+/);
assert.match(sw,/dagstudio-player-shell-v2426/);

const khaib=read('khaib-theme.css');
const waveBackground=khaib.split('/* === KHAIB WAVE THEME-BACKDROP === */')[1];
assert.ok(waveBackground,'Missing cohesive Khaib Wave background');
assert.match(waveBackground,/url\('images\/khaib-hero\.svg'\)/,
 'Wave shares Khaib artwork behind the player and station rail');
assert.match(waveBackground,/>\.left-col\{background:transparent!important/,
 'Full-width Wave artwork must remain visible');
assert.match(waveBackground,/>\.vision-wave-genre-panel\{[\s\S]*?background:transparent!important/,
 'Wave rail must not obscure the backdrop');
assert.match(waveBackground,/backdrop-filter:none!important/,
 'No heavy blur obscures the waveform');
assert.match(waveBackground,/rgba\(var\(--kh-rgb\),\.24\)/,
 'Selected radio station follows the chosen color');
assert.match(waveBackground,/@media\(max-width:768px\)/,
 'Wave background must also render on mobile');
console.log('WAVE_TRANSPARENT_FULL_WIDTH_BACKDROP_AND_RADIO_SELECTION_OK');

console.log('WAVE_2026_FOUR_GENRES_NASHEED_METADATA_FILTER_AND_STATION_PERSISTENCE_OK');

ctx.quickMixReleaseTimestamp=t=>t.release_date?Date.parse(t.release_date):0;
for(const [key,label] of ctx.window.waveStationGroups.regions){
 assert.equal(ctx.setWaveGenre(key),true);
 assert.ok(ctx.waveSearchDirections([]).every(d=>d.theme===key));
 assert.ok(ctx.waveGenreMatchesTrack({title:label+' песни'},key,{}));
 assert.equal(ctx.waveGenreMatchesTrack({title:'Чужая музыка'},key,{}),false);
}
assert.equal(ctx.window.waveStationGroups.regions.length,6);
for(const [key] of ctx.window.waveStationGroups.years){
 assert.equal(ctx.setWaveGenre(key),true);
 const year=key==='fresh'?new Date().getUTCFullYear():Number(key.slice(3));
 assert.ok(ctx.waveGenreMatchesTrack({release_date:year+'-05-01'},key,{}));
 assert.equal(ctx.waveGenreMatchesTrack({title:'Хиты '+year,release_date:'1974-01-01'},key,{}),false);
}
assert.ok(ctx.waveGenreMatchesTrack({title:'Дискотека 90-х'},'era1990',{}));
