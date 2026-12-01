import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type {
  AmbientConfig,
  EntityKind,
  EntityStats,
  IncrementalObjectSpec,
  NeedKey,
  PropSpec,
  TerrainSpec,
  Vec3Tuple,
  WorldData
} from '../../shared/types.js';
import { deriveCaps, TagSet } from '../../shared/tags.js';
import { StatusBoard } from '../core/status.js';
import type { Needs } from '../core/needs.js';
import { buildPet, type PetAppearance } from './appearance.js';

export interface PhysicsMaterials {
  pet: CANNON.Material;
  terrain: CANNON.Material;
  prop: CANNON.Material;
}

export interface RuntimeEntity {
  id: string;
  name: string;
  kind: EntityKind;
  tags: TagSet;
  stats: EntityStats;
  color: string;
  size?: Vec3Tuple;
  mesh: THREE.Object3D | null;
  body: CANNON.Body;
  board: StatusBoard;
  baseColor?: THREE.Color;
  vfxAcc?: number;
}

export interface PetRuntimeEntity extends RuntimeEntity {
  kind: 'pet';
  capsSource: 'explicit' | 'derived';
  needsInit: Partial<Record<NeedKey, number>> | null;
  needs?: Needs;
  appearance: PetAppearance;
}

export interface RuntimeWorld {
  raw: WorldData;
  group: THREE.Group;
  entities: RuntimeEntity[];
  terrain: RuntimeEntity[];
  props: RuntimeEntity[];
  pet: PetRuntimeEntity;
  ambient: AmbientConfig;
  applyEntityVisual(entity: RuntimeEntity): void;
}

function makeEntityBase(
  def: { id: string; name?: string; tags?: string[]; color?: string; stats?: Partial<EntityStats> },
  kind: EntityKind
): Omit<RuntimeEntity, 'body'> & { body: CANNON.Body | null } {
  const tags = new TagSet(def.tags ?? []);
  return {
    id: def.id,
    name: def.name || def.id,
    kind,
    tags,
    stats: {
      temperature: def.stats?.temperature ?? 20,
      moisture: def.stats?.moisture ?? 0,
      integrity: 1
    },
    color: def.color || '#cccccc',
    mesh: null,
    body: null,
    board: new StatusBoard(null)
  };
}

function terrainTopAt(terrain: RuntimeEntity[], x: number, z: number): number {
  let top = -Infinity;
  for (const t of terrain) {
    if (!t.mesh || !t.size) continue;
    const p = t.mesh.position;
    const s = t.size;
    if (Math.abs(x - p.x) <= s[0] / 2 && Math.abs(z - p.z) <= s[2] / 2) {
      top = Math.max(top, p.y + s[1] / 2);
    }
  }
  return top;
}

/**
 * 统一的地形 / 静物 Mesh + Cannon 刚体装配器，避免初次加载与运行期增量添加重复实现。
 */
function buildStaticEntity(
  group: THREE.Group,
  physWorld: CANNON.World,
  mats: PhysicsMaterials,
  terrainList: RuntimeEntity[],
  def: (TerrainSpec | PropSpec) & { mass?: number },
  kind: 'terrain' | 'prop'
): RuntimeEntity {
  const base = makeEntityBase(def, kind);
  const size: Vec3Tuple = def.size ?? (kind === 'terrain' ? [4, 0.4, 4] : [0.6, 0.6, 0.6]);

  let geo: THREE.BufferGeometry;
  let mat: THREE.MeshStandardMaterial;
  let centerY: number;
  let isRound = false;

  if (kind === 'terrain') {
    geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
    mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(base.color),
      roughness: 0.86,
      metalness: base.tags.has('metal') ? 0.45 : 0.05
    });
    if (base.tags.has('liquid')) {
      mat.transparent = true;
      mat.opacity = 0.82;
      mat.roughness = 0.25;
      const glow = base.tags.has('hot') ? 0.55 : 0.18;
      mat.emissive = new THREE.Color(base.color).multiplyScalar(glow);
    }
    centerY = def.pos[1];
  } else {
    isRound = base.tags.has('round') || base.tags.has('rollable');
    geo = isRound
      ? new THREE.SphereGeometry(size[0] / 2, 20, 14)
      : new THREE.BoxGeometry(size[0], size[1], size[2]);
    mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(base.color),
      roughness: base.tags.has('metal') ? 0.45 : base.tags.has('plant') ? 0.7 : 0.85,
      metalness: base.tags.has('metal') ? 0.6 : 0.05
    });
    const halfH = isRound ? size[0] / 2 : size[1] / 2;
    const gt = terrainTopAt(terrainList, def.pos[0], def.pos[2]);
    const minY = isFinite(gt) ? gt + halfH + 0.02 : -Infinity;
    centerY = isFinite(gt) && def.pos[1] < minY ? minY : def.pos[1];
  }

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(def.pos[0], centerY, def.pos[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { entityId: base.id, tags: base.tags.list() };
  group.add(mesh);

  const body =
    kind === 'terrain'
      ? new CANNON.Body({ mass: 0, material: mats.terrain })
      : new CANNON.Body({
          mass: def.mass ?? Math.max(0.2, size[0] * size[1] * size[2] * 3),
          material: mats.prop,
          linearDamping: 0.45,
          angularDamping: 0.5
        });

  body.addShape(
    isRound
      ? new CANNON.Sphere(size[0] / 2)
      : new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2))
  );
  body.position.set(def.pos[0], centerY, def.pos[2]);
  (body as CANNON.Body & { userData?: unknown }).userData =
    kind === 'terrain' ? { entityId: base.id } : { entityId: base.id, kind: 'prop' };
  physWorld.addBody(body);

  const entity: RuntimeEntity = {
    ...base,
    size,
    mesh,
    body
  };
  entity.board.entity = entity;
  entity.board.onChange = () => applyEntityVisual(entity);
  return entity;
}

export function applyEntityVisual(entity: RuntimeEntity): void {
  const mesh = entity.mesh as THREE.Mesh | null;
  if (!mesh) return;
  const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
  if (!mat?.color) return;
  if (!entity.baseColor) entity.baseColor = mat.color.clone();

  const v = entity.board.visual();
  if (v.tint != null) {
    mat.color.copy(entity.baseColor).lerp(new THREE.Color(v.tint as THREE.ColorRepresentation), 0.72);
  } else {
    mat.color.copy(entity.baseColor);
  }
}

export function loadWorldFromJSON(
  scene: THREE.Scene,
  physWorld: CANNON.World,
  mats: PhysicsMaterials,
  data: WorldData
): RuntimeWorld {
  const group = new THREE.Group();
  group.name = 'world';

  const entities: RuntimeEntity[] = [];
  const terrain: RuntimeEntity[] = [];
  const props: RuntimeEntity[] = [];

  for (const def of data.terrain ?? []) {
    const e = buildStaticEntity(group, physWorld, mats, terrain, def, 'terrain');
    entities.push(e);
    terrain.push(e);
  }

  for (const def of data.props ?? []) {
    const e = buildStaticEntity(group, physWorld, mats, terrain, def, 'prop');
    entities.push(e);
    props.push(e);
  }

  const petDef = data.pet ?? { id: 'pet', name: '宠物', tags: ['furry'], pos: [0, 1.4, 0], color: '#f0b070' };
  const petBase = makeEntityBase(petDef, 'pet');
  const explicitCaps = Array.isArray(petDef.caps) ? petDef.caps : null;
  petBase.tags.addAll(explicitCaps ?? deriveCaps(petBase.tags));

  const appearance = buildPet({ id: petBase.id, tags: petBase.tags, color: petBase.color });
  group.add(appearance.root);
  appearance.root.position.set(petDef.pos[0], petDef.pos[1], petDef.pos[2]);

  const petBody = new CANNON.Body({
    mass: 1.2,
    material: mats.pet,
    fixedRotation: true,
    linearDamping: 0.62,
    angularDamping: 1
  });
  petBody.addShape(new CANNON.Sphere(0.42));
  petBody.position.set(petDef.pos[0], petDef.pos[1], petDef.pos[2]);
  (petBody as CANNON.Body & { userData?: unknown }).userData = { entityId: petBase.id, kind: 'pet' };
  physWorld.addBody(petBody);

  const pet: PetRuntimeEntity = {
    ...petBase,
    kind: 'pet',
    mesh: appearance.root,
    body: petBody,
    capsSource: explicitCaps ? 'explicit' : 'derived',
    needsInit: petDef.needs ?? null,
    appearance
  };
  pet.board.entity = pet;

  entities.push(pet);
  scene.add(group);

  return {
    raw: data,
    group,
    entities,
    terrain,
    props,
    pet,
    ambient: { temperature: data.ambient?.temperature ?? 22 },
    applyEntityVisual
  };
}

export function addEntities(
  physWorld: CANNON.World,
  mats: PhysicsMaterials,
  world: RuntimeWorld,
  defs: IncrementalObjectSpec[]
): number {
  if (!defs.length) return 0;
  let added = 0;

  for (const raw of defs) {
    if (!raw || !Array.isArray(raw.tags) || !raw.tags.length) continue;
    const kind = raw.kind === 'terrain' ? 'terrain' : 'prop';

    const used = new Set(world.entities.map((e) => e.id));
    let id = String(raw.id || `${kind}_new`);
    while (used.has(id)) id += '_2';

    const spec: TerrainSpec | PropSpec = {
      id,
      name: raw.name || id,
      pos: raw.pos,
      size: raw.size,
      color: raw.color,
      tags: raw.tags,
      ...(raw.mass !== undefined ? { mass: raw.mass } : {})
    };

    const entity = buildStaticEntity(world.group, physWorld, mats, world.terrain, spec, kind);
    world.entities.push(entity);
    if (kind === 'terrain') world.terrain.push(entity);
    else world.props.push(entity);

    if (kind === 'terrain') {
      world.raw.terrain.push(spec);
    } else {
      if (!Array.isArray(world.raw.props)) world.raw.props = [];
      world.raw.props.push(spec);
    }
    added++;
  }
  return added;
}

export function disposeWorld(scene: THREE.Scene, physWorld: CANNON.World, world: RuntimeWorld | null): void {
  if (!world) return;
  scene.remove(world.group);
  for (const e of world.entities) {
    physWorld.removeBody(e.body);
    if (e.mesh) {
      e.mesh.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
    }
  }
}

export function cloneWorldData<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}
