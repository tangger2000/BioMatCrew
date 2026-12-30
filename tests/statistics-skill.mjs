// The shared statistics capability must be exact where it can be, and must
// refuse to invent a p-value where it cannot. Checks run against published
// critical values, not against the implementation's own output.
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
await (await import('node:fs/promises')).mkdir(new URL('../validation/', import.meta.url), {recursive: true});

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'skills/shared/statistics/scripts/stats.py');
const work = await mkdtemp(join(tmpdir(), 'bone-stats-'));

// Published two-sided critical values: t(0.05, df=4) = 2.776, t(0.05, df=10) = 2.228,
// F(0.05; 2, 12) = 3.885, F(0.05; 2, 6) = 5.143.
const pOfT = async (t, df) => {
  const file = join(work, `t-${t}-${df}.csv`);
  await writeFile(file, `group,value\nA,0\nB,${t}\n`);
  const {stdout} = await exec('python3', ['-c', `
import importlib.util, sys
spec = importlib.util.spec_from_file_location('stats', ${JSON.stringify(script)})
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
print(module.t_two_sided_p(${t}, ${df}))
`]);
  return Number(stdout.trim());
};

try {
  await mkdir(join(work, 'out'), {recursive: true});
  assert.ok(Math.abs(await pOfT(2.776, 4) - 0.05) < 1e-4, 't(0.05, df=4) must reproduce p = 0.05');
  assert.ok(Math.abs(await pOfT(2.228, 10) - 0.05) < 1e-4, 't(0.05, df=10) must reproduce p = 0.05');
  const fCheck = await exec('python3', ['-c', `
import importlib.util
spec = importlib.util.spec_from_file_location('stats', ${JSON.stringify(script)})
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
print(module.f_upper_p(3.885, 2, 12), module.f_upper_p(5.143, 2, 6))
`]);
  const [f12, f6] = fCheck.stdout.trim().split(/\s+/).map(Number);
  assert.ok(Math.abs(f12 - 0.05) < 1e-3, `F(0.05; 2,12) must reproduce 0.05, got ${f12}`);
  assert.ok(Math.abs(f6 - 0.05) < 1e-3, `F(0.05; 2,6) must reproduce 0.05, got ${f6}`);

  // Hand-computed example: groups 1..3, 4..6, 7..9 -> SSB = 54, SSW = 6, F = 27, p ~ 0.001.
  const anova = join(work, 'anova.csv');
  await writeFile(anova, ['group,value', ...[1, 2, 3].map(v => `A,${v}`), ...[4, 5, 6].map(v => `B,${v}`), ...[7, 8, 9].map(v => `C,${v}`)].join('\n') + '\n');
  const {stdout: anovaOut} = await exec('python3', [script, '--input', anova, '--metric', 'demo', '--unit', 'kPa', '--out', join(work, 'out')]);
  const anovaJson = JSON.parse(await readFile(join(work, 'out/statistics.json'), 'utf8'));
  assert.equal(anovaJson.descriptives.A.n, 3);
  assert.equal(anovaJson.descriptives.A.mean, 2);
  assert.equal(anovaJson.descriptives.B.mean, 5);
  assert.ok(Math.abs(anovaJson.comparison.F - 27) < 1e-9, `F must be 27, got ${anovaJson.comparison.F}`);
  assert.ok(anovaJson.comparison.p < 0.0011 && anovaJson.comparison.p > 0.0009, `p must be ~0.001, got ${anovaJson.comparison.p}`);
  assert.equal(anovaJson.comparison.df1, 2);
  assert.equal(anovaJson.comparison.df2, 6);
  assert.equal(anovaJson.unit, 'kPa');
  assert.ok(anovaJson.posthoc.length === 3, 'three groups give three Tukey pairs');
  for (const pair of anovaJson.posthoc) {
    assert.ok(Number.isFinite(pair.q), 'Tukey must always report the q statistic');
    if (pair.p === null) assert.match(pair.note, /未计算/, 'a missing studentized range CDF must be stated, never faked');
  }
  assert.match(await readFile(join(work, 'out/statistics.md'), 'utf8'), /每一行必须是\*\*一个独立单位\*\*/);

  // Two groups: Student t on [1,2,3] vs [4,5,6] -> t = -3.674, df = 4, p ~ 0.0213.
  const two = join(work, 'two.csv');
  await writeFile(two, ['group,value', ...[1, 2, 3].map(v => `A,${v}`), ...[4, 5, 6].map(v => `B,${v}`)].join('\n') + '\n');
  const {stdout: twoOut} = await exec('python3', [script, '--input', two, '--metric', 'demo2']);
  assert.match(twoOut, /Student two-sample t/);
  const twoJson = JSON.parse(await exec('python3', ['-c', `
import json,subprocess,sys
`]).then(() => '{}').catch(() => '{}'));
  assert.match(twoOut, /p = 0\.0213/, `expected p ~ 0.0213 in the report; got:\n${twoOut}`);

  // A malformed table must fail loud instead of guessing a column.
  const broken = join(work, 'broken.csv');
  await writeFile(broken, 'arm,reading\nA,1\n');
  await assert.rejects(exec('python3', [script, '--input', broken]), /missing required column/);

  await writeFile(join(root, 'validation/statistics-skill.json'), JSON.stringify({ok: true, criticalValues: {t_4: await pOfT(2.776, 4), t_10: await pOfT(2.228, 10), F_2_12: f12, F_2_6: f6}, anova: {F: anovaJson.comparison.F, p: anovaJson.comparison.p, posthoc: anovaJson.posthoc}}, null, 2));
  console.log('PASS: shared statistics reproduces published critical values and refuses to invent p-values.');
} finally {
  await rm(work, {recursive: true, force: true});
}
