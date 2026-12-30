// Research assets are data; DSH owns child creation, permissions and persistence.
import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {parse, stringify} from 'yaml';
import {loadSpecialists} from '../src/kit/resources.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const meta = parse(await readFile(root + 'presets/bone-repair/preset.yml', 'utf8'));
const specialists = loadSpecialists();
let plugins = await readFile(root + 'presets/bone-repair/agent.cordis.yml', 'utf8');
plugins += stringify(specialists.map(specialist => ({
  id: `bone-delegate-${specialist.id.replaceAll('_', '-')}`,
  name: '@deepseek-ai/dsh-tool-subagent',
  config: {provider: 'bone-research', toolName: specialist.tool,
    agentPreset: `bone-${specialist.id.replaceAll('_', '-')}`, agentOptions: specialist.route, maxDepth: 1},
})));
plugins += '- id: bone-specialist-guidance\n  name: dsh-osteochondral-repair/toolkit\n';
const indent = (text, spaces) => text.trimEnd().split('\n').map(line => ' '.repeat(spaces) + line).join('\n');
let output = `# Generated from research assets; does not select the host default preset.
- insert:
    - id: better-sidebar
      name: dsh-better-sidebar
      disabled: !!js "[...ctx.loader.entries()].some(e => e.options.name === 'dsh-better-sidebar' && e.options.id !== 'better-sidebar' && !e.disabled)"
      config:
        autoOpenSubagent: true
        autoOpenJobs: true
        tasksViewMode: graph
        tabsEnabled:
          editor: false
          git: false
          sidechat: false
          terminal-bottom: false
          diff: false
    - id: bone-capability-package
      name: dsh-osteochondral-repair
    - id: bone-capability-resources
      name: dsh-osteochondral-repair/resources
    - id: bone-research-spawn
      name: '@deepseek-ai/dsh-subagent-spawn-in-process'
      config:
        providerName: bone-research
    - id: preset-bone-repair
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: bone-repair
        name: ${JSON.stringify(meta.name)}
        description: ${JSON.stringify(meta.description)}
        order: ${meta.order}
        plugins:
${indent(plugins, 10)}
`;
for (const specialist of specialists) {
  if (specialist.extraPatch || Object.keys(specialist.env).length) {
    throw new Error(`${specialist.id}: process env/child profile overlays require migration to a specialist preset; native research presets never silently ignore them`);
  }
  const auditPlugin = (specialist.id === 'formulation' || specialist.id === 'screening')
    ? [{id: 'bone-decision-audit', name: 'dsh-osteochondral-repair/decision-audit'}]
    : [];
  const rows = [
    {id: 'persona', name: '@deepseek-ai/dsh-persona', config: {prefix: specialist.persona, suffix: '相对路径以当前工作目录为准，原始资料只读，产物另存，跨专业问题交回主助手。技能手册在确需调用专用统计脚本、组学质控流程或领域计算参考时按需加载，常规读图与方案评审可直接作答。承接参数评估或阶段对照评审时，优先调用 research_decision_audit（可用时）做定量权衡与对照完整性核对并简洁返回结构化结论。收到成批实验图表时，每轮并行发起 4–6 次 read_image 集中读取原图并核对坐标轴、单位、图例与尺度条，禁止逐张单步串行读图或反复调用命令行编写图片裁剪与像素分割脚本，单次委派尽量在 15–25 步内完成全部组间数值、显著性标记及阴性结果提取后收敛返回。'}},
    {id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs'},
    {id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: {sampleOverCapGlobResults: false}},
    {id: 'tool-web', name: '@deepseek-ai/dsh-tool-web'},
    {id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs'},
    {id: 'tool-present', name: '@deepseek-ai/dsh-tool-present'},
    {id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: {allowParallelInProgress: false}},
    {id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill'},
    {id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control'},
    ...auditPlugin,
  ];
  const shell = `- id: tool-bash\n  name: '@deepseek-ai/dsh-tool-bash'\n  disabled: !!js process.platform === 'win32'\n- id: tool-pwsh\n  name: '@deepseek-ai/dsh-tool-pwsh'\n  disabled: !!js process.platform !== 'win32'\n`;
  output += `    - id: preset-bone-${specialist.id.replaceAll('_', '-')}
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: bone-${specialist.id.replaceAll('_', '-')}
        name: ${JSON.stringify(`骨软骨专家 · ${specialist.label}`)}
        description: ${JSON.stringify(`由「骨软骨修复材料研究」主助手按需调用，一般无需直接选择。${specialist.description}`)}
        order: ${100 + specialist.order}
        plugins:
${indent(stringify(rows) + shell + `- id: bone-specialist-skills\n  name: '@deepseek-ai/dsh-skill-filesystem'\n  inject: [boneCapabilityResources]\n  config:\n    providerName: bone-${specialist.id}\n    includeDefaultRoots: false\n    customSkillDirs:\n      - !!js ctx.boneCapabilityResources.specialists.find(s => s.id === ${JSON.stringify(specialist.id)}).skillRoot\n      - !!js ctx.boneCapabilityResources.sharedSkillRoot\n      - !!js ctx.boneCapabilityResources.knowledgeSkillRoot\n`, 10)}
`;
}
// The generated patch is committed so a Git or tarball install needs no build step.
if (process.argv.includes('--check')) {
  const committed = await readFile(root + 'cordis.patch.yml', 'utf8');
  if (committed !== output) {
    console.error('cordis.patch.yml is stale: run `npm run build` and commit the result');
    process.exit(1);
  }
  console.log('cordis.patch.yml: up to date');
} else {
  await writeFile(root + 'cordis.patch.yml', output);
}
