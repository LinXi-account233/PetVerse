import type * as THREE from 'three';

export interface Pose {
  bodyY: number;
  bodyZ: number;
  bodyPitch: number;
  bodyRoll: number;
  squashY: number;
  headPitch: number;
  headYaw: number;
  tailWag: number;
  tailPitch: number;
  legAmp: number;
  legSpeed: number;
  legsFixed: [number, number, number, number] | null;
}

export interface AnimContext {
  speedRatio?: number;
  moving?: boolean;
}

export interface PetParts {
  pivot: THREE.Group;
  body: THREE.Mesh | null;
  head: THREE.Group | null;
  legs: THREE.Mesh[];
  tail: THREE.Mesh | null;
}

function blank(): Pose {
  return {
    bodyY: 0,
    bodyZ: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    squashY: 1,
    headPitch: 0,
    headYaw: 0,
    tailWag: 0,
    tailPitch: 0,
    legAmp: 0,
    legSpeed: 0,
    legsFixed: null
  };
}

export type AnimFn = (t: number, ctx: AnimContext) => Pose;

export const ANIMS: Record<string, AnimFn> = {
  idle(t) {
    const p = blank();
    p.bodyY = Math.sin(t * 2.0) * 0.022;
    p.headPitch = Math.sin(t * 0.8) * 0.07;
    p.headYaw = Math.sin(t * 0.45) * 0.12;
    p.tailWag = Math.sin(t * 1.5) * 0.15;
    return p;
  },

  walk(t, c) {
    const p = blank();
    const sr = c.speedRatio ?? 1;
    const sp = 0.6 + sr * 0.7;
    p.legSpeed = 10 * sp;
    p.legAmp = 0.55 * Math.max(0.4, sr);
    p.bodyY = Math.abs(Math.sin(t * 10 * sp)) * 0.035;
    p.bodyPitch = 0.04;
    p.tailWag = Math.sin(t * 5) * 0.22;
    return p;
  },

  approach(t, c) {
    const p = ANIMS.walk!(t, c);
    p.headPitch = 0.14 + Math.sin(t * 3) * 0.04;
    p.bodyPitch = 0.06;
    return p;
  },

  circle(t, c) {
    const p = ANIMS.walk!(t, c);
    p.bodyRoll = 0.16;
    p.headYaw = Math.sin(t * 1.8) * 0.35;
    return p;
  },

  sniff(t) {
    const p = blank();
    p.bodyY = -0.05;
    p.bodyPitch = 0.06;
    p.headPitch = 0.55 + Math.sin(t * 5) * 0.10;
    p.headYaw = Math.sin(t * 1.3) * 0.18;
    p.tailWag = Math.sin(t * 3) * 0.2;
    return p;
  },

  push(t) {
    const p = blank();
    const shove = Math.max(0, Math.sin(t * 4.5));
    p.bodyPitch = 0.20;
    p.bodyZ = 0.06 + shove * 0.10;
    p.bodyY = -0.03;
    p.headPitch = 0.35;
    p.legsFixed = [-0.35 - shove * 0.25, -0.35 - shove * 0.25, 0.55, 0.55];
    return p;
  },

  paw(t) {
    const p = blank();
    p.bodyPitch = 0.10;
    p.bodyY = -0.02;
    p.headPitch = 0.30;
    const swipe = Math.sin(t * 5.5);
    p.legsFixed = [-0.9 + swipe * 0.55, 0.15, 0.15, 0.15];
    return p;
  },

  sit(t) {
    const p = blank();
    p.bodyY = -0.24;
    p.bodyPitch = -0.16;
    p.squashY = 0.92;
    p.headPitch = -0.12 + Math.sin(t * 1.6) * 0.04;
    p.legsFixed = [-0.55, -0.55, -1.15, -1.15];
    p.tailWag = Math.sin(t * 2.2) * 0.25;
    return p;
  },

  rear(t) {
    const p = blank();
    p.bodyPitch = -0.52;
    p.bodyY = 0.12 + Math.sin(t * 3) * 0.03;
    p.headPitch = -0.30;
    p.legsFixed = [
      -1.25 + Math.sin(t * 6) * 0.25,
      -1.25 + Math.sin(t * 6 + 1) * 0.25,
      -0.35,
      -0.35
    ];
    p.tailWag = Math.sin(t * 4) * 0.3;
    return p;
  },

  chase(t) {
    const p = blank();
    p.legSpeed = 17;
    p.legAmp = 0.72;
    p.bodyY = Math.abs(Math.sin(t * 17)) * 0.05;
    p.bodyPitch = 0.14;
    p.headPitch = 0.10;
    p.tailWag = Math.sin(t * 10) * 0.25;
    return p;
  },

  nibble(t) {
    const p = blank();
    p.bodyY = -0.06;
    p.bodyPitch = 0.10;
    p.headPitch = 0.75 + Math.sin(t * 9) * 0.12;
    p.legsFixed = [0.05, 0.05, 0.05, 0.05];
    return p;
  },

  celebrate(t) {
    const p = blank();
    const hop = Math.max(0, Math.sin(t * 6.5));
    p.bodyY = hop * 0.16;
    p.bodyPitch = -0.08 * hop;
    p.headPitch = -0.18 * hop;
    p.tailWag = Math.sin(t * 15) * 0.45;
    p.legsFixed = [-0.4 * hop, -0.4 * hop, 0.3 * hop, 0.3 * hop];
    return p;
  },

  flee(t) {
    const p = blank();
    p.legSpeed = 19;
    p.legAmp = 0.8;
    p.bodyPitch = 0.18;
    p.headPitch = -0.22;
    p.bodyY = Math.abs(Math.sin(t * 19)) * 0.055;
    return p;
  },

  fallback(t) {
    const p = blank();
    p.bodyY = Math.sin(t * 2.4) * 0.025;
    p.bodyPitch = 0.08;
    p.headPitch = 0.22 + Math.sin(t * 4.5) * 0.16;
    p.tailWag = Math.sin(t * 2.8) * 0.2;
    return p;
  }
};

const SCALAR_KEYS: ReadonlyArray<Exclude<keyof Pose, 'legsFixed'>> = [
  'bodyY',
  'bodyZ',
  'bodyPitch',
  'bodyRoll',
  'squashY',
  'headPitch',
  'headYaw',
  'tailWag',
  'tailPitch',
  'legAmp',
  'legSpeed'
];

export class Animation {
  verb = 'idle';
  private t = 0;
  private readonly cur: Pose = blank();
  private readonly legs: [number, number, number, number] = [0, 0, 0, 0];
  private readonly speed = 12;

  constructor(private readonly parts: PetParts) {}

  play(verb: string): void {
    const v = ANIMS[verb] ? verb : 'fallback';
    if (v === this.verb) return;
    this.verb = v;
    this.t = 0;
  }

  isFallback(): boolean {
    return this.verb === 'fallback';
  }

  update(dt: number, ctx: AnimContext = {}): void {
    this.t += dt;
    const fn = ANIMS[this.verb] ?? ANIMS.fallback!;
    const tgt = fn(this.t, ctx);

    const k = Math.min(1, dt * this.speed);
    for (const key of SCALAR_KEYS) {
      this.cur[key] += (tgt[key] - this.cur[key]) * k;
    }

    const legs = this.parts.legs;
    for (let i = 0; i < legs.length && i < 4; i++) {
      let target: number;
      if (tgt.legsFixed && tgt.legsFixed[i] !== undefined) {
        target = tgt.legsFixed[i]!;
      } else {
        const phase = Number(legs[i]!.userData.phase ?? 0);
        target = Math.sin(this.t * tgt.legSpeed + phase) * tgt.legAmp;
      }
      this.legs[i] = (this.legs[i] ?? 0) + (target - (this.legs[i] ?? 0)) * Math.min(1, dt * 16);
    }

    this.apply();
  }

  private apply(): void {
    const p = this.parts;
    const c = this.cur;
    p.pivot.position.y = c.bodyY;
    p.pivot.position.z = c.bodyZ;
    p.pivot.rotation.x = c.bodyPitch;
    p.pivot.rotation.z = c.bodyRoll;
    p.pivot.scale.y = c.squashY;

    if (p.head) {
      p.head.rotation.x = c.headPitch;
      p.head.rotation.y = c.headYaw;
    }
    if (p.tail) {
      p.tail.rotation.x = 0.4 + c.tailPitch;
      p.tail.rotation.y = c.tailWag;
    }
    for (let i = 0; i < p.legs.length && i < 4; i++) {
      p.legs[i]!.rotation.x = this.legs[i] ?? 0;
    }
  }
}
