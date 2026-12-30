import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {modelFixture} from './model-fixture.mjs';
const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const cli = process.env.BONE_TEST_CLI ?? join(root, 'node_modules/@deepseek-ai/dsh/lib/bin.js');
const tmp = await mkdtemp(join(tmpdir(), 'bone-native-'));
const workspace = join(tmp, 'workspace');
await mkdir(workspace);
await mkdir(join(root, 'validation'), {recursive: true});
const fixture = await modelFixture(workspace, join(tmp, 'outside.txt'));
const env = {...process.env, PATH: dirname(process.execPath) + ':' + process.env.PATH,
  DSH_HOME: join(tmp, 'home'), DSH_TELEMETRY_DISABLED: '1',
  DEEPSEEK_API_KEY: 'keyless-native-test', DEEPSEEK_BASE_URL: fixture.url};
let child;
let logs = '';
try {
  await exec(process.execPath, [cli, 'bone-native-test', '--from-default-profile', 'web', '--dump-config'], {env, cwd: workspace});
  await exec('npm', ['pack', '--silent'], {cwd: root, env});
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const archive = join(root, `${pkg.name}-${pkg.version}.tgz`);
  const installed = await exec(process.execPath, [cli, 'plugin', '--profile', 'bone-native-test', 'add', archive], {cwd: workspace, env, timeout: 240000, maxBuffer: 8 * 1024 * 1024});
  await writeFile(join(root, 'validation/native-install.log'), installed.stdout + installed.stderr);
  const output = join(tmp, 'result.json');
  const patch = join(tmp, 'probe.yml');
  await writeFile(patch, `- insert:\n    - id: native-probe\n      name: ${JSON.stringify(join(root, 'tests/native-probe.mjs'))}\n      config:\n        workspace: ${JSON.stringify(workspace)}\n        output: ${JSON.stringify(output)}\n        modelFlow: true\n`);
  child = spawn(process.execPath, [cli, 'bone-native-test', '--patch', patch, '--no-open', '--port', '0'], {env, cwd: workspace, stdio: ['ignore', 'pipe', 'pipe']});
  child.stdout.on('data', b => logs += b);
  child.stderr.on('data', b => logs += b);
  let result;
  for (let i = 0; i < 360; i++) {
    try {result = JSON.parse(await readFile(output, 'utf8')); break;}
    catch (error) {if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;}
    if (child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  assert.ok(result, 'Native probe did not finish: ' + logs.replace(/token=\S+/g, 'token=[redacted]'));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.specialists.length, 8);
  assert.equal(result.nativeDelegation, true);
  assert.ok(fixture.requests.length >= 7);
  await writeFile(join(root, 'validation/native-result.json'), JSON.stringify(result, null, 2));
  console.log('PASS: packed install, eight expert presets, shared retrieval, native managed delegation, skill execution, isolated transcript and result delivery.');
} finally {
  if (child && child.exitCode === null) {const stopped = once(child, 'exit'); child.kill('SIGTERM'); await stopped;}
  await writeFile(join(root, 'validation/native-boot.log'), logs.replace(/token=\S+/g, 'token=[redacted]'));
  await fixture.close();
  assert.ok(tmp.startsWith(join(tmpdir(), 'bone-native-')));
  await rm(tmp, {recursive: true, force: true});
}
