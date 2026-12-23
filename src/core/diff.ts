import { spawnSync } from 'node:child_process';
import { join, sep } from 'node:path';
import { versionDir } from './harness-loader.js';

const LIMIT = 2_000_000;

/**
 * Everything that differs between two version folders. A person approves a version on the strength of this,
 * so it is the whole change or an error: never a summary, a truncation or a silent blank.
 */
export function versionDiff(root: string, from: string, to: string): string {
  // --text: a stray NUL byte must not turn a prompt into "Binary files differ". git exits 1 when they differ.
  const git = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv', '--text', '--', versionDir(root, from), versionDir(root, to)],
    { encoding: 'utf8', maxBuffer: LIMIT });
  if ((git.error as NodeJS.ErrnoException | undefined)?.code === 'ENOBUFS') throw new Error(`The change from ${from} to ${to} is too large to show.`);
  if (git.error || (git.status !== 0 && git.status !== 1)) throw new Error(`git could not compare ${from} and ${to}: ${git.error?.message ?? git.stderr}`);
  return git.stdout.replaceAll(join(root, 'harness/versions') + sep, '/');
}
