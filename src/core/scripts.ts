import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles, loadManifest, loadVersion } from './harness-loader.js';

/**
 * Files under scripts/ that are new or differ from the active version, for a version that runs any script.
 * Every file counts, not only those named in preScripts, because a script can import its neighbours.
 */
export function unapprovedScripts(root: string, version: string): string[] {
  const { activeVersion } = loadManifest(root);
  if (version === activeVersion) return [];
  const candidate = loadVersion(root, version);
  if (!candidate.config.methods.some((m) => m.preScripts.length)) return [];
  const active = loadVersion(root, activeVersion);
  const same = (file: string) => existsSync(join(active.dir, file))
    && readFileSync(join(active.dir, file), 'utf8') === readFileSync(join(candidate.dir, file), 'utf8');
  // An active version that runs no script never had its script files approved.
  const activeRuns = active.config.methods.some((m) => m.preScripts.length);
  return listFiles(candidate.dir).filter((f) => f.startsWith('scripts/') && !(activeRuns && same(f)));
}
