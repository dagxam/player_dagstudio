import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const stage=read('studio-center.js');
const css=read('studio-vision.css'),html=read('index.php'),sw=read('sw.js');
const bridge=read('scripts/build-native-web.mjs');
const start=stage.indexOf('function playlistCountLabel(');
const end=stage.indexOf('\nfunction showTracks(',start);
assert.ok(start>0&&end>start,'Playlist-specific UI helper exists');
const actions=[];
const make=(tag,cls='',value)=>({
 tag,cls,textContent:value,children:[],listeners:{},attributes:{},
 append(...nodes){this.children.push(...nodes);},
 appendChild(node){this.children.push(node);return node;},
 setAttribute(key,value){this.attributes[key]=value;},
 addEventListener(type,listener){this.listeners[type]=listener;},
 remove(){this.removed=true;}
});
const ctx={
 window:{},make,
 playlistIconName:x=>x||'music',
 playlistCoverUrl:x=>x&&x.startsWith('images/playlist-covers/')?x:'',
 openPlaylist:pl=>actions.push(['open',pl.id]),
 openTrackManager:(id,name,type)=>actions.push(['edit',id,name,type]),
 console
};
runInNewContext(stage.slice(start,end)+'\nglobalThis.card=playlistCard;globalThis.label=playlistCountLabel;',ctx);
const tr=(n,a,b,c)=>ctx.label(n,a,b,c);
assert.equal(tr(1,'трек','трека','треков'),'1 трек');
assert.equal(tr(2,'трек','трека','треков'),'2 трека');
assert.equal(tr(5,'трек','трека','треков'),'5 треков');
assert.equal(tr(11,'трек','трека','треков'),'11 треков');
assert.equal(tr(21,'трек','трека','треков'),'21 трек');
const song={title:'Реальная песня',url:'https://example.org/track.mp3'};
const playlist={id:57,name:'В дорогу',type:'standard',icon:'route',cover:'images/playlist-covers/abc.webp',tracks:[song]};
const card=ctx.card(playlist);
assert.equal(card.tag,'article');
assert.equal(card.cls,'showcase-playlist-card');
assert.equal(card.children.length,2,'Open and edit controls stay separate');
const [open,edit]=card.children;
assert.equal(open.tag,'button');assert.equal(open.type,'button');
assert.equal(edit.tag,'button');assert.equal(edit.type,'button');
assert.match(open.attributes['aria-label'],/В дорогу/);
assert.match(edit.attributes['aria-label'],/Редактировать/);
assert.equal(open.children[0].children[1].tag,'img','Cover uses existing verified URL resolver');
assert.equal(open.children[0].children[1].src,playlist.cover);
assert.equal(open.children[1].children[0].textContent,playlist.name);
assert.equal(open.children[1].children[1].textContent,'1 трек');
assert.equal(open.children[1].children.length,2,'Only title and track count appear in the row');
assert.equal(edit.children[0].cls,'fas fa-pen');
assert.equal(open.children[0].attributes['data-tone'],ctx.window.studioPlaylistView.artwork(playlist).attributes['data-tone']);
open.listeners.click();
edit.listeners.click();
assert.deepEqual(actions,[['open',57],['edit',57,'В дорогу','standard']]);
const plain=ctx.card({id:58,name:'Без обложки',tracks:[]});
assert.equal(plain.children[0].children[0].children.filter(x=>x.tag==='img').length,0);
assert.equal(plain.children[0].children[1].children[1].textContent,'0 треков');
assert.match(stage,/gallery\.classList\.toggle\('showcase-playlist-library',mode==='playlists'\)/);
assert.match(stage,/search\.addEventListener\('input'/,'Search should filter many real playlists');
assert.match(stage,/row\.element\.hidden=!visible/,'Filter should hide cards without touching playback');
assert.match(stage,/actions\.append\(create,manage\);gallery\.appendChild\(actions\);[\s\S]*?gallery\.appendChild\(grid\)/);
assert.match(stage,/window\.studioCenterOpenPlaylist=function\(id\)/);
assert.match(stage,/function openPlaylist\(pl\)/);
assert.match(stage,/if\(typeof switchTab==='function'\)switchTab\(selected\.id\)/);
assert.match(stage,/openNewPlModal\(\)/);
assert.match(stage,/openManagePlaylists\(\)/);
assert.match(stage,/openTrackManager\(pl\.id,pl\.name,pl\.type\)/);
for(const selector of [
 '.showcase-playlist-library','.showcase-playlist-grid','.showcase-playlist-card',
 '.showcase-playlist-cover-image','.showcase-playlist-edit','.showcase-playlist-toolbar',
 '.showcase-playlist-empty','.showcase-playlist-filter',
 '.playlist-editor-page','.playlist-editor-tracks','.tm-track-copy',
 '#manage-pl-modal','#save-modal','#input-modal'
])assert.ok(css.includes(selector),'Missing responsive playlist style '+selector);
for(const breakpoint of ['@media(max-width:768px)','@media(max-width:370px)',
 '@media(min-width:769px) and (max-width:1199px)'])assert.ok(css.includes(breakpoint));
assert.match(html,/studio-vision\.css\?v=\d+/);
assert.ok(html.includes('studio-center.js?v=10'));
assert.match(sw,/dagstudio-player-shell-v\d+/);
const cssRevision = html.match(/studio-vision\.css\?v=(\d+)/)?.[1];
assert.ok(cssRevision && sw.includes("'/studio-vision.css?v="+cssRevision+"'"));
assert.ok(sw.includes("'/studio-center.js?v=10'"));
assert.match(bridge,/copyFile\(join\(root, 'studio-center\.js'\)/);
assert.match(bridge,/copyFile\(join\(root, 'studio-vision\.css'\)/);
// Car Android WebViews can expose (pointer:fine). Wide cards are the default.
assert.match(stage, /root\.classList\.toggle\('playlist-library-active',mode==='playlists'\)/);
assert.match(stage, /root\.classList\.remove\('showcase-wave-only','playlist-library-active'\)/);
const library=css.slice(css.indexOf('/* Compact playlist library'));
assert.ok(library.includes('repeat(auto-fill,minmax(min(100%,286px),1fr))'));
assert.ok(library.includes('flex-direction:row!important'));
assert.ok(library.includes('min-height:48px!important'));
assert.ok(library.includes('.showcase-playlist-card[hidden]'));
assert.ok(library.includes('.playlist-library-active:not(.showcase-wave-only)'));
assert.ok(library.includes('.showcase-playlist-cover[data-tone='));
const clean=css.replace(/\/\*[\s\S]*?\*\//g,'');
assert.equal((clean.match(/\{/g)||[]).length,(clean.match(/\}/g)||[]).length);
// The full-screen editor must never be covered by, or visually blended with, the library.
const theme=read('khaib-theme.css'),player=read('script.js');
assert.match(theme,/body\.playlist-editor-open \.main-container\s*\{\s*visibility:hidden!important;pointer-events:none!important/);
assert.match(theme,/#track-manager-modal\.playlist-editor-page\s*\{[\s\S]*?linear-gradient\(155deg,var\(--theme-shell-a,#[0-9a-f]+\),var\(--theme-page,#[0-9a-f]+\)\),\s*#[0-9a-f]+!important/);
assert.match(player,/document\.body\.classList\.add\('playlist-editor-open'\)/);
assert.match(player,/document\.body\.classList\.remove\('playlist-editor-open'\)/);
assert.match(theme,/#track-manager-modal #track-manage-list\s*\{[\s\S]*?max-height:none!important/);
assert.match(player,/empty\.className = 'tm-empty-state'/);
const themeRevision=html.match(/khaib-theme\.css\?v=(\d+)/)?.[1];
const playerRevision=html.match(/script\.js\?v=(\d+)/)?.[1];
assert.ok(themeRevision&&sw.includes("'/khaib-theme.css?v="+themeRevision+"'"));
assert.ok(playerRevision&&sw.includes("'/script.js?v="+playerRevision+"'"));
console.log('PLAYLIST_CARDS_EDIT_CREATE_RESPONSIVE_EDITOR_AND_APP_ASSETS_OK');
