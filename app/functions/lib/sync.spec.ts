import { describe, expect, it } from 'vitest';
import { environmentBlocked, type Env } from './sync';

const envWith = (environmentId: string, aliases: Record<string, string>): Env => ({
  spaceId: 's1',
  environmentId,
  cma: {
    environmentAlias: {
      get: async ({ environmentAliasId }: { environmentAliasId: string }) => {
        if (!(environmentAliasId in aliases)) throw new Error('NotFound');
        return { environment: { sys: { id: aliases[environmentAliasId] } } };
      },
    },
  },
});

describe('environmentBlocked', () => {
  it('allows installs saved before binding existed', async () => {
    expect(await environmentBlocked(envWith('staging', {}), '')).toBeNull();
  });
  it('allows the bound environment', async () => {
    expect(await environmentBlocked(envWith('master', {}), 'master')).toBeNull();
  });
  it('allows the environment the bound alias points to (after an alias swap)', async () => {
    expect(await environmentBlocked(envWith('master-2026-12', { master: 'master-2026-12' }), 'master')).toBeNull();
  });
  it('blocks a clone of the bound environment', async () => {
    expect(await environmentBlocked(envWith('staging', { master: 'master-2026-12' }), 'master')).toMatch(/syncs from environment "master"/);
    expect(await environmentBlocked(envWith('staging', {}), 'master')).toMatch(/not "staging"/);
  });
});
