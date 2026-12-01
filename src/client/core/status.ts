import type { AmbientConfig, EntityStats, StatusSpec, VfxId } from '../../shared/types.js';
import type { TagSet } from '../../shared/tags.js';

export interface StatusEntityLike {
  tags: TagSet;
  stats: EntityStats;
}

export interface ActiveStatus extends StatusSpec {
  status: string;
  expire: number;
}

export interface MergedVisual {
  tint: number | string | null;
  wobble: number;
  particles: VfxId[];
}

export interface StatusLabelInfo {
  id: string;
  label: string;
  remain: number;
}

export interface ApplyStatusResult {
  applied: boolean;
  cleared?: boolean;
  refreshed?: boolean;
  status?: ActiveStatus;
}

/**
 * 状态看板：往实体的标签集合里注入/摘除派生标签，提供速度倍率与外观指令，并管理持续时间。
 */
export class StatusBoard {
  entity: StatusEntityLike | null;
  active = new Map<string, ActiveStatus>();
  onChange: ((board: StatusBoard) => void) | null = null;

  constructor(entity: StatusEntityLike | null) {
    this.entity = entity;
  }

  /** 挂载状态或执行清除指令 */
  apply(spec: StatusSpec): ApplyStatusResult {
    if (spec.clear) {
      return { applied: false, cleared: this.clear(spec.clear) };
    }

    const statusId = spec.status || spec.id || 'unnamed';
    const exist = this.active.get(statusId);
    if (exist) {
      exist.expire = Math.max(exist.expire, spec.duration ?? 5);
      return { applied: false, refreshed: true };
    }

    const st: ActiveStatus = {
      ...spec,
      status: statusId,
      expire: spec.duration ?? 5
    };
    this.active.set(statusId, st);

    if (this.entity) {
      if (spec.tags) this.entity.tags.addAll(spec.tags);
      if (spec.stats) {
        for (const [k, delta] of Object.entries(spec.stats)) {
          if (typeof delta !== 'number') continue;
          const base = this.entity.stats[k] ?? 0;
          this.entity.stats[k] = base + delta;
        }
      }
    }
    this.emitChange();
    return { applied: true, status: st };
  }

  /** 摘除状态并回收未被其他状态引用的派生标签 */
  clear(statusId: string): boolean {
    const st = this.active.get(statusId);
    if (!st) return false;
    this.active.delete(statusId);

    if (this.entity && st.tags) {
      for (const tag of st.tags) {
        const stillUsed = Array.from(this.active.values()).some(
          (other) => other.tags?.includes(tag) ?? false
        );
        if (!stillUsed) this.entity.tags.remove(tag);
      }
    }
    this.emitChange();
    return true;
  }

  clearAll(): void {
    for (const id of Array.from(this.active.keys())) {
      this.clear(id);
    }
  }

  tick(dt: number): void {
    const expired: string[] = [];
    for (const st of this.active.values()) {
      st.expire -= dt;
      if (st.expire <= 0) expired.push(st.status);
    }
    for (const id of expired) this.clear(id);
  }

  speedMul(): number {
    let m = 1;
    for (const st of this.active.values()) {
      if (typeof st.mods?.speed === 'number') m *= st.mods.speed;
    }
    return m;
  }

  visual(): MergedVisual {
    const out: MergedVisual = { tint: null, wobble: 0, particles: [] };
    for (const st of this.active.values()) {
      if (!st.visual) continue;
      if (st.visual.tint != null) out.tint = st.visual.tint;
      if (st.visual.wobble) out.wobble = Math.max(out.wobble, st.visual.wobble);
      if (st.visual.particle && st.visual.particle !== 'none') {
        out.particles.push(st.visual.particle);
      }
    }
    return out;
  }

  labels(): StatusLabelInfo[] {
    return Array.from(this.active.values()).map((st) => ({
      id: st.status,
      label: st.label || st.status,
      remain: Math.max(0, st.expire)
    }));
  }

  has(statusId: string): boolean {
    return this.active.has(statusId);
  }

  private emitChange(): void {
    this.onChange?.(this);
  }
}

/** 环境趋向：体温回归环境温度、湿度自然衰减 */
export function homeostasis(entity: StatusEntityLike, ambient: AmbientConfig, dt: number): void {
  const s = entity.stats;
  const target = ambient.temperature;
  s.temperature += (target - s.temperature) * Math.min(1, dt * 0.35);
  if (s.moisture > 0) s.moisture = Math.max(0, s.moisture - dt * 0.05);
  if (s.integrity < 1) s.integrity = Math.min(1, s.integrity + dt * 0.01);
}
