import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Playback latency test: no real track URLs are fabricated. Synthetic search
// results exercise scheduling and queue transitions, not external availability.
const src=readFileSync(new URL('../script.js',import.meta.url),'utf8');
const extract=(start,end)=>{
  const a=src.indexOf(start), b=src.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Source range missing: '+start);
  return src.slice(a,b);
};

// Android Media3 must not wait on a non-existent offline file before streaming.
let cacheReads=0;
let cachedEntry=null;
const startup={
  IS_NATIVE_APP:true,NATIVE_MEDIA3_ACTIVE:true,navigator:{onLine:true},hasKnownOfflineCopy:()=>true,
  findNativeOfflineEntry:()=>cachedEntry,
  getDeviceCachedAudio:async()=>{cacheReads++;return {url:'file://cached.mp3',inCache:true};},
  resolveMediaUrl:url=>url,shouldProxyMedia:()=>true,
  buildProxyUrl:()=>'/proxy.php?test=1',isWeakConnection:()=>true,
  window:{},setTimeout,clearTimeout,URL
};
runInNewContext(extract('async function getStartupCachedAudio(', '\nfunction isUrlStillInAnyPlaylist(')
  +'\nglobalThis.startup=getStartupCachedAudio;',startup);
const testSong={url:'https://valid.example/song.mp3'};
const streaming=await startup.startup(testSong);
assert.equal(streaming.url,'/proxy.php?test=1');
assert.equal(streaming.inCache,false);
assert.equal(cacheReads,0,'Uncached Android stream must start without IPC/file lookup');
cachedEntry={entry:{path:'cache/song.mp3'}};
const offline=await startup.startup(testSong);
assert.equal(offline.inCache,true);
assert.equal(cacheReads,1,'Verified offline file must still play from cache');
// Online Media3 must never wait indefinitely for a stale native cache index.
const slowCache={...startup,getDeviceCachedAudio:()=>new Promise(()=>{})};
runInNewContext(extract('async function getStartupCachedAudio(', '\nfunction isUrlStillInAnyPlaylist(')
  +'\nglobalThis.startup=getStartupCachedAudio;',slowCache);
const resumed=await slowCache.startup(testSong,12);
assert.equal(resumed.inCache,false,'Slow native cache probe must time out and stream immediately');
assert.equal(resumed.url,'/proxy.php?test=1');
slowCache.NATIVE_MEDIA3_ACTIVE=false;
assert.equal((await slowCache.startup(testSong,12)).inCache,false,
  'Old Android WebViews also need an online cache deadline');

// A broken primary provider must fall back to verified playable songs
// in full discovery, without slowing the fast search pass.
const calls=[];
const catalogue={api:async(action)=>{
  calls.push(action);
  return action==='search_global'
    ? {success:true,data:[]} : {success:true,data:[{title:'Next',url:'https://valid.example/next.mp3'}]};
}};
runInNewContext(extract('async function radioSearchPage(', '\n// Wave thematic directions come from')
  +'\nglobalThis.radio=radioSearchPage;',catalogue);
const fast=await catalogue.radio('Miyagi',1,{weak:false,saveData:false},'fast');
assert.equal(fast.data.length,0);
assert.deepEqual(calls,['search_global']);
calls.length=0;
const fallback=await catalogue.radio('Miyagi',1,{weak:false,saveData:false},'full');
assert.equal(fallback.data.length,1);
assert.deepEqual(calls,['search_global','search_playable_catalog']);

// Each themed collection must bypass generic Smart Radio discovery.
const branch={playbackTab:'mix:caucasus',
  INSTANT_MIX_ARTISTS:{caucasus:['A','B']},
  maybePrefetchInstantMixNext:key=>{branch.prepared=key;}};
runInNewContext(extract('function maybePrefetchSmartRadio() {','\nlet radioRetryTimer=')
  +'\nglobalThis.checkPrefetch=maybePrefetchSmartRadio;',branch);
branch.checkPrefetch();
assert.equal(branch.prepared,'caucasus');

// A slow network cannot afford background audio downloads or two concurrent
// candidate searches for the same upcoming category transition.
let buffer=12, requests=0,headChecks=0;
const played=[],events=[];
const current={url:'https://valid.example/current.mp3',artist:'Current singer',title:'Current'};
const state={
  instantMixNextBusy:false,INSTANT_MIX_ARTISTS:{caucasus:['Singer B','Singer C']},
  navigator:{onLine:true},playbackWanted:true,currentIndex:0,
  playbackPlaylist:[current],playbackQueue:[],playbackTab:'mix:caucasus',
  currentPlaybackToken:8,smartRadioRequestSerial:4,smartRadioPrefetch:null,
  quickMixCurrent:{key:'caucasus',tracks:[current]},
  mainAudio:{currentTime:120,duration:175},
  getNetworkProfile:()=>({weak:true}),isCurrentTrackFullyReady:()=>false,
  bufferedSecondsAhead:()=>buffer,canonicalTrackUrl:t=>t?.url||'',
  quickMixUnique:items=>items,instantMixStartOrder:items=>items,
  waveSameArtist:(a,b)=>a===b,
  instantMixFastArtistSearch:async(key,artist)=>{
    requests++;
    return [{url:'https://valid.example/'+artist+'.mp3',artist,title:'Next'}];
  },
  waveFirstNonempty:async promises=>{
    const replies=await Promise.all(promises);
    return replies.find(list=>list.length)||[];
  },
  recordPlayerEvent:name=>events.push(name),
  maybePrecacheNextTrack:()=>{headChecks++;},
  playTrack:(index,options)=>played.push({index,options}),
  document:{getElementById:()=>null},
  setTimeout:()=>1,
  console
};
runInNewContext(extract('let instantMixNextBusy=false;','\nfunction playNext() {')
 +'\nglobalThis.prefetchNext=maybePrefetchInstantMixNext;'
 +'\nglobalThis.playCategoryNext=playInstantMixNext;',state);
state.prefetchNext('caucasus');
assert.equal(requests,0,'Do not compete for a 2G stream with only 12 s buffer');
buffer=22; // metadata prefetch starts well before a 60s audio buffer
state.prefetchNext('caucasus');
state.prefetchNext('caucasus');
await state.smartRadioPrefetch.promise;
assert.equal(requests,2,'Weak connection should perform at most two artist searches');
assert.equal(state.playbackPlaylist.length,2,'Next track is prepared before current song ends');
assert.equal(played.length,0,'Prefetch must not interrupt currently playing audio');
assert.equal(state.playbackPlaylist[1].artist,'Singer B');
await state.playCategoryNext('caucasus');
assert.equal(requests,2,'Next consumes already-prepared candidate without a second search');
assert.equal(played.length,1);
assert.equal(played[0].index,1);
assert.equal(state.playbackPlaylist.length,2,'No duplicate song is appended');
assert.equal(state.quickMixCurrent.tracks.length,2,'Visible genre selection is updated');
assert.equal(events.length,0);
assert.equal(headChecks,1,'A prepared recommendation should prime the next audio head once');
console.log('PLAYBACK_FAST_NATIVE_START_WEAK_2G_GENRE_PREFETCH_AND_NO_DUPLICATE_OK');

assert.match(src,/cacheTrackSilently\(nextTrack,\{reason:'next',priority:true\}\)/);


const headEvents=[],warmed=[];
let headClock=10000,ahead=10,weak=true;
const songs=[{url:'https://pl.khaib.ru/a.mp3'},
             {url:'https://pl.khaib.ru/b.mp3'},
             {url:'https://pl.khaib.ru/c.mp3'}];
const ctx={
  playbackWanted:true,playbackQueue:[],playbackPlaylist:songs,currentIndex:0,
  currentPlaybackToken:1,isRepeat:false,isShuffle:false,
  NATIVE_MEDIA3_ACTIVE:true,navigator:{onLine:true},
  mainAudio:{paused:false,duration:200,currentTime:25},
  isRemoteMediaUrl:()=>true,canonicalTrackUrl:t=>t.url,
  getNetworkProfile:()=>({weak,veryWeak:false}),trafficSaverEnabled:()=>false,
  bufferedSecondsAhead:()=>ahead,shouldProxyMedia:()=>false,
  resolveMediaUrl:url=>url,
  window:{DAG_NATIVE_BRIDGE:{audioPlayer:{
    preload:async payload=>{warmed.push(payload);}}}},
  Date:{now:()=>headClock},recordPlayerEvent:msg=>headEvents.push(msg)
};
runInNewContext(extract('let nextTrackPrefetchKey =', '\n// Playback owns the network')
  +'\nglobalThis.primeNext=maybePrecacheNextTrack;',ctx);
ctx.primeNext();
assert.equal(warmed.length,0,'Only ten seconds in buffer must not start background download');
ahead=70;headClock+=3000;ctx.primeNext();
assert.equal(warmed.length,0,'Weak links must first finish buffering the current song');
ctx.mainAudio.buffered={length:1,start:()=>0,end:()=>200};
ctx.trafficSaverEnabled=()=>true;
ctx.primeNext();
assert.equal(warmed.length,0,'The data-saver setting still prevents preload');
ctx.trafficSaverEnabled=()=>false;
ctx.primeNext();
assert.equal(warmed.length,1,'A fully buffered first song can safely prepare the next head on a weak link');
weak=false;delete ctx.mainAudio.buffered;
ctx.primeNext();
assert.equal(warmed.length,1);
assert.equal(warmed[0].cacheKey,songs[1].url,'First song prepares second song');
ctx.primeNext();
assert.equal(warmed.length,1,'Repeat timer must not preload the same head twice');
ctx.currentIndex=1;ctx.currentPlaybackToken=2;headClock+=3000;
ctx.primeNext();
assert.equal(warmed.length,2);
assert.equal(warmed[1].cacheKey,songs[2].url,'Second song prepares third song');
assert.equal(headEvents.length,0);
assert.match(src,/options.reason !== 'completed' && options.reason !== 'next'/);
console.log('MEDIA3_ROLLING_FIRST_SECOND_THIRD_TRACK_BUFFERED_HEAD_AND_WEB_COMPLETE_NEXT_OK');

const deadlineEvents=[];
const handoff={
  playbackWanted:true,currentPlaybackToken:21,currentIndex:1,
  playbackPlaylist:[{}, {url:songs[1].url,_awaitingNextStart:true}],
  pendingResumeTime:0,NATIVE_MEDIA3_ACTIVE:true,navigator:{onLine:true},
  document:{hidden:false},isRemoteMediaUrl:()=>true,
  mainAudio:{_state:'buffering',readyState:2,currentTime:0,buffered:{length:0}},
  getNetworkProfile:()=>({weak:true}),clearPlaybackWatchdog:()=>{},
  setTimeout:(fn,delay)=>({fn,delay}),
  recoverCurrentStream:reason=>deadlineEvents.push(reason)
};
runInNewContext('let playWatchdog;'+extract('function armPlaybackWatchdog(', '\nconst connectionInfo =')+
  '\nglobalThis.arm=()=>{armPlaybackWatchdog(currentPlaybackToken,"startup-timeout");return playWatchdog;}',handoff);
const timer=handoff.arm();
assert.equal(timer.delay,14000);
handoff.mainAudio.buffered.length=1;
timer.fn();
handoff.mainAudio.buffered.length=0;
handoff.mainAudio._suppressed=true;
handoff.arm().fn();
handoff.mainAudio._suppressed=false;
handoff.document.hidden=true;
handoff.arm().fn();
handoff.document.hidden=false;
handoff.currentPlaybackToken++;
timer.fn();
handoff.playbackWanted=false;
timer.fn();
assert.equal(deadlineEvents.length,0,'Preserve buffering, focus, background playback and later commands');
handoff.playbackWanted=true;
handoff.arm().fn();
assert.deepEqual(deadlineEvents,['empty-next-start']);
handoff.NATIVE_MEDIA3_ACTIVE=false;
handoff.mainAudio.readyState=0;
handoff.arm().fn();
assert.equal(deadlineEvents.length,2,'A silent WebView response must also recover');
console.log('EMPTY_NEXT_AUDIO_HANDOFF_GUARDS_OK');
