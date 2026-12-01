export type Vec3Tuple = [number, number, number];

export type NeedKey = 'hunger' | 'curiosity' | 'energy' | 'mood';

export type Verb =
  | 'idle'
  | 'approach'
  | 'circle'
  | 'sniff'
  | 'push'
  | 'paw'
  | 'sit'
  | 'rear'
  | 'chase'
  | 'nibble'
  | 'celebrate'
  | 'flee';

export type VfxId =
  | 'drip'
  | 'steam'
  | 'flame'
  | 'ember'
  | 'spark'
  | 'smoke'
  | 'frost'
  | 'ripple'
  | 'dust'
  | 'petal';

export type EntityKind = 'terrain' | 'prop' | 'pet';

export type AffordanceSource = 'builtin' | 'user' | 'ai';

export interface WorldMeta {
  title: string;
  story: string;
  tags: string[];
}

export interface AmbientConfig {
  temperature: number;
}

export interface EntityStats {
  temperature: number;
  moisture: number;
  integrity: number;
  [key: string]: number;
}

export interface TerrainSpec {
  id: string;
  name: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  color: string;
  tags: string[];
  stats?: Partial<EntityStats>;
}

export interface PropSpec {
  id: string;
  name: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  color: string;
  tags: string[];
  mass?: number;
  stats?: Partial<EntityStats>;
}

export interface PetSpec {
  id: string;
  name: string;
  pos: Vec3Tuple;
  color: string;
  tags: string[];
  caps?: string[];
  needs?: Partial<Record<NeedKey, number>>;
  stats?: Partial<EntityStats>;
}

export interface WorldData {
  meta: WorldMeta;
  sky: string;
  ambient: AmbientConfig;
  terrain: TerrainSpec[];
  props?: PropSpec[];
  pet: PetSpec;
}

export interface IncrementalObjectSpec {
  kind: 'prop' | 'terrain';
  id: string;
  name: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  color: string;
  tags: string[];
  mass?: number;
}

export interface TagMatchSpec {
  all?: string[];
  any?: string[];
  none?: string[];
}

export interface StatCondition {
  gte?: number;
  lte?: number;
}

export interface StatusVisual {
  tint?: number | string | null;
  wobble?: number;
  particle?: VfxId | 'none';
}

export interface StatusSpec {
  status?: string;
  id?: string;
  label?: string;
  tags?: string[];
  duration?: number;
  mods?: {
    speed?: number;
  };
  visual?: StatusVisual;
  stats?: Partial<EntityStats>;
  clear?: string;
}

export interface WorldVfxTrigger {
  vfx: VfxId;
  scale?: number;
}

export interface RuleDef {
  id: string;
  name: string;
  priority: number;
  cooldown: number;
  match: {
    a: TagMatchSpec;
    b: TagMatchSpec;
    statA?: Record<string, StatCondition>;
    statB?: Record<string, StatCondition>;
  };
  then: {
    a?: StatusSpec[];
    b?: StatusSpec[];
    world?: WorldVfxTrigger[];
  };
  why: string;
}

export interface RuleExplainChain {
  ruleId: string;
  ruleName: string;
  aName: string;
  bName: string;
  aLabels: string[];
  bLabels: string[];
  effects: string[];
  why: string;
}

export interface AffordanceRequires {
  self?: string[];
  selfNone?: string[];
  target?: string[];
  targetNone?: string[];
}

export interface AffordanceSelect {
  kinds?: ('prop' | 'terrain')[];
  range?: number;
  maxTargets?: number;
}

export interface AffordanceTiming {
  duration: number;
  cooldown?: number;
  priority?: number;
  interruptible?: boolean;
}

export type AffordanceEffectTarget = 'self' | 'target' | 'world';

export type AffordanceEffect =
  | {
      target: AffordanceEffectTarget;
      kind: 'needs';
      needs: Partial<Record<NeedKey, number>>;
    }
  | {
      target: AffordanceEffectTarget;
      kind: 'status';
      status: StatusSpec;
    }
  | {
      target: AffordanceEffectTarget;
      kind: 'tags';
      add?: string[];
      remove?: string[];
    }
  | {
      target: AffordanceEffectTarget;
      kind: 'physics';
      impulse: Vec3Tuple;
    }
  | {
      target: AffordanceEffectTarget;
      kind: 'vfx';
      vfx: VfxId;
      scale?: number;
    };

export interface AffordanceDef {
  id: string;
  name: string;
  verb: Verb;
  requires: AffordanceRequires;
  select?: AffordanceSelect;
  drive: Partial<Record<NeedKey, number>>;
  timing: AffordanceTiming;
  cost?: { energy?: number };
  effects: AffordanceEffect[];
  why?: string;
  source?: AffordanceSource;
}

export interface ValidationIssue {
  code: string;
  msg: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface AuditRow {
  id: string;
  name: string;
  verb: Verb;
  source: AffordanceSource;
  targets: number;
  inRange: number;
  sample: string | null;
  fired: boolean;
}

export interface AuditReport {
  total: number;
  available: number;
  neverFired: number;
  dead: AuditRow[];
  rows: AuditRow[];
}

export interface MaasUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

export interface ArchiveSummary {
  id: number;
  title: string;
  story: string;
  source: string;
  created_at: string;
}

export interface ArchiveDetail {
  id: number;
  title: string;
  world: WorldData;
}

export type StorageMode = 'local' | 'cloud';

export interface HealthResponse {
  ok: boolean;
  storageMode: StorageMode;
  config: {
    host: string;
    port: number;
    configSource: string;
    maas: {
      provider: string;
      label: string;
      endpoint: string;
      model: string;
      keyPresent: boolean;
      keyMasked: string;
      backends: Array<{
        name: string;
        provider: string;
        label: string;
        endpoint: string;
        model: string;
        keyPresent: boolean;
        keyMasked: string;
      }>;
    };
  };
  storage: {
    runtime: { ok: boolean; backend: string; note?: string; error?: string };
    archive: { ok: boolean; backend: string; worlds?: number; path?: string; note?: string; error?: string };
  };
}
