import { describe, expect, it } from 'vitest';
import { MemoryRuntimeStore } from '../../src/server/storage/runtimeStore.js';
import { SqliteArchiveStore } from '../../src/server/storage/archiveStore.js';
import { SAMPLES } from '../../src/client/world/samples.js';

describe('server/storage (local mode)', () => {
  it('stores sessions and logs in MemoryRuntimeStore with TTL expiry', async () => {
    const rt = new MemoryRuntimeStore(1);
    await rt.saveSession('s1', { hello: 'world' });
    expect(await rt.getSession('s1')).toEqual({ hello: 'world' });

    await rt.pushLog('s1', { step: 1 });
    await rt.pushLog('s1', { step: 2 });
    expect(await rt.getLog('s1')).toEqual([{ step: 2 }, { step: 1 }]);

    const health = await rt.health();
    expect(health.ok).toBe(true);
    expect(health.backend).toBe('memory');
    await rt.close();
  });

  it('saves, lists, and fetches worlds in SqliteArchiveStore', async () => {
    const store = new SqliteArchiveStore(':memory:');
    await store.init();

    const saved = await store.saveWorld({
      title: '朝露草原',
      story: '测试存档',
      world: SAMPLES.meadow!,
      source: 'test'
    });
    expect(saved.id).toBe(1);

    const list = await store.listWorlds(10);
    expect(list).toHaveLength(1);
    expect(list[0]!.title).toBe('朝露草原');

    const detail = await store.getWorld(1);
    expect(detail?.world.pet.name).toBe('团子');

    const health = await store.health();
    expect(health.ok).toBe(true);
    expect(health.backend).toBe('sqlite');
    expect(health.worlds).toBe(1);
    await store.close();
  });
});
