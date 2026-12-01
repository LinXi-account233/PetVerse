import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { RuleExplainChain } from '../../shared/types.js';
import type { RuleEngine } from '../core/rules.js';
import type { Brain } from '../core/brain.js';
import type { EffectSystem } from '../world/effects.js';
import {
  applyEntityVisual,
  type PetRuntimeEntity,
  type RuntimeEntity,
  type RuntimeWorld
} from '../world/worldLoader.js';

export const PET_STATE = {
  IDLE: 'Idle',
  PATROL: 'Patrol',
  REACT: 'React'
} as const;

export type PetStateType = (typeof PET_STATE)[keyof typeof PET_STATE];

export const STATE_LABEL: Record<PetStateType, string> = {
  Idle: '发呆',
  Patrol: '巡逻',
  React: '环境反应'
};

export interface PetReport {
  state: PetStateType;
  stateLabel: string;
  groundName: string;
  speedRatio: number;
  distance: number;
  moving: boolean;
  action?: string;
}

function makeBlobTexture(): THREE.CanvasTexture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(20,28,26,0.55)');
  g.addColorStop(0.55, 'rgba(20,28,26,0.22)');
  g.addColorStop(1, 'rgba(20,28,26,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

export class PetController {
  readonly pet: PetRuntimeEntity;
  readonly body: CANNON.Body;
  state: PetStateType = PET_STATE.IDLE;
  stateTimer = 0.6;
  waypoint: { x: number; z: number; stop?: number } | null = null;
  facing = 0;
  baseSpeed = 2.6;

  _busy = false;
  private busyTimer = 0;
  brain: Brain | null = null;

  grabbed = false;
  grabY = 1.5;

  ground: RuntimeEntity | null = null;
  contacts: RuntimeEntity[] = [];

  readonly report: PetReport = {
    state: PET_STATE.IDLE,
    stateLabel: STATE_LABEL.Idle,
    groundName: '—',
    speedRatio: 1,
    distance: 0,
    moving: false
  };

  onExplain: ((chain: RuleExplainChain) => void) | null = null;
  forcePose: string | null = null;

  readonly bounds: { x: number; z: number };
  readonly shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(
    private readonly world: RuntimeWorld,
    private readonly engine: RuleEngine,
    private readonly effects: EffectSystem
  ) {
    this.pet = world.pet;
    this.body = world.pet.body;
    this.bounds = this.computeBounds();

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 1.9),
      new THREE.MeshBasicMaterial({
        map: makeBlobTexture(),
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    world.group.parent?.add(this.shadow);
  }

  private computeBounds(): { x: number; z: number } {
    let maxX = 4;
    let maxZ = 4;
    for (const t of this.world.terrain) {
      if (!t.size) continue;
      const halfX = t.body.position.x + t.size[0] / 2;
      const halfZ = t.body.position.z + t.size[2] / 2;
      maxX = Math.max(maxX, Math.abs(halfX) - 1.6);
      maxZ = Math.max(maxZ, Math.abs(halfZ) - 1.6);
    }
    return { x: maxX, z: maxZ };
  }

  senseGround(): RuntimeEntity | null {
    const p = this.body.position;
    const from = new CANNON.Vec3(p.x, p.y + 0.3, p.z);
    const to = new CANNON.Vec3(p.x, p.y - 2.2, p.z);

    let best: RuntimeEntity | null = null;
    let bestDist = Infinity;

    for (const t of this.world.terrain) {
      const result = new CANNON.RaycastResult();
      const ray = new CANNON.Ray(from, to);
      ray.intersectBody(t.body, result);
      if (result.hasHit && result.distance < bestDist) {
        bestDist = result.distance;
        best = t;
      }
    }
    this.ground = best;
    return best;
  }

  senseContacts(): RuntimeEntity[] {
    const p = this.body.position;
    const list: RuntimeEntity[] = [];
    for (const t of this.world.terrain) {
      if (!t.size) continue;
      const d = t.body.position;
      if (Math.abs(p.x - d.x) <= t.size[0] / 2 + 0.35 && Math.abs(p.z - d.z) <= t.size[2] / 2 + 0.35) {
        const top = d.y + t.size[1] / 2;
        if (p.y <= top + 0.9) list.push(t);
      }
    }
    this.contacts = list;
    return list;
  }

  think(dt: number): void {
    this.stateTimer -= dt;
    const speedMul = this.pet.board.speedMul();
    if (speedMul < 0.8 && this.state !== PET_STATE.REACT) {
      this._enter(PET_STATE.REACT, 1.1);
      return;
    }

    if (this._busy) {
      this.busyTimer -= dt;
      if (this.busyTimer > 0) return;
      this._busy = false;
    }

    switch (this.state) {
      case PET_STATE.REACT:
        if (this.stateTimer <= 0) this._enter(PET_STATE.PATROL, 0);
        break;
      case PET_STATE.IDLE:
        if (this.stateTimer <= 0) {
          this.waypoint = this.pickWaypoint();
          this._enter(PET_STATE.PATROL, 3.5);
        }
        break;
      case PET_STATE.PATROL: {
        if (!this.waypoint) {
          this._enter(PET_STATE.IDLE, 1.2);
          break;
        }
        const p = this.body.position;
        const d = Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z);
        const stop = this.waypoint.stop ?? 0.7;
        if (d < stop || this.stateTimer <= 0) {
          this.waypoint = null;
          this._enter(PET_STATE.IDLE, 0.8 + Math.random() * 1.4);
        }
        break;
      }
    }
  }

  goTo(x: number, z: number, stop = 0.8): void {
    this._busy = false;
    this.waypoint = { x, z, stop };
    this.state = PET_STATE.PATROL;
    this.stateTimer = 8;
  }

  hold(t = 0.5): void {
    this._busy = true;
    this.busyTimer = Math.min(t, 0.6);
    this.waypoint = null;
  }

  grab(): void {
    this.grabbed = true;
    this._busy = true;
    this.busyTimer = 1e9;
    this.waypoint = null;
    this.grabY = Math.max(this.body.position.y + 0.9, 1.3);
    this.body.velocity.set(0, 0, 0);
    this.body.angularVelocity.set(0, 0, 0);
  }

  grabMove(x: number, z: number): void {
    if (!this.grabbed) return;
    this.body.position.x = x;
    this.body.position.z = z;
  }

  release(): void {
    if (!this.grabbed) return;
    this.grabbed = false;
    this._busy = false;
    this.busyTimer = 0;
    this.body.velocity.set(0, 0, 0);
    this.body.angularVelocity.set(0, 0, 0);
    this.state = PET_STATE.IDLE;
    this.stateTimer = 0.4;
    this.shadow.material.opacity = 0.55;
  }

  private updateGrabbed(dt: number): void {
    this.body.position.y = this.grabY;
    this.body.velocity.set(0, 0, 0);
    this.body.angularVelocity.set(0, 0, 0);

    const p = this.body.position;
    if (this.pet.mesh) {
      this.pet.mesh.position.set(p.x, p.y - 0.42, p.z);
      this.pet.mesh.rotation.y = this.facing;
    }

    const visual = this.pet.board.visual();
    this.pet.appearance.update(dt, { verb: 'rear', moving: false, speedRatio: 0, visual });
    this.effects.ambientTick(this.pet, dt, visual);
    this.shadow.material.opacity = 0;

    this.report.state = PET_STATE.IDLE;
    this.report.stateLabel = '被拎起来';
    this.report.groundName = '悬空';
    this.report.moving = false;
    this.report.speedRatio = 0;
  }

  _enter(state: PetStateType, timer: number): void {
    this.state = state;
    this.stateTimer = timer;
    if (state === PET_STATE.REACT) {
      this.body.velocity.x *= 0.2;
      this.body.velocity.z *= 0.2;
    }
  }

  private pickWaypoint(): { x: number; z: number } {
    return {
      x: (Math.random() * 2 - 1) * this.bounds.x,
      z: (Math.random() * 2 - 1) * this.bounds.z
    };
  }

  move(dt: number): void {
    const p = this.body.position;
    const statusMul = this.pet.board.speedMul();
    const tempMul = Math.max(0.5, 1 - Math.abs(this.pet.stats.temperature - 24) / 90);
    const speedRatio = Math.max(0, Math.min(1, statusMul * tempMul));

    let vx = 0;
    let vz = 0;
    let moving = false;

    if (this.state === PET_STATE.PATROL && this.waypoint) {
      const dx = this.waypoint.x - p.x;
      const dz = this.waypoint.z - p.z;
      const len = Math.hypot(dx, dz) || 1;
      const speed = this.baseSpeed * speedRatio;
      vx = (dx / len) * speed;
      vz = (dz / len) * speed;
      moving = len > 0.35;

      const targetFacing = Math.atan2(dx, dz);
      let diff = targetFacing - this.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.facing += diff * Math.min(1, dt * 6);
    }

    this.body.velocity.x = vx;
    this.body.velocity.z = vz;
    this.report.speedRatio = speedRatio;
    this.report.moving = moving;
  }

  update(dt: number): void {
    if (this.grabbed) {
      this.updateGrabbed(dt);
      return;
    }

    const ground = this.senseGround();
    this.senseContacts();
    this.think(dt);
    this.move(dt);

    const targets = this.contacts.length ? this.contacts : ground ? [ground] : [];
    for (const t of targets) this.evaluate(t);

    this.pet.board.tick(dt);

    const p = this.body.position;
    if (this.pet.mesh) {
      this.pet.mesh.position.set(p.x, p.y - 0.42, p.z);
      this.pet.mesh.rotation.y = this.facing;
    }

    const gy = ground?.size ? ground.body.position.y + ground.size[1] / 2 : 0.4;
    const h = Math.max(0, p.y - 0.42 - gy);
    this.shadow.position.set(p.x, gy + 0.012, p.z);
    const k = Math.max(0.5, 1 - h * 0.22);
    this.shadow.scale.set(k, k, k);
    this.shadow.material.opacity = 0.55 * Math.max(0.12, 1 - h * 0.4);

    const visual = this.pet.board.visual();
    let verb: string | null = null;
    if (this.forcePose) {
      verb = this.forcePose;
      this._busy = true;
      this.busyTimer = 0.5;
      this.body.velocity.x *= 0.5;
      this.body.velocity.z *= 0.5;
    } else if (this.brain?.action) {
      verb = this.brain.action.entry.verb;
    } else if (this.report.moving) {
      verb = 'walk';
    }

    this.pet.appearance.update(dt, {
      verb,
      moving: this.report.moving,
      speedRatio: this.report.speedRatio,
      visual
    });
    this.effects.ambientTick(this.pet, dt, visual);

    this.report.state = this.state;
    this.report.stateLabel = STATE_LABEL[this.state];
    this.report.groundName = ground ? ground.name : '悬空';
  }

  private evaluate(target: RuntimeEntity): void {
    const hits = this.engine.match(this.pet, target);
    if (!hits.length) return;

    for (const rule of hits) {
      this.engine.arm(rule, this.pet, target);
      const applied: string[] = [];

      for (const spec of rule.then.a ?? []) {
        const r = this.pet.board.apply(spec);
        if (r.applied) applied.push(spec.label || spec.status || '');
        else if (r.cleared && spec.clear) applied.push(`解除${spec.clear}`);
      }
      for (const spec of rule.then.b ?? []) {
        const r = target.board.apply(spec);
        if (r.applied) applied.push(`${target.name}·${spec.label || spec.status || ''}`);
      }
      for (const fx of rule.then.world ?? []) {
        const pos = this.pet.mesh ? this.pet.mesh.position : this.pet.body.position;
        this.effects.spawn(fx.vfx, { x: pos.x, y: pos.y + 0.2, z: pos.z }, { scale: fx.scale ?? 1 });
      }

      const chain = this.engine.explain(rule, this.pet, target);
      chain.effects = applied.length ? applied : ['状态刷新'];
      this.onExplain?.(chain);
    }

    for (const t of this.world.terrain) {
      if (t.board.active.size > 0) applyEntityVisual(t);
    }
  }
}
