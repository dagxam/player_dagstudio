import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const js=read('script.js'),html=read('index.php'),side=read('studio-next.js');
const css=read('studio-next.css'),sw=read('sw.js');
const labels=[...side.matchAll(/^add\('([^']+)','([^']+)'/gm)].map(m=>m[2]);
assert.deepEqual(labels,['Поиск','Моя волна','Плейлисты','Скачано','Подборки','Настройки']);
assert.match(html,/data-theme="rainbow"/);
assert.match(html,/id="rainbow-speed-input"/);
assert.match(html,/oninput="setRainbowSpeed\(this.value\)"/);
assert.match(css,/\.theme-choice-rainbow/);
assert.match(css,/rainbow-speed-control\[hidden\]/);
assert.match(js,/function setRainbowSpeed\(value\)/);
assert.match(js,/startRainbowCycle\(\)/);
assert.match(js,/setInterval\(\(\)=>applyRainbowFrame\(\),180\)/);
assert.match(js,/document\.hidden/);
assert.match(js,/rainbow:\s*\{main:/);
const start=js.indexOf('function rainbowRgb(');
const end=js.indexOf('\nfunction applyRainbowFrame(',start);
assert.ok(start>0&&end>start,'Rainbow colour conversion exists');
const palette={Math,Number};
runInNewContext(js.slice(start,end)+'\nglobalThis.convert=rainbowRgb',palette);
for(const hue of [0,60,120,180,240,300]){
    const rgb=palette.convert(hue);
    assert.equal(rgb.length,3);
    for(const n of rgb)assert.ok(n>=0&&n<=255);
}
const reasonStart=js.indexOf('function offlineCacheReason(');
const reasonEnd=js.indexOf('\nfunction rememberOfflineStoredTrack(',reasonStart);
assert.ok(reasonStart>0&&reasonEnd>reasonStart,'Cache retention policy exists');
const reason={window:{}};
runInNewContext(js.slice(reasonStart,reasonEnd)+'\nglobalThis.resolveReason=offlineCacheReason',reason);
assert.equal(reason.resolveReason('playlist','manual'),'manual');
assert.equal(reason.resolveReason('completed','playlist'),'completed');
assert.equal(reason.resolveReason('manual','completed'),'manual');
const cacheStart=js.indexOf('async function cacheTrackSilently(');
const cacheEnd=js.indexOf('\nasync function getDeviceCachedAudio(',cacheStart);
assert.ok(cacheStart>0&&cacheEnd>cacheStart);
const cache=js.slice(cacheStart,cacheEnd);
assert.match(cache,/options\.reason !== 'completed'/);
assert.doesNotMatch(cache,/isUrlStillInAnyPlaylist/);
assert.match(js,/cacheTrackSilently\(finishedTrack, \{ reason: 'completed'/);
assert.match(js,/rememberOfflineStoredTrack\(job\.track\)/);
assert.match(js,/enqueueNativeTrackCache\(track,'manual',true\)/);
assert.match(js,/enqueueWebTrackCache\(track,'manual',true\)/);
assert.match(js,/window\.downloadTrackFile = function\(index\)/);
assert.match(js,/window\.downloadTrack = function\(index\)/);
assert.match(js,/if\(cached\?\.inCache\)ready\.push\(track\)/);
assert.match(js,/getDeviceCachedAudio\(track\)/);
assert.match(js,/const blob = await response\.blob\(\)/);
assert.match(js,/await cache\.put\(cacheUrl, new Response\(blob/);
assert.match(js,/if\(!force && \(entry\?\.reason==='manual'\|\|entry\?\.reason==='completed'\)\)return false/);
assert.match(sw,/dagstudio-player-shell-v\d+/);
console.log('RAINBOW_SPEED_SEARCH_AND_OFFLINE_COMPLETE_MANUAL_RETENTION_OK');

// Two independent devices use the same account. Only a local playback
// gesture or a previously interrupted transfer starts an automatic save.
const syncCode=js.slice(js.indexOf('function playlistPendingKey()'),js.indexOf('function notifyOfflineReady('));
const track={url:'https://test.invalid/song.mp3',title:'Песня'};
for(const device of ['web','android']){
 const state=new Map(),jobs=[];
 const context={playlists:[{tracks:[track]}],currentUser:'listener',
  localStorage:{getItem:k=>state.get(k),setItem:(k,v)=>state.set(k,v)},
  canonicalTrackUrl:t=>t.url,canSaveTrackOffline:t=>!t.restricted,offlineCatalogRead:()=>[],
  isUrlStillInAnyPlaylist:t=>t.url===track.url,queuePlaylistTrackOnDevice:t=>jobs.push(t.url)};
 runInNewContext(syncCode,context);
 context.syncPlaylistOfflineCache();
 context.syncPlaylistOfflineCache({url:'https://test.invalid/other.mp3'});
 context.syncPlaylistOfflineCache({...track,restricted:true});
 context.syncPlaylistOfflineCache({...track,_playingFromCache:true});
 assert.equal(jobs.length,0,device);
 context.syncPlaylistOfflineCache(track);
 assert.deepEqual(jobs,[track.url]);
 context.currentUser='other';
 context.syncPlaylistOfflineCache();
 assert.equal(jobs.length,1);
 context.currentUser='listener';
 context.syncPlaylistOfflineCache();
 assert.equal(jobs.length,2,'Resume an interrupted save only for its owner');
 context.markOfflinePending(track.url,false);
 context.syncPlaylistOfflineCache();
 assert.equal(jobs.length,2,'A finished save must not requeue');
}
const keys={canonicalTrackUrl:t=>t.url,isDagServerMedia:()=>false,buildProxyUrl:(t,o)=>
 JSON.stringify([t.url||t,t.source,o.norange,o.weak])};
runInNewContext(js.slice(js.indexOf('function offlineWebKeys('),js.indexOf('async function webTrackAlreadyCached(')),keys);
assert.equal(keys.offlineWebKeys(track)[0],keys.offlineWebKeys({...track,source:'[MUZPACE]'})[0]);
console.log('PLAYLIST_SAVE_FIRST_PLAY_RESTART_ACCOUNT_AND_NETWORK_KEYS_OK');

const uploads={DAG_SERVER_ORIGIN:'https://pl.khaib.ru',IS_NATIVE_APP:false};
runInNewContext(js.slice(js.indexOf('function resolveMediaUrl('),js.indexOf('function shouldProxyMedia(')),uploads);
for(const value of ['uploads/track_a.mp3','/uploads/track_a.mp3']){
 assert.equal(uploads.isRemoteMediaUrl(value),true);
 assert.equal(uploads.isDagServerMedia(value),true);
}
assert.equal(uploads.resolveMediaUrl('blob:test'),'blob:test');
const queue={offlineBatch:{pending:new Set(['x'])},offlineBuildSerial:1,
 nativeCacheQueue:[{}],webCacheQueue:[{}],nativeCacheQueuedUrls:new Set(['n']),
 webCacheQueuedUrls:new Set(['w']),nativeCacheRetryTimer:0,webCacheRetryTimer:0,
 webCacheAbortController:null,clearTimeout};
runInNewContext(js.slice(js.indexOf('function resetDeviceDownloadQueue('),js.indexOf('async function handleLogout(')),queue);
queue.resetDeviceDownloadQueue();
assert.equal(queue.offlineBatch,null);
assert.equal(queue.nativeCacheQueuedUrls.size+queue.webCacheQueuedUrls.size,0);
assert.equal(queue.nativeCacheQueue.length+queue.webCacheQueue.length,0);
