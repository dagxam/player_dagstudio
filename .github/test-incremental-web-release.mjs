import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=mkdtempSync(join(tmpdir(),'khaib-incremental-'));
const script=fileURLToPath(new URL('../scripts/prepare-web-release.py',import.meta.url));
const a='a'.repeat(40), b='b'.repeat(40);
try{
  writeFileSync(join(root,'index.php'),
    '<html><meta name="dag-build-commit" content="__DAG_BUILD_COMMIT__">' +
    '<script src="script.js?v=2406"></script><link href="style.css?v=1" rel="stylesheet"></html>');
  writeFileSync(join(root,'script.js'),'const test=1;');
  writeFileSync(join(root,'style.css'),'body{color:white}');
  writeFileSync(join(root,'sw.js'),
    "const DAG_SHELL_BUILD_COMMIT = '__DAG_SW_BUILD_COMMIT__';\n" +
    "const CORE_ASSETS = ['/', '/index.php', '/script.js?v=2406', '/style.css?v=1'];");
  const run=(commit)=>{
    const input=readFileSync(join(root,'index.php'),'utf8').replace(
      /content="[a-f0-9]{40}"/,'content="__DAG_BUILD_COMMIT__"');
    writeFileSync(join(root,'index.php'),input.replace(
      /\\?v=2406-[0-9a-f]{12}/,'?v=2406').replace(/\\?v=1-[0-9a-f]{12}/,'?v=1'));
    writeFileSync(join(root,'sw.js'),
      "const DAG_SHELL_BUILD_COMMIT = '__DAG_SW_BUILD_COMMIT__';\n" +
      "const CORE_ASSETS = ['/', '/index.php', '/script.js?v=2406', '/style.css?v=1'];");
    const out=spawnSync('python3',[script,'--root',root,'--commit',commit],{encoding:'utf8'});
    assert.equal(out.status,0,out.stderr||out.stdout);
    return {html:readFileSync(join(root,'index.php'),'utf8'),
      manifest:JSON.parse(readFileSync(join(root,'web-assets-manifest.json'),'utf8'))};
  };
  const first=run(a);
  assert.equal(first.manifest.commit,a);
  assert.match(first.html,/script\\.js\\?v=2406-[0-9a-f]{12}/);
  const js1=first.html.match(/script\\.js\\?v=2406-[0-9a-f]{12}/)[0];
  const css1=first.html.match(/style\\.css\\?v=1-[0-9a-f]{12}/)[0];
  writeFileSync(join(root,'script.js'),'const test=2;');
  const second=run(b);
  assert.notEqual(second.html.match(/script\\.js\\?v=2406-[0-9a-f]{12}/)[0],js1);
  assert.equal(second.html.match(/style\\.css\\?v=1-[0-9a-f]{12}/)[0],css1,
    'Unchanged CSS must retain its cache URL across commits');
  assert.ok(second.manifest.assets['/'+second.html.match(/script\\.js\\?v=2406-[0-9a-f]{12}/)[0]]);
  assert.ok(!Object.keys(second.manifest.assets).some(key=>key==='/script.js?v=2406'),
    'Do not precache an obsolete duplicate asset');
  assert.match(readFileSync(join(root,'sw.js'),'utf8'),new RegExp(b));
}finally{rmSync(root,{recursive:true,force:true});}
console.log('WEB_INCREMENTAL_RELEASE_CONTENT_HASH_AND_ATOMIC_MANIFEST_OK');
