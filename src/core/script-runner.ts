import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { outputSchema, type Output, type Task } from './schemas.js';

const MARK = '\n__ratchet_result__';
const HARNESS = `const [url, task] = process.argv.slice(1);
const script = (await import(url)).default;
process.stdout.write(${JSON.stringify(MARK)} + JSON.stringify((await script(JSON.parse(task))) ?? null));`;

/**
 * Runs a harness script in a child process with no environment, a 2 s limit, and Node's permission
 * model (it can read its own folder and nothing else). Network access is not blocked, so this is
 * NOT a sandbox: a person has to approve a script before it runs.
 */
export function runScript(path: string, task: Task): Promise<Output | null> {
  const file = realpathSync(path);
  const args = ['--permission', `--allow-fs-read=${dirname(file)}`, '--no-warnings', '--input-type=module',
    '-e', HARNESS, pathToFileURL(file).href, JSON.stringify(task)];
  return new Promise((resolve, reject) => {
    execFile(process.execPath, args, { env: {}, timeout: 2000, killSignal: 'SIGKILL' }, (error, stdout, stderr) => {
      if (error) return reject(new Error(error.killed ? 'Script timed out' : `Script failed: ${stderr.slice(-2000)}`));
      try {
        const value = JSON.parse(stdout.slice(stdout.lastIndexOf(MARK) + MARK.length));
        resolve(value === null ? null : outputSchema.parse(value));
      } catch (cause) {
        reject(cause);
      }
    });
  });
}
