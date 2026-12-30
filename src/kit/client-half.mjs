import {statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * HOST PLANE. The package's own row, mounted by its exact name.
 *
 * Two reasons this row exists rather than a comment:
 *
 * 1. The web client's module scanner resolves a Loader entry by its exact
 *    package specifier — `dsh-osteochondral-repair` — and ignores any entry naming a
 *    subpath. Without a row carrying the bare name, this package's `dsh.client`
 *    declaration is never read and the shipped subagent panel silently never
 *    reaches the browser. That silence is the second reason.
 * 2. So this row asserts the shipped artifact and reports it, turning "the
 *    panel is missing" from a mystery in the browser into one startup line.
 */
export const name = 'bone-capability-package';
export const BUNDLE = fileURLToPath(new URL('../../lib/client.js', import.meta.url));

/** Read the shipped client half's size; undefined when it is absent. */
export function clientBundleBytes() {
  try {
    return statSync(BUNDLE).size;
  } catch {
    return undefined;
  }
}

export function apply(ctx) {
  const bytes = clientBundleBytes();
  if (bytes === undefined) {
    ctx.logger.error('[dsh-osteochondral-repair] client half missing at %s: the subagent panel will not reach the browser (repack the package)', BUNDLE);
    return;
  }
  ctx.logger.info('[dsh-osteochondral-repair] client half ready: lib/client.js (%d bytes) composes as browser module `dsh-osteochondral-repair`', bytes);
}
