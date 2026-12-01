import { loadSettings } from '../src/server/config/env.js';
import { MaasClient } from '../src/server/services/maasClient.js';

async function main(): Promise<void> {
  const settings = loadSettings();
  const info = settings.describe().maas;

  console.log('=== PetVerse MaaS 连通性探测 ===');
  console.log(`配置来源 : ${settings.configSource}`);
  console.log(`主后端   : ${info.label} (${info.provider})`);
  console.log(`Endpoint : ${info.endpoint}`);
  console.log(`Model    : ${info.model}`);
  console.log(`Key      : ${info.keyPresent ? info.keyMasked : '(未配置)'}`);

  const client = new MaasClient(settings, 2, 25_000);
  const res = await client.probe();
  console.log('\n探测结果:', JSON.stringify(res, null, 2));
  if (!res.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
