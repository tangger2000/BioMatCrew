import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const exec=promisify(execFile);
const root=fileURLToPath(new URL('../',import.meta.url));
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const bundlePath=join(root,'lib/client.js');
const source=await readFile(bundlePath,'utf8');
const ID='dsh-osteochondral-repair/subagents';
const KIND='bone-subagents';

// The manifest must make this package a browser plugin: the scanner reads
// `dsh.client`, and `clientPath` resolves the bundle through `exports['./client']`.
assert.equal(pkg.dsh?.client?.platform,'web','dsh.client.platform must be web');
assert.ok(pkg.exports?.['./client'],'package must export ./client');
assert.ok(pkg.files.includes('lib'),'lib/ must ship in the tarball');

// A bundle the loader cannot parse takes the whole boot graph down, so the
// syntax gate is part of the contract rather than a build-step courtesy.
await exec(process.execPath,['--check',bundlePath]);

// The loader id is the resolved manifest package name; a mismatch leaves the
// bundle registered under an id nothing dispatches.
assert.ok(source.includes('window.__ModuleLoader__.load('),'bundle must use the loader factory format');
assert.ok(source.includes(`id: ${JSON.stringify(pkg.name)}`),`loader id must be ${pkg.name}`);

// Stage one and stage two of tab-type registration, in the right column only.
assert.ok(source.includes(ID),'tab type id must be the body registration key');
assert.ok(source.includes(KIND),'page kind must be declared');
assert.match(source,/ctx\.sidebarRightTabs\.register\(/);
assert.match(source,/guide: \[\{ id: "subagents"/,'a guide entry carries the required stable id');
assert.match(source,/slots\.inject\("sidebar\.right\.pane\.tab"/);
assert.ok(!source.includes('sidebar.footer.action'),'no corner button: the right column is the only seat this panel takes');
assert.match(source,/sidebarRight\.openTab\(KIND\)/,'the tab must reveal itself when a delegation starts');
assert.match(source,/exports\.apply = apply/);
assert.match(source,/exports\.inject = inject/);

// The panel is a preview, not the record: handing the reader into the child's own
// conversation is a requirement of the handoff, so it is asserted, not assumed.
assert.match(source,/function openTrajectory\(ctx, parentSessionId, entry\)/,'navigation must go through one helper');
assert.ok(!/openSession\(\{ kind: "subagent"/.test(source),'the target must be a SubagentAddress, which carries no `kind`');
assert.match(source,/uiWorkspace\.openSession\(address\)/,'0.2 navigates through uiWorkspace.openSession');
assert.match(source,/sessions\.openSubagent\(address\)/,'older harnesses keep the sessions.openSubagent surface');
assert.match(source,/entry\.mode === "continuable" \|\| entry\.mode === "one-shot" \? entry\.mode : "unknown"/,'RC5 accepts `unknown`, which must survive so the child history can resolve it');
// Backfill: the follow opening frame names the log cut, and older history is paged
// from it, so a long run is not silently truncated at the opening window.
assert.match(source,/bucket\.throughSeq = Number\(frame\.cursor\)/,'the follow opening frame must record its log cut');
assert.match(source,/ctx\.remote\.session\.page\(\{ address: address, throughSeq: bucket\.throughSeq, beforeSeq: bucket\.oldestSeq/,'older history must be paged from that cut');
assert.match(source,/const TRACE_WINDOW = \d+/,'the rendered window must be a named constant');
assert.ok(!source.includes('rows.slice(-90)'),'the trace must honour a growing window, not a hardcoded tail');

// The parallel view: a multi-agent run raises "who ran at the same time, and where
// did one stall", which a card list alone cannot answer.
assert.match(source,/function renderTimeline\(entries, now, open, setOpen\)/,'the parallel timeline must be its own renderer');
assert.match(source,/bucket\.spans\.push\(\{ start: time, end: null \}\)/,'a turn must open an activity interval at its own timestamp');
assert.match(source,/bucket\.toolMarks\.push\(\{ time: time/,'every tool call must leave a timeline mark');
assert.ok(source.includes('S.timeline'),'the timeline must actually be rendered into the panel');
// State must come from the terminal reason rather than a two-valued guess: the
// handoff requires failures and cancellations to be expressed, not smoothed over.
assert.match(source,/function stateOf\(entry, bucket\)/,'card state must be derived from the terminal reason');
for (const vocabulary of ['"失败"','"已取消"','"已中断"','"被输出上限截断"','"完成（含工具错误）"']) {
  assert.ok(source.includes(vocabulary),`the state vocabulary must be able to say ${vocabulary}`);
}

// A namespaced Remote service is injected under its dotted key; injecting the
// bare carrier instead is what Cordis rejects at runtime. `sidebarRight` is the
// same class of mistake on an ordinary service.
assert.match(source,/"remote\.session"/,'the Session Remote namespace must be a declared dependency');
assert.match(source,/"sidebarRight"/,'the right column controller must be a declared dependency');
assert.match(source,/"sessions"/,'the session list store must be a declared dependency');
assert.match(source,/"slots"/,'the slot registry must be a declared dependency');

// Only the frozen platform baseline may be required, and the shipped half must
// not reach for the dynamic Plugin's package-private channel.
const requires=[...new Set([...source.matchAll(/require\("([^"]+)"\)/g)].map(match=>match[1]))];
assert.deepEqual(requires,['react'],'only the React baseline may be required');
assert.ok(!source.includes('host.call'),'the shipped half must not call the dynamic host channel');
assert.match(source,/entry\.mode === "external"\) continue/,'an external task must never open a follow stream');

// The pure row helpers are exercised for real, because both of their failure
// modes are invisible in a screenshot: a session id sliced from the front is the
// constant "session-", and a command truncated from the middle loses exactly the
// trailing flags that identify the call.
const helperSource=source.slice(source.indexOf('function clip('),source.indexOf('function rowOf('));
assert.ok(helperSource.length>0,'the helper block must be extractable');
const helpers=new Function(`${helperSource}; return {clipMiddle, shortId, argPreview};`)();
assert.equal(helpers.shortId('session-9bafec64-bcfb-44c7'),'9bafec64','a session id must be shortened after its shared prefix');
assert.equal(helpers.shortId('f6847f30-aaaa'),'f6847f30','an unprefixed id keeps its own first characters');
const long='python3 pubmed_search.py --term "bone repair" --limit 64 --out /tmp/x.json';
const middle=helpers.clipMiddle(long,62);
assert.ok(middle.endsWith('/tmp/x.json'),'middle truncation must keep the trailing arguments');
assert.ok(middle.startsWith('python3 pubmed_search.py'),'middle truncation must keep the opening words');
assert.ok(middle.length<=62,'middle truncation must respect the bound');
const bashCall=helpers.argPreview(JSON.stringify({command:long,description:'search',cwd:'/tmp'}));
assert.match(bashCall,/^command: /,'a shell call must lead with its own command line');
assert.match(bashCall,/\ndescription: search$/,'and name its second identifying field below, not beside');
assert.match(helpers.argPreview(JSON.stringify({file_path:'/a/b.json',content:'x'.repeat(400)})),/^file_path: \/a\/b\.json\ncontent: /,'a write call names the path first');
assert.equal(helpers.argPreview('plain text'),'plain text','a non-JSON argument stays readable');

// The catalog and the navigation target are pure functions, so both harness
// generations are exercised directly instead of being trusted from a comment.
const ported=new Function(`${helperSource}; return {catalogOf, subagentTarget, currentSessionId};`)();
const rc2=ported.catalogOf({
  projectionsBySession:{p:{state:'ready',values:{subagentCatalog:[
    {id:'c1',createdAt:1,mode:'one-shot',label:'甲'},
    {id:'c2',createdAt:2,mode:'unknown'},
  ]}}},
  byId:{c1:{running:true},c2:{running:false}},
},'p');
assert.equal(rc2.entries.length,2,'the 0.2 projection catalog must yield both children');
assert.equal(rc2.entries[0].activity,'running','activity comes from the live status/list row on 0.2');
assert.equal(rc2.entries[1].activity,'inactive');
assert.equal(rc2.entries[0].kind,'child','entries are normalised so one renderer serves both generations');
const legacy=ported.catalogOf({subagentsByParent:{p:{state:'ready',entries:[
  {kind:'child',id:'c3',mode:'continuable',label:'乙',activity:'inactive'},
  {kind:'diagnostic',id:'x',reason:'orphan'},
]}}},'p');
assert.equal(legacy.entries.length,1,'the 0.1.x catalog still mounts, and non-child rows stay out');
assert.equal(legacy.entries[0].id,'c3');
assert.equal(ported.catalogOf({},'p').entries.length,0,'an absent catalog is empty, never a crash');
assert.deepEqual(Object.keys(ported.subagentTarget('p',{id:'c1',mode:'one-shot'})).sort(),['childSessionId','mode','parentSessionId'],'the target is exactly a SubagentAddress');
assert.equal(ported.subagentTarget('p',{id:'c2',mode:'unknown'}).mode,'unknown','RC5 admits `unknown`, which the child history resolves');
assert.equal(ported.subagentTarget('p',{id:'c4',mode:'external'}),undefined,'an external task has no browsable child Session');
assert.match(source,/entry\.mode === "external" \? null : React\.createElement\("button"/,'an external task shows no trajectory button that could only fail');
assert.equal(ported.subagentTarget('p',{id:'c3',mode:'continuable'}).mode,'continuable');
assert.equal(ported.currentSessionId({byId:{s1:{retainedBy:{mainView:1}}},current:'s9'}),'s1','0.2 marks the shown session by retention');
assert.equal(ported.currentSessionId({byId:{},current:'s9'}),'s9','0.1.x still reports it as `current`');

// The web client's module scanner resolves a Loader entry by its EXACT package
// specifier and ignores subpath entries, so a bare-name row is the only reason
// `dsh.client` is ever read: without it the bundle ships and never loads.
assert.equal(pkg.exports?.['.'],'./src/kit/client-half.mjs','the package root must resolve to its own host row');
const patch=await readFile(join(root,'cordis.patch.yml'),'utf8');
assert.ok(new RegExp(`^\\s*name:\\s*${pkg.name}\\s*$`,'m').test(patch),`cordis.patch.yml must mount ${pkg.name} by its exact name`);
const hostHalf=await import(new URL('../src/kit/client-half.mjs',import.meta.url));
assert.equal(typeof hostHalf.apply,'function','the package row must be a Cordis plugin');
assert.equal(hostHalf.name,'bone-capability-package');
assert.ok(hostHalf.clientBundleBytes()>0,'the package row must find the shipped bundle');

// The published artifact — not the working tree — is what a clean profile installs.
const tarball=join(root,`${pkg.name}-${pkg.version}.tgz`);
await exec('npm',['pack','--silent','--ignore-scripts'],{cwd:root,timeout:180000});
const {stdout}=await exec('tar',['-tzf',tarball]);
assert.ok(stdout.split('\n').includes('package/lib/client.js'),'the packed tarball must carry the client bundle');

await mkdir(join(root,'validation'),{recursive:true});
await writeFile(join(root,'validation/client-bundle.json'),`${JSON.stringify({
  ok:true,
  checkedAt:new Date().toISOString(),
  package:pkg.name,
  version:pkg.version,
  bundleBytes:Buffer.byteLength(source),
  loaderId:pkg.name,
  tabTypeId:ID,
  kind:KIND,
  requires,
  seats:['sidebar.right.pane.tab','sidebarRightTabs.register','sidebarRight.openTab (auto-reveal)'],
  inject:['slots','locale','sidebarRightTabs','sidebarRight','remote','remote.session','sessions','timer','uiWorkspace','uiSession'],
},null,2)}\n`);
console.log('client-bundle: ok (bundle parses, loader id matches, seats and dependencies declared, tarball carries lib/client.js)');
