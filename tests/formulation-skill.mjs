// Numeric integration checks with declared protocols and fitting parameters.
// Fixtures are examples, not research evidence or prescribed material winners.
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
const script = join(root, 'specialists/characterization/skills/material-characterization/scripts/formulation.py');
const work = await mkdtemp(join(tmpdir(), 'bone-formulation-'));

try {
  await exec('python3', ['-B', join(root, 'tests/formulation-methods.py')]);
  const data = join(work, 'data');
  await mkdir(data, {recursive: true});
  // Swelling: (1.5 - 0.5)/0.5 * 100 = 200 %.
  await writeFile(join(data, 'swelling.csv'), ['sample_id,group,wet_mass_g,dry_mass_g', 'S1,A,1.5,0.5', 'S2,A,1.8,0.6'].join('\n') + '\n');
  // Retention: 0.06/0.10 * 100 = 60 %.
  await writeFile(join(data, 'retention.csv'), ['sample_id,group,week,w0_g,wt_g', 'S1,C,12,0.10,0.06'].join('\n') + '\n');
  // Release with replacement: V=10, Vs=1, C=1,2,3 -> cumulative 10, 21, 33 ug.
  // Uncorrected accumulation would give 10, 20, 30 ug; the correction adds back the sampled amounts.
  await writeFile(join(data, 'release.csv'), ['sample_id,group,hour,medium_volume_ml,sampled_volume_ml,concentration_ug_ml,payload_ug',
    'S1,O,1,10,1,1,100', 'S1,O,2,10,1,2,100', 'S1,O,3,10,1,3,100'].join('\n') + '\n');
  // Compression: stress = 100 * strain_percent -> slope 100 kPa/% -> modulus 10000 kPa, peak 2000 kPa.
  await writeFile(join(data, 'compression.csv'), ['sample_id,group,strain_percent,stress_kpa',
    'S1,O,0,0', 'S1,O,10,1000', 'S1,O,20,2000'].join('\n') + '\n');
  // Separation: F = 10 * x over 0..1 mm -> trapezoid = 5 N.mm = 5 mJ, peak 10 N.
  await writeFile(join(data, 'separation.csv'), ['sample_id,group,displacement_mm,force_n',
    'S1,O,0,0', 'S1,O,0.5,5', 'S1,O,1,10'].join('\n') + '\n');
  // Photorheology: first observed G' > G'' at 20 s; descriptive tail mean.
  await writeFile(join(data, 'photorheology.csv'), ['sample_id,group,time_s,g_prime_pa,g_double_prime_pa',
    'S1,O,0,10,100', 'S1,O,10,50,80', 'S1,O,20,200,150', 'S1,O,30,1000,120', 'S1,O,40,1100,110', 'S1,O,50,1080,105'].join('\n') + '\n');
  // A table with the wrong columns must be reported, never guessed.
  await writeFile(join(data, 'rheology.csv'), ['sample,arm,t_s,eta', 'S1,O,1,5'].join('\n') + '\n');

  const methodArgs = ['--release-protocol', 'equal-volume-replacement', '--strain-window', '10,20'];
  await exec('python3', [script, '--set', 'data', '--out', 'result', ...methodArgs], {cwd: work});
  const summary = JSON.parse(await readFile(join(work, 'result/formulation.json'), 'utf8'));
  const audit = await readFile(join(work, 'result/audit.md'), 'utf8');
  const csv = await readFile(join(work, 'result/metrics.csv'), 'utf8');
  const metric = (name, sample = 'S1') => summary.metrics.find(entry => entry.metric === name && entry.sample === sample)?.value;

  assert.equal(metric('swelling_percent'), 200);
  assert.equal(metric('retention_percent_week12'), 60);
  assert.equal(metric('cumulative_release_ug_h1'), 10);
  assert.equal(metric('cumulative_release_ug_h2'), 21, 'h2 must add back the 1 ug removed at h1');
  assert.equal(metric('cumulative_release_ug_h3'), 33, 'h3 must add back the 3 ug removed before it, not 30');
  assert.equal(metric('release_percent_h3'), 33);
  assert.ok(Math.abs(metric('modulus_kpa') - 10000) < 1e-6, `modulus must be 10000 kPa, got ${metric('modulus_kpa')}`);
  assert.equal(metric('peak_stress_kpa'), 2000);
  assert.equal(metric('peak_force_n'), 10);
  assert.equal(metric('work_of_separation_mj'), 5);
  assert.equal(metric('g_prime_above_g_double_prime_first_observed_s'), 20);
  assert.ok(Math.abs(metric('terminal_window_g_prime_pa_mean') - (1000 + 1100 + 1080) / 3) < 1e-9);

  assert.deepEqual(summary.audit.failedTables, ['rheology'], 'a table outside the contract must be listed as failed');
  assert.match(audit, /失败的表：rheology/);
  assert.match(audit, /缺少必需列/);
  const written = new Set(['swelling', 'retention', 'release', 'compression', 'separation', 'photorheology', 'rheology']);
  assert.deepEqual([...summary.audit.missingTables].sort(), ['rheology'].filter(name => !written.has(name)));
  assert.ok(summary.audit.missingTables.length === 0, 'rheology.csv exists, so it is failed rather than missing');
  assert.equal(summary.parameters.releaseProtocol, 'equal-volume-replacement');
  for (const [name, entry] of Object.entries(summary.audit.tables)) {
    assert.match(entry.sha256, /^[0-9a-f]{64}$/, `${name} must record its input hash`);
  }
  assert.equal(summary.parameters.strainWindowPercent[0], 10);
  assert.match(csv, /^group,sample_id,metric,value,unit$/m);

  // A different strain window changes the modulus: parameters are recorded, not implicit.
  await exec('python3', [script, '--set', 'data', '--out', 'result-5-15', '--release-protocol', 'equal-volume-replacement', '--strain-window', '5,15'], {cwd: work});
  const narrowed = JSON.parse(await readFile(join(work, 'result-5-15/formulation.json'), 'utf8'));
  assert.deepEqual(narrowed.parameters.strainWindowPercent, [5, 15]);
  assert.match(await readFile(join(work, 'result-5-15/audit.md'), 'utf8'), /5–15% 应变/);

  await writeFile(join(root, 'validation/formulation-skill.json'), JSON.stringify({ok: true, derived: summary.metrics.filter(entry => entry.sample === 'S1'), failedTables: summary.audit.failedTables, parameters: summary.parameters}, null, 2));
  console.log('PASS: formulation method regressions and declared-protocol integration checks (example data).');
} finally {
  await rm(work, {recursive: true, force: true});
}
