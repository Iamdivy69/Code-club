import { describe, expect, it } from 'vitest';
import { loadSeedHost } from '../src/seed-load-guard.js';

describe('load-test seed host guard', () => {
  it('accepts loopback and explicit staging hosts only', () => {
    expect(loadSeedHost('postgresql://practice:pw@127.0.0.1:15432/practice_test').hostname).toBe('127.0.0.1');
    expect(loadSeedHost('postgresql://practice:pw@localhost:5432/practice_test').hostname).toBe('localhost');
    expect(loadSeedHost('postgresql://practice:pw@staging-db.internal/app', '127.0.0.1,staging-db.internal').hostname)
      .toBe('staging-db.internal');
    expect(() => loadSeedHost('postgresql://practice:secret@db.production.example/app', '')).toThrow(/Refusing to seed/);
    expect(() => loadSeedHost('postgresql://practice:secret@db.production.example/app')).toThrow(/Refusing to seed/);
  });
});
