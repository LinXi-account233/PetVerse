import type { MaasUsage } from '../../shared/types.js';
import type { AppSettings, MaasBackendConfig } from '../config/env.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  usage: MaasUsage;
}

export interface LlmClient {
  chat(messages: ChatMessage[], maxTokens?: number, temperature?: number): Promise<ChatResult>;
}

export class MaasError extends Error {
  constructor(
    readonly code: number,
    readonly body: string
  ) {
    super(`${code}: ${body.slice(0, 200)}`);
    this.name = 'MaasError';
  }
}

export function friendlyError(err: unknown): string {
  if (!(err instanceof MaasError)) {
    return `内部错误：${err instanceof Error ? err.message : String(err)}`;
  }
  if (err.code === 401) return '鉴权失败（401）：API Key 无效或已过期，请检查对应后端的 Key';
  if (err.code === 402) return '账户余额不足（402），请充值或换用其他推理后端';
  if (err.code === 403) return '服务返回 403：资源被冻结或无权限（常见于欠费/限流），请检查账户状态';
  if (err.code === 404) return '接口或模型不存在（404），请检查 endpoint 与 model 名称';
  if (err.code === 429) return '调用过于频繁或额度用尽（429），请稍后重试';
  if (err.code >= 500) return `推理服务返回 ${err.code}（服务端错误），请稍后重试`;
  if (err.code === 0) return err.body.slice(0, 200);
  return `推理服务返回 ${err.code}：${err.body.slice(0, 200)}`;
}

const RETRYABLE_CODES = new Set([403, 408, 429, 500, 502, 503]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MaasClient implements LlmClient {
  readonly backends: MaasBackendConfig[];

  constructor(
    settings: Pick<AppSettings, 'maasBackends'>,
    private readonly retries = 4,
    private readonly timeoutMs = 180_000
  ) {
    this.backends = settings.maasBackends;
  }

  async chat(messages: ChatMessage[], maxTokens = 2400, temperature = 0.8): Promise<ChatResult> {
    let last: MaasError | null = null;
    for (const backend of this.backends) {
      try {
        return await this.chatOne(backend, messages, maxTokens, temperature);
      } catch (err) {
        if (err instanceof MaasError) {
          last = err;
          console.warn(`[llm] 后端「${backend.name}」失败（${err.code}），按顺序尝试下一个`);
          continue;
        }
        throw err;
      }
    }
    throw last ?? new MaasError(0, '没有可用的推理后端');
  }

  private async chatOne(
    backend: MaasBackendConfig,
    messages: ChatMessage[],
    maxTokens: number,
    temperature: number
  ): Promise<ChatResult> {
    if (!backend.endpoint || !backend.model) {
      throw new MaasError(0, `后端「${backend.name}」缺少 endpoint / model`);
    }
    if (!backend.apiKey) {
      throw new MaasError(0, `后端「${backend.name}」未配置 API Key`);
    }

    const payload = JSON.stringify({
      model: backend.model,
      messages,
      max_tokens: maxTokens,
      temperature,
      stream: false
    });

    let last: MaasError | null = null;
    for (let attempt = 0; attempt < this.retries; attempt++) {
      try {
        const resp = await fetch(backend.endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${backend.apiKey}`,
            'Content-Type': 'application/json'
          },
          body: payload,
          signal: AbortSignal.timeout(this.timeoutMs)
        });

        const text = await resp.text();
        if (!resp.ok) {
          last = new MaasError(resp.status, text);
          if (RETRYABLE_CODES.has(resp.status) && attempt < this.retries - 1) {
            const waitMs = 1500 * 2 ** attempt;
            console.warn(`[llm] ${resp.status}，${waitMs / 1000}s 后重试（${attempt + 1}/${this.retries}）`);
            await sleep(waitMs);
            continue;
          }
          throw last;
        }

        const data = JSON.parse(text) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: MaasUsage;
        };
        const content = data.choices?.[0]?.message?.content ?? '';
        return { content, usage: data.usage ?? {} };
      } catch (err) {
        if (err instanceof MaasError) throw err;
        last = new MaasError(0, err instanceof Error ? `${err.name}: ${err.message}` : String(err));
        if (attempt < this.retries - 1) {
          await sleep(1500 * 2 ** attempt);
          continue;
        }
        throw last;
      }
    }
    throw last ?? new MaasError(0, '推理请求失败');
  }

  async probe(): Promise<{ ok: boolean; backend?: string; provider?: string; code?: number; error?: string }> {
    let last: MaasError | null = null;
    for (const backend of this.backends) {
      try {
        await this.chatOne(backend, [{ role: 'user', content: 'hi' }], 4, 0);
        return { ok: true, backend: backend.name, provider: backend.provider };
      } catch (err) {
        if (err instanceof MaasError) last = err;
      }
    }
    if (!last) return { ok: false, code: 0, error: '没有可用的推理后端' };
    return { ok: false, code: last.code, error: last.body.slice(0, 160) };
  }
}
