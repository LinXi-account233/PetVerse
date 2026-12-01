import fs from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { AppSettings } from './config/env.js';
import type { LlmClient } from './services/maasClient.js';
import type { ArchiveStore, RuntimeStore } from './storage/types.js';
import { registerHealthRoute } from './routes/health.js';
import { registerAiRoutes } from './routes/ai.js';
import { registerArchiveRoutes } from './routes/archives.js';

export interface BuildAppDeps {
  settings: AppSettings;
  client: LlmClient;
  runtime: RuntimeStore;
  archive: ArchiveStore;
  logger?: boolean;
}

export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });

  registerHealthRoute(app, {
    settings: deps.settings,
    runtime: deps.runtime,
    archive: deps.archive
  });
  registerAiRoutes(app, {
    client: deps.client,
    runtime: deps.runtime
  });
  registerArchiveRoutes(app, {
    archive: deps.archive
  });

  // 仅当存在 Vite 构建产物 dist/client 时托管静态资源
  if (fs.existsSync(deps.settings.clientDistDir)) {
    await app.register(fastifyStatic, {
      root: deps.settings.clientDistDir,
      prefix: '/'
    });
  }

  app.addHook('onClose', async () => {
    await Promise.allSettled([deps.runtime.close(), deps.archive.close()]);
  });

  return app;
}
