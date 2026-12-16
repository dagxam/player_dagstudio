import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const script=read('script.js'),studio=read('studio.js'),css=read('studio-vision.css');
assert.match(script,/multiTrackContext/); // The same controller handles all three library types.
assert.match(script,/multiTracks=\{tab:'',active:false,busy:false,keys:new Set\(\)\}/);
assert.match(script,/listEl\.classList\.toggle\('track-multi-mode'/);
assert.match(script,/div\.onclick = \(\) => \{[\s\S]*?if\(multiCtx&&multiTracks\.active\)\{multiTrackToggle\(i\);return;\}/);
assert.match(script,/pick\.addEventListener\('click',e=>\{e\.stopPropagation\(\);multiTrackToggle\(i\);\}\)/);
assert.match(script,/showConfirm\(ctx\.kind==='offline'/);
assert.match(studio,/selectingLikes=true;selectedLikes\.clear\(\);refreshLikesPosition\(\)/);
assert.match(studio,/if\(selectingLikes\)\{[\s\S]*?selectedLikes\.add\(key\);[\s\S]*?refreshLikesPosition\(\);[\s\S]*?return/);
assert.match(studio,/window\.removeFavoriteTracksBulk\?\.\(tracks,/);
for(const cls of ['track-multi-toolbar','track-multi-selected','track-multi-check',
 'studio-likes-multi-toolbar','studio-like-bulk-check'])assert.ok(css.includes(cls));

const start=script.indexOf('async function multiTrackDeletePlaylist(');
const end=script.indexOf('function multiTrackDeleteSelected(',start);
assert.ok(start>0&&end>start);
const a={id:10,title:'A',artist:'Singer',url:'https://site.test/a.mp3'};
const b={id:11,title:'B',artist:'Singer',url:'https://site.test/b.mp3'};
const normal={id:7,type:'standard',tracks:[a,b]};
const another={id:8,type:'standard',tracks:[{...a,id:90}]};
const operations=[];
const cache={
 'https://site.test/a.mp3':true,
 'https://site.test/b.mp3':false
};
const storage={
 'keep':['https://site.test/a.mp3','https://site.test/b.mp3'],
 'catalog':[a,b]
};
const ctx={
 playlists:[normal,another],currentTab:'offline',playbackTab:'search',
 playbackPlaylist:[],currentIndex:-1,playbackWanted:false,
 nativeCacheWorkerRunning:false,webCacheWorkerRunning:false,
 isRemoteMediaUrl:v=>v.startsWith('http'),
 canonicalTrackUrl:t=>typeof t==='string'?t:(t?.url||''),
 api:async (action,data)=>{operations.push(['api',action,data.track_id]);return {success:data.track_id===10};},
 saveOfflinePlaylistsSnapshot:()=>operations.push(['save']),
 renderCurrentPlaylistFromAccountData:()=>operations.push(['render']),
 loadUserData:async ()=>{operations.push(['sync']);return true;},
 deleteDeviceCachedTrack:async (t,force,ownerOnly)=>{
   operations.push(['cache',t.id,force,ownerOnly]);
   return !!cache[t.url];
 },
 localStorage:{setItem:(key,value)=>{storage[key]=JSON.parse(value);}},
 offlineKeepKey:()=> 'keep',offlineKeptUrls:()=>storage.keep,
 offlineCatalogKey:()=> 'catalog',offlineCatalogRead:()=>storage.catalog,
 offlineTrackList:async ()=>[b],playlist:[a,b],
 markOfflinePending:(url,value)=>operations.push(['pending',url,value]),
 updatePlayingHeart:()=>operations.push(['refresh']),
 mainAudio:{pause(){},removeAttribute(){},load(){}},updateState(){},
 console
};
runInNewContext(script.slice(start,end),ctx);
const removed=await ctx.multiTrackDeletePlaylist({kind:'playlist',id:7},[a,b]);
assert.equal(removed.removed,1);assert.equal(removed.failed,1);
assert.equal(normal.tracks.length,1,'Successful removal edits only selected playlist');
assert.equal(another.tracks.length,1,'Other playlist entries remain');
assert.equal(operations.filter(x=>x[0]==='sync').length,1,'Single sync after batch');
const off=await ctx.multiTrackDeleteOffline([a,b]);
assert.equal(off.removed,1);assert.equal(off.failed,1);
assert.deepEqual(storage.keep,['https://site.test/b.mp3']);
assert.deepEqual(storage.catalog.map(t=>t.id),[11]);
assert.deepEqual(operations.filter(x=>x[0]==='pending'),[['pending',a.url,false]]);
assert.equal(another.tracks.length,1,'Offline removal must leave playlists untouched');

const favoriteSnippet=script.slice(script.indexOf('let multiFavoriteBusy=false;'),
 script.indexOf('async function multiTrackDeletePlaylist('));
assert.ok(favoriteSnippet.startsWith('let multiFavoriteBusy=false;'));
const liked={id:77,type:'favorites',tracks:[a,b]};
const favoriteCalls=[],favorites={playlists:[normal,liked],currentUser:'tester',favoriteToggleInFlight:new Set(),
 tasteTrackId:t=>t.title,canonicalTrackUrl:t=>t.url,isFavoriteTrack:t=>liked.tracks.some(x=>x.id===t.id),
 favoritePlaylist:()=>liked,favoriteTrackMatches:(t,u)=>t.id===u.id,
 showConfirm:(_text,fn)=>fn(),saveOfflinePlaylistsSnapshot:()=>{},
 renderCurrentPlaylistFromAccountData:()=>{},loadUserData:async()=>true,tasteUndoLike:()=>{},
 showNotification:msg=>favoriteCalls.push(['notification',msg]),
 api:async(action,params)=>{favoriteCalls.push([action,params.liked]);return {success:true};},
 console,window:{}};
runInNewContext(favoriteSnippet,favorites);
await new Promise(resolve=>favorites.window.removeFavoriteTracksBulk([a,b],resolve));
assert.equal(liked.tracks.length,0,'Batch unlikes remove favorites');
assert.equal(normal.tracks.length,1,'Batch unlikes do not remove regular songs');
assert.equal(favoriteCalls.filter(x=>x[0]==='set_favorite').length,2);
console.log('TRACK_MULTISELECT_PLAYLIST_OFFLINE_LIKES_TOUCH_SAFE_OK');
