import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Every directory that may hold specialist directories: this package, then any deployment extras. */
export function specialistRoots() {
  const extra = String(process.env.BONE_SPECIALIST_DIRS ?? '').split(':').map(entry => entry.trim()).filter(Boolean).map(entry => resolve(entry));
  return [join(root, 'specialists'), ...extra];
}

/**
 * Read `specialists/<id>/specialist.yml` plus its persona, guidance and skills.
 * One directory is one research-stage capability; nothing here knows what any
 * particular domain means.
 *
 * Optional manifest fields:
 *   toolchain: {}   declared computation environment (runtimes, versions, image,
 *                   commands); documentation for the expert, not an installer
 *   description:    one line for documentation
 *
 * `patch` and `env` were per-process overlays of the retired SDK runtime. Experts
 * now run as native DSH presets in the host process, so the preset generator
 * rejects them instead of silently ignoring them.
 */
export function loadSpecialists({roots = specialistRoots()} = {}) {
  const specialists = [];
  const seen = new Map();
  for (const directory of roots) {
    if (!existsSync(directory)) continue;
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
      if (!entry.isDirectory()) continue;
      const id = entry.name;
      const where = join(directory, id);
      const manifestPath = join(where, 'specialist.yml');
      if (!existsSync(manifestPath)) continue;
      const manifest = parse(readFileSync(manifestPath, 'utf8'));
      if (typeof manifest?.tool !== 'string' || manifest.tool.trim() === '') throw new Error(`${manifestPath} must name a tool`);
      const routeProvider = manifest.route?.provider;
      const routeModel = manifest.route?.model;
      if ((routeProvider === undefined) !== (routeModel === undefined)) {
        throw new Error(`${manifestPath}: declare route.provider and route.model together, or neither (neither means "follow the main agent")`);
      }
      const declaredRoute = routeProvider === undefined ? undefined : {provider: routeProvider, model: routeModel};
      if (typeof manifest?.label !== 'string' || manifest.label.trim() === '') throw new Error(`${manifestPath} must carry a label`);
      const previous = seen.get(id);
      if (previous !== undefined) throw new Error(`specialist "${id}" is supplied by both ${previous} and ${where}; ids must be unique across roots`);
      seen.set(id, where);
      const env = {};
      for (const [key, value] of Object.entries(manifest.env ?? {})) env[key] = String(value);
      specialists.push({
        id,
        label: manifest.label,
        description: manifest.description ?? '',
        tool: manifest.tool,
        order: Number.isSafeInteger(manifest.order) ? manifest.order : 100,
        outputRoot: typeof manifest.outputRoot === 'string' ? manifest.outputRoot : `${id}/`,
        // A domain follows the delegating agent's provider/model unless it declares
        // its own. Publishing no route is what tells the delegating tool to inherit.
        // A half-declared route is a configuration mistake, not a default.
        route: {
          ...declaredRoute === undefined ? {} : {provider: declaredRoute.provider},
          ...declaredRoute === undefined ? {} : {model: declaredRoute.model},
          ...manifest.route?.maxTokens === undefined ? {} : {maxTokens: manifest.route.maxTokens},
        },
        acceptance: Array.isArray(manifest.acceptance) ? manifest.acceptance : [],
        persona: readFileSync(join(where, manifest.persona ?? 'persona.md'), 'utf8'),
        guidance: readFileSync(join(where, manifest.guidance ?? 'guidance.md'), 'utf8'),
        skillRoot: `${resolve(join(where, manifest.skillRoot ?? 'skills'))}/`,
        ...manifest.patch === undefined ? {} : {extraPatch: resolve(join(where, manifest.patch))},
        toolchain: manifest.toolchain ?? {},
        env,
        home: where,
      });
    }
  }
  return specialists.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

export const name = 'bone-capability-resources';
export const inject = [];
export function apply(ctx) {
  ctx.provide('boneCapabilityResources', {
    specialists: loadSpecialists(),
    presetRoot: `${join(root, 'presets')}/`,
    mainSkillRoot: `${join(root, 'skills', 'main')}/`,
    sharedSkillRoot: `${join(root, 'skills', 'shared')}/`,
    knowledgeSkillRoot: `${join(root, 'skills', 'knowledge')}/`,
    packageRoot: root,
  });
}
