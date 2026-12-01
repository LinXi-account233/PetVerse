import type { NeedKey } from '../../shared/types.js';
import { NEED_KEYS } from '../../shared/verbs.js';

export const RATES: Record<NeedKey, number> = {
  hunger: +0.010,
  curiosity: +0.020,
  energy: -0.008,
  mood: 0
};

export const MOOD_BASELINE = 0.55;
const MOOD_PULL = 0.02;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class Needs {
  hunger = 0.35;
  energy = 0.90;
  curiosity = 0.45;
  mood = 0.60;

  constructor(init?: Partial<Record<NeedKey, number>> | null) {
    if (init) {
      for (const k of NEED_KEYS) {
        const val = init[k];
        if (typeof val === 'number') this[k] = clamp01(val);
      }
    }
  }

  update(dt: number): void {
    this.hunger = clamp01(this.hunger + RATES.hunger * dt);
    this.curiosity = clamp01(this.curiosity + RATES.curiosity * dt);
    this.energy = clamp01(this.energy + RATES.energy * dt);
    const d = MOOD_BASELINE - this.mood;
    this.mood = clamp01(this.mood + (d > 0 ? 1 : -1) * Math.min(Math.abs(d), MOOD_PULL * dt));
  }

  /** 紧迫度：统一为越大越急需满足 */
  urgency(): Record<NeedKey, number> {
    return {
      hunger: this.hunger,
      curiosity: this.curiosity,
      energy: 1 - this.energy,
      mood: 1 - this.mood
    };
  }

  apply(delta?: Partial<Record<NeedKey, number>> | null): void {
    if (!delta) return;
    for (const k of NEED_KEYS) {
      const val = delta[k];
      if (typeof val === 'number') {
        this[k] = clamp01(this[k] + val);
      }
    }
  }

  isTired(): boolean {
    return this.energy < 0.3;
  }

  toJSON(): Record<NeedKey, number> {
    return {
      hunger: this.hunger,
      energy: this.energy,
      curiosity: this.curiosity,
      mood: this.mood
    };
  }
}
