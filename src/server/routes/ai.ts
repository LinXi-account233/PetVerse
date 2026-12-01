import type { FastifyInstance } from 'fastify';
import type { WorldData } from '../../shared/types.js';
import type { LlmClient } from '../services/maasClient.js';
import { generateWorld } from '../services/worldGen.js';
import { generateAffordances } from '../services/affordanceGen.js';
import { generateObjects } from '../services/objectGen.js';
import type { RuntimeStore } from '../storage/types.js';

export function registerAiRoutes(
  app: FastifyInstance,
  deps: { client: LlmClient; runtime: RuntimeStore }
): void {
  app.post('/api/world', async (req, reply) => {
    const body = (req.body ?? {}) as { prompt?: unknown; sid?: unknown };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return reply.code(400).send({ ok: false, error: 'prompt 为空' });
    }

    const result = await generateWorld(deps.client, prompt);
    if (result.ok && result.world) {
      const sid = typeof body.sid === 'string' && body.sid ? body.sid : 'default';
      try {
        await deps.runtime.saveSession(sid, { prompt, world: result.world });
      } catch (err) {
        req.log.warn({ err }, '保存运行时快照失败');
      }
    }
    return reply.code(result.ok ? 200 : 502).send(result);
  });

  app.post('/api/affordances', async (req, reply) => {
    const body = (req.body ?? {}) as { world?: unknown };
    if (!body.world || typeof body.world !== 'object' || Array.isArray(body.world)) {
      return reply.code(400).send({ ok: false, error: '缺少 world' });
    }
    const result = await generateAffordances(deps.client, body.world as Partial<WorldData>);
    return reply.code(result.ok ? 200 : 502).send(result);
  });

  app.post('/api/objects', async (req, reply) => {
    const body = (req.body ?? {}) as { prompt?: unknown; world?: unknown };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return reply.code(400).send({ ok: false, error: 'prompt 为空' });
    }
    if (!body.world || typeof body.world !== 'object' || Array.isArray(body.world)) {
      return reply.code(400).send({ ok: false, error: '缺少 world' });
    }
    const result = await generateObjects(deps.client, prompt, body.world as Partial<WorldData>);
    return reply.code(result.ok ? 200 : 502).send(result);
  });
}
