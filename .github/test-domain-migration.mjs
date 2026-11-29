import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const host='pl.khaib.ru';
const old='pl.'+'dagstudio.ru';
const escapedOld=String.raw`pl\.dagstudio\.ru`;
const paths=[
 'script.js','index.php','api.php','proxy.php','hitmos-api.php','ota-bridge.php',
 'native/native-bridge.js','native/android/DAGCarModePlugin.java',
 'native/android/DAGServerDns.java','native/android/DAGApkUpdater.java',
 '.github/workflows/deploy.yml','.github/workflows/build-android.yml',
 '.github/workflows/build-web-update.yml',
 'scripts/publish-apk-mirror.py','.github/workflows/live-smoke.yml',
 '.github/workflows/wave-autoplay.yml','.github/workflows/verify-playable-search.yml',
 'NATIVE_APP.md','IOS_APP.md'
];
for(const path of paths){
 const source=read(path);
 assert.ok(!source.includes(old),'Stale production domain in '+path);
 assert.ok(!source.includes(escapedOld),'Stale escaped production domain in '+path);
 assert.ok(source.includes(host),'New domain absent in '+path);
}
assert.match(read('script.js'),/const DAG_SERVER_ORIGIN = 'https:\/\/pl\.khaib\.ru'/);
assert.match(read('script.js'),/NATIVE_UPDATE_META_URL\s*=\s*'https:\/\/pl\.khaib\.ru\/ota-bridge\.php'/);
assert.match(read('native/native-bridge.js'),/url\.hostname!=='pl\.khaib\.ru'/);
assert.match(read('native/android/DAGServerDns.java'),/HOST = "pl\.khaib\.ru"/);
assert.match(read('native/android/DAGApkUpdater.java'),/https:\/\/pl\.khaib\.ru\/apk\//);
assert.match(read('.github/workflows/deploy.yml'),/FTP_SERVER_DIR: \/www\/pl\.khaib\.ru\//);
assert.match(read('.github/workflows/build-web-update.yml'),/FTP_SERVER_DIR: \/www\/pl\.khaib\.ru\/ota\//);
assert.match(read('.github/workflows/build-android.yml'),/server-dir: \/www\/pl\.khaib\.ru\/apk\//);
assert.match(read('api.php'),/https:\/\/pl\.khaib\.ru/);
assert.match(read('proxy.php'),/https:\/\/pl\.khaib\.ru/);
assert.match(read('ota-bridge.php'),/https:\/\/pl\.khaib\.ru/);
console.log('DAGSTUDIO_DOMAIN_MIGRATION_WEB_API_PWA_OTA_ANDROID_FTP_OK');
