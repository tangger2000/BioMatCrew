import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
export const name = 'bone-native-probe';
export const inject = ['agentPresets', 'agents', 'tools', 'skills', 'subagents', 'sessions', 'sessionQuery', 'boneCapabilityResources', 'pluginManager'];
export async function apply(ctx, config) {
  const handles = [];
  const evidence = {specialists: [], nativeDelegation: false};
  try {
    for (let i = 0; i < 200; i++) {
      if ((await ctx.agentPresets.list()).some(p => p.id === 'bone-repair' && !p.broken)) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    // Official DSH lists every declared preset; the plugin only marks experts as delegated helpers.
    const roster = (await ctx.agentPresets.remoteExportList()).presets.filter(p => p.id.startsWith('bone-'));
    assert.equal(roster.length, 9, roster.map(p => p.id).join(','));
    assert.equal(roster.find(p => p.id === 'bone-repair')?.name, '骨软骨修复材料研究');
    assert.ok(roster.filter(p => p.id !== 'bone-repair').every(p => p.name.startsWith('骨软骨专家 · ') && !p.broken));
    assert.ok(!roster.some(p => p.isDefault), 'installing the plugin must not change the host default preset');
    evidence.researchPresets = roster.map(p => ({id: p.id, name: p.name}));
    evidence.experts = 8;
    const create = async (preset, cwd) => {
      await mkdir(cwd, {recursive: true});
      const handle = await ctx.agents.create({sessionId: randomUUID(), meta: {cwd, agentPreset: preset},
        agentOptions: {provider: 'deepseek-official', model: 'deepseek-v4-flash'},
        setup: async agentCtx => {await ctx.agentPresets.mount(agentCtx, preset);}});
      handles.push(handle);
      return handle.agent;
    };
    const parent = await create('bone-repair', config.workspace);
    const mainTools = ctx.tools.schemas(parent).map(t => t.name);
    const mainSkills = await ctx.skills.list({scope: parent, cwd: config.workspace});
    assert.ok(mainSkills.some(s => s.name === 'research-files'));
    assert.ok(mainTools.includes('research_decision_audit'), 'main agent must expose research_decision_audit');
    assert.equal(ctx.boneCapabilityResources.specialists.length, 8);
    assert.ok(!mainTools.includes('literature_research'));
    for (const name of ['information-retrieval', 'paper-lookup']) assert.ok(mainSkills.some(s => s.name === name));
    for (const specialist of ctx.boneCapabilityResources.specialists) {
      assert.ok(mainTools.includes(specialist.tool), `Missing ${specialist.tool}`);
      const preset = `bone-${specialist.id.replaceAll('_', '-')}`;
      const agent = await create(preset, config.workspace);
      const tools = ctx.tools.schemas(agent).map(t => t.name);
      assert.ok(tools.includes('skill') && tools.includes('read') && tools.includes('bash'));
      assert.ok(!tools.some(t => ctx.boneCapabilityResources.specialists.some(s => s.tool === t)));
      if (specialist.id === 'formulation' || specialist.id === 'screening') {
        assert.ok(tools.includes('research_decision_audit'), `${specialist.id} must expose research_decision_audit`);
      }
      const skills = await ctx.skills.list({scope: agent, cwd: config.workspace});
      assert.ok(skills.some(s => s.name === 'statistics'), `${specialist.id}: shared methods missing`);
      assert.ok(!skills.some(s => s.name === 'research-files'));
      for (const name of ['information-retrieval', 'paper-lookup']) assert.ok(skills.some(s => s.name === name), specialist.id + ': missing ' + name);
      evidence.specialists.push({id: specialist.id, preset, tools, skills: skills.map(s => s.name)});
    }
    if (config.modelFlow) {
      await writeFile(join(config.workspace, 'raw.txt'), 'RAW_RESPONSE_SENTINEL');
      parent.followup({id: randomUUID(), role: 'user', source: {kind: 'user'}, content: [{type: 'text', text: 'PARENT_HISTORY_SENTINEL. Delegate a literature task.'}]});
      const run = async () => {
        while (true) {
          await parent.whenIdle();
          if (!await ctx.subagents.waitForChildren(parent)) break;
        }
      };
      await Promise.race([run(), new Promise((_, reject) => {const timer = setTimeout(() => reject(new Error('Native flow timed out')), 60000); timer.unref();})]);
      const catalog = await ctx.subagents.listChildren(parent.id);
      assert.equal(catalog.length, 1);
      const child = await ctx.sessionQuery.readSession(catalog[0].id);
      const events = child.events;
      assert.equal(catalog[0].mode, 'continuable');
      assert.ok(events.some(e => e.type === 'tool/call' && e.data.name === 'skill'));
      assert.ok(events.some(e => e.type === 'turn/end' && e.data.reason.kind === 'completed'));
      assert.ok(!JSON.stringify(events).includes('PARENT_HISTORY_SENTINEL'));
      assert.ok(JSON.stringify(parent.session.snapshotEvents()).includes('CHILD_FINISHED'));
      assert.equal(await readFile(join(config.workspace, 'child-note.txt'), 'utf8'), 'saved by child');
      evidence.nativeDelegation = true;
      evidence.parentId = parent.id;
      evidence.childId = catalog[0].id;
      evidence.childPreset = events.filter(e => e.type === 'agent-preset/selected').map(e => e.data);
      evidence.childMode = catalog[0].mode;
      evidence.contextIsolated = true;
      const beforeTurns = events.filter(e => e.type === 'turn/end').length;
      await ctx.subagents.sendMessage(parent, catalog[0].id, [{type: 'text', text: 'Continue using the saved result; do not repeat the analysis.'}], {signal: AbortSignal.timeout(15000)});
      await ctx.subagents.waitForChildren(parent);
      await parent.whenIdle();
      const resumed = await ctx.sessionQuery.readSession(catalog[0].id);
      assert.ok(resumed.events.filter(e => e.type === 'turn/end').length > beforeTurns, 'Child must resume with same session identity');
      assert.equal((await ctx.subagents.listChildren(parent.id)).length, 1);
      evidence.continuation = true;
      const started = await ctx.tools.execute({name: 'materials_screening', arguments: {description: 'Cancellation probe', prompt: 'CANCEL_TASK. Load the skill and inspect workspace.'}, agent: parent, callId: randomUUID(), signal: AbortSignal.timeout(15000)});
      assert.equal(started.isError, false, JSON.stringify(started));
      let cancellationTarget;
      for (let i = 0; i < 200; i++) {
        const kids = await ctx.subagents.listChildren(parent.id);
        cancellationTarget = kids.find(k => k.label === 'Cancellation probe');
        if (cancellationTarget) {
          const log = await ctx.sessionQuery.readSession(cancellationTarget.id);
          if (log.events.filter(e => e.type === 'tool/call').length >= 2) break;
        }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.ok(cancellationTarget);
      ctx.subagents.interrupt(cancellationTarget.id, {kind: 'ancestor', agent: parent});
      await ctx.subagents.waitForChildren(parent);
      const canceled = await ctx.sessionQuery.readSession(cancellationTarget.id);
      assert.ok(canceled.events.some(e => e.type === 'turn/end' && e.data.reason.kind === 'aborted'));
      evidence.cancellation = true;
    }
    const plugins = await ctx.pluginManager.listPlugins();
    const workbenches = plugins.filter(p => p.moduleName === 'dsh-better-sidebar' && p.enabled);
    assert.equal(workbenches.length, 1, 'Exactly one task workbench must mount');
    assert.equal(workbenches[0].fiberPhase, 'active', JSON.stringify(workbenches));
    evidence.taskWorkbench = {active: true, count: workbenches.length};
    evidence.ok = true;
    await writeFile(config.output, JSON.stringify(evidence, null, 2));
  } catch (error) {
    await writeFile(config.output, JSON.stringify({...evidence, ok: false, error: String(error), stack: error.stack}, null, 2));
    throw error;
  } finally {
    for (const handle of handles.reverse()) await handle.dispose();
  }
}
