// image_quant must aggregate fields into samples (fields are not replicates) and
// invivo must aggregate fields into animals (fields are not animals). Both must
// fail loud when the table cannot establish the statistical unit.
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
const imageScript = join(root, 'specialists/image_quant/skills/image-quant/scripts/image_quant.py');
const invivoScript = join(root, 'specialists/invivo/skills/invivo/scripts/invivo.py');
const work = await mkdtemp(join(tmpdir(), 'bone-quant-'));

try {
  // ---- image_quant ----
  const imageDir = join(work, 'image');
  await mkdir(imageDir, {recursive: true});
  // Two fields per sample: 90/10 -> 90 %, 80/20 -> 80 %; sample mean 85 %.
  await writeFile(join(imageDir, 'viability.csv'), ['sample_id,group,field_id,live_cells,dead_cells',
    'S1,A,f1,90,10', 'S1,A,f2,80,20', 'S2,A,f1,70,30', 'S2,A,f2,60,40'].join('\n') + '\n');
  // EdU: 10/100 and 20/100 -> 10 % and 20 %; sample mean 15 %.
  await writeFile(join(imageDir, 'proliferation.csv'), ['sample_id,group,field_id,total_cells,edu_positive',
    'S1,A,f1,100,10', 'S1,A,f2,100,20'].join('\n') + '\n');
  // ALP 0.5 a.u. with 25 ug protein -> 0.02 a.u./ug; Safranin O 0.8 a.u. is not normalized.
  await writeFile(join(imageDir, 'staining.csv'), ['sample_id,group,assay,absorbance_au,total_protein_ug',
    'S1,A,ALP,0.5,25', 'S1,A,SafraninO,0.8,25'].join('\n') + '\n');
  // COL-I fields 10, 20, 30 -> sample mean 20.
  await writeFile(join(imageDir, 'immunofluorescence.csv'), ['sample_id,group,field_id,marker,positive_area_percent',
    'S1,A,f1,COL-I,10', 'S1,A,f2,COL-I,20', 'S1,A,f3,COL-I,30'].join('\n') + '\n');
  // A field table without sample_id cannot establish the unit -> must fail.
  await writeFile(join(imageDir, 'broken.csv'), 'field_id,group,live_cells,dead_cells\nf1,A,1,1\n');

  await exec('python3', [imageScript, '--set', 'image', '--out', 'image-out'], {cwd: work});
  const image = JSON.parse(await readFile(join(work, 'image-out/image_quant.json'), 'utf8'));
  const value = (metric) => image.metrics.find(entry => entry.metric === metric)?.value;
  assert.equal(value('viability_percent'), 85, 'fields must be averaged into the sample first');
  assert.equal(value('edu_positive_percent'), 15);
  assert.equal(value('ALP_absorbance_au'), 0.5);
  assert.equal(value('ALP_per_protein_au_per_ug'), 0.02);
  assert.equal(value('SafraninO_absorbance_au'), 0.8);
  assert.equal(value('if_COL-I_positive_area_percent'), 20);
  assert.deepEqual(image.audit.aggregation.fieldsPerSample.viability, {'A/S1': 2, 'A/S2': 2});
  assert.deepEqual(image.audit.aggregation.samplesPerGroup, {A: 2});
  assert.equal(image.metrics.filter(entry => entry.metric === 'viability_percent').length, 2, 'one value per sample, not per field');
  const imageAudit = await readFile(join(work, 'image-out/audit.md'), 'utf8');
  assert.match(imageAudit, /视野 ≠ 独立样本|样品是统计单位|先取平均/);
  assert.match(imageAudit, /本脚本不做组间统计/);
  const groupLevel = await readFile(join(work, 'image-out/group_level.csv'), 'utf8');
  assert.match(groupLevel, /^metric,group,value,unit,sample_id$/m);

  // Two groups commonly number their samples S1, S2 …: the id alone is not the sample.
  const reuse = join(work, 'image-reuse');
  await mkdir(reuse, {recursive: true});
  await writeFile(join(reuse, 'viability.csv'), ['sample_id,group,field_id,live_cells,dead_cells',
    'S1,A,f1,90,10', 'S1,A,f2,80,20', 'S1,B,f1,50,50', 'S1,B,f2,50,50'].join('\n') + '\n');
  await exec('python3', [imageScript, '--set', '.', '--out', 'out'], {cwd: reuse});
  const reuseResult = JSON.parse(await readFile(join(reuse, 'out/image_quant.json'), 'utf8'));
  const reuseRows = reuseResult.metrics.filter(entry => entry.metric === 'viability_percent')
    .map(entry => `${entry.group}/${entry.sample}=${entry.value}`).sort();
  assert.deepEqual(reuseRows, ['A/S1=85', 'B/S1=50'],
    'a sample id reused across groups must not be merged, and the group must not be relabelled');

  // ---- invivo ----
  const invivoDir = join(work, 'invivo');
  await mkdir(invivoDir, {recursive: true});
  await writeFile(join(invivoDir, 'microct.csv'), ['rabbit_id,group,bv_tv_percent,tb_n_per_mm,tb_sp_mm',
    'R1,O,46,2.3,0.15', 'R2,O,44,2.2,0.16', 'R3,C,11,0.4,0.75'].join('\n') + '\n');
  await writeFile(join(invivoDir, 'icrs.csv'), ['rabbit_id,group,icrs_score', 'R1,O,12.5', 'R3,C,3'].join('\n') + '\n');
  // IHC fields 10, 20, 30 for one rabbit -> one animal-level value 20.
  await writeFile(join(invivoDir, 'ihc.csv'), ['rabbit_id,group,field_id,marker,positive_area_percent',
    'R1,O,f1,ACAN,10', 'R1,O,f2,ACAN,20', 'R1,O,f3,ACAN,30'].join('\n') + '\n');
  // A field-level table with no animal id must fail: fields are not animals.
  await writeFile(join(invivoDir, 'mri.csv'), 'week,metric,value\n6,T2,1.0\n');

  await exec('python3', [invivoScript, '--set', 'invivo', '--out', 'invivo-out'], {cwd: work});
  const invivo = JSON.parse(await readFile(join(work, 'invivo-out/invivo.json'), 'utf8'));
  const animalValue = (metric, rabbit) => invivo.metrics.find(entry => entry.metric === metric && entry.rabbit === rabbit)?.value;
  assert.equal(animalValue('bv_tv_percent', 'R1'), 46);
  assert.equal(animalValue('tb_sp_mm', 'R3'), 0.75);
  assert.equal(animalValue('icrs_score', 'R1'), 12.5);
  assert.equal(animalValue('ihc_ACAN_positive_area_percent', 'R1'), 20, 'fields must be averaged into the animal first');
  assert.equal(invivo.metrics.filter(entry => entry.metric === 'ihc_ACAN_positive_area_percent').length, 1, 'one value per animal');
  assert.deepEqual(invivo.audit.aggregation.rabbitsPerGroup, {C: 1, O: 2});
  assert.deepEqual(invivo.audit.failedTables, ['mri'], 'a field table without rabbit_id must fail');
  const invivoAudit = await readFile(join(work, 'invivo-out/audit.md'), 'utf8');
  assert.match(invivoAudit, /兔（动物）是实验单位|动物是实验单位/);
  assert.match(invivoAudit, /本脚本不做组间统计/);
  assert.match(invivoAudit, /样本量不足/);

  // The animal-level table feeds the shared statistics skill unchanged.
  const animalCsv = await readFile(join(work, 'invivo-out/animal_level.csv'), 'utf8');
  await writeFile(join(work, 'bv.csv'), ['group,value', 'O,46', 'O,44', 'C,11', 'C,13'].join('\n') + '\n');
  const {stdout: statsOut} = await exec('python3', [join(root, 'skills/shared/statistics/scripts/stats.py'), '--input', join(work, 'bv.csv'), '--metric', 'bv_tv_percent', '--unit', '%']);
  assert.match(statsOut, /Student two-sample t/, 'animal-level values must feed the shared statistics skill directly');
  // A one-animal group must be refused rather than tested.
  await writeFile(join(work, 'single.csv'), ['group,value', 'O,46', 'O,44', 'C,11'].join('\n') + '\n');
  const {stdout: refused} = await exec('python3', [join(root, 'skills/shared/statistics/scripts/stats.py'), '--input', join(work, 'single.csv'), '--metric', 'bv_tv_percent']);
  assert.match(refused, /未计算/, 'a group with one independent value must not be tested');
  assert.match(animalCsv, /^metric,group,value,unit,rabbit_id$/m);

  await writeFile(join(root, 'validation/quant-skills.json'), JSON.stringify({
    ok: true,
    imageQuant: {metrics: image.metrics, aggregation: image.audit.aggregation},
    invivo: {metrics: invivo.metrics, aggregation: invivo.audit.aggregation, failedTables: invivo.audit.failedTables},
  }, null, 2));
  console.log('PASS: fields aggregate into samples/animals, group stats stay sample-level, and field-only tables fail loud.');
} finally {
  await rm(work, {recursive: true, force: true});
}
