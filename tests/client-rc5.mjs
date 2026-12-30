import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// The panel's stream and paging machinery lives inside apply(), so the bundle is
// loaded with a small introspection hook over the shipped source rather than a
// copied implementation. Nothing else about the bundle is rewritten.
const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8');
const marker = 'ctx.effect(() => ctx.sidebarRightTabs.register({';
assert.ok(source.includes(marker), 'the registration marker must exist to expose the internals');
const instrumented = source.replace(marker, 'globalThis.__bone = {bucketFor, applyRecord, loadOlder, startStreams, syncStreams, retryStream, store, subagentTarget, stateOf, catalogOf};\n\t\t\t' + marker);

const event = (seq, text) => ({type: 'event', event: {type: 'assistant/message', seq, time: seq, data: {message: {content: [{type: 'text', text: text || ('row ' + seq)}]}}}});

function handle(frames, openForever) {
  let index = 0;
  let settle;
  let done = false;
  const close = () => { done = true; if (settle) settle({done: true, value: undefined}); };
  return {
    close,
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (index < frames.length) return Promise.resolve({done: false, value: frames[index++]});
          if (!openForever) return Promise.resolve({done: true, value: undefined});
          return new Promise(resolve => { settle = resolve; });
        },
        return() { close(); return Promise.resolve({done: true, value: undefined}); },
      };
    },
  };
}

function boot({follow, page} = {}) {
  const disposers = [];
  const calls = {follow: [], page: [], signals: []};
  const sandbox = {
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    window: {__ModuleLoader__: {load: bundle => { sandbox.__plugin = bundle.factory(() => ({})); }}},
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(instrumented, sandbox, {filename: 'client.js'});
  const followImpl = follow || ((request, signal) => {
    calls.signals.push(signal);
    calls.follow.push(request);
    return handle([{type: 'snapshot', cursor: 10, records: [event(5)], hasMore: false}], true);
  });
  const pageImpl = page || (async request => {
    calls.page.push(request);
    return {ok: true, value: {records: [], hasMore: false}};
  });
  const ctx = {
    effect: factory => { const dispose = factory(); if (typeof dispose === 'function') disposers.push(dispose); },
    interval: () => () => {},
    locale: {register: () => () => {}},
    slots: {inject: () => () => {}, register: () => () => {}},
    sidebarRightTabs: {register: () => () => {}},
    sidebarRight: {openTab: () => {}},
    sessions: {list: {subscribe: () => () => {}, getSnapshot: () => ({byId: {}, projectionsBySession: {}})}, refreshProjections: async () => {}},
    uiSession: {sessionStatus: {subscribe: () => () => {}, getSnapshot: () => new Map()}},
    remote: {session: {follow: followImpl, page: pageImpl}},
  };
  sandbox.__plugin.apply(ctx);
  return {sandbox, ctx, calls, disposers, bone: sandbox.__bone};
}

// --- pagination walks backwards instead of re-reading the newest tail ---------
{
  const requests = [];
  const page = async request => {
    requests.push(request);
    const records = request.beforeSeq === 300
      ? [{type: 'event', event: {type: 'assistant/message', seq: 250, time: 250, data: {message: {content: [{type: 'text', text: 'older'}]}}}}]
      : [];
    return {ok: true, value: {records, hasMore: records.length > 0}};
  };
  const {bone} = boot({page});
  const bucket = bone.bucketFor('paging');
  for (const seq of [300, 400, 500]) bone.applyRecord(bucket, event(seq));
  assert.equal(bucket.oldestSeq, 300, 'the oldest retained seq must be the first applied row');
  bone.applyRecord(bucket, event(500));
  assert.equal(bucket.rows.length, 3, 'a repeated event must not add a second row');

  bucket.throughSeq = 500;
  bucket.hasMore = true;
  await bone.loadOlder('p', {id: 'paging', mode: 'continuable'}, bucket);
  await bone.loadOlder('p', {id: 'paging', mode: 'continuable'}, bucket);
  assert.deepEqual(requests.map(request => request.beforeSeq), [300, 250], 'each page must move strictly backwards');
  assert.equal(bucket.oldestSeq, 250);
  assert.deepEqual(Array.from(bucket.rows, row => row.seq), [250, 300, 400, 500]);
}

// --- a resumed continuable child reopens its stream ---------------------------
{
  let open = null;
  const calls = [];
  const follow = (request, signal) => {
    calls.push(request);
    const snapshot = {type: 'snapshot', cursor: 10, records: [event(5)], hasMore: false};
    open = {request, signal, handle: handle([snapshot, event(11)], false)};
    return open.handle;
  };
  const {bone} = boot({follow});
  const {startStreams, store} = bone;
  const entries = [{id: 'child', mode: 'continuable', activity: 'inactive'}];
  startStreams('parent', entries);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(calls.length, 1, 'the inactive child gets one opening snapshot');
  assert.equal(store.started['parent|child|continuable'], undefined, 'the finished stream releases its slot');
  assert.equal(store.stats.child.closed, true);

  entries[0].activity = 'running';
  startStreams('parent', entries);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(calls.length, 2, 'a child that runs again must reopen its stream');
  assert.deepEqual(Array.from(store.stats.child.rows, row => row.seq), [5, 11], 'reopening appends without duplicating the snapshot');
}

// --- external tasks are not followed and own no address ----------------------
{
  let follows = 0;
  const {bone} = boot({follow: () => { follows += 1; throw new Error('must not follow'); }});
  bone.startStreams('parent', [{id: 'ext', mode: 'external', activity: 'running'}]);
  assert.equal(follows, 0, 'an external task has no child Session to follow');
  assert.equal(bone.subagentTarget('parent', {id: 'ext', mode: 'external'}), undefined);
  assert.equal(bone.stateOf({mode: 'external', activity: 'running'}, undefined).label, '外部任务');
  assert.equal(bone.stateOf({mode: 'unknown', activity: 'inactive'}, undefined).label, '模式未知');
  assert.equal(bone.subagentTarget('parent', {id: 'u', mode: 'unknown'}).mode, 'unknown', 'RC5 resolves unknown from child history');
}

// --- plugin unload aborts every live stream ---------------------------------
{
  const signals = [];
  const follow = (request, signal) => { signals.push(signal); return handle([{type: 'snapshot', cursor: 3, records: [], hasMore: false}], true); };
  const {bone, disposers} = boot({follow});
  bone.startStreams('parent', [{id: 'live', mode: 'one-shot', activity: 'running'}]);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);
  for (const dispose of disposers) dispose();
  assert.equal(signals[0].aborted, true, 'unloading the plugin must cancel the Remote stream');
  assert.equal(bone.store.observers.size, 0);
}

console.log('PASS: RC5 paging cursor, continuable resume, external skip, unknown mode and stream disposal');
