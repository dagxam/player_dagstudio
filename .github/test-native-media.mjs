// Isolated Node regression: Media3 adapter must mirror live Android position.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../native/native-audio-adapter.js', import.meta.url), 'utf8');
const javaEngine = readFileSync(new URL('../native/android/DAGAudioEngine.java', import.meta.url), 'utf8');
const javaService = readFileSync(new URL('../native/android/DAGMediaService.java', import.meta.url), 'utf8');
const script = readFileSync(new URL('../script.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../modern.css', import.meta.url), 'utf8');
const window = new EventTarget();
const sent = [];
window.DAG_NATIVE_BRIDGE = {audioPlayer:{
    load: async options => {sent.push({action:'load',...options});},
    status: async () => ({}),
    resume: async()=>{},
    pause: async()=>{},
    stop: async()=>{},
    seek: async options => {sent.push({action:'seek',...options});}
}};
runInNewContext(source, {window,EventTarget,Event,setInterval:()=>0,Number,Date,Math,console});
const audio = new window.DAGNativeAudioAdapter();
let playheadEvents = 0;
let metadataEvents = 0;
audio.addEventListener('timeupdate',()=>playheadEvents++);
audio.addEventListener('durationchange',()=>metadataEvents++);
audio.src='https://pl.khaib.ru/proxy.php?url=demo';
await audio.play();
const event=new Event('dag-native-audio-status');
event.detail={hasSource:true,state:'ready',playing:true,durationMs:240000,
    positionMs:18100,bufferedPositionMs:62000,error:''};
window.dispatchEvent(event);
assert.ok(sent[0].requestId);
assert.ok(javaEngine.includes('state.put("requestId", playbackRequestId)'));
assert.ok(javaService.includes('intent.getStringExtra("requestId")'));
assert.equal(audio.duration,240);
assert.equal(audio.currentTime,18.1);
assert.equal(audio.buffered.end(0),62);
assert.ok(playheadEvents>0 && metadataEvents>0);
const suppressed=new Event('dag-native-audio-status');
suppressed.detail={...event.detail,requestId:audio._requestId,
  playing:false,playWhenReady:true,suppressed:true};
window.dispatchEvent(suppressed);
assert.equal(audio._suppressed,true,'Native audio focus must reach browser controller');
assert.equal(audio._playWhenReady,true,'Desired native playback state must be explicit');
const focusReturned=new Event('dag-native-audio-status');
focusReturned.detail={...suppressed.detail,playing:true,suppressed:false};
window.dispatchEvent(focusReturned);
assert.equal(audio._suppressed,false);
audio.currentTime=121.75;
await Promise.resolve();
assert.ok(sent.some(x=>x.action==='seek' && x.positionMs===121750));
audio._lastSeek=0;
const later=new Event('dag-native-audio-status');
later.detail={...event.detail,positionMs:127000,bufferedPositionMs:144000};
window.dispatchEvent(later);
assert.equal(audio.currentTime,127);
assert.ok(javaService.includes('positionHandler.postDelayed(positionTicker, 850L)'),
    'native service must publish positions periodically');
assert.ok(javaEngine.includes('public void publishProgress()'),
    'Media3 live position must reach JS');
assert.ok(script.includes("mainAudio.addEventListener('timeupdate', updateProgress)"),
    'bar must redraw when native audio position advances');
assert.ok(script.includes('restoreNativeEqualizerAfterPlaybackStart();'),
    'saved Android sound preset must be restored when native playback starts');
assert.ok(script.includes('seekFromProgressClientX(event.clientX)'),
    'bar must accept touch scrubbing');
assert.ok(css.includes('/* TEYES CC3: no full-width elliptical backdrop during buffering. */'),
    'loading overlay must not produce an ellipse');
console.log('MEDIA3_PLAYHEAD_AND_SEEK_OK', {seconds:audio.currentTime,duration:audio.duration,buffered:audio.buffered.end(0)});

const earlyAudio=new window.DAGNativeAudioAdapter();
let endedEvents=0, prematureEvents=0;
earlyAudio.addEventListener('ended',()=>endedEvents++);
earlyAudio.addEventListener('prematureend',()=>prematureEvents++);
earlyAudio.src='https://pl.khaib.ru/proxy.php?url=short';
await earlyAudio.play();
const cut=new Event('dag-native-audio-status');
cut.detail={hasSource:true,state:'ended',playing:false,durationMs:220000,
    positionMs:3000,bufferedPositionMs:4000,error:''};
window.dispatchEvent(cut);
assert.equal(prematureEvents,1,'early stream completion must recover, not skip');
assert.equal(endedEvents,0);
assert.equal(earlyAudio.ended,false);
const completed=new window.DAGNativeAudioAdapter();
let normalEnd=0;
completed.addEventListener('ended',()=>normalEnd++);
completed.src='https://pl.khaib.ru/proxy.php?url=complete';
await completed.play();
// Simulate a real song that has already played beyond the startup window.
completed._loadedAt = Date.now()-240000;
const finish=new Event('dag-native-audio-status');
finish.detail={hasSource:true,state:'ended',playing:false,durationMs:220000,
    positionMs:219700,bufferedPositionMs:220000,error:''};
window.dispatchEvent(finish);
assert.equal(normalEnd,1,'fully played track must still advance');
console.log('MEDIA3_PREMATURE_END_RECOVERY_GUARD_OK');

const stale = new window.DAGNativeAudioAdapter();
let staleEnded = 0, staleRecovered = 0;
stale.addEventListener('ended',()=>staleEnded++);
stale.addEventListener('prematureend',()=>staleRecovered++);
stale.src='https://pl.khaib.ru/proxy.php?url=new-track';
await stale.play();
const previousTrackStatus=new Event('dag-native-audio-status');
previousTrackStatus.detail={hasSource:true,state:'ended',playing:false,
    durationMs:180000,positionMs:180000,bufferedPositionMs:180000,error:''};
window.dispatchEvent(previousTrackStatus);
assert.equal(staleEnded,0,'stale previous-track status cannot skip fresh track');
assert.equal(staleRecovered,1);
console.log('MEDIA3_STALE_END_IGNORED_OK');
const guarded=new window.DAGNativeAudioAdapter();
guarded.src='https://pl.khaib.ru/proxy.php?url=guarded';
await guarded.play();
let leaks=0, errors=0;
guarded.addEventListener('ended',()=>leaks++);
guarded.addEventListener('error',()=>errors++);
const staleSource=new Event('dag-native-audio-status');
staleSource.detail={hasSource:true,requestId:'previous-song',state:'ended',playing:false,durationMs:200000,positionMs:200000,error:''};
window.dispatchEvent(staleSource);
assert.equal(guarded.currentTime,0);
assert.equal(leaks,0);
const bad=new Event('dag-native-audio-status');
bad.detail={hasSource:true,requestId:guarded._requestId,state:'idle',playing:false,durationMs:0,positionMs:0,error:'Media3 2001'};
window.dispatchEvent(bad);window.dispatchEvent(bad);
assert.equal(errors,1,'duplicate native error must not starve retry');
const good=new Event('dag-native-audio-status');
good.detail={...bad.detail,error:'',state:'buffering'};
window.dispatchEvent(good);assert.equal(guarded.error,null);
window.dispatchEvent(bad);assert.equal(errors,2);
const unknown=new window.DAGNativeAudioAdapter();
let early=0, finished=0;
unknown.addEventListener('prematureend',()=>early++);
unknown.addEventListener('ended',()=>finished++);
unknown.src='https://pl.khaib.ru/proxy.php?url=unknown';
await unknown.play();unknown._loadedAt=Date.now()-90000;
const withoutDuration=new Event('dag-native-audio-status');
withoutDuration.detail={hasSource:true,requestId:unknown._requestId,state:'ended',playing:false,durationMs:0,positionMs:24000,error:''};
window.dispatchEvent(withoutDuration);
assert.equal(early,1);assert.equal(finished,0);
console.log('MEDIA3_WEAK_NETWORK_GUARDS_OK');

const switched=new window.DAGNativeAudioAdapter();
let transitions=0;
switched.addEventListener('playing',()=>transitions++);
for (const url of ['https://pl.khaib.ru/uploads/a.mp3','https://pl.khaib.ru/uploads/b.mp3']) {
  switched.src=url; await switched.play();
  const ready=new Event('dag-native-audio-status');
  ready.detail={hasSource:true,requestId:switched._requestId,state:'ready',playing:true,positionMs:3000,durationMs:200000,bufferedPositionMs:90000,error:''};
  window.dispatchEvent(ready);
}
assert.equal(transitions,2,'each new track must emit playing even after a previously playing track');
console.log('MEDIA3_TRACK_TRANSITIONS_OK');

const resumed=new window.DAGNativeAudioAdapter();
resumed.src='https://pl.khaib.ru/uploads/resume.mp3';
resumed.currentTime=42.5;
await resumed.play();
assert.equal(sent[sent.length-1].positionMs,42500,'Media3 begins at saved position, not byte zero');
assert.match(script,/mainAudio\.load\(\);\s+prepareNativeResumePosition\(\);/);
console.log('MEDIA3_RESUME_INITIAL_POSITION_OK');

// Native status must carry verified listening completion across WebView throttling.
const cacheReady=new window.DAGNativeAudioAdapter();
cacheReady.src='https://pl.khaib.ru/uploads/finished.mp3';
await cacheReady.play();
const fullStatus=new Event('dag-native-audio-status');
fullStatus.detail={hasSource:true,requestId:cacheReady._requestId,state:'ready',
  playing:true,durationMs:240000,positionMs:239000,bufferedPositionMs:240000,fullyHeard:true,error:''};
window.dispatchEvent(fullStatus);
assert.equal(cacheReady.fullyHeard,true);
cacheReady.src='https://pl.khaib.ru/uploads/fresh.mp3';
assert.equal(cacheReady.fullyHeard,false,'new song must not inherit prior listen status');
assert.match(javaEngine,/copyFullyCachedAudio\(/);
console.log('MEDIA3_COMPLETE_AUDIO_OFFLINE_REUSE_OK');

// Android must prefetch only a bounded head with the SAME key as playback.
const engine=readFileSync(new URL('../native/android/DAGAudioEngine.java',import.meta.url),'utf8');
const service=readFileSync(new URL('../native/android/DAGMediaService.java',import.meta.url),'utf8');
const plugin=readFileSync(new URL('../native/android/DAGCarModePlugin.java',import.meta.url),'utf8');
const bridge=readFileSync(new URL('../native/native-bridge.js',import.meta.url),'utf8');
assert.match(engine,/NEXT_HEAD_BYTES = 256L \* 1024L/);
assert.match(engine,/new CacheWriter\(/);
assert.match(engine,/\.setKey\(cacheKey\)/);
assert.match(engine,/nextHeadSource\.createDataSource\(\)/);
assert.match(engine,/cache\.isCached\(cacheKey, 0, NEXT_HEAD_BYTES\)/);
assert.match(engine,/getBufferedPosition\(\) - player\.getCurrentPosition\(\) < 45000L/);
assert.match(engine,/cancelNextHead\(\);[\s\S]*?player\.setMediaItem/);
assert.match(engine,/nextHeadWorker\.shutdownNow\(\)/);
assert.match(service,/ACTION_AUDIO_PRELOAD/);
assert.match(service,/audioEngine\.preloadNextHead\(/);
assert.match(plugin,/@PluginMethod\s+public void preloadAudio\(/);
assert.match(plugin,/isAllowedAudioUrl\(url\)/);
assert.match(bridge,/preload: options => hasAndroidMedia3 && typeof DAGCarMode\.preloadAudio === 'function'/);
assert.match(bridge,/DAGCarMode\.preloadAudio\(options\) : Promise\.resolve\(\{supported:false\}\)/);
console.log('MEDIA3_BOUNDED_HEAD_PREFETCH_SHARED_CACHE_AND_CANCELLATION_OK');

// Regression: a delayed status from the same track must not roll back the playhead.
const ordered = new window.DAGNativeAudioAdapter();
ordered.src='https://pl.khaib.ru/proxy.php?url=ordered';
await ordered.play();
const snapshot={hasSource:true,requestId:ordered._requestId,state:'ready',playing:true,durationMs:180000,bufferedPositionMs:90000,error:''};
ordered._update({...snapshot,positionMs:22000,snapshotAtMs:200});
ordered._update({...snapshot,positionMs:12000,snapshotAtMs:100});
assert.equal(ordered.currentTime,22,'delayed snapshot cannot move progress backwards');
ordered.src='https://pl.khaib.ru/proxy.php?url=ordered-next';
await ordered.play();
ordered._update({...snapshot,requestId:ordered._requestId,positionMs:4000,snapshotAtMs:50});
assert.equal(ordered.currentTime,4,'new track resets snapshot ordering');
assert.ok(source.includes('now - this._lastPollAt < 4000'),'periodic status check cannot be starved by push messages');
assert.ok(javaEngine.includes('state.put("snapshotAtMs"'),'Android snapshots must carry a monotonic timestamp');
console.log('MEDIA3_OUT_OF_ORDER_PROGRESS_AND_INDEPENDENT_POLL_OK');

assert.match(engine,/!complete && ahead < 30000L/);
assert.match(engine,/hasSource && networkSource && player\.getPlayWhenReady\(\)/);
assert.match(engine,/!complete &&\s*\(player\.getPlaybackState\(\) != Player\.STATE_READY \|\| ahead < 90000L\)/);
console.log('MEDIA3_PREFETCH_YIELDS_TO_CURRENT_TRACK_OK');

const shortClip=new window.DAGNativeAudioAdapter();let shortEnded=0,shortPremature=0;
shortClip.addEventListener('ended',()=>shortEnded++);shortClip.addEventListener('prematureend',()=>shortPremature++);
shortClip.src='https://pl.khaib.ru/uploads/track_fixture.wav';await shortClip.play();
const shortDone=new Event('dag-native-audio-status');shortDone.detail={hasSource:true,requestId:shortClip._requestId,state:'ended',playing:false,durationMs:7000,positionMs:7000,bufferedPositionMs:7000,fullyHeard:true,error:''};window.dispatchEvent(shortDone);
assert.equal(shortEnded,1);assert.equal(shortPremature,0,'A genuinely completed short clip advances the queue');
console.log('MEDIA3_VERIFIED_SHORT_CLIP_ADVANCES_OK');
