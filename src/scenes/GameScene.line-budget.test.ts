import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * OBJ-005 of the 2026-09-10 GameScene refactor plan requires the scene file
 * to shrink from 2,128 lines to at most 1,064. Pin that budget so a future
 * change cannot silently re-inflate the monolith.
 */
describe('GameScene.ts size budget', () => {
  it('stays at or below 1064 lines after the modular extraction', () => {
    const source = readFileSync(new URL('./GameScene.ts', import.meta.url), 'utf8');
    const lines = source.split(/\r?\n/).length - (source.endsWith('\n') ? 1 : 0);
    expect(lines).toBeLessThanOrEqual(1064);
  });
});
