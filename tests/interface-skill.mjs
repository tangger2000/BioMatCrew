// Deterministic check of the interface-analysis skill: the shipped parser must
// re-derive adsorption energies from existing outputs, carry the source of every
// number, and flag non-comparable calculation conditions instead of averaging.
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
const skill = join(root, 'specialists/interface/skills/interface-analysis');
const work = await mkdtemp(join(tmpdir(), 'bone-interface-'));

const vasprun = ({energy, encut = 520, functional = 'PE', nkpts = 12, side = 10, vacuum = 25, atomcount = 48, omitNkpts = false}) => `<?xml version="1.0" encoding="ISO-8859-1"?>
<modeling>
 <generator><i name="program" type="string">vasp.6.3.0</i></generator>
 <incar><i name="ENCUT" type="int">${encut}</i><i name="GGA" type="string">${functional}</i><i name="ISPIN" type="int">1</i></incar>
 <atominfo><atomcount>${atomcount}</atomcount></atominfo>
 <kpoints>${omitNkpts ? '' : `<i name="NKPTS" type="int">${nkpts}</i>`}<generation><i name="divisions">4 4 1</i></generation></kpoints>
 <structure name="finalpos"><crystal><varray name="basis">
   <v>${side}.000000 0.000000 0.000000</v><v>0.000000 ${side}.000000 0.000000</v><v>0.000000 0.000000 ${vacuum}.000000</v>
 </varray></crystal></structure>
 <calculation><energy><i name="e_fr_energy">${energy}</i><i name="e_0_energy">${energy}</i></energy></calculation>
</modeling>
`;

const outcar = ({energy, encut = 520, functional = 'PE', nkpts = 12, nions = 30}) => ` vasp.6.3.0
   ENCUT  =   ${encut}.0 eV
   ISPIN  =      1    spin polarized calculation?
   GGA = ${functional}
   NKPTS =     ${nkpts}   k-points in BZ
   NIONS =    ${nions}
      direct lattice vectors                 reciprocal lattice vectors
    15.000000000  0.000000000  0.000000000
     0.000000000 15.000000000  0.000000000
     0.000000000  0.000000000 20.000000000
  length of vectors
  free  energy   TOTEN  =      ${energy} eV
`;

try {
  const cases = {system: 'POLY–HAp', cases: [
    {id: 'slab-HAp', kind: 'slab', path: 'calcs/HAp_slab'},
    {id: 'ads-POLY', kind: 'adsorbate', path: 'calcs/POLY_frag'},
    {id: 'iface-POLY-HAp', kind: 'interface', path: 'calcs/POLY_HAp', components: ['slab-HAp', 'ads-POLY']},
    {id: 'slab-SiO2', kind: 'slab', path: 'calcs/SiO2_slab'},
    {id: 'iface-POLY-SiO2', kind: 'interface', path: 'calcs/POLY_SiO2', components: ['slab-SiO2', 'ads-POLY']},
    {id: 'iface-missing', kind: 'interface', path: 'calcs/absent', components: ['slab-HAp', 'ads-POLY']},
  ]};
  await mkdir(join(work, 'calcs/HAp_slab'), {recursive: true});
  await mkdir(join(work, 'calcs/POLY_frag'), {recursive: true});
  await mkdir(join(work, 'calcs/POLY_HAp'), {recursive: true});
  await mkdir(join(work, 'calcs/SiO2_slab'), {recursive: true});
  await mkdir(join(work, 'calcs/POLY_SiO2'), {recursive: true});
  await mkdir(join(work, 'cases'), {recursive: true});
  await writeFile(join(work, 'calcs/HAp_slab/vasprun.xml'), vasprun({energy: -100.0}));
  await writeFile(join(work, 'calcs/POLY_frag/OUTCAR'), outcar({energy: -20.0}));
  await writeFile(join(work, 'calcs/POLY_HAp/vasprun.xml'), vasprun({energy: -125.0}));
  await writeFile(join(work, 'calcs/SiO2_slab/vasprun.xml'), vasprun({energy: -90.0, encut: 400, omitNkpts: true}));
  await writeFile(join(work, 'calcs/POLY_SiO2/vasprun.xml'), vasprun({energy: -113.0, encut: 400}));
  await writeFile(join(work, 'cases/cases.json'), JSON.stringify(cases, null, 2));

  // Run from the task directory: cases.json paths are relative to it, exactly as the agent would run it.
  const {stdout} = await exec('python3', [join(skill, 'scripts/dft_interface.py'), '--cases', 'cases/cases.json', '--out', 'result'], {cwd: work});
  const metadata = JSON.parse(await readFile(join(work, 'result/metadata.json'), 'utf8'));
  const audit = await readFile(join(work, 'result/audit.md'), 'utf8');
  const csv = await readFile(join(work, 'result/adsorption.csv'), 'utf8');
  const byId = Object.fromEntries(metadata.interfaces.map(entry => [entry.id, entry]));

  // E_ads = E_interface - (E_slab + E_adsorbate); area = |a x b| = 100 A^2.
  assert.equal(byId['iface-POLY-HAp'].E_ads_eV, -5, `expected -5 eV, got ${byId['iface-POLY-HAp'].E_ads_eV}`);
  assert.ok(Math.abs(byId['iface-POLY-HAp'].E_ads_J_m2 - (-5 / 100 * 16.02176634)) < 1e-9, 'normalization must use 1 eV/A^2 = 16.02176634 J/m^2');
  assert.equal(byId['iface-POLY-SiO2'].E_ads_eV, -3);
  assert.equal(byId['iface-POLY-HAp'].comparable, true, 'the HAp cluster shares one condition set and stays comparable');
  assert.equal(byId['iface-POLY-SiO2'].comparable, false, 'a deviating ENCUT must make that interface incomparable');
  assert.ok(byId['iface-POLY-SiO2'].caveats.some(text => text.includes('encut_ev')), `the caveat must name the deviating field; got ${JSON.stringify(byId['iface-POLY-SiO2'].caveats)}`);

  // A record that never reported a compared condition must not be called comparable: the
  // missing field is exactly the hole that would put an unchecked pair into a ranking.
  const gapWork = join(work, 'gap');
  for (const path of ['calcs/HAp_slab', 'calcs/POLY_frag', 'calcs/POLY_HAp', 'cases']) await mkdir(join(gapWork, path), {recursive: true});
  await writeFile(join(gapWork, 'calcs/HAp_slab/vasprun.xml'), vasprun({energy: -100.0}));
  await writeFile(join(gapWork, 'calcs/POLY_frag/OUTCAR'), outcar({energy: -20.0}));
  await writeFile(join(gapWork, 'calcs/POLY_HAp/vasprun.xml'), vasprun({energy: -125.0, omitNkpts: true}));
  await writeFile(join(gapWork, 'cases/cases.json'), JSON.stringify({system: 'gap', cases: [
    {id: 'slab-HAp', kind: 'slab', path: 'calcs/HAp_slab'},
    {id: 'ads-POLY', kind: 'adsorbate', path: 'calcs/POLY_frag'},
    {id: 'iface-HAp-gap', kind: 'interface', path: 'calcs/POLY_HAp', components: ['slab-HAp', 'ads-POLY']},
  ]}, null, 2));
  await exec('python3', [join(skill, 'scripts/dft_interface.py'), '--cases', 'cases/cases.json', '--out', 'result'], {cwd: gapWork});
  const gap = JSON.parse(await readFile(join(gapWork, 'result/metadata.json'), 'utf8'));
  const gapInterface = gap.interfaces.find(entry => entry.id === 'iface-HAp-gap');
  assert.equal(gapInterface.comparable, false, 'an interface that never reported a compared condition is not comparable');
  assert.ok(gapInterface.caveats.some(text => text.includes('nkpts')), `the caveat must name the missing condition; got ${JSON.stringify(gapInterface.caveats)}`);

  // The missing output is reported, never worked around.
  assert.equal(byId['iface-missing'].E_ads_eV, null);
  assert.ok(byId['iface-missing'].caveats.some(text => text.includes('无法计算')));

  // Every number carries its source, and every input carries a hash.
  const slab = metadata.cases.find(entry => entry.id === 'slab-HAp');
  assert.match(slab.energy_source, /vasprun\.xml/);
  assert.match(slab.sha256, /^[0-9a-f]{64}$/);
  const fragment = metadata.cases.find(entry => entry.id === 'ads-POLY');
  assert.match(fragment.energy_source, /OUTCAR/);
  assert.equal(fragment.energy_ev, -20);

  // Fields that were not present are listed as missing, not guessed.
  const silicon = metadata.cases.find(entry => entry.id === 'slab-SiO2');
  assert.ok(silicon.missing.includes('NKPTS'), `missing fields must be reported; got ${JSON.stringify(silicon.missing)}`);
  assert.match(audit, /不可比/);
  assert.match(audit, /encut_ev/);
  assert.match(audit, /条件簇/);
  assert.match(audit, /未取得/);
  assert.match(csv, /iface-POLY-HAp/);
  assert.match(stdout, /iface-POLY-HAp/);
  await writeFile(join(root, 'validation/interface-skill.json'), JSON.stringify({ok: true, adsorption: metadata.interfaces, missingFields: metadata.cases.filter(entry => entry.missing?.length).map(entry => ({id: entry.id, missing: entry.missing}))}, null, 2));
  console.log('PASS: interface skill re-derives E_ads from existing outputs, keeps sources and flags non-comparable conditions.');
} finally {
  await rm(work, {recursive: true, force: true});
}
