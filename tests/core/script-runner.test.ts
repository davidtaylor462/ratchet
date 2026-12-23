import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runScript } from '../../src/core/script-runner.js';

const task = { ticketId: 'T', customerId: 'C-1', body: 'how do I export' };
const out = `{ category: 'how-to', priority: 'low', action: 'reply', reply: 'Settings' }`;
function script(body: string) {
  const dir = mkdtempSync(join(tmpdir(), 'script-'));
  writeFileSync(join(dir, 's.ts'), `export default (task: { body: string }) => { ${body} };\n`);
  return { dir, path: join(dir, 's.ts') };
}

describe('runScript', () => {
  it('returns the script output, ignoring anything it prints', async () => {
    const s = script(`console.log('noise'); return task.body.includes('export') ? ${out} : null;`);
    expect(await runScript(s.path, task)).toMatchObject({ category: 'how-to' });
    expect(await runScript(s.path, { ...task, body: 'x' })).toBeNull();
  });
  it('rejects output that is not a valid Output', async () => {
    await expect(runScript(script(`return { category: 'nope' };`).path, task)).rejects.toThrow();
  });
  it('kills a looping script after the timeout', async () => {
    await expect(runScript(script(`for (;;) {}`).path, task)).rejects.toThrow(/timed out/);
  }, 10_000);
  it('gives a script no environment variables', async () => {
    process.env.RATCHET_SECRET = 'x';
    const s = script(`return process.env.RATCHET_SECRET || process.env.PATH ? null : ${out};`);
    expect(await runScript(s.path, task)).not.toBeNull();
  });
  it('cannot write files', async () => {
    const s = script(`return null;`);
    const target = join(s.dir, 'written');
    writeFileSync(s.path, `import { writeFileSync } from 'node:fs';\nexport default () => { writeFileSync(${JSON.stringify(target)}, 'x'); return null; };\n`);
    await expect(runScript(s.path, task)).rejects.toThrow(/ERR_ACCESS_DENIED/);
    expect(existsSync(target)).toBe(false);
  });
});
