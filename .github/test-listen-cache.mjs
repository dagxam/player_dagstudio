import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../script.js',import.meta.url),'utf8');
const begin=js.indexOf('function countTrackListening(track, currentTime) {');
const end=js.indexOf('\nfunction isPrematureTrackEnd(',begin);
assert.ok(begin>0&&end>begin);
const context={playbackWanted:true,NATIVE_MEDIA3_ACTIVE:false,
  mainAudio:{paused:false,currentTime:0,duration:120}};
runInNewContext(js.slice(begin,end)+'\nglobalThis.listen=countTrackListening;globalThis.complete=wasTrackFullyHeard;',context);
const full={_listenedSeconds:0,_listenedLastPosition:null,_listenedWasAtStart:false};
for(let t=1;t<=120;t++){context.mainAudio.currentTime=t;context.listen(full,t);}
assert.equal(context.complete(full),true);
const skipped={_listenedSeconds:0,_listenedLastPosition:null,_listenedWasAtStart:false};
for(let t=1;t<=15;t++){context.mainAudio.currentTime=t;context.listen(skipped,t);}
context.mainAudio.currentTime=119;context.listen(skipped,119);
assert.equal(context.complete(skipped),false);
const repeated={_listenedSeconds:0,_listenedLastPosition:null,_listenedWasAtStart:false};
for(let r=0;r<8;r++)for(let t=0;t<=20;t++){context.mainAudio.currentTime=t;context.listen(repeated,t);}
context.mainAudio.currentTime=120;context.listen(repeated,120);
assert.equal(context.complete(repeated),false,'Repeating the same fragment cannot prove a full listen');
assert.match(js,/options\.reason !== 'completed' && options\.reason !== 'next'/);
assert.match(js,/options\.reason === 'next' &&/);
assert.match(js,/!isCurrentTrackFullyReady\(\)/,
  'Only a fully buffered HTML5 track may trigger whole-next-track caching');
assert.doesNotMatch(js,/if \(!isUrlStillInAnyPlaylist\(trackOrUrl\)\) return/);
assert.match(js,/cacheTrackSilently\(finishedTrack, \{ reason: 'completed'/);
assert.doesNotMatch(js,/cacheTrackSilently\(trackData, \{ reason: 'playlist'/);
assert.doesNotMatch(js,/cacheTrackSilently\(pausedTrack,/);
console.log('FULL_LISTEN_OFFLINE_PUBLICATION_OK');

// Native completion is reported by actual Media3 progress, not WebView timers.
context.NATIVE_MEDIA3_ACTIVE=true;
context.mainAudio.fullyHeard=true;
assert.equal(context.complete({_listenedWasAtStart:false}),true);
context.mainAudio.fullyHeard=false;
assert.equal(context.complete(full),false);
assert.match(js,/preferMedia3Cache: reason === 'completed'/);
assert.match(js,/nativeCacheQueue\[0\]\?\.reason !== 'completed'/);
console.log('NATIVE_FULL_LISTEN_OFFLINE_PROMOTION_OK');

assert.match(js,/function findNativeOfflineEntry\(trackOrUrl\)/);
assert.match(js,/matches.length === 1/);
const findStart=js.indexOf('function findNativeOfflineEntry(trackOrUrl)');
const findEnd=js.indexOf('\nasync function getNativeCachedAudio(',findStart);
const offlineMap={
 'https://a.test/one.mp3':{url:'https://a.test/one.mp3',path:'cache/one.mp3',artist:'Алан',title:'Песня',owners:['owner']},
 'https://a.test/other.mp3':{url:'https://a.test/other.mp3',path:'cache/two.mp3',artist:'Алан',title:'Другая',owners:['owner']},
 'https://a.test/private.mp3':{url:'https://a.test/private.mp3',path:'cache/private.mp3',artist:'Скрытый',title:'Трек',owners:['other']}
};
const lookupContext={
 readNativeAudioIndex:()=>offlineMap,currentCacheOwner:()=> 'owner',
 normalizeCacheTrack:track=>track,
 canonicalTrackUrl:track=>track.url,isDagServerMedia:url=>url.startsWith('https://pl.khaib.ru/uploads/'),
 normalizeTrackIdentity:v=>String(v||'').toLowerCase().trim()
};
runInNewContext(js.slice(findStart,findEnd)+'\nglobalThis.lookup=findNativeOfflineEntry;',lookupContext);
assert.equal(lookupContext.lookup({url:'https://a.test/new.mp3',artist:'Алан',title:'Песня'}).entry.path,'cache/one.mp3');
assert.equal(lookupContext.lookup({url:'https://a.test/private.mp3',artist:'Скрытый',title:'Трек'}),null);
offlineMap['https://a.test/duplicate.mp3']={url:'https://a.test/duplicate.mp3',path:'cache/duplicate.mp3',artist:'Алан',title:'Песня',owners:['owner']};
assert.equal(lookupContext.lookup({url:'https://a.test/new.mp3',artist:'Алан',title:'Песня'}),null);
console.log('UNIQUE_SONG_OFFLINE_MATCH_ACROSS_SCREENS_OK');

assert.match(js,/const storedKey = existing.cachedKey \|\| resolved/);
assert.match(js,/path: existing.path/);
console.log('OFFLINE_ALIAS_REUSES_EXISTING_FILE_INDEX_OK');

const queueStart=js.indexOf('function queuePlaylistTrackOnDevice');
const queueEnd=js.indexOf('function syncPlaylistOfflineCache',queueStart);
const guardStart=js.indexOf('function playbackNeedsNetworkPriority');
const guardEnd=js.indexOf('function prioritizePlaybackNetwork',guardStart);
const localJobs=[];
const device={IS_NATIVE_APP:true,playbackWanted:true,
  mainAudio:{paused:false,readyState:4},
  getNetworkProfile:()=>({weak:true}),
  isCurrentTrackFullyReady:()=>false,bufferedSecondsAhead:()=>130,
  canSaveTrackOffline:track=>track.downloadable,
  enqueueNativeTrackCache:(track,reason)=>localJobs.push([track.title,reason]),
  enqueueWebTrackCache:(track,reason)=>localJobs.push([track.title,reason])};
runInNewContext(js.slice(queueStart,queueEnd)+js.slice(guardStart,guardEnd),device);
device.queuePlaylistTrackOnDevice({title:'Added',downloadable:true});
device.queuePlaylistTrackOnDevice({title:'Stream only',downloadable:false});
assert.deepEqual(localJobs,[['Added','playlist']]);
assert.equal(device.deferPlaylistCache('playlist'),true,'Leave playlist files queued during playback');
assert.equal(device.playbackNeedsNetworkPriority(),true,'Weak network protects active audio even with a long buffer');
device.playbackWanted=false;
assert.equal(device.deferPlaylistCache('playlist'),false,'Paused playback releases the local queue');
assert.equal(device.playbackNeedsNetworkPriority(),false);
console.log('DEVICE_LOCAL_PLAYLIST_QUEUE_YIELDS_TO_AUDIO_OK');

// Rights, complete data, and queue persistence use synthetic records only; no external audio requests.
const piece=(a,b)=>js.slice(js.indexOf(a),js.indexOf(b,js.indexOf(a)+a.length));
const allowed={URL,DAG_SERVER_ORIGIN:'https://pl.khaib.ru',resolveMediaUrl:t=>t.startsWith('uploads/')?'https://pl.khaib.ru/'+t:t};
runInNewContext(piece('function canSaveTrackOffline(track)', '\n// The list and fullscreen')+'\nglobalThis.allowed=canSaveTrackOffline;',allowed);
assert.equal(allowed.allowed({url:'uploads/track_demo.wav'}),true);
assert.equal(allowed.allowed({url:'https://pl.khaib.ru/uploads/track_demo.mp3'}),true);
for(const url of ['https://external.invalid/song.mp3','https://pl.khaib.ru/uploads/../proxy.php?url=x','https://pl.khaib.ru.attacker.invalid/uploads/track_demo.mp3','https://pl.khaib.ru/uploads/track_demo.mp3?redirect=x'])assert.equal(allowed.allowed({url}),false);
const checks={};runInNewContext(piece('function completeOfflineAudio(', '\nasync function webTrackAlreadyCached(')+'\nglobalThis.valid=completeOfflineAudio;',checks);
const response=(status,mime,length,range='')=>({status,headers:{get:k=>({'content-type':mime,'content-length':length,'content-range':range})[k]||null}});
assert.equal(checks.valid(response(200,'audio/wav','8192'),{size:8192}),true);
assert.equal(checks.valid(response(206,'audio/wav','8192','bytes 0-8191/16384'),{size:8192}),false);
assert.equal(checks.valid(response(200,'audio/wav','8192'),{size:8191}),false);
assert.equal(checks.valid(response(200,'text/html','8000'),{size:8000}),false);
assert.equal(checks.valid(response(200,'audio/wav','8192','bytes 0-8191/16384'),{size:8192}),false);
const queued=[];const offline={IS_NATIVE_APP:false,navigator:{onLine:false},window:{caches:{}},normalizeCacheTrack:t=>t,canonicalTrackUrl:t=>t.url,canSaveTrackOffline:t=>t.permitted,offlineCatalogRemember:t=>queued.push(['catalog',t.url]),markOfflinePending:(url,value)=>queued.push(['pending',url,value]),enqueueWebTrackCache:(t,reason,priority)=>queued.push(['cache',t.url,reason,priority])};
runInNewContext(piece('async function cacheTrackSilently(', '\nasync function getDeviceCachedAudio(')+'\nglobalThis.cache=cacheTrackSilently;',offline);
await offline.cache({url:'local-demo',permitted:true},{reason:'completed',priority:true});
assert.deepEqual(queued,[['catalog','local-demo'],['pending','local-demo',true],['cache','local-demo','completed',true]]);
await offline.cache({url:'external',permitted:false},{reason:'completed',priority:true});assert.equal(queued.length,3);
console.log('AUTHORIZED_OFFLINE_PENDING_FULL_RESPONSE_AND_REPEATED_SEEK_OK');
