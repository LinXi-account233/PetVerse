import type { FastifyInstance } from 'fastify';
import type { AppSettings } from '../config/env.js';
import type { ArchiveStore, RuntimeStore } from '../storage/types.js';

export function registerHealthRoute(
  app: FastifyInstance,
  deps: { settings: AppSettings; runtime: RuntimeStore; archive: ArchiveStore }
): void {
  app.get('/healthz', async () => {
    const [rtHealth, arHealth] = await Promise.all([
      deps.runtime.health(),
      deps.archive.health()
    ]);
    return {
      ok: rtHealth.ok && arHealth.ok,
      storageMode: deps.settings.storageMode,
      config: deps.settings.describe(),
      storage: {
        runtime: rtHealth,
        archive: arHealth
      }
    };
  });
}
