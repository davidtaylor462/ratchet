import { describe, expect, it } from 'vitest';
import { loadCases, loadManifest, loadVersion, setActiveVersion } from '../../src/core/harness-loader.js';
import { config, evalCase, makeHarness, method, put } from '../helpers/harness.js';

describe('harness loader', () => {
  it('loads v001', () => {
    const v = loadVersion(makeHarness(), 'v001');
    expect(v.config.methods.at(-1)!.match.category).toBe('*');
    expect(v.systemPrompt).toBe('You triage tickets.');
  });
  it('rejects a config whose last method is not the catch-all', () => {
    const root = makeHarness({ config: config({ methods: [method({ match: { category: 'bug' } })] }) });
    expect(() => loadVersion(root, 'v001')).toThrow(/catch-all/);
  });
  it('rejects maxBudgetUsd above 1', () => {
    const root = makeHarness({ config: config({ methods: [method({ maxBudgetUsd: 5 })] }) });
    expect(() => loadVersion(root, 'v001')).toThrow(/maxBudgetUsd/);
  });
  it('rejects a skill path that leaves the version folder', () => {
    const root = makeHarness({ config: config({ methods: [method({ skill: 'skills/../../x.md' })] }) });
    expect(() => loadVersion(root, 'v001')).toThrow(/skill/);
  });
  it('rejects a version name that is a path', () => {
    expect(() => loadVersion(makeHarness(), '../x')).toThrow(/version/);
  });
  it('changes hash when a skill changes', () => {
    const root = makeHarness({ files: { 'skills/a.md': 'one' } });
    const before = loadVersion(root, 'v001');
    put(root, 'harness/versions/v001/skills/a.md', 'two');
    expect(loadVersion(root, 'v001').hash).not.toBe(before.hash);
    expect(before.skills['skills/a.md']).toBe('one');
  });
  it('skips quarantined cases', () => {
    const root = makeHarness({ cases: [evalCase('a'), evalCase('b', { status: 'quarantined' })] });
    expect(loadCases(root).map((c) => c.id)).toEqual(['a']);
  });
  it('switches the active version', () => {
    const root = makeHarness();
    setActiveVersion(root, 'v002');
    expect(loadManifest(root).activeVersion).toBe('v002');
  });
});
