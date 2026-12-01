import type {
  AffordanceDef,
  HealthResponse,
  IncrementalObjectSpec,
  MaasUsage,
  WorldData
} from '../../shared/types.js';

export interface GenerateWorldResult {
  ok: boolean;
  world?: WorldData;
  usage?: MaasUsage;
  attempts?: number;
  repaired?: number;
  plays?: string[];
  error?: string;
}

export interface GenerateAffordancesResult {
  ok: boolean;
  affordances?: AffordanceDef[];
  usage?: MaasUsage;
  attempts?: number;
  error?: string;
}

export interface GenerateObjectsResult {
  ok: boolean;
  objects?: IncrementalObjectSpec[];
  usage?: MaasUsage;
  attempts?: number;
  error?: string;
}

async function postJson<T>(url: string, payload: unknown): Promise<T> {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = (await resp.json()) as T & { ok?: boolean; error?: string };
  if (!data.ok) {
    throw new Error(data.error || `HTTP ${resp.status}`);
  }
  return data;
}

export async function fetchHealth(): Promise<HealthResponse | null> {
  try {
    const resp = await fetch('/healthz', { cache: 'no-store' });
    if (!resp.ok) return null;
    return (await resp.json()) as HealthResponse;
  } catch {
    return null;
  }
}

export function requestWorld(prompt: string): Promise<GenerateWorldResult> {
  return postJson<GenerateWorldResult>('/api/world', { prompt });
}

export function requestAffordances(world: WorldData): Promise<GenerateAffordancesResult> {
  return postJson<GenerateAffordancesResult>('/api/affordances', { world });
}

export function requestObjects(prompt: string, world: WorldData): Promise<GenerateObjectsResult> {
  return postJson<GenerateObjectsResult>('/api/objects', { prompt, world });
}
