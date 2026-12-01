import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { loadSettings } from '../../src/server/config/env.js';
import { MemoryRuntimeStore } from '../../src/server/storage/runtimeStore.js';
import { SqliteArchiveStore } from '../../src/server/storage/archiveStore.js';
import { buildApp } from '../../src/server/app.js';
import type { LlmClient } from '../../src/server/services/maasClient.js';
import { SAMPLES } from '../../src/client/world/samples.js';

describe('server/routes (Fastify integration)', () => {
  let app: FastifyInstance | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  async function createTestApp(mockContent = ''): Promise<FastifyInstance> {
    const settings = loadSettings({ STORAGE_MODE: 'local', PORT: '0' });
    const runtime = new MemoryRuntimeStore(3600);
    const archive = new SqliteArchiveStore(':memory:');
    await archive.init();

    const client: LlmClient = {
      async chat() {
        return { content: mockContent, usage: { total_tokens: 42 } };
      }
    };

    app = await buildApp({ settings, client, runtime, archive });
    return app;
  }

  it('GET /healthz reports local storage mode and masked config', async () => {
    const srv = await createTestApp();
    const resp = await srv.inject({ method: 'GET', url: '/healthz' });
    expect(resp.statusCode).toBe(200);
    const data = resp.json();
    expect(data.ok).toBe(true);
    expect(data.storageMode).toBe('local');
    expect(data.storage.runtime.backend).toBe('memory');
    expect(data.storage.archive.backend).toBe('sqlite');
  });

  it('POST /api/world validates input and returns generated world', async () => {
    const sampleJson = JSON.stringify(SAMPLES.playground);
    const srv = await createTestApp(sampleJson);

    const bad = await srv.inject({ method: 'POST', url: '/api/world', payload: { prompt: '  ' } });
    expect(bad.statusCode).toBe(400);

    const good = await srv.inject({ method: 'POST', url: '/api/world', payload: { prompt: '午后庭院' } });
    expect(good.statusCode).toBe(200);
    const body = good.json();
    expect(body.ok).toBe(true);
    expect(body.world.meta.title).toBe('午后庭院');
  });

  it('POST/GET /api/archives round-trips worlds and handles missing ids', async () => {
    const srv = await createTestApp();

    const saveResp = await srv.inject({
      method: 'POST',
      url: '/api/archives',
      payload: { world: SAMPLES.meadow, source: 'test' }
    });
    expect(saveResp.statusCode).toBe(200);
    const id = saveResp.json().archive.id as number;

    const listResp = await srv.inject({ method: 'GET', url: '/api/archives' });
    expect(listResp.statusCode).toBe(200);
    expect(listResp.json().items).toHaveLength(1);

    const getResp = await srv.inject({ method: 'GET', url: `/api/archives/${id}` });
    expect(getResp.statusCode).toBe(200);
    expect(getResp.json().world.pet.name).toBe('团子');

    const missResp = await srv.inject({ method: 'GET', url: '/api/archives/9999' });
    expect(missResp.statusCode).toBe(404);
  });
});
