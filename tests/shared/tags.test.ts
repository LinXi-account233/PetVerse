import { describe, expect, it } from 'vitest';
import {
  deriveCaps,
  dimOf,
  labelOf,
  normalizeTag,
  shortName,
  TagSet
} from '../../src/shared/tags.js';

describe('shared/tags', () => {
  it('normalizes known and custom tags into dim:name format', () => {
    expect(normalizeTag('furry')).toBe('surface:furry');
    expect(normalizeTag('hot')).toBe('temp:hot');
    expect(normalizeTag('state:wet')).toBe('state:wet');
    expect(normalizeTag('custom_sparkle_test')).toBe('custom:custom_sparkle_test');
    expect(normalizeTag('   ')).toBeNull();
  });

  it('extracts shortName, dimOf, and Chinese labelOf', () => {
    expect(shortName('material:liquid')).toBe('liquid');
    expect(dimOf('material:liquid')).toBe('material');
    expect(labelOf('material:liquid')).toBe('液态');
    expect(dimOf('plain')).toBe('custom');
  });

  it('matches all / any / none specs accurately', () => {
    const tags = new TagSet(['furry', 'warm_blooded', 'quadruped']);
    expect(tags.match({ all: ['surface:furry', 'life:warm_blooded'] })).toBe(true);
    expect(tags.match({ all: ['furry'], none: ['state:wet'] })).toBe(true);
    expect(tags.match({ any: ['machine', 'quadruped'] })).toBe(true);
    expect(tags.match({ none: ['furry'] })).toBe(false);
  });

  it('derives default capability tags from body and surface tags', () => {
    const quad = new TagSet(['quadruped', 'furry']);
    expect(deriveCaps(quad)).toEqual(['eyes', 'nose', 'paws', 'mouth', 'claws']);

    const machine = new TagSet(['machine']);
    expect(deriveCaps(machine)).toEqual(['eyes']);
  });
});
