import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const deploy=readFileSync(new URL('./workflows/deploy.yml',import.meta.url),'utf8');
const publisher=readFileSync(new URL('../scripts/deploy-atomic-ftp.py',import.meta.url),'utf8');
assert.equal((deploy.match(/          exclude: \|/g)||[]).length,2);
for(const file of ['*.php','*.js','*.css','manifest.json','web-assets-manifest.json','.htaccess','deploy-version.txt','deploy-*.txt']) {
 assert.equal(deploy.split('          exclude: |').slice(1).filter(section=>section.includes('\n            '+file+'\n')).length,2,
   'Bulk FTP must exclude '+file);
}
assert.match(deploy,/run: python3 scripts\/deploy-atomic-ftp\.py/);
assert.match(publisher,/staged = name \+ "\.staged-"/);
assert.match(publisher,/ftp\.storbinary\("STOR " \+ staged/);
assert.match(publisher,/ftp\.size\(staged\)/);
assert.match(publisher,/ftp\.rename\(staged, name\)/);
assert.doesNotMatch(publisher,/ftp\.storbinary\("STOR " \+ name,/);
const last=publisher.indexOf('files.append(ROOT / "index.php")');
assert.ok(last>publisher.indexOf('files = sorted'));
assert.ok(publisher.indexOf('files.append(ROOT / "deploy-version.txt")')>last);
assert.ok(publisher.indexOf('files.append(ROOT / ("deploy-" + COMMIT + ".txt"))')>last);
console.log('ATOMIC_WEB_FTP_NO_TRUNCATED_HTML_AND_RELEASE_MARKER_LAST_OK');
