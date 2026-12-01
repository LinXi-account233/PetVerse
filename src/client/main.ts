import './styles/main.css';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { WorldData } from '../shared/types.js';
import { RULES, RuleEngine } from './core/rules.js';
import { homeostasis } from './core/status.js';
import { AffordanceRegistry, BUILTIN } from './core/affordance.js';
import { Brain } from './core/brain.js';
import { EffectSystem } from './world/effects.js';
import { SAMPLES } from './world/samples.js';
import {
  addEntities,
  cloneWorldData,
  disposeWorld,
  loadWorldFromJSON,
  type PhysicsMaterials,
  type RuntimeEntity,
  type RuntimeWorld
} from './world/worldLoader.js';
import { PET_STATE, PetController } from './engine/petController.js';
import { fetchHealth, requestAffordances, requestObjects, requestWorld } from './ui/api.js';
import { UIManager } from './ui/uiManager.js';

declare global {
  interface Window {
    __PV_STATUS__?: string;
    __PV_ERROR__?: string;
    __PV_AI_STATUS__?: string;
    __PV_SELFTEST__?: Record<string, string[]>;
    __PV_BRAINTEST__?: unknown;
    __PV_APP__?: {
      readonly world: RuntimeWorld | null;
      readonly controller: PetController | null;
      readonly engine: RuleEngine;
      readonly explainCount: number;
      loadSample: (key: string) => void;
      loadJSON: (d: WorldData) => void;
    };
  }
}

let renderer: THREE.WebGLRenderer;
let scene: THREE.Scene;
let camera: THREE.OrthographicCamera;
let phys: CANNON.World;
let mats: PhysicsMaterials;

let world: RuntimeWorld | null = null;
let controller: PetController | null = null;
let engine: RuleEngine;
let fx: EffectSystem;
let ui: UIManager;
let registry: AffordanceRegistry;
let brain: Brain | null = null;

let lastTime = 0;
let accumulator = 0;
const FIXED_STEP = 1 / 60;
let explainCount = 0;
let lastUiUpdate = 0;
let forcedPose: string | null = null;

const cam = {
  theta: Math.PI * 0.28,
  phi: 0.92,
  radius: 46,
  viewSize: 26,
  target: new THREE.Vector3(0, 0.6, 0)
};

function setupThree(): void {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  document.getElementById('stage')?.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe9ea');
  scene.fog = new THREE.Fog('#dfe9ea', 48, 96);

  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  updateCamera();
  applyViewport();

  const hemi = new THREE.HemisphereLight(0xdff0ff, 0x6f7f6a, 0.30);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffffff, 0.95);
  sun.position.set(14, 22, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -20;
  sun.shadow.camera.right = 20;
  sun.shadow.camera.top = 20;
  sun.shadow.camera.bottom = -20;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 2.5;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  const rim = new THREE.DirectionalLight(0xbcd6e8, 0.14);
  rim.position.set(-12, 8, -14);
  scene.add(rim);

  const grid = new THREE.GridHelper(24, 24, 0x5f7479, 0x87999c);
  grid.position.y = 0.43;
  const gridMat = grid.material as THREE.Material;
  gridMat.opacity = 0.18;
  gridMat.transparent = true;
  scene.add(grid);

  window.addEventListener('resize', applyViewport);
}

function applyViewport(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / h;
  renderer.setSize(w, h);
  const half = cam.viewSize / 2;
  camera.left = -half * aspect;
  camera.right = half * aspect;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
}

function updateCamera(): void {
  const { phi, theta, radius, target } = cam;
  camera.position.set(
    target.x + radius * Math.sin(phi) * Math.sin(theta),
    target.y + radius * Math.cos(phi),
    target.z + radius * Math.sin(phi) * Math.cos(theta)
  );
  camera.lookAt(target);
}

function setupPhysics(): void {
  phys = new CANNON.World();
  phys.gravity.set(0, -14, 0);
  phys.broadphase = new CANNON.SAPBroadphase(phys);
  phys.solver = new CANNON.GSSolver();
  (phys.solver as CANNON.GSSolver).iterations = 12;
  phys.allowSleep = false;
  phys.defaultContactMaterial.friction = 0.6;
  phys.defaultContactMaterial.restitution = 0.02;

  const matPet = new CANNON.Material('pet');
  const matTerrain = new CANNON.Material('terrain');
  const matProp = new CANNON.Material('prop');
  phys.addContactMaterial(new CANNON.ContactMaterial(matPet, matTerrain, { friction: 0.02, restitution: 0 }));
  phys.addContactMaterial(new CANNON.ContactMaterial(matPet, matProp, { friction: 0.04, restitution: 0.05 }));
  phys.addContactMaterial(new CANNON.ContactMaterial(matProp, matTerrain, { friction: 0.55, restitution: 0.08 }));
  mats = { pet: matPet, terrain: matTerrain, prop: matProp };

  const floor = new CANNON.Body({ mass: 0 });
  floor.addShape(new CANNON.Plane());
  floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  floor.position.set(0, -1.2, 0);
  phys.addBody(floor);
}

function buildWorldMenu(): void {
  const items = Object.entries(SAMPLES).map(([id, sample]) => ({
    id,
    title: sample.meta.title
  }));
  ui.setWorldOptions(items, 'meadow');
}

function loadSample(key: string): void {
  if (key === 'custom') {
    if (world?.raw) loadData(cloneWorldData(world.raw), 'custom');
    return;
  }
  const sample = SAMPLES[key];
  if (!sample) return;
  loadData(cloneWorldData(sample), key);
}

function loadData(data: WorldData, key: string): void {
  ui.hideInspect();
  if (world) disposeWorld(scene, phys, world);
  if (controller?.shadow) {
    scene.remove(controller.shadow);
    controller.shadow.geometry.dispose();
    controller.shadow.material.map?.dispose();
    controller.shadow.material.dispose();
  }

  engine = new RuleEngine(RULES);
  explainCount = 0;

  world = loadWorldFromJSON(scene, phys, mats, data);
  const skyColor = data.sky || '#dfe9ea';
  scene.background = new THREE.Color(skyColor);
  if (scene.fog) scene.fog.color = new THREE.Color(skyColor);

  controller = new PetController(world, engine, fx);
  controller.forcePose = forcedPose;
  controller.onExplain = (chain) => {
    explainCount++;
    ui.pushExplain(chain);
    ui.setStatus(`ready:${explainCount}`);
  };

  brain = new Brain(world.pet, controller, world, registry, fx, (target, vec) => {
    const body = (target as RuntimeEntity).body;
    body.wakeUp();
    body.applyImpulse(new CANNON.Vec3(vec.x, vec.y, vec.z), body.position);
  });
  controller.brain = brain;

  ui.setWorldMeta(data);
  ui.setStatus('ready:0');

  if (key === 'custom') {
    let opt = ui.el.worldSelect.querySelector<HTMLOptionElement>('option[value="custom"]');
    const title = data.meta?.title || '自定义世界';
    if (!opt) {
      opt = document.createElement('option');
      opt.value = 'custom';
      ui.el.worldSelect.appendChild(opt);
    }
    opt.textContent = `AI · ${title}`;
    ui.el.worldSelect.value = 'custom';
  }
}

function validateWorldBasic(d: unknown): string | null {
  if (!d || typeof d !== 'object') return '不是对象';
  const obj = d as Partial<WorldData>;
  if (!Array.isArray(obj.terrain) || obj.terrain.length === 0) return '缺少 terrain 数组';
  for (let i = 0; i < obj.terrain.length; i++) {
    const t = obj.terrain[i]!;
    if (!t.id) return `第 ${i + 1} 块地形缺少 id`;
    if (!Array.isArray(t.tags)) return `${t.id} 缺少 tags`;
    if (!Array.isArray(t.pos) || !Array.isArray(t.size)) return `${t.id} 缺少 pos / size`;
  }
  if (!obj.pet || !Array.isArray(obj.pet.tags)) return '缺少 pet.tags';
  if (!Array.isArray(obj.pet.pos)) return 'pet 缺少 pos';
  return null;
}

async function refreshBackendLabel(): Promise<void> {
  const data = await fetchHealth();
  if (!data) return;
  const m = data.config.maas;
  const primary = m.backends[0];
  const name = primary?.name || m.label || m.provider;
  if (!name) return;
  let text = `自然语言造物 · ${name}`;
  if (m.backends.length > 1) text += ` · 备用 ${m.backends.length - 1} 个`;
  ui.el.aiLabel.textContent = text;
  const rt = data.storage.runtime.backend;
  const ar = data.storage.archive.backend;
  ui.setAiStatus(`已连接服务端（${data.storageMode}：${rt} / ${ar}）`);
}

function formatServerErr(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
    return '连不上本地服务。请在项目目录运行：npm run dev 或 npm start';
  }
  return m;
}

async function aiLearn(): Promise<void> {
  if (!world || !brain) return;
  ui.setLearnBusy(true);
  ui.setAiStatus('AI 正在为这个世界设计新玩法…', 'busy');

  try {
    const data = await requestAffordances(world.raw);
    const list = data.affordances ?? [];
    let added = 0;
    let skipped = 0;
    const errs: string[] = [];

    for (const entry of list) {
      const r = registry.add(entry, 'ai');
      if (r.ok) {
        const dup = r.warnings.some((w) => w.code === 'W002');
        if (dup) skipped++;
        else added++;
      } else {
        errs.push(`${entry.name}：${r.errors[0]?.msg || '未通过校验'}`);
      }
    }

    ui.renderAudit(brain.audit());
    const tok = data.usage?.total_tokens ?? '?';
    let msg = `AI 设计了 ${list.length} 条玩法，载入 ${added} 条`;
    if (skipped) msg += `，跳过 ${skipped} 条重复`;
    if (errs.length) msg += `，${errs.length} 条未通过校验`;
    ui.setAiStatus(`${msg} · ${tok} tokens${errs.length ? `（${errs[0]}）` : ''}`, errs.length ? 'err' : '');
  } catch (err) {
    ui.setAiStatus(`设计失败：${formatServerErr(err)}`, 'err');
  } finally {
    ui.setLearnBusy(false);
  }
}

async function aiGenerate(rawPrompt: string): Promise<void> {
  const prompt = rawPrompt.trim();
  if (!prompt) {
    ui.setAiStatus('先写一句你想要的世界吧', 'err');
    return;
  }

  ui.setAiBusy(true);
  ui.setAiStatus('正在请大模型造物… 通常 10~30 秒', 'busy');
  const t0 = performance.now();

  try {
    const data = await requestWorld(prompt);
    if (!data.world) throw new Error('服务端未返回 world');
    loadData(data.world, 'custom');
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    const tok = data.usage?.total_tokens ?? '?';
    ui.setAiStatus(`已生成《${data.world.meta.title}》 · ${sec}s · ${tok} tokens`);
    ui.el.aiPrompt.value = prompt;
    await aiLearn();
  } catch (err) {
    ui.setAiStatus(`生成失败：${formatServerErr(err)}`, 'err');
  } finally {
    ui.setAiBusy(false);
  }
}

async function aiAddObject(rawText: string): Promise<void> {
  const text = rawText.trim();
  if (!text) {
    ui.setAiStatus('先写一句你想添加的东西吧', 'err');
    return;
  }
  if (!world || !brain) {
    ui.setAiStatus('还没有世界可以添加', 'err');
    return;
  }

  ui.setAddObjectBusy(true);
  ui.setAiStatus('正在按描述添加物体…', 'busy');

  try {
    const data = await requestObjects(text, world.raw);
    const objs = data.objects ?? [];
    const added = addEntities(phys, mats, world, objs);
    ui.renderAudit(brain.audit());
    const tok = data.usage?.total_tokens ?? '?';
    const names = objs.map((o) => o.name).join('、');
    ui.setAiStatus(`已添加 ${added} 个物体：${names} · ${tok} tokens`);
    ui.el.objPrompt.value = '';
  } catch (err) {
    ui.setAiStatus(`添加失败：${formatServerErr(err)}`, 'err');
  } finally {
    ui.setAddObjectBusy(false);
  }
}

function wireEvents(): void {
  ui.el.worldSelect.addEventListener('change', (e) => {
    loadSample((e.target as HTMLSelectElement).value);
  });
  ui.el.btnReload.addEventListener('click', () => {
    loadSample(ui.el.worldSelect.value);
  });

  ui.el.btnJson.addEventListener('click', () => {
    if (ui.el.drawer.classList.contains('open')) {
      ui.closeDrawer();
    } else {
      ui.openDrawer();
      ui.closeAudit();
    }
  });
  ui.el.btnClose.addEventListener('click', () => ui.closeDrawer());
  ui.el.btnApply.addEventListener('click', () => {
    try {
      const data = JSON.parse(ui.getJson()) as WorldData;
      const err = validateWorldBasic(data);
      if (err) {
        ui.setStatus(`invalid:${err}`);
        alert(`世界 JSON 有问题：${err}`);
        return;
      }
      ui.el.worldSelect.value = 'custom';
      loadData(data, 'custom');
      ui.closeDrawer();
    } catch (ex) {
      ui.setStatus('invalid:parse');
      alert(`JSON 解析失败：${ex instanceof Error ? ex.message : String(ex)}`);
    }
  });

  ui.el.btnReset.addEventListener('click', () => {
    loadSample(ui.el.worldSelect.value);
  });

  ui.el.btnAi.addEventListener('click', () => void aiGenerate(ui.el.aiPrompt.value));
  ui.el.btnLearn.addEventListener('click', () => void aiLearn());
  ui.el.aiPrompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void aiGenerate(ui.el.aiPrompt.value);
    }
  });

  ui.el.btnAddObject.addEventListener('click', () => void aiAddObject(ui.el.objPrompt.value));
  ui.el.objPrompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void aiAddObject(ui.el.objPrompt.value);
    }
  });

  ui.el.btnAudit.addEventListener('click', () => {
    if (brain) ui.renderAudit(brain.audit());
    ui.openAudit();
    ui.closeDrawer();
  });
  ui.el.btnAuditClose.addEventListener('click', () => ui.closeAudit());

  ui.el.btnSidebarToggle.addEventListener('click', () => {
    const collapsed = ui.el.sidebar.classList.toggle('collapsed');
    document.body.classList.toggle('sb-collapsed', collapsed);
    ui.el.btnSidebarToggle.textContent = collapsed ? '☰' : '×';
    ui.el.btnSidebarToggle.title = collapsed ? '展开侧边栏' : '收起侧边栏';
  });

  ui.el.inspectClose.addEventListener('click', () => ui.hideInspect());

  const dom = renderer.domElement;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.5);
  const hitPoint = new THREE.Vector3();

  let dragging = false;
  let lx = 0;
  let ly = 0;
  let downX = 0;
  let downY = 0;
  let clickCandidate: RuntimeEntity | null = null;
  let pressActive = false;
  let pressMode: '' | 'grab' | 'release' = '';
  let pressMoved = false;
  const PRESS_MOVE = 6;

  const isGrabbed = () => Boolean(controller?.grabbed);

  function castRay(clientX: number, clientY: number): void {
    const rect = dom.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
  }

  function pickEntity(clientX: number, clientY: number): RuntimeEntity | null {
    if (!world) return null;
    castRay(clientX, clientY);
    const meshes: THREE.Object3D[] = [];
    for (const t of world.terrain) if (t.mesh) meshes.push(t.mesh);
    for (const p of world.props) if (p.mesh) meshes.push(p.mesh);
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const id = hits[0]!.object.userData.entityId as string | undefined;
    return world.entities.find((e) => e.id === id) ?? null;
  }

  function pickPet(clientX: number, clientY: number): boolean {
    if (!world?.pet.mesh) return false;
    castRay(clientX, clientY);
    return raycaster.intersectObject(world.pet.mesh, true).length > 0;
  }

  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !controller) return;
    downX = e.clientX;
    downY = e.clientY;
    pressMoved = false;
    pressActive = false;

    if (isGrabbed()) {
      pressMode = 'release';
      pressActive = true;
      dom.setPointerCapture(e.pointerId);
      return;
    }

    if (pickPet(e.clientX, e.clientY)) {
      pressMode = 'grab';
      pressActive = true;
      clickCandidate = null;
      controller.grab();
      dom.style.cursor = 'grabbing';
      dom.setPointerCapture(e.pointerId);
      return;
    }

    clickCandidate = pickEntity(e.clientX, e.clientY);
    dragging = true;
    lx = e.clientX;
    ly = e.clientY;
    dom.setPointerCapture(e.pointerId);
  });

  dom.addEventListener('pointermove', (e) => {
    if (isGrabbed() && controller) {
      castRay(e.clientX, e.clientY);
      dragPlane.constant = -controller.grabY;
      if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
        controller.grabMove(hitPoint.x, hitPoint.z);
      }
      if (pressActive && Math.hypot(e.clientX - downX, e.clientY - downY) >= PRESS_MOVE) {
        pressMoved = true;
      }
      return;
    }

    if (dragging) {
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      cam.theta -= dx * 0.006;
      cam.phi = Math.max(0.22, Math.min(1.42, cam.phi - dy * 0.004));
      updateCamera();
      return;
    }

    dom.style.cursor = pickPet(e.clientX, e.clientY) ? 'grab' : 'default';
  });

  dom.addEventListener('pointerup', (e) => {
    if (isGrabbed() && controller) {
      if (pressActive) {
        if (pressMode === 'grab' && pressMoved) controller.release();
        else if (pressMode === 'release' && !pressMoved) controller.release();
      }
      pressActive = false;
      pressMode = '';
      dom.style.cursor = isGrabbed() ? 'grabbing' : 'default';
      dragging = false;
      clickCandidate = null;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      return;
    }

    if (dragging) {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < PRESS_MOVE) {
        if (clickCandidate) ui.showInspect(clickCandidate);
        else ui.hideInspect();
      }
    }
    dragging = false;
    clickCandidate = null;
    pressActive = false;
    pressMode = '';
    try {
      dom.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  });

  dom.addEventListener('pointerleave', () => {
    if (!isGrabbed()) dom.style.cursor = 'default';
  });

  dom.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      cam.viewSize = Math.max(12, Math.min(46, cam.viewSize * (1 + e.deltaY * 0.0012)));
      applyViewport();
    },
    { passive: false }
  );

  dom.addEventListener('dblclick', () => {
    if (isGrabbed()) return;
    cam.theta = Math.PI * 0.28;
    cam.phi = 0.92;
    cam.viewSize = 26;
    updateCamera();
    applyViewport();
  });
}

function frame(now: number): void {
  requestAnimationFrame(frame);

  let dt = (now - lastTime) / 1000;
  lastTime = now;
  if (!isFinite(dt) || dt <= 0) return;
  dt = Math.min(dt, 0.08);

  accumulator += dt;
  let guard = 0;
  while (accumulator >= FIXED_STEP && guard < 5) {
    phys.step(FIXED_STEP);
    accumulator -= FIXED_STEP;
    guard++;
  }

  brain?.update(dt);
  controller?.update(dt);
  if (world) homeostasis(world.pet, world.ambient, dt);

  engine.tick(dt);
  fx.update(dt);

  if (now - lastUiUpdate > 120 && world && controller) {
    lastUiUpdate = now;
    if (brain) controller.report.action = brain.statusLine();
    ui.updatePet(world.pet, controller.report, world.pet.color);
  }

  renderer.render(scene, camera);
}

function runSelfTest(): void {
  const results: Record<string, string[]> = {};
  const t0 = performance.now();

  for (const key of Object.keys(SAMPLES)) {
    loadSample(key);
    if (!world || !controller) continue;
    const fired = new Set<string>();
    controller.onExplain = (chain) => {
      fired.add(chain.ruleId);
    };
    controller._enter(PET_STATE.IDLE, 999);

    for (const t of world.terrain) {
      const top = t.body.position.y + (t.size ? t.size[1] / 2 : 0);
      world.pet.body.position.set(t.body.position.x, top + 0.9, t.body.position.z);
      world.pet.body.velocity.set(0, 0, 0);
      for (let i = 0; i < 90; i++) {
        controller.update(1 / 60);
        engine.tick(1 / 60);
      }
    }
    results[key] = Array.from(fired).sort();
  }

  loadSample('meadow');
  const cost = Math.round(performance.now() - t0);
  ui.setStatus(`selftest:${JSON.stringify({ rules: results, ms: cost })}`);
  window.__PV_SELFTEST__ = results;
}

function runBrainTest(): void {
  loadSample('playground');
  if (!world || !controller || !brain) return;

  const dt = 1 / 30;
  const steps = 30 * 180;
  const trace: Array<Record<string, unknown>> = [];

  for (let i = 0; i < steps; i++) {
    brain.update(dt);
    controller.update(dt);
    phys.step(dt);
    if (i % 30 === 0 && trace.length < 16) {
      const p = world.pet.body.position;
      const v = world.pet.body.velocity;
      trace.push({
        t: +(i / 30).toFixed(0),
        x: +p.x.toFixed(2),
        z: +p.z.toFixed(2),
        vz: +v.z.toFixed(2),
        sr: +controller.report.speedRatio.toFixed(2),
        st: controller.state,
        busy: controller._busy,
        act: brain.statusLine()
      });
    }
  }

  const byVerb: Record<string, number> = {};
  for (const l of brain.log) {
    if (l.result === 'finish') byVerb[l.verb] = (byVerb[l.verb] ?? 0) + 1;
  }

  const summary = {
    started: brain.stats.started,
    finished: brain.stats.finished,
    interrupted: brain.stats.interrupted,
    byVerb,
    needs: {
      hunger: +brain.needs.hunger.toFixed(2),
      energy: +brain.needs.energy.toFixed(2),
      curiosity: +brain.needs.curiosity.toFixed(2),
      mood: +brain.needs.mood.toFixed(2)
    },
    audit: brain.audit(),
    sample: brain.log.slice(0, 14),
    trace
  };

  loadSample('meadow');
  ui.setStatus(`braintest:${JSON.stringify(summary)}`);
  window.__PV_BRAINTEST__ = summary;
}

function init(): void {
  ui = new UIManager();

  if (/[?&]flat=1/.test(location.search)) {
    const ov = document.getElementById('tilt-shift');
    if (ov) ov.style.display = 'none';
  }

  const poseParam = /[?&]pose=([a-z]+)/.exec(location.search);
  if (poseParam?.[1]) forcedPose = poseParam[1];

  ui.setStatus('boot:three');
  setupThree();
  setupPhysics();

  engine = new RuleEngine(RULES);
  fx = new EffectSystem(scene);
  registry = new AffordanceRegistry();
  for (const entry of BUILTIN) registry.add(entry, 'builtin');

  wireEvents();
  buildWorldMenu();

  const wq = /[?&]world=([a-z]+)/.exec(location.search);
  const startKey = wq?.[1] && SAMPLES[wq[1]] ? wq[1] : 'meadow';
  ui.el.worldSelect.value = startKey;
  loadSample(startKey);

  ui.setStatus('ready:0');
  void refreshBackendLabel();
  lastTime = performance.now();
  requestAnimationFrame(frame);

  const pq = /[?&]prompt=([^&]+)/.exec(location.search);
  if (pq?.[1]) {
    const p = decodeURIComponent(pq[1].replace(/\+/g, ' '));
    ui.el.aiPrompt.value = p;
    setTimeout(() => void aiGenerate(p), 400);
  }

  if (/[?&]learn=1/.test(location.search)) {
    setTimeout(() => void aiLearn(), 700);
  }

  if (/[?&]audit=1/.test(location.search)) {
    setTimeout(() => {
      if (brain) ui.renderAudit(brain.audit());
      ui.openAudit();
    }, 500);
  }
}

window.addEventListener('error', (e) => {
  const msg = `error:${e.message || 'unknown'}`;
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
  window.__PV_STATUS__ = msg;
  window.__PV_ERROR__ = e.message;
  console.error('[PetVerse]', e.error || e.message);
});

function boot(): void {
  try {
    init();
    if (/[?&]selftest=1/.test(location.search)) runSelfTest();
    if (/[?&]selftest=brain/.test(location.search)) runBrainTest();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    window.__PV_STATUS__ = `fatal:${message}`;
    window.__PV_ERROR__ = message;
    const el = document.getElementById('status');
    if (el) el.textContent = `fatal: ${message}`;
    console.error(err);
  }
}

window.__PV_APP__ = {
  get world() {
    return world;
  },
  get controller() {
    return controller;
  },
  get engine() {
    return engine;
  },
  get explainCount() {
    return explainCount;
  },
  loadSample,
  loadJSON: (d: WorldData) => loadData(d, 'custom')
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
