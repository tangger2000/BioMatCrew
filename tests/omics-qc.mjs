// The two omics domains must do exactly what the input supports (ingest + QC)
// and must say plainly that differential/metabolite analysis was NOT computed.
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
const counts = join(root, 'specialists/transcriptomics/skills/transcriptomics/scripts/counts_qc.py');
const features = join(root, 'specialists/metabolomics/skills/metabolomics/scripts/feature_qc.py');
const work = await mkdtemp(join(tmpdir(), 'bone-omics-'));

try {
  // ---- transcriptomics: counts ingest + QC ----
  const t = join(work, 'tx');
  await mkdir(t, {recursive: true});
  await writeFile(join(t, 'counts.csv'), ['gene_id,A1,A2,B1,B2', 'g1,10,20,30,40', 'g2,5,5,5,5', 'g3,0,0,0,0'].join('\n') + '\n');
  await writeFile(join(t, 'samples.csv'), ['sample_id,group', 'A1,A', 'A2,A', 'B1,B', 'B2,B'].join('\n') + '\n');
  await exec('python3', [counts, '--matrix', 'counts.csv', '--samples', 'samples.csv', '--out', 'out'], {cwd: t});
  const tx = JSON.parse(await readFile(join(t, 'out/counts_qc.json'), 'utf8'));
  assert.equal(tx.nGenes, 3);
  assert.equal(tx.nSamples, 4);
  assert.deepEqual(tx.librarySizes, {A1: 15, A2: 25, B1: 35, B2: 45});
  assert.deepEqual(tx.allZeroGenes, ['g3']);
  assert.equal(tx.genesKeptAfterZeroFilter, 2);
  assert.deepEqual(tx.groupSizes, {A: 2, B: 2});
  assert.ok(tx.warnings.some(text => text.includes('样本量')), 'a group smaller than three independent replicates must be flagged');
  assert.ok(tx.notComputed.some(text => text.includes('差异表达')), 'the un-run differential step must be named');
  assert.match(tx.notComputedReason, /工具链未就绪|未提供/);
  const txAudit = await readFile(join(t, 'out/qc.md'), 'utf8');
  assert.match(txAudit, /未计算（工具链未就绪）/);
  assert.match(txAudit, /差异表达/);
  assert.match(await readFile(join(t, 'out/filtered_counts.csv'), 'utf8'), /^gene_id,A1,A2,B1,B2$/m);
  assert.doesNotMatch(await readFile(join(t, 'out/filtered_counts.csv'), 'utf8'), /g3/, 'all-zero genes are dropped by the zero filter');

  // Negative counts and non-integer counts are handled loudly / recorded.
  await writeFile(join(t, 'bad.csv'), ['gene_id,A1', 'g1,-3'].join('\n') + '\n');
  await assert.rejects(exec('python3', [counts, '--matrix', 'bad.csv', '--out', 'bad-out'], {cwd: t}), /negative/);
  await writeFile(join(t, 'frac.csv'), ['gene_id,A1', 'g1,1.5'].join('\n') + '\n');
  await exec('python3', [counts, '--matrix', 'frac.csv', '--out', 'frac-out'], {cwd: t});
  const fractional = JSON.parse(await readFile(join(t, 'frac-out/counts_qc.json'), 'utf8'));
  assert.ok(fractional.problems.some(text => text.includes('非整数')), 'non-integer counts must be reported, not silently rounded');

  // ---- metabolomics: feature QC with the manuscript's RSD < 0.30 filter ----
  const m = join(work, 'mb');
  await mkdir(m, {recursive: true});
  await writeFile(join(m, 'features.csv'), ['feature_id,q1,q2,s1,s2',
    'f1,100,110,50,60',      // QC RSD 0.067 < 0.30, detected 2/2 -> keep
    'f2,100,180,50,60',      // QC RSD 0.404 >= 0.30 -> drop
    'f3,50,52,,',            // QC RSD 0.028 but detected 0/2 -> drop
    'f4,70,,40,45',          // only one QC sample -> QC detection insufficient -> drop
  ].join('\n') + '\n');
  await writeFile(join(m, 'samples.csv'), ['sample_id,group', 'q1,QC', 'q2,QC', 's1,A', 's2,B'].join('\n') + '\n');
  await exec('python3', [features, '--features', 'features.csv', '--samples', 'samples.csv', '--out', 'out'], {cwd: m});
  const mb = JSON.parse(await readFile(join(m, 'out/feature_qc.json'), 'utf8'));
  assert.equal(mb.nFeatures, 4);
  assert.equal(mb.kept, 1);
  assert.equal(mb.dropped, 3);
  assert.deepEqual(Object.keys(mb.droppedReasons).sort(), ['f2', 'f3', 'f4']);
  assert.match(mb.droppedReasons.f2.join(), /RSD 0\.40/);
  assert.match(mb.droppedReasons.f3.join(), /检出率/);
  assert.match(mb.droppedReasons.f4.join(), /QC 检出不足/);
  assert.deepEqual(mb.parameters, {rsdThreshold: 0.3, minDetection: 0.5});
  assert.ok(mb.notComputed.some(text => text.includes('代谢物注释')));
  const mbAudit = await readFile(join(m, 'out/qc.md'), 'utf8');
  assert.match(mbAudit, /未计算（工具链未就绪）/);
  assert.match(mbAudit, /峰检测、对齐与积分/);
  assert.match(await readFile(join(m, 'out/filtered_features.csv'), 'utf8'), /^feature_id,q1,q2,s1,s2$/m);
  assert.doesNotMatch(await readFile(join(m, 'out/filtered_features.csv'), 'utf8'), /^f2,/m);

  // With a single QC sample the RSD filter must be skipped and said so.
  await writeFile(join(m, 'one-qc.csv'), ['sample_id,group', 'q1,QC', 's1,A', 's2,B'].join('\n') + '\n');
  await exec('python3', [features, '--features', 'features.csv', '--samples', 'one-qc.csv', '--out', 'out-one'], {cwd: m});
  const oneQc = JSON.parse(await readFile(join(m, 'out-one/feature_qc.json'), 'utf8'));
  assert.ok(oneQc.warnings.some(text => text.includes('未执行 RSD 过滤')), 'an impossible RSD filter must be declared, not approximated');
  assert.equal(oneQc.droppedReasons.f2, undefined, 'without two QC samples no feature may be dropped for RSD');

  const {writeFileSync} = await import('node:fs');
  writeFileSync(join(root, 'validation/omics-qc.json'), JSON.stringify({
    ok: true,
    transcriptomics: {nGenes: tx.nGenes, librarySizes: tx.librarySizes, allZeroGenes: tx.allZeroGenes, warnings: tx.warnings, notComputed: tx.notComputed},
    metabolomics: {nFeatures: mb.nFeatures, kept: mb.kept, dropped: mb.dropped, droppedReasons: mb.droppedReasons, notComputed: mb.notComputed},
  }, null, 2));
  // Detection is a per-group property in this protocol: a feature found in 60% of group A and
  // none of group B is the group-specific signal, not a dropout; overall rate would kill it.
  const perGroup = join(work, 'metab-per-group');
  await mkdir(perGroup, {recursive: true});
  await writeFile(join(perGroup, 'features.csv'), ['feature_id,A1,A2,A3,A4,A5,B1,B2,B3,B4,B5',
    'M_group_specific,100,110,120,,,,,,,', 'M_absent,,,,,,,,,,'].join('\n') + '\n');
  await writeFile(join(perGroup, 'samples.csv'), ['sample_id,group',
    ...[1, 2, 3, 4, 5].map(i => `A${i},A`), ...[1, 2, 3, 4, 5].map(i => `B${i},B`)].join('\n') + '\n');
  await exec('python3', [features, '--features', 'features.csv', '--samples', 'samples.csv', '--out', 'out'], {cwd: perGroup});
  const perGroupResult = JSON.parse(await readFile(join(perGroup, 'out/feature_qc.json'), 'utf8'));
  assert.equal(perGroupResult.kept, 1, 'a feature detected in 60% of one group must survive the group rule');
  assert.equal(perGroupResult.detection.M_group_specific.byGroup.A, 0.6, 'the per-group rate must be recorded');
  assert.equal(perGroupResult.detection.M_group_specific.overall, 0.3, 'the overall rate stays visible as context');
  assert.ok(perGroupResult.droppedReasons.M_absent, 'a feature absent everywhere is still dropped');

  console.log('PASS: omics domains ingest and quality-check what the input supports and name the steps they did not run.');
} finally {
  await rm(work, {recursive: true, force: true});
}
