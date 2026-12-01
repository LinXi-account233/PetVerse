import { loadSettings } from './config/env.js';
import { MaasClient } from './services/maasClient.js';
import { createRuntimeStore } from './storage/runtimeStore.js';
import { createArchiveStore } from './storage/archiveStore.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const settings = loadSettings();
  const client = new MaasClient(settings);

  const runtime = await createRuntimeStore(
    settings.storageMode,
    settings.redisUrl,
    settings.sessionTtl
  );
  const archive = await createArchiveStore(
    settings.storageMode,
    settings.mysqlUrl,
    settings.sqlitePath,
    settings.migrationsDir
  );

  const app = await buildApp({
    settings,
    client,
    runtime,
    archive,
    logger: true
  });

  await app.listen({ host: settings.host, port: settings.port });

  console.log('='.repeat(62));
  console.log(' 幻宠界 PetVerse 服务 (Node.js + TypeScript + Fastify)');
  console.log(`   存储模式 : ${settings.storageMode}`);
  console.log(`   配置来源 : ${settings.configSource}`);
  console.log(`   推理后端 : ${settings.maasLabel}（${settings.maasProvider}）`);
  console.log(`   模型     : ${settings.maasModel}`);
  if (settings.maasBackends.length > 1) {
    console.log(`   备用后端 : ${settings.maasBackends.length - 1} 个`);
  }
  console.log(`   运行态   : ${runtime.kind}`);
  console.log(`   存档     : ${archive.kind}`);
  console.log(`   地址     : http://${settings.host}:${settings.port}`);
  console.log('='.repeat(62));
}

main().catch((err) => {
  console.error('[PetVerse] 服务启动失败：', err);
  process.exit(1);
});
