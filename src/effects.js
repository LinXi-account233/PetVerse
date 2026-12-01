/* =============================================================================
 * effects.js —— 特效层（PetVerse 的"表达层"之一）
 * -----------------------------------------------------------------------------
 * 规则只会说 "放一个 steam"，不会说 "画一团白色圆点"。
 * 每个特效 id 对应下面一个预设（颜色、速度、寿命、重力……都是数据）。
 * 想加新特效：加一条预设即可，规则表立刻能用。
 * ========================================================================== */
(function (global) {
  'use strict';

  /** 特效预设表：id -> 粒子行为参数 */
  const PRESETS = {
    ripple: { count: 10, color: 0x9ad7ff, size: 0.10, speed: 0.9, life: 0.8, gravity: 3.0, up: 0.3, grow: 1.0 },
    drip:   { count: 6,  color: 0x8fc8ff, size: 0.07, speed: 0.5, life: 0.7, gravity: 6.0, up: 0.2, grow: 0.2 },
    steam:  { count: 26, color: 0xf2f6f8, size: 0.24, speed: 0.7, life: 2.2, gravity: -0.9, up: 1.4, grow: 1.8 },
    smoke:  { count: 20, color: 0x6f6a63, size: 0.30, speed: 0.5, life: 2.8, gravity: -0.6, up: 1.2, grow: 2.2 },
    flame:  { count: 14, color: 0xff7b3c, size: 0.18, speed: 0.8, life: 0.7, gravity: -1.6, up: 1.0, grow: 0.5 },
    ember:  { count: 10, color: 0xffb066, size: 0.09, speed: 1.1, life: 0.9, gravity: 1.5, up: 0.6, grow: 0.1 },
    spark:  { count: 14, color: 0xffe15c, size: 0.08, speed: 2.2, life: 0.5, gravity: 8.0, up: 0.8, grow: 0.1 },
    frost:  { count: 16, color: 0xd6ecff, size: 0.12, speed: 0.6, life: 1.6, gravity: 1.2, up: 0.4, grow: 0.4 },
  };

  class Burst {
    constructor(scene, preset, origin, scale) {
      this.scene = scene;
      this.preset = preset;
      this.life = preset.life;
      this.age = 0;
      const n = Math.max(3, Math.round(preset.count * (scale || 1)));
      this.count = n;
      this.pos = new Float32Array(n * 3);
      this.vel = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        // 以原点为中心随机散开，少量初速向上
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
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
      const mat = new THREE.PointsMaterial({
        color: preset.color,
        size: preset.size,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true
      });
      this.geo = geo;
      this.mat = mat;
      this.points = new THREE.Points(geo, mat);
      this.points.frustumCulled = false;
      scene.add(this.points);
    }

    update(dt) {
      this.age += dt;
      const p = this.preset;
      for (let i = 0; i < this.count; i++) {
        this.vel[i * 3 + 1] -= p.gravity * dt;
        this.pos[i * 3] += this.vel[i * 3] * dt;
        this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
        this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
        // 空气阻力，让粒子"散而不飞"
        this.vel[i * 3] *= 0.985;
        this.vel[i * 3 + 2] *= 0.985;
      }
      this.geo.attributes.position.needsUpdate = true;
      const t = this.age / this.life;
      this.mat.opacity = Math.max(0, 0.95 * (1 - t));
      this.mat.size = p.size * (1 + p.grow * t);
      return t < 1;
    }

    dispose() {
      this.scene.remove(this.points);
      this.geo.dispose();
      this.mat.dispose();
    }
  }

  class EffectSystem {
    constructor(scene) {
      this.scene = scene;
      this.bursts = [];
      this.maxBursts = 90;
    }

    /** vfx id -> 在某个位置炸开一团粒子 */
    spawn(id, position, opts) {
      const preset = PRESETS[id];
      if (!preset) return null;
      if (this.bursts.length >= this.maxBursts) {
        const old = this.bursts.shift();
        old.dispose();
      }
      const b = new Burst(this.scene, preset, position, opts && opts.scale);
      this.bursts.push(b);
      return b;
    }

    update(dt) {
      for (let i = this.bursts.length - 1; i >= 0; i--) {
        if (!this.bursts[i].update(dt)) {
          this.bursts[i].dispose();
          this.bursts.splice(i, 1);
        }
      }
    }

    /** 持续型粒子：状态挂着时每帧按概率补一点，避免一次性爆太多 */
    ambientTick(entity, dt, visual) {
      if (!visual.particles.length) return;
      const dtAcc = entity._vfxAcc || 0;
      entity._vfxAcc = dtAcc + dt;
      if (entity._vfxAcc < 0.28) return;
      entity._vfxAcc = 0;
      visual.particles.forEach((id) => {
        this.spawn(id, entity.mesh.position.clone().add(new THREE.Vector3(0, 0.5, 0)), { scale: 0.5 });
      });
    }
  }

  global.PV.effects = { EffectSystem, PRESETS };
})(window);
