// Lawful distribution: the license choice, and the artifacts that must travel with it.
//
// A colleague who receives this package must be able to see what they may do with it
// and which third-party notice covers the material inside. The publish guard
// (`prepublishOnly`) blocks an unlicensed release; this stage keeps the packaging
// itself honest on every test run, and — like the preset-ownership check — judges the
// tarball, because `prepack` regenerates files and the tarball is what ships.
import assert from 'node:assert/strict';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

// The choice, recorded: Apache-2.0 gives adopters an explicit patent grant, which is
// why it was preferred here over MIT (patent-silent) for work that may be patented.
assert.equal(pkg.license, 'Apache-2.0', 'the package must declare its license');
assert.notEqual(pkg.private, true, 'a private package cannot be installed by name');

const CANONICAL = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';
const license = await readFile(join(root, 'LICENSE'), 'utf8');
assert.equal(createHash('sha256').update(license).digest('hex'), CANONICAL,
  'LICENSE must be the canonical Apache License 2.0 text, not a paraphrase');

const notice = await readFile(join(root, 'NOTICE'), 'utf8');
assert.match(notice, /MIT License[\s\S]*K-Dense/, 'the redistributed paper-lookup notice must be retained');
assert.match(notice, /paper-lookup\/LICENSE\.md/, 'the notice must point at the retained third-party license');

const thirdParty = await readFile(join(root, 'skills/knowledge/paper-lookup/LICENSE.md'), 'utf8');
assert.match(thirdParty, /MIT License/, 'the third-party license text must ship inside the package');

// What actually ships: the tarball a colleague installs.
const tarball = join(root, `${pkg.name}-${pkg.version}.tgz`);
if (!existsSync(tarball)) await exec('npm', ['pack', '--silent'], { cwd: root, timeout: 180000 });
const listing = (await exec('tar', ['-tzf', tarball], { maxBuffer: 16 * 1024 * 1024 })).stdout.split('\n');
for (const required of ['package/LICENSE', 'package/NOTICE', 'package/QUICKSTART.md',
  'package/skills/knowledge/paper-lookup/LICENSE.md']) {
  assert.ok(listing.includes(required), `the shipped tarball must carry ${required}`);
}

await mkdir(join(root, 'validation'), { recursive: true });
await writeFile(join(root, 'validation', 'license.json'),
  `${JSON.stringify({ ok: true, checkedAt: new Date().toISOString(), spdx: pkg.license, canonicalText: true, thirdPartyRetained: ['skills/knowledge/paper-lookup (MIT, K-Dense Inc.)'], shippedFiles: ['LICENSE', 'NOTICE', 'QUICKSTART.md'] }, null, 2)}\n`);
console.log('license: ok (Apache-2.0 canonical text, notice retained, and the tarball carries LICENSE/NOTICE/third-party license)');
