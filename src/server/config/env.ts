import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { HealthResponse, StorageMode } from '../../shared/types.js';

export interface MaasBackendConfig {
  name: string;
  provider: string;
  label: string;
  endpoint: string;
  model: string;
  apiKey: string;
}

export interface AppSettings {
  rootDir: string;
  clientDistDir: string;
  migrationsDir: string;
  host: string;
  port: number;
  storageMode: StorageMode;
  redisUrl: string;
  mysqlUrl: string;
  sqlitePath: string;
  sessionTtl: number;
  configSource: string;
  maasBackends: MaasBackendConfig[];
  maasProvider: string;
  maasLabel: string;
  maasEndpoint: string;
  maasModel: string;
  maasApiKey: string;
  describe(): HealthResponse['config'];
}

const PROVIDERS: Record<string, { label: string; endpoint: string; model: string }> = {
  huawei: {
    label: '华为云 MaaS',
    endpoint: 'https://api.modelarts-maas.com/v2/chat/completions',
    model: 'deepseek-v4.1-flash-1017'
  },
  deepseek: {
    label: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-flash'
  }
};

function providerBase(provider: string): { label: string; endpoint: string; model: string } {
  return PROVIDERS[provider] ?? {
    label: provider,
    endpoint: PROVIDERS.huawei!.endpoint,
    model: PROVIDERS.huawei!.model
  };
}

function readJsonSafe(filePath: string): Record<string, unknown> {
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function maskSecret(secret: string): string {
  return secret.length > 12 ? `${secret.slice(0, 4)}***${secret.slice(-4)}` : '';
}

function resolveProjectRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // 兼容源码运行（src/server/config）与编译产物运行（dist/server/server/config）
  const candidates = [
    path.resolve(here, '../../..'),
    path.resolve(here, '../../../..')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return process.cwd();
}

export function loadSettings(env: NodeJS.ProcessEnv = process.env): AppSettings {
  const rootDir = resolveProjectRoot();
  const envPath = path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }

  const credPath = path.join(os.homedir(), '.petverse', 'credentials.json');
  const cred = readJsonSafe(credPath);

  const host = env.HOST || '0.0.0.0';
  const port = Number.parseInt(env.PORT || '8848', 10) || 8848;

  const rawStorageMode = (env.STORAGE_MODE || 'local').trim().toLowerCase();
  const storageMode: StorageMode = rawStorageMode === 'cloud' ? 'cloud' : 'local';

  const envProvider = env.MAAS_PROVIDER || env.LLM_PROVIDER || 'huawei';
  const envEndpoint = env.MAAS_ENDPOINT || env.LLM_ENDPOINT || '';
  const envModel = env.MAAS_MODEL || env.LLM_MODEL || '';
  const envKey = env.MAAS_API_KEY || env.LLM_API_KEY || '';

  const maasBackends: MaasBackendConfig[] = [];
  if (env.MAAS_PRESETS) {
    try {
      const parsed = JSON.parse(env.MAAS_PRESETS) as Array<Record<string, string>>;
      if (Array.isArray(parsed)) {
        for (const p of parsed) {
          if (!p || typeof p !== 'object') continue;
          const provider = p.provider || envProvider;
          const base = providerBase(provider);
          maasBackends.push({
            name: p.name || base.label,
            provider,
            label: base.label,
            endpoint: p.endpoint || base.endpoint || String(cred.endpoint ?? ''),
            model: p.model || base.model || String(cred.model ?? ''),
            apiKey: p.api_key || p.apiKey || envKey || String(cred.api_key ?? '')
          });
        }
      }
    } catch {
      /* 忽略非法 MAAS_PRESETS JSON，退回单后端环境变量 */
    }
  }

  if (maasBackends.length === 0) {
    const base = providerBase(envProvider);
    maasBackends.push({
      name: base.label,
      provider: envProvider,
      label: base.label,
      endpoint: envEndpoint || base.endpoint || String(cred.endpoint ?? ''),
      model: envModel || base.model || String(cred.model ?? ''),
      apiKey: envKey || String(cred.api_key ?? '')
    });
  }

  const primary = maasBackends[0]!;
  const redisUrl = env.REDIS_URL || '';
  const mysqlUrl = env.MYSQL_URL || '';
  const sqlitePath = env.SQLITE_PATH || path.join(os.homedir(), '.petverse', 'petverse.db');
  const sessionTtl = Number.parseInt(env.SESSION_TTL || '3600', 10) || 3600;

  const configSource = fs.existsSync(envPath)
    ? '.env + env'
    : Object.keys(cred).length
      ? 'env + credentials.json'
      : 'env / defaults';

  return {
    rootDir,
    clientDistDir: path.join(rootDir, 'dist', 'client'),
    migrationsDir: path.join(rootDir, 'db', 'migrations'),
    host,
    port,
    storageMode,
    redisUrl,
    mysqlUrl,
    sqlitePath,
    sessionTtl,
    configSource,
    maasBackends,
    maasProvider: primary.provider,
    maasLabel: primary.label,
    maasEndpoint: primary.endpoint,
    maasModel: primary.model,
    maasApiKey: primary.apiKey,
    describe() {
      return {
        host,
        port,
        configSource,
        maas: {
          provider: primary.provider,
          label: primary.label,
          endpoint: primary.endpoint,
          model: primary.model,
          keyPresent: Boolean(primary.apiKey),
          keyMasked: maskSecret(primary.apiKey),
          backends: maasBackends.map((b) => ({
            name: b.name,
            provider: b.provider,
            label: b.label,
            endpoint: b.endpoint,
            model: b.model,
            keyPresent: Boolean(b.apiKey),
            keyMasked: maskSecret(b.apiKey)
          }))
        }
      };
    }
  };
}
