import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../script.js',import.meta.url),'utf8');
const engine=readFileSync(new URL('../native/android/DAGAudioEngine.java',import.meta.url),'utf8');
const slice=(a,b)=>{
  const start=js.indexOf(a),end=js.indexOf(b,start+a.length);
  assert.ok(start>=0&&end>start,'Missing source block: '+a);
  return js.slice(start,end);
};
assert.match(engine,/state\.put\("suppressed", player\.getPlaybackSuppressionReason\(\)/);
assert.match(engine,/setBufferDurationsMsForStreaming\(60000, 180000, 5000, 12000\)/,
  'Media3 must build a 5s initial and 12s recovery reserve while retaining 60–180 s capacity');
assert.match(js,/if \(!NATIVE_MEDIA3_ACTIVE\) mainAudio\.pause\(\);\s*prioritizePlaybackNetwork\(\);\s*mainAudio\.src = retryUrl/,
  'A late Android pause may not silence a new media item');
assert.match(js,/if \(!NATIVE_MEDIA3_ACTIVE\) mainAudio\.pause\(\);\s*mainAudio\.src = NATIVE_MEDIA3_ACTIVE/,
  'Offline fallback must not race native pause with next load');
assert.match(js,/await getStartupCachedAudio\(track\)/,
  'Online recovery should avoid unbounded cache IPC');
// Native audio status keeps playing in Maps. JS can only detect a frozen
// foreground Media3 BUFFERING state after an adaptive real-progress deadline.
let clock=120000;
const date={now:()=>clock};
const native={mainAudio:{ended:false,_state:'buffering',_playing:false},
  NATIVE_MEDIA3_ACTIVE:true,playbackWanted:true,currentIndex:0,
  document:{hidden:false},getNetworkProfile:()=>({weak:false,veryWeak:false}),Date:date};
runInNewContext('let lastMediaAdvanceAt=100000;\n'+
 slice('function playbackIsFrozen() {','\nlet pendingResumeTime =')+
 '\nglobalThis.frozen=playbackIsFrozen;',native);
assert.equal(native.frozen(),false,'20s Media3 buffering is still recoverable by decoder');
clock=131000;assert.equal(native.frozen(),true,'30s Media3 stall needs bounded recovery');
native.mainAudio._state='ready';native.mainAudio._playing=false;
assert.equal(native.frozen(),false,'Audio-focus pauses must never be treated as network stalls');
native.mainAudio._playWhenReady=true;
assert.equal(native.frozen(),true,'Media3 ready but silently not advancing while playWhenReady remains true must recover');
native.mainAudio._suppressed=true;
assert.equal(native.frozen(),false,'Android audio-focus suppression must not trigger source replacement');
native.mainAudio._suppressed=false;
native.mainAudio._playWhenReady=false;
native.mainAudio._playing=true;assert.equal(native.frozen(),true,'False playing status with a frozen playhead must recover');
native.document.hidden=true;assert.equal(native.frozen(),false,'Background navigation cannot trigger false restarts');
native.document.hidden=false;
native.mainAudio._state='buffering';native.mainAudio._playing=false;
native.getNetworkProfile=()=>({weak:true,veryWeak:false});
clock=135000;assert.equal(native.frozen(),false,'2G buffering must be allowed to continue');
clock=139000;assert.equal(native.frozen(),true,'Even 2G buffering cannot remain stuck forever');
native.getNetworkProfile=()=>({weak:true,veryWeak:true});
clock=158000;assert.equal(native.frozen(),false);
clock=161000;assert.equal(native.frozen(),true,'Very weak connection has a bounded 60s limit');
native.playbackWanted=false;assert.equal(native.frozen(),false,'Manual pause wins');
const browser={...native,NATIVE_MEDIA3_ACTIVE:false,playbackWanted:true,
  document:{hidden:false},getNetworkProfile:()=>({weak:false,veryWeak:false})};
clock=122000;
runInNewContext('let lastMediaAdvanceAt=100000;\n'+
 slice('function playbackIsFrozen() {','\nlet pendingResumeTime =')+
 '\nglobalThis.frozen=playbackIsFrozen;',browser);
assert.equal(browser.frozen(),true,'HTML5 decoder still detects a stalled playhead');

const recoveryCode=slice('async function recoverCurrentStreamInternal(reason, track) {',
  "\nmainAudio.addEventListener('playing'");
function mockRecovery(nativeMode,stallCache=false){
  const events=[],proxyOptions=[];
  const track={title:'One song',artist:'Singer',url:'https://valid.example/song.mp3',
    _streamRetries:0,_resumeTime:39};
  const audio={currentTime:42,duration:260,ended:false,paused:false,
    src:'',pause(){events.push('pause');if(nativeMode)throw Error('Native pause raced new load');},
    load(){events.push('load');}};
  let resolveCache;
  const cache=stallCache?new Promise(resolve=>{resolveCache=resolve;}):
    Promise.resolve({inCache:false,url:'https://valid.example/song.mp3'});
  const ctx={
    NATIVE_MEDIA3_ACTIVE:nativeMode,playbackWanted:true,currentPlaybackToken:4,
    playbackPlaylist:[track],currentIndex:0,mainAudio:audio,
    clearStreamRecoveryTimer(){},resetMediaAdvanceClock(){},
    navigator:{onLine:true},isRemoteMediaUrl:()=>true,
    getStartupCachedAudio:async()=>{events.push('lookup');return cache;},
    getDeviceCachedAudio:()=>{throw Error('Live retry tried slow full cache lookup');},
    networkRetryPending:false,streamRecoveryInFlight:false,currentBlobUrl:null,URL,
    getNetworkProfile:()=>({weak:true,veryWeak:false}),
    AUDIO_COMPAT_PROFILE:{fullFileFallback:false},
    shouldProxyMedia:()=>true,
    buildProxyUrl:(_track,options)=>{proxyOptions.push(options);return '/proxy.php?retry='+options.retry;},
    resolveMediaUrl:url=>url,prioritizePlaybackNetwork:()=>events.push('priority'),
    showLoader:()=>{},artistEl:{textContent:''},titleEl:{textContent:''},
    updateState:()=>{},recordPlayerEvent:()=>{},
    prepareNativeResumePosition(){if(nativeMode&&ctx.pendingResumeTime>0){
      audio.currentTime=ctx.pendingResumeTime;ctx.pendingResumeTime=0;
    }},
    restorePendingPosition(){if(!nativeMode&&ctx.pendingResumeTime>0){
      audio.currentTime=ctx.pendingResumeTime;ctx.pendingResumeTime=0;
    }},
    armPlaybackWatchdog:()=>{},clearPlaybackWatchdog:()=>{},
    requestAudioPlay:async()=>{events.push('play');return Promise.resolve();},
    refreshSavedTrackSource:async()=>{throw Error('Alternate search ran before first retry');},
    setTimeout:()=>1,console,Date,
    MAX_STREAM_RETRIES:4,pendingResumeTime:0
  };
  runInNewContext(recoveryCode+
    '\nglobalThis.recoverInternal=recoverCurrentStreamInternal;',ctx);
  return {ctx,track,audio,events,proxyOptions,resolveCache};
}
const nativeFlow=mockRecovery(true);
await nativeFlow.ctx.recoverInternal('frozen-playhead',nativeFlow.track);
assert.deepEqual(nativeFlow.events,['lookup','priority','load','play']);
assert.equal(nativeFlow.audio.currentTime,42,'Native restart must retain exact progress');
assert.equal(nativeFlow.track._streamRetries,1,'Recovery budget is bounded');
assert.equal(nativeFlow.audio.src,'/proxy.php?retry=1');
const webFlow=mockRecovery(false);
webFlow.track._streamRetries=1; // second retry previously discarded byte ranges
await webFlow.ctx.recoverInternal('frozen-playhead',webFlow.track);
assert.deepEqual(webFlow.events,['lookup','pause','priority','load','play'],
  'HTML5 decoder still aborts old request before replacement');
assert.equal(webFlow.proxyOptions[0]?.norange,false,
  'Second reconnect must preserve HTTP Range for quick mid-track continuation');
assert.match(js,/const currentPosition = Number\(mainAudio\.currentTime\)/,
  'Recovery must preserve actual seeked position instead of stale maximum');
const stale=mockRecovery(true,true);
const work=stale.ctx.recoverInternal('frozen-playhead',stale.track);
stale.ctx.currentPlaybackToken=5;stale.resolveCache({inCache:false,url:'https://valid.example/song.mp3'});
await work;
assert.deepEqual(stale.events,['lookup'],'Manual Next must cancel late recovery');
console.log('MEDIA3_WEAK_2G_STALL_RECOVERY_HTML5_SAFE_RETRY_POSITION_PRESERVED_OK');

// Growing buffers must not be discarded by the playhead watchdog.
const growth={mainAudio:{ended:false,_state:'buffering',_playing:false,currentTime:0,src:'track-a',buffered:{length:1,start:()=>0,end:()=>growthEnd}},
  NATIVE_MEDIA3_ACTIVE:true,playbackWanted:true,currentIndex:0,
  document:{hidden:false},getNetworkProfile:()=>({weak:false,veryWeak:false}),Date:date};
let growthEnd=1;
runInNewContext('let lastMediaAdvanceAt=100000;\n'+slice('function playbackIsFrozen() {','\nlet pendingResumeTime =')+'\nglobalThis.frozen=playbackIsFrozen;',growth);
clock=120000;assert.equal(growth.frozen(),false);
growthEnd=3;clock=125000;assert.equal(growth.frozen(),false,'New bytes are arriving: keep the current stream');
clock=144000;assert.equal(growth.frozen(),true,'No new bytes for 19s: permit recovery');
growthEnd=4;clock=221000;assert.equal(growth.frozen(),true,'A slow-drip stream cannot block recovery forever');
console.log('BUFFER_PROGRESS_PRESERVES_STREAM_WITH_BOUNDED_RECOVERY_OK');

const emptyStart=mockRecovery(false);
emptyStart.audio.currentTime=0;
emptyStart.track._resumeTime=0;
emptyStart.track._awaitingNextStart=true;
emptyStart.ctx.bufferedSecondsAhead=()=>0;
emptyStart.ctx.requestAudioPlay=()=>new Promise(()=>{});
await emptyStart.ctx.recoverInternal('empty-next-start',emptyStart.track);
assert.equal(emptyStart.track._streamRetries,1,'Reconnect once without waiting on a pending play()');
let alternates=0;
emptyStart.ctx.refreshSavedTrackSource=async()=>{alternates++;return true;};
await emptyStart.ctx.recoverInternal('empty-next-start',emptyStart.track);
assert.equal(alternates,1,'Retrying a silent second track should reach exact-source lookup');
console.log('COLD_NEXT_RETRY_UNLOCKS_AND_REACHES_ALTERNATE_OK');
const coldWave=mockRecovery(false);
coldWave.audio.currentTime=0;
coldWave.track._resumeTime=0;
coldWave.track._awaitingNextStart=true;
coldWave.track._waveRadio=true;
coldWave.ctx.playbackTab='mix:wave';
coldWave.ctx.bufferedSecondsAhead=()=>0;
coldWave.ctx.requestAudioPlay=()=>new Promise(()=>{});
let skipped=0;
coldWave.ctx.advancePastUnplayableTrack=reason=>{
  assert.equal(reason,'silent-wave-source');skipped++;return true;
};
await coldWave.ctx.recoverInternal('empty-next-start',coldWave.track);
assert.equal(coldWave.track._streamRetries,1);
await coldWave.ctx.recoverInternal('empty-next-start',coldWave.track);
assert.equal(skipped,1,'An unheard Wave suggestion should be skipped after one retry');
assert.match(js, /track\._awaitingNextStart = \(!!options\.fromPlayback \|\|\s*\(playbackTab==='mix:wave'&&track\._waveRadio\)\)/);
console.log('COLD_WAVE_SKIPS_UNHEARD_BAD_SOURCE_WITHOUT_EXTRA_LOOKUP_OK');


// A valid offline response is not proof the decoder can actually start it.
// A pending play() must not keep the entire recovery supervisor locked.
const cacheHang=mockRecovery(false,true);
cacheHang.ctx.requestAudioPlay=()=>new Promise(()=>{});
const attempt=cacheHang.ctx.recoverInternal('empty-next-start',cacheHang.track);
cacheHang.resolveCache({inCache:true,url:'blob:fixture',isBlob:false});
const unlocked=await Promise.race([attempt.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),80))]);
assert.equal(unlocked,true,'Cached recovery must return even while media play promise is pending');
assert.equal(cacheHang.track._playingFromCache,true);
assert.equal(cacheHang.audio.src,'blob:fixture');
// After the local decoder stalls, try the original server file, not the
// identical cached bytes again; do not touch the user's offline file.
cacheHang.events.length=0;
cacheHang.ctx.shouldProxyMedia=()=>false;
await cacheHang.ctx.recoverInternal('cache-recovery-timeout',cacheHang.track);
assert.equal(cacheHang.audio.src,cacheHang.track.url);
assert.deepEqual(cacheHang.events,['pause','priority','load'],'No repeated cache lookup during online fallback');
assert.equal(cacheHang.track._playingFromCache,false);

// A late cache-play completion must not seek or rewrite a new track's UI.
const late=mockRecovery(false,true);
let resumeCount=0,resolvePlay;
late.ctx.restorePendingPosition=()=>{resumeCount++;};
late.ctx.requestAudioPlay=()=>new Promise(resolve=>{resolvePlay=resolve;});
const lateAttempt=late.ctx.recoverInternal('frozen-playhead',late.track);
late.resolveCache({inCache:true,url:'blob:late',isBlob:false});
await lateAttempt;
late.ctx.currentPlaybackToken++;
late.ctx.artistEl.textContent='Следующая песня';
resolvePlay();await Promise.resolve();await Promise.resolve();
assert.equal(resumeCount,0);
assert.equal(late.ctx.artistEl.textContent,'Следующая песня');
console.log('CACHE_RECOVERY_UNBLOCKS_SUPERVISOR_AND_FALLS_BACK_WITHOUT_STALE_UI_OK');
