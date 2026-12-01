import * as THREE from 'three';
import type { TagSet } from '../../shared/tags.js';
import type { MergedVisual } from '../core/status.js';
import { Animation, type PetParts } from '../engine/animation.js';

export interface PetAppearance {
  root: THREE.Group;
  pivot: THREE.Group;
  parts: PetParts;
  materials: THREE.MeshStandardMaterial[];
  anim: Animation;
  update(
    dt: number,
    opts: {
      verb: string | null;
      moving: boolean;
      speedRatio: number;
      visual?: MergedVisual;
    }
  ): void;
}

export function materialFor(tags: TagSet, baseColor: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseColor),
    roughness: 0.9,
    metalness: 0.05
  });
  if (tags.has('machine')) {
    mat.roughness = 0.35;
    mat.metalness = 0.85;
  } else if (tags.has('liquid')) {
    mat.roughness = 0.15;
    mat.transparent = true;
    mat.opacity = 0.86;
  } else if (tags.has('furry')) {
    mat.roughness = 0.98;
    mat.metalness = 0.0;
  }
  return mat;
}

export function buildPet(entity: {
  id: string;
  tags: TagSet;
  color: string;
}): PetAppearance {
  const tags = entity.tags;
  const baseColor = entity.color;
  const root = new THREE.Group();
  root.name = `pet-${entity.id}`;
  root.scale.setScalar(1.18);

  const pivot = new THREE.Group();
  root.add(pivot);

  const bodyMat = materialFor(tags, baseColor);
  const materials: THREE.MeshStandardMaterial[] = [bodyMat];
  const legs: THREE.Mesh[] = [];
  let bodyMesh: THREE.Mesh | null = null;
  let headGroup: THREE.Group | null = null;
  let tail: THREE.Mesh | null = null;

  const isBlob = tags.has('blob');
  const isQuad = tags.has('quadruped');
  const isFurry = tags.has('furry');
  const isMachine = tags.has('machine');

  if (isBlob) {
    const geo = new THREE.SphereGeometry(0.52, 24, 18);
    bodyMesh = new THREE.Mesh(geo, bodyMat);
    bodyMesh.scale.set(1.05, 0.82, 1.05);
    bodyMesh.position.y = 0.42;
    pivot.add(bodyMesh);
  } else {
    const bodyGeo = new THREE.BoxGeometry(0.86, 0.66, 1.1);
    bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.position.y = 0.5;
    pivot.add(bodyMesh);

    headGroup = new THREE.Group();
    headGroup.position.set(0, 0.78, 0.62);
    pivot.add(headGroup);

    const headMat = materialFor(tags, baseColor);
    headMat.color.offsetHSL(0, 0, 0.06);
    materials.push(headMat);
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.54, 0.5), headMat);
    headGroup.add(headMesh);

    const eyeMat = new THREE.MeshStandardMaterial({
      color: isMachine ? 0x66f0ff : 0x252a2e,
      emissive: isMachine ? 0x2299bb : 0x000000,
      emissiveIntensity: isMachine ? 1.4 : 0,
      roughness: 0.3
    });
    materials.push(eyeMat);
    for (const x of [-0.16, 0.16]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), eyeMat);
      eye.position.set(x, 0.06, 0.25);
      headGroup.add(eye);
    }

    if (isFurry) {
      const earMat = bodyMat.clone();
      earMat.color.offsetHSL(0, 0, -0.04);
      materials.push(earMat);
      for (const x of [-0.19, 0.19]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4), earMat);
        ear.position.set(x, 0.34, -0.02);
        ear.rotation.z = x > 0 ? -0.18 : 0.18;
        headGroup.add(ear);
      }
    }

    if (isQuad) {
      const legMat = bodyMat.clone();
      legMat.color.offsetHSL(0, 0, -0.08);
      materials.push(legMat);
      const legGeo = new THREE.BoxGeometry(0.17, 0.42, 0.17);
      const positions: Array<[number, number]> = [
        [-0.3, 0.42],
        [0.3, 0.42],
        [-0.3, -0.36],
        [0.3, -0.36]
      ];
      positions.forEach((p, i) => {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(p[0], 0.21, p[1]);
        leg.userData.phase = (i * Math.PI) / 2;
        pivot.add(leg);
        legs.push(leg);
      });
    }

    const tailMat = bodyMat.clone();
    tailMat.color.offsetHSL(0, 0, -0.04);
    materials.push(tailMat);
    tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.42), tailMat);
    tail.position.set(0, 0.62, -0.72);
    tail.rotation.x = 0.4;
    pivot.add(tail);

    if (isMachine) {
      const antMat = new THREE.MeshStandardMaterial({ color: 0x555c63, metalness: 0.9, roughness: 0.4 });
      materials.push(antMat);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), antMat);
      ant.position.set(0.18, 0.27, -0.05);
      headGroup.add(ant);

      const tipMat = new THREE.MeshStandardMaterial({ color: 0xff5a4a, emissive: 0x882211, emissiveIntensity: 1.2 });
      materials.push(tipMat);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), tipMat);
      tip.position.set(0.18, 0.47, -0.05);
      headGroup.add(tip);
    }
  }

  pivot.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  const parts: PetParts = { pivot, body: bodyMesh, head: headGroup, legs, tail };
  const anim = new Animation(parts);
  const baseColors = materials.map((m) => m.color.clone());
  const tmpColor = new THREE.Color();
  let clock = 0;

  return {
    root,
    pivot,
    parts,
    materials,
    anim,
    update(dt, opts) {
      clock += dt;
      const vis = opts.visual ?? { tint: null, wobble: 0, particles: [] };
      const verb = opts.verb ?? (opts.moving ? 'walk' : 'idle');
      anim.play(verb);
      anim.update(dt, { speedRatio: opts.speedRatio, moving: opts.moving });

      if (vis.wobble > 0) {
        const f = 14 + vis.wobble * 6;
        pivot.rotation.z += Math.sin(clock * f) * 0.035 * vis.wobble;
        pivot.rotation.x += Math.cos(clock * f * 0.8) * 0.02 * vis.wobble;
      }

      if (vis.tint != null) {
        tmpColor.set(vis.tint as THREE.ColorRepresentation);
        materials.forEach((m, i) => {
          m.color.copy(baseColors[i]!).lerp(tmpColor, 0.55);
        });
      } else {
        materials.forEach((m, i) => m.color.lerp(baseColors[i]!, 0.12));
      }
    }
  };
}
