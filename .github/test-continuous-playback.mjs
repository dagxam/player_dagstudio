// Stream continuity contract: fast Web/Wave/playlist recovery without losing user control.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const js=read('script.js'),proxy=read('proxy.php'),sw=read('sw.js'),html=read('index.php');
const segment=(a,b)=>{const start=js.indexOf(a),end=js.indexOf(b,start+a.length);
  assert.ok(start>=0&&end>start,'missing '+a);return js.slice(start,end);};
assert.match(js,/WEB_BUILD_LABEL = '2406'/);
assert.match(html,/script\.js\?v=2406/);
assert.match(sw,/dagstudio-player-shell-v2426/);
// No 35-second provider lookup between the first fast retry and reconnect.
const recovery=segment('async function recoverCurrentStreamInternal(reason, track) {',
  "\nmainAudio.addEventListener('playing'");
const threshold=recovery.indexOf('if (track._streamRetries > MAX_STREAM_RETRIES)');
const lookup=recovery.indexOf('refreshSavedTrackSource(track)');
const fastRetry=recovery.indexOf('const retry = track._streamRetries;');
assert.ok(threshold>=0 && lookup>threshold && fastRetry>lookup);
assert.equal(recovery.slice(lookup,fastRetry).includes('_streamRetries===2'),false);
assert.match(recovery,/weak: getNetworkProfile\(\)\.weak/);
assert.doesNotMatch(js,/inferredWeakNetworkUntil = Date\.now\(\) \+ 180000/,
  'A CDN failure must not downgrade real WiFi for three minutes');
const recover=segment('async function recoverCurrentStream(reason) {',
  '\nasync function recoverCurrentStreamInternal');
const recoveryState={
  playbackPlaylist:[{url:'https://music.example/audio.mp3'}],currentIndex:0,
  playbackWanted:true,streamRecoveryInFlight:false,
  bufferedSecondsAhead:()=>0,playbackIsFrozen:()=>true,
  inferredWeakNetworkUntil:0,playbackHealth:{recoveries:0,lastReason:'',lastRecoveryAt:0},
  recordPlayerEvent:()=>{},recoverCurrentStreamInternal:async()=>{},
  Date:{now:()=>100000},console
};
runInNewContext(recover+'\nglobalThis.retryCurrent=recoverCurrentStream;',recoveryState);
await recoveryState.retryCurrent('media-error');
assert.equal(recoveryState.inferredWeakNetworkUntil,0,
  'Provider failure must not force weak-network mode on healthy internet');
await recoveryState.retryCurrent('frozen-playhead');
assert.equal(recoveryState.inferredWeakNetworkUntil,0);
await recoveryState.retryCurrent('connection-change');
assert.equal(recoveryState.inferredWeakNetworkUntil,145000);
assert.match(js,/shortSourceRecovery \? 7000/);
assert.match(js,/shortSourceRecovery \? 4000/);
assert.match(js,/shortSourceRecovery:true/);
assert.match(js,/if\(!candidate&&prefetch\?\.promise\)candidate=await Promise\.race\(\[/,
  'End-of-list mix lookup must have a deadline');
// API returns structured errors; a failed provider lookup cannot permanently
// prevent another attempt after network recovery.
const replaceSource=segment('async function refreshSavedTrackSource(track) {',
  '\nfunction clearStreamRecoveryTimer()');
let returned={error_code:'timeout',error:'temporary'};
let requestOptions=[];
const alternate={
  navigator:{onLine:true},isDagServerMedia:()=>false,playlists:[],artistEl:{textContent:''},console,
  normalizeTrackIdentity:v=>String(v||'').trim().toLowerCase(),
  scoreReplacementTrack:(a,b)=>a.title===b.title&&a.artist===b.artist?170:-1,
  sourceHealthScore:()=>0,isWeakConnection:()=>false,
  api:async(action,payload,options)=>{requestOptions.push(options);return returned;}
};
runInNewContext(replaceSource+'\nglobalThis.lookup=refreshSavedTrackSource;',alternate);
const song={title:'Song',artist:'Artist',url:'https://provider.example/dead.mp3'};
assert.equal(await alternate.lookup(song),false);
assert.equal(song._sourceLookupDone,undefined,'Failed network lookup must be retryable');
assert.equal(requestOptions[0].shortSourceRecovery,true);
returned={data:[{title:'Song',artist:'Artist',source:'[WORKING]',
  url:'https://provider.example/new.mp3'}]};
assert.equal(await alternate.lookup(song),true);
assert.equal(song.url,'https://provider.example/new.mp3');
// Do not stop a Wave station or a multi-track playlist on a terminally
// unplayable URL. Never auto-skip forever on a wholly broken catalogue.
const advance=segment('let streamRecoveryInFlight = false;',
  '\nfunction bufferedSecondsAhead() {');
const timers=[],events=[];
const state={
  playbackPlaylist:[{url:'https://bad.example/a'},{url:'https://good.example/b'}],
  currentIndex:0,playbackQueue:[],currentPlaybackToken:8,playbackWanted:true,
  MAX_CONSECUTIVE_UNPLAYABLE_TRACKS:3,consecutiveUnplayableTracks:0,
  isContinuousRadio:()=>false,
  artistEl:{textContent:''},recordPlayerEvent:r=>events.push(r),
  clearStreamRecoveryTimer:()=>{},clearPlaybackWatchdog:()=>{},
  playNext:()=>events.push('next'),
  setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout:()=>{}
};
runInNewContext(advance+
 '\nglobalThis.advance=advancePastUnplayableTrack;'+
 '\nglobalThis.counter=()=>consecutiveUnplayableTracks;',state);
assert.equal(state.advance('retry-limit'),true);
assert.match(state.artistEl.textContent,/другие песни/);
assert.equal(state.counter(),1);
timers.shift()();
assert.equal(events[events.length-1],'next');
state.currentPlaybackToken++;
assert.equal(state.advance('retry-limit'),true);
state.currentPlaybackToken++;
timers.shift()();
assert.notEqual(events[events.length-1],'next',
  'Late auto-next callback must not steal control after manual Next');
assert.equal(state.advance('retry-limit'),true);
assert.equal(state.advance('retry-limit'),false,'Maximum consecutive auto skips must be bounded');
const manyTracks=Array.from({length:20},(_,i)=>({url:'https://stream.example/'+i}));
state.playbackPlaylist=manyTracks;
state.consecutiveUnplayableTracks=3;
assert.equal(state.advance('retry-limit'),true,'Long playlists must skip more than three dead sources');
state.consecutiveUnplayableTracks=12;
assert.equal(state.advance('retry-limit'),false,'Long playlists must still have a finite skip budget');
let radioRetries=0;
state.isContinuousRadio=()=>true;
state.showLoader=()=>{};
state.scheduleContinuousRadioRetry=()=>radioRetries++;
state.consecutiveUnplayableTracks=3;
assert.equal(state.advance('retry-limit'),true,'Online continuous radio must retry discovery instead of stopping');
assert.equal(radioRetries,1,'Radio source limit uses paced retry');
state.playbackWanted=false;
assert.equal(state.advance('retry-limit'),false,'Manual Pause must suppress auto-next');
assert.match(js,/if \(\(Number\(track\._listenedSeconds\) \|\| 0\) >= 12\)\s+consecutiveUnplayableTracks = 0/);
assert.match(js,/advancePastUnplayableTrack\('premature-end'\)/);
assert.match(js,/advancePastUnplayableTrack\('unsupported-wave'\)/);
assert.match(js,/advancePastUnplayableTrack\('retry-limit'\)/);
// Short interruptions should not cause expensive format/source churn.
assert.match(js,/unexpectedPauseTimer = setTimeout/);
assert.match(js,/if \(NATIVE_MEDIA3_ACTIVE \|\| !playbackWanted \|\| mainAudio\.ended/);
assert.match(js,/error\?\.name !== 'NotAllowedError'/);
assert.match(proxy,/CURLOPT_LOW_SPEED_TIME => \$weakMode \? 70 : 48/);
assert.match(proxy,/CURLOPT_SSL_VERIFYPEER => true/);
assert.match(proxy,/CURLOPT_SSL_VERIFYHOST => 2/);
assert.match(proxy,/CURLOPT_FOLLOWLOCATION/);
console.log('CONTINUOUS_MUSIC_FAST_SOURCE_RETRY_BROWSER_PAUSE_GUARD_SAFE_AUTONEXT_PROXY_TIMEOUTS_OK');