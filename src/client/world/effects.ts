import * as THREE from 'three';
import type { VfxId } from '../../shared/types.js';
import type { MergedVisual } from '../core/status.js';

export interface EffectPreset {
  count: number;
  color: number;
  size: number;
  speed: number;
  life: number;
  gravity: number;
  up: number;
  grow: number;
}

export const PRESETS: Record<VfxId, EffectPreset> = {
  ripple: { count: 10, color: 0x9ad7ff, size: 0.10, speed: 0.9, life: 0.8, gravity: 3.0, up: 0.3, grow: 1.0 },
  drip:   { count: 6,  color: 0x8fc8ff, size: 0.07, speed: 0.5, life: 0.7, gravity: 6.0, up: 0.2, grow: 0.2 },
  steam:  { count: 26, color: 0xf2f6f8, size: 0.24, speed: 0.7, life: 2.2, gravity: -0.9, up: 1.4, grow: 1.8 },
  smoke:  { count: 20, color: 0x6f6a63, size: 0.30, speed: 0.5, life: 2.8, gravity: -0.6, up: 1.2, grow: 2.2 },
  flame:  { count: 14, color: 0xff7b3c, size: 0.18, speed: 0.8, life: 0.7, gravity: -1.6, up: 1.0, grow: 0.5 },
  ember:  { count: 10, color: 0xffb066, size: 0.09, speed: 1.1, life: 0.9, gravity: 1.5, up: 0.6, grow: 0.1 },
  spark:  { count: 14, color: 0xffe15c, size: 0.08, speed: 2.2, life: 0.5, gravity: 8.0, up: 0.8, grow: 0.1 },
  frost:  { count: 16, color: 0xd6ecff, size: 0.12, speed: 0.6, life: 1.6, gravity: 1.2, up: 0.4, grow: 0.4 },
  dust:   { count: 12, color: 0xc8bfa8, size: 0.14, speed: 0.8, life: 1.0, gravity: 1.8, up: 0.5, grow: 0.9 },
  petal:  { count: 10, color: 0xffc6da, size: 0.11, speed: 0.6, life: 1.8, gravity: 0.7, up: 0.9, grow: 0.2 }
};

export interface OriginLike {
  x: number;
  y: number;
  z: number;
}

class Burst {
  private readonly life: number;
  private age = 0;
  private readonly count: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private readonly points: THREE.Points;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly preset: EffectPreset,
    origin: OriginLike,
    scale = 1
  ) {
    this.life = preset.life;
    const n = Math.max(3, Math.round(preset.count * scale));
    this.count = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.28;
      this.pos[i * 3] = origin.x + Math.cos(a) * r;
      this.pos[i * 3 + 1] = origin.y + Math.random() * 0.12;
      this.pos[i * 3 + 2] = origin.z + Math.sin(a) * r;

      const sp = preset.speed * (0.4 + Math.random() * 0.9);
      this.vel[i * 3] = Math.cos(a) * sp * 0.6;
      this.vel[i * 3 + 1] = sp * preset.up * (0.5 + Math.random());
      this.vel[i * 3 + 2] = Math.sin(a) * sp * 0.6;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.mat = new THREE.PointsMaterial({
      color: preset.color,
      size: preset.size,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  update(dt: number): boolean {
    this.age += dt;
    const p = this.preset;
    for (let i = 0; i < this.count; i++) {
      this.vel[i * 3 + 1] = (this.vel[i * 3 + 1] ?? 0) - p.gravity * dt;
      this.pos[i * 3] = (this.pos[i * 3] ?? 0) + (this.vel[i * 3] ?? 0) * dt;
      this.pos[i * 3 + 1] = (this.pos[i * 3 + 1] ?? 0) + (this.vel[i * 3 + 1] ?? 0) * dt;
      this.pos[i * 3 + 2] = (this.pos[i * 3 + 2] ?? 0) + (this.vel[i * 3 + 2] ?? 0) * dt;
      this.vel[i * 3] = (this.vel[i * 3] ?? 0) * 0.985;
      this.vel[i * 3 + 2] = (this.vel[i * 3 + 2] ?? 0) * 0.985;
    }
    const attr = this.geo.attributes.position as THREE.BufferAttribute;
    attr.needsUpdate = true;
    const t = this.age / this.life;
    this.mat.opacity = Math.max(0, 0.95 * (1 - t));
    this.mat.size = p.size * (1 + p.grow * t);
    return t < 1;
  }

  dispose(): void {
    this.scene.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
  }
}

export class EffectSystem {
  private readonly bursts: Burst[] = [];
  private readonly maxBursts = 90;

  constructor(private readonly scene: THREE.Scene) {}

  spawn(id: VfxId, position: OriginLike, opts?: { scale?: number }): Burst | null {
    const preset = PRESETS[id];
    if (!preset) return null;
    if (this.bursts.length >= this.maxBursts) {
      this.bursts.shift()?.dispose();
    }
    const b = new Burst(this.scene, preset, position, opts?.scale ?? 1);
    this.bursts.push(b);
    return b;
  }

  update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      if (!this.bursts[i]!.update(dt)) {
        this.bursts[i]!.dispose();
        this.bursts.splice(i, 1);
      }
    }
  }

  ambientTick(
    entity: { mesh: THREE.Object3D | null; _vfxAcc?: number },
    dt: number,
    visual: MergedVisual
  ): void {
    if (!visual.particles.length || !entity.mesh) return;
    entity._vfxAcc = (entity._vfxAcc ?? 0) + dt;
    if (entity._vfxAcc < 0.28) return;
    entity._vfxAcc = 0;
    for (const id of visual.particles) {
      const pos = entity.mesh.position;
      this.spawn(id, { x: pos.x, y: pos.y + 0.5, z: pos.z }, { scale: 0.5 });
    }
  }
}
