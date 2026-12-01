import type { FastifyInstance } from 'fastify';
import type { WorldData } from '../../shared/types.js';
import type { ArchiveStore } from '../storage/types.js';

export function registerArchiveRoutes(
  app: FastifyInstance,
  deps: { archive: ArchiveStore }
): void {
  app.post('/api/archives', async (req, reply) => {
    const body = (req.body ?? {}) as {
      world?: unknown;
      title?: unknown;
      source?: unknown;
    };
    if (!body.world || typeof body.world !== 'object' || Array.isArray(body.world)) {
      return reply.code(400).send({ ok: false, error: '缺少 world' });
    }

    const world = body.world as WorldData;
    const meta = world.meta ?? { title: '', story: '', tags: [] };
    const title =
      (typeof body.title === 'string' && body.title.trim()) ||
      meta.title ||
      '未命名世界';
    const source = typeof body.source === 'string' && body.source ? body.source : 'ai';

    const saved = await deps.archive.saveWorld({
      title,
      story: meta.story ?? '',
      world,
      source
    });

    return reply.send({
      ok: true,
      archive: { ...saved, backend: deps.archive.kind }
    });
  });

  app.get('/api/archives', async (req) => {
    const query = (req.query ?? {}) as { limit?: string };
    const limit = Number.parseInt(query.limit || '20', 10) || 20;
    const items = await deps.archive.listWorlds(limit);
    return { ok: true, items, backend: deps.archive.kind };
  });

  app.get('/api/archives/:id', async (req, reply) => {
    const params = req.params as { id: string };
    const wid = Number.parseInt(params.id, 10);
    if (!Number.isFinite(wid) || wid <= 0) {
      return reply.code(400).send({ ok: false, error: '非法存档 id' });
    }
    const item = await deps.archive.getWorld(wid);
    if (!item) {
      return reply.code(404).send({ ok: false, error: '不存在' });
    }
    return { ok: true, ...item };
  });
}
