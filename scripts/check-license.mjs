// Publish guard: refuse to hand a package to colleagues without a real license.
//
// Runs on `prepublishOnly`, so it blocks `npm publish` and never blocks an internal
// `npm pack`/deploy. Two failure modes it exists for: shipping with `UNLICENSED`
// (which grants nobody any rights) and shipping the Apache-2.0 text with the
// ownership line still unfilled.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const problems = [];

if (pkg.license !== 'Apache-2.0') problems.push(`package.json license is ${pkg.license ?? '(unset)'}, expected Apache-2.0`);
if (pkg.private === true) problems.push('package.json is private: a registry install is impossible');

// The license file must be the canonical Apache-2.0 text, not a paraphrase.
const CANONICAL = 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30';
const license = await readFile(join(root, 'LICENSE'), 'utf8').catch(() => '');
if (createHash('sha256').update(license).digest('hex') !== CANONICAL) {
  problems.push('LICENSE is not the canonical Apache License 2.0 text');
}

// The copyright owner is a decision, not a default: a placeholder must stop the publish.
const notice = await readFile(join(root, 'NOTICE'), 'utf8').catch(() => '');
if (notice.length === 0) problems.push('NOTICE is missing');
if (/<版权所有者|<name of copyright owner|TODO|FIXME/.test(notice)) {
  problems.push('NOTICE still carries a placeholder copyright owner: fill in the institution or group that owns this work');
}
if (!/MIT License[\s\S]*K-Dense/.test(notice)) {
  problems.push('NOTICE must retain the MIT notice of the redistributed paper-lookup skill');
}

// The redistributed third-party text has to travel with the package.
const thirdParty = await readFile(join(root, 'skills/knowledge/paper-lookup/LICENSE.md'), 'utf8').catch(() => '');
if (!/MIT License/.test(thirdParty)) problems.push('the paper-lookup MIT license file is missing from the package');

if (problems.length > 0) {
  console.error('check-license: refusing to publish');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('check-license: ok (Apache-2.0 canonical text, owner recorded, third-party notice retained)');
