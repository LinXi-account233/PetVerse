import type {
  AffordanceDef,
  AuditReport,
  NeedKey,
  Vec3Tuple,
  VfxId
} from '../../shared/types.js';
import type { TagSet } from '../../shared/tags.js';
import type { AffordanceRegistry } from './affordance.js';
import type { StatusBoard } from './status.js';
import { Needs } from './needs.js';

export const BASE_INTERVAL = 1.4;
export const NOVELTY_WINDOW = 30;
const INTERRUPT_TICK = 0.25;
const INTERRUPT_MARGIN = 1.15;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface BrainEntityLike {
  id: string;
  name: string;
  kind: 'terrain' | 'prop' | 'pet';
  tags: TagSet;
  size?: Vec3Tuple;
  body: {
    position: Vec3Like;
  };
  mesh?: { position: Vec3Like } | null;
  board?: StatusBoard;
  needs?: Needs;
}

export interface BrainPetLike extends BrainEntityLike {
  needsInit?: Partial<Record<NeedKey, number>> | null;
}

export interface BrainControllerLike {
  goTo(x: number, z: number, stop: number): void;
  hold(duration: number): void;
}

export interface BrainWorldLike {
  terrain: BrainEntityLike[];
  props: BrainEntityLike[];
  applyEntityVisual(entity: BrainEntityLike): void;
}

export interface BrainEffectsLike {
  spawn(id: VfxId, pos: Vec3Like, opts?: { scale?: number }): unknown;
}

export interface BrainAction {
  entry: AffordanceDef;
  target: BrainEntityLike;
  t: number;
  dur: number;
  score: number;
  walked: number;
}

export interface BrainLogEntry {
  t: number;
  id: string;
  name: string;
  verb: AffordanceDef['verb'];
  target: string;
  result: 'start' | 'finish' | 'interrupt';
  score: number;
  note: string;
}

export interface BrainCandidate {
  entry: AffordanceDef;
  target: BrainEntityLike;
  score: number;
  dist: number;
}

/**
 * 决策层：推进需求、打分选行为、管理行为栈与可打断阈值，并输出审计报告。
 */
export class Brain {
  readonly needs: Needs;
  action: BrainAction | null = null;
  private timer = 0.8;
  private checkTimer = 0;
  time = 0;

  private readonly cooldowns = new Map<string, number>();
  private readonly lastPlayed = new Map<string, number>();

  readonly log: BrainLogEntry[] = [];
  readonly stats = { started: 0, finished: 0, interrupted: 0 };

  private interruptCooldown = 0;
  private consecutiveInterrupts = 0;

  constructor(
    private readonly pet: BrainPetLike,
    private readonly ctrl: BrainControllerLike,
    private readonly world: BrainWorldLike,
    private readonly reg: AffordanceRegistry,
    private readonly fx: BrainEffectsLike | null,
    private readonly applyImpulse?: (target: BrainEntityLike, vec: Vec3Like) => void
  ) {
    this.needs = new Needs(pet.needsInit);
    pet.needs = this.needs;
  }

  update(dt: number): void {
    this.time += dt;
    this.needs.update(dt);
    if (this.interruptCooldown > 0) this.interruptCooldown -= dt;

    if (this.action) {
      this.progress(dt);
    } else {
      this.timer -= dt;
      if (this.timer <= 0) this.decide();
    }
  }

  interval(): number {
    const e = this.needs.energy;
    return Math.max(0.5, Math.min(6.0, BASE_INTERVAL / (0.25 + 0.85 * e)));
  }

  decide(): void {
    const best = this.best(null);
    if (!best) {
      this.timer = this.interval() * 0.6;
      return;
    }
    this.start(best);
  }

  best(excludeAffId: string | null): BrainCandidate | null {
    const urgency = this.needs.urgency();
    const all = this.reg.all();
    let best: BrainCandidate | null = null;
    for (const entry of all) {
      if (excludeAffId && entry.id === excludeAffId) continue;
      const targets = this.candidates(entry);
      for (const tgt of targets) {
        const s = this.score(entry, tgt, urgency);
        if (s > 0 && (!best || s > best.score)) {
          best = { entry, target: tgt, score: s, dist: this.distTo(tgt) };
        }
      }
    }
    return best;
  }

  candidates(entry: AffordanceDef, ignoreRange = false): BrainEntityLike[] {
    const req = entry.requires ?? {};
    if (req.self && !this.pet.tags.hasAll(req.self)) return [];
    if (req.selfNone && !this.pet.tags.hasNone(req.selfNone)) return [];

    const kinds = entry.select?.kinds ?? ['prop'];
    const range = entry.select?.range ?? 2.0;
    const pool: BrainEntityLike[] = [];
    if (kinds.includes('prop')) pool.push(...this.world.props);
    if (kinds.includes('terrain')) pool.push(...this.world.terrain);

    const out: BrainEntityLike[] = [];
    for (const e of pool) {
      if (req.target && !e.tags.hasAll(req.target)) continue;
      if (req.targetNone && !e.tags.hasNone(req.targetNone)) continue;
      if (!ignoreRange && this.distTo(e) > range) continue;
      out.push(e);
    }
    return out;
  }

  distTo(entity: BrainEntityLike): number {
    const p = this.pet.body.position;
    const b = entity.body.position;
    if (entity.kind === 'terrain' && entity.size) {
      const dx = Math.max(Math.abs(p.x - b.x) - entity.size[0] / 2, 0);
      const dz = Math.max(Math.abs(p.z - b.z) - entity.size[2] / 2, 0);
      return Math.hypot(dx, dz);
    }
    return Math.hypot(p.x - b.x, p.z - b.z);
  }

  score(entry: AffordanceDef, target: BrainEntityLike, urgency: Record<NeedKey, number>): number {
    if (this.onCooldown(entry, target)) return 0;

    let s = 0;
    for (const [k, weight] of Object.entries(entry.drive)) {
      if (typeof weight === 'number') {
        s += weight * (urgency[k as NeedKey] ?? 0);
      }
    }
    if (s <= 0) return 0;

    const range = entry.select?.range ?? 2.0;
    const prox = Math.max(0.15, 1 - this.distTo(target) / range);
    return s * prox * this.novelty(target);
  }

  novelty(target: BrainEntityLike): number {
    const last = this.lastPlayed.get(target.id);
    if (last === undefined) return 1;
    const age = this.time - last;
    return Math.max(0.2, Math.min(1, 1 - age / NOVELTY_WINDOW));
  }

  onCooldown(entry: AffordanceDef, target: BrainEntityLike): boolean {
    const until = this.cooldowns.get(`${entry.id}|${target.id}`);
    return until !== undefined && this.time < until;
  }

  start(cand: BrainCandidate): void {
    const entry = cand.entry;
    this.action = {
      entry,
      target: cand.target,
      t: 0,
      dur: entry.timing.duration,
      score: cand.score,
      walked: 0
    };
    this.stats.started++;
    const stop = entry.select?.range ? entry.select.range * 0.45 : 0.9;
    this.ctrl.goTo(cand.target.body.position.x, cand.target.body.position.z, stop);
    this.pushLog(entry, cand.target, cand.score, 'start');
  }

  private progress(dt: number): void {
    const a = this.action;
    if (!a) return;
    const stop = a.entry.select?.range ? a.entry.select.range * 0.45 : 0.9;
    const d = this.distTo(a.target);

    if (d > stop) {
      this.ctrl.goTo(a.target.body.position.x, a.target.body.position.z, stop);
      a.walked += dt;
      if (a.walked > 6) this.abandon(null, '走不过去');
      return;
    }

    this.ctrl.hold(a.dur - a.t);
    a.t += dt;

    this.checkTimer += dt;
    if (this.checkTimer >= INTERRUPT_TICK) {
      this.checkTimer = 0;
      this.maybeInterrupt();
    }

    if (a.t >= a.dur) this.finish();
  }

  private maybeInterrupt(): void {
    const a = this.action;
    if (!a) return;
    if (this.interruptCooldown > 0) return;
    if (a.entry.timing.interruptible === false) return;
    if (a.t / a.dur > 0.8) return;

    const cand = this.best(a.entry.id);
    if (!cand) return;

    const margin = INTERRUPT_MARGIN + 0.12 * Math.min(this.consecutiveInterrupts, 4);
    if (cand.score <= a.score * margin) return;

    const p = Math.min(0.95, Math.pow(this.needs.curiosity, 1.5) * this.novelty(cand.target));
    if (Math.random() < p) this.abandon(cand, '被打断');
  }

  private finish(): void {
    const a = this.action;
    if (!a) return;
    this.applyEffects(a.entry, this.pet, a.target, 1);
    this.settle(a.entry, a.target);
    this.stats.finished++;
    this.consecutiveInterrupts = 0;
    this.pushLog(a.entry, a.target, a.score, 'finish');
    this.action = null;
    this.timer = this.interval();
  }

  abandon(next: BrainCandidate | null, reason: string): void {
    const a = this.action;
    if (!a) return;
    this.stats.interrupted++;
    this.consecutiveInterrupts++;
    this.applyEffects(a.entry, this.pet, a.target, 0.35);
    this.needs.apply({ mood: -0.03 });
    this.interruptCooldown = 1.2;
    this.pushLog(a.entry, a.target, a.score, 'interrupt', reason);
    this.action = null;
    if (next) this.start(next);
    else this.timer = this.interval() * 0.5;
  }

  private settle(entry: AffordanceDef, target: BrainEntityLike): void {
    const cd = entry.timing.cooldown ?? 0;
    this.cooldowns.set(`${entry.id}|${target.id}`, this.time + Math.max(cd, entry.timing.duration));
    this.lastPlayed.set(target.id, this.time);
    const cost = entry.cost?.energy;
    if (cost) this.needs.apply({ energy: -cost });
  }

  private applyEffects(
    entry: AffordanceDef,
    self: BrainPetLike,
    target: BrainEntityLike,
    scale = 1
  ): void {
    for (const eff of entry.effects) {
      const who = eff.target === 'self' ? self : eff.target === 'target' ? target : null;

      if (eff.kind === 'needs') {
        if (!who) continue;
        const delta: Partial<Record<NeedKey, number>> = {};
        for (const [k, val] of Object.entries(eff.needs)) {
          if (typeof val === 'number') delta[k as NeedKey] = val * scale;
        }
        if (who === self) this.needs.apply(delta);
        else who.needs?.apply(delta);
        continue;
      }

      if (scale < 1) continue;

      if (eff.kind === 'status') {
        if (!who?.board) continue;
        who.board.apply(eff.status);
        if (who.kind === 'terrain') this.world.applyEntityVisual(who);
        continue;
      }

      if (eff.kind === 'tags') {
        if (!who) continue;
        if (eff.add) who.tags.addAll(eff.add);
        if (eff.remove) for (const t of eff.remove) who.tags.remove(t);
        if (who.kind === 'terrain') this.world.applyEntityVisual(who);
        continue;
      }

      if (eff.kind === 'physics') {
        if (!who?.body) continue;
        const p = self.body.position;
        const t = who.body.position;
        const dx = t.x - p.x;
        const dz = t.z - p.z;
        const len = Math.hypot(dx, dz) || 1;
        const mag = Math.hypot(eff.impulse[0], eff.impulse[1], eff.impulse[2]) * 0.9;
        const vec: Vec3Like = { x: (dx / len) * mag, y: eff.impulse[1], z: (dz / len) * mag };
        this.applyImpulse?.(who, vec);
        continue;
      }

      if (eff.kind === 'vfx' && who && this.fx) {
        const pos = who.mesh ? who.mesh.position : who.body.position;
        this.fx.spawn(eff.vfx, { x: pos.x, y: pos.y + 0.3, z: pos.z }, { scale: eff.scale ?? 1 });
      }
    }
  }

  private pushLog(
    entry: AffordanceDef,
    target: BrainEntityLike,
    score: number,
    result: BrainLogEntry['result'],
    note = ''
  ): void {
    this.log.push({
      t: +this.time.toFixed(1),
      id: entry.id,
      name: entry.name,
      verb: entry.verb,
      target: target.name || target.id,
      result,
      score: +score.toFixed(2),
      note
    });
    if (this.log.length > 200) this.log.shift();
  }

  audit(): AuditReport {
    const rows = this.reg.all().map((entry) => {
      const all = this.candidates(entry, true);
      const near = this.candidates(entry, false);
      const fired = this.log.some((l) => l.id === entry.id);
      return {
        id: entry.id,
        name: entry.name,
        verb: entry.verb,
        source: entry.source ?? 'builtin',
        targets: all.length,
        inRange: near.length,
        sample: all.length ? all[0]!.name || all[0]!.id : null,
        fired
      };
    });
    return {
      total: rows.length,
      available: rows.filter((r) => r.targets > 0).length,
      neverFired: rows.filter((r) => r.targets > 0 && !r.fired).length,
      dead: rows.filter((r) => r.targets === 0 && !r.fired),
      rows
    };
  }

  statusLine(): string {
    if (!this.action) return '发呆中';
    const pct = Math.round((this.action.t / this.action.dur) * 100);
    return `${this.action.entry.name} · ${this.action.target.name || this.action.target.id} · ${pct}%`;
  }
}
