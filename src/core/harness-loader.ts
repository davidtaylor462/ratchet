import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { evalCaseSchema, harnessConfigSchema, manifestSchema, VERSION_RE, type EvalCase, type HarnessConfig, type Manifest } from './schemas.js';

const readJson = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const manifestPath = (root: string) => join(root, 'harness/manifest.json');

export function versionDir(root: string, version: string): string {
  if (!VERSION_RE.test(version)) throw new Error(`Invalid version name: ${version}`);
  return join(root, 'harness/versions', version);
}

export function loadManifest(root: string): Manifest {
  return manifestSchema.parse(readJson(manifestPath(root)));
}

export function setActiveVersion(root: string, version: string): void {
  const next = manifestSchema.parse({ ...loadManifest(root), activeVersion: version });
  writeFileSync(manifestPath(root), JSON.stringify(next, null, 2) + '\n');
}

export function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
    .sort();
}

export function loadVersion(root: string, version: string): {
  config: HarnessConfig; systemPrompt: string; skills: Record<string, string>; hash: string; dir: string;
} {
  const dir = versionDir(root, version);
  const config = harnessConfigSchema.parse(readJson(join(dir, 'harness.json')));
  const hash = createHash('sha256');
  const skills: Record<string, string> = {};
  for (const path of listFiles(dir)) {
    const content = readFileSync(join(dir, path), 'utf8');
    hash.update(`${path}\0${content}\0`);
    if (path.startsWith('skills/')) skills[path] = content;
  }
  for (const m of config.methods) {
    if (m.skill && skills[m.skill] === undefined) throw new Error(`Method ${m.id}: missing skill ${m.skill}`);
    for (const s of m.preScripts) if (!existsSync(join(dir, s))) throw new Error(`Method ${m.id}: missing script ${s}`);
  }
  const systemPrompt = readFileSync(join(dir, 'prompts/system.md'), 'utf8');
  return { config, systemPrompt, skills, hash: hash.digest('hex'), dir };
}

export function loadAllCases(root: string): EvalCase[] {
  const dir = join(root, 'harness/evals');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => evalCaseSchema.parse(readJson(join(dir, f))));
}

export const loadCases = (root: string): EvalCase[] => loadAllCases(root).filter((c) => c.status === 'active');
