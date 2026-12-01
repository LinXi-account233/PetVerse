/* =============================================================================
 * main.js —— 装配与主循环（PetVerse 的"导演"）
 * -----------------------------------------------------------------------------
 * 这里把六个层次串起来：
 *   数据(world.js) -> 规则(rules.js) -> 状态(status.js)
 *   -> 行为(pet.js) -> 外观(appearance.js) -> 特效(effects.js) -> 界面(ui.js)
 *
 * 主循环里没有任何业务判断，只有"推进时间、渲染、刷新面板"。
 * ========================================================================== */
(function (global) {
  'use strict';

  const PV = global.PV;

  /* ---------------- 全局对象 ---------------- */
  let renderer, scene, camera, phys, grid;
  let world = null;
  let controller = null;
  let engine = null;
  let fx = null;
  let ui = null;
  let registry = null;   // 行为表（跨世界共享）
  let brain = null;      // 决策层（每个世界重建）

  let rafId = 0;
  let lastTime = 0;
  let accumulator = 0;
  const FIXED_STEP = 1 / 60;

  let explainCount = 0;
  let lastUiUpdate = 0;

  /* ---------------- 移轴相机参数 ---------------- */
  const cam = {
    theta: Math.PI * 0.28,   // 水平角
    phi: 0.92,               // 与 Y 轴夹角（越小越俯视）
    radius: 46,
    viewSize: 26,            // 正交视口高度（世界单位）
    target: new THREE.Vector3(0, 0.6, 0)
  };

  /* =========================================================================
   * 初始化
   * ====================================================================== */
  function init() {
    ui = new PV.ui.UI();

    // 调试开关：?flat=1 关掉移轴暗角，用来取干净的颜色 / 截图
    if (/[?&]flat=1/.test(location.search)) {
      const ov = document.getElementById('tilt-shift');
      if (ov) ov.style.display = 'none';
    }
    // 调试开关：?pose=sit 强制摆姿势，用来逐个检查动画原语
    const poseParam = /[?&]pose=([a-z]+)/.exec(location.search);
    if (poseParam) global.__PV_FORCE_POSE__ = poseParam[1];

    ui.setStatus('boot:three');

    setupThree();
    setupPhysics();

    engine = new PV.rules.RuleEngine(PV.rules.RULES);
    fx = new PV.effects.EffectSystem(scene);

    // 行为表是全局的：内置行为先装载，后续 AI/用户生成的行为也加到这里
    registry = new PV.affordance.Registry();
    PV.affordance.BUILTIN.forEach((e) => registry.add(e, 'builtin'));

    wireEvents();
    buildWorldMenu();

    // 支持 ?world=elements 直接进入某个世界，录演示视频时省一次点击
    const wq = /[?&]world=([a-z]+)/.exec(location.search);
    const startKey = wq && PV.world.SAMPLES[wq[1]] ? wq[1] : 'meadow';
    ui.el.worldSelect.value = startKey;
    loadSample(startKey);

    ui.setStatus('ready:0');
    refreshBackendLabel();
    lastTime = performance.now();
    rafId = requestAnimationFrame(frame);

    // ?prompt=一只机器狗在结冰的湖边巡逻 —— 自动造物，录演示视频时省一次输入
    const pq = /[?&]prompt=([^&]+)/.exec(location.search);
    if (pq) {
      const p = decodeURIComponent(pq[1].replace(/\+/g, ' '));
      ui.el.aiPrompt.value = p;
      setTimeout(() => aiGenerate(p), 400);
    }

    // ?learn=1 —— 打开就让 AI 为当前世界设计玩法（测试/演示用）
    if (/[?&]learn=1/.test(location.search)) {
      setTimeout(() => aiLearn(), 700);
    }

    // ?audit=1 —— 打开就展开行为审计面板
    if (/[?&]audit=1/.test(location.search)) {
      setTimeout(() => {
        ui.renderAudit(brain.audit());
        ui.openAudit();
      }, 500);
    }
  }

  /* 当前推理后端名称来自服务端 /healthz：切换 config.json 的 presets 顺序后，前端自动跟着变 */
  async function refreshBackendLabel() {
    const el = ui && ui.el && ui.el.aiLabel;
    if (!el) return;
    try {
      const resp = await fetch('/healthz', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      const m = (data.config && data.config.maas) || {};
      const backends = Array.isArray(m.backends) ? m.backends : [];
      const primary = backends[0] || {};
      const name = primary.name || m.label || m.provider;
      if (!name) return;
      let text = '自然语言造物 · ' + name;
      if (backends.length > 1) text += ' · 备用 ' + (backends.length - 1) + ' 个';
      el.textContent = text;
    } catch (err) {
      /* 静态/离线打开时保留默认文案 */
    }
  }

  /* ---------------- Three.js 场景 ---------------- */
  function setupThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    // ACES 色调映射：把高光压回去，颜色才不会一片惨白
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    document.getElementById('stage').appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#dfe9ea');
    scene.fog = new THREE.Fog('#dfe9ea', 48, 96);
    scene.fog.color.convertSRGBToLinear();

    // 正交相机 = 移轴微缩感的来源：没有透视收缩，物体像模型一样"平"
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    updateCamera();
    applyViewport();

    // ---- 灯光：天光负责补暗部，主光负责方向感与阴影 ----
    // 总光强刻意压在 1.0 附近：再高颜色就会发白，丢掉"模型玩具"该有的饱和度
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
    // 改过正交视锥后必须手动刷新投影矩阵，否则阴影相机还停在默认的 ±5，
    // 表现就是"物体有造型但地上没有影子"
    sun.shadow.camera.updateProjectionMatrix();
    scene.add(sun);
    scene.add(sun.target);

    // 补一盏从背面来的冷光，勾出边缘，减少"平"的感觉
    const rim = new THREE.DirectionalLight(0xbcd6e8, 0.14);
    rim.position.set(-12, 8, -14);
    scene.add(rim);

    // ---- 世界网格：像桌游棋盘，强化"微缩模型"的观感 ----
    grid = new THREE.GridHelper(24, 24, 0x5f7479, 0x87999c);
    grid.position.y = 0.43;
    grid.material.opacity = 0.18;
    grid.material.transparent = true;
    scene.add(grid);

    global.addEventListener('resize', applyViewport);
  }

  function applyViewport() {
    const w = global.innerWidth, h = global.innerHeight;
    const aspect = w / h;
    renderer.setSize(w, h);
    const half = cam.viewSize / 2;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    camera.updateProjectionMatrix();
  }

  function updateCamera() {
    const p = cam.phi;
    const t = cam.theta;
    const r = cam.radius;
    camera.position.set(
      cam.target.x + r * Math.sin(p) * Math.sin(t),
      cam.target.y + r * Math.cos(p),
      cam.target.z + r * Math.sin(p) * Math.cos(t)
    );
    camera.lookAt(cam.target);
  }

  /* ---------------- Cannon 物理世界 ---------------- */
  function setupPhysics() {
    phys = new CANNON.World();
    phys.gravity.set(0, -14, 0);           // 略强于真实重力，微缩世界手感更好
    phys.broadphase = new CANNON.SAPBroadphase(phys);
    phys.solver.iterations = 12;
    phys.allowSleep = false;
    phys.defaultContactMaterial.friction = 0.6;
    phys.defaultContactMaterial.restitution = 0.02;

    // ---- 共享材质与接触对 ----
    // 关键：宠物与地面之间必须低摩擦，否则每步的摩擦冲量会把水平速度吃掉，
    // 表现就是"宠物在走，但每秒只挪 0.2 个单位"。道具之间保持正常摩擦。
    const matPet = new CANNON.Material('pet');
    const matTerrain = new CANNON.Material('terrain');
    const matProp = new CANNON.Material('prop');
    phys.addContactMaterial(new CANNON.ContactMaterial(matPet, matTerrain, { friction: 0.02, restitution: 0 }));
    phys.addContactMaterial(new CANNON.ContactMaterial(matPet, matProp, { friction: 0.04, restitution: 0.05 }));
    phys.addContactMaterial(new CANNON.ContactMaterial(matProp, matTerrain, { friction: 0.55, restitution: 0.08 }));
    PV.mats = { pet: matPet, terrain: matTerrain, prop: matProp };

    // 无限大的"兜底地板"，防止宠物掉出世界后再也回不来
    const floor = new CANNON.Body({ mass: 0 });
    floor.addShape(new CANNON.Plane());
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    floor.position.set(0, -1.2, 0);
    phys.addBody(floor);
  }

  /* =========================================================================
   * 世界装载
   * ====================================================================== */
  function buildWorldMenu() {
    const items = Object.keys(PV.world.SAMPLES).map((k) => ({
      id: k,
      title: PV.world.SAMPLES[k].meta.title
    }));
    ui.setWorldOptions(items, 'meadow');
  }

  function loadSample(key) {
    // 自定义世界没法从 SAMPLES 里取，就用当前这份原始数据重来一遍
    if (key === 'custom') {
      if (world && world.raw) loadData(PV.world.clone(world.raw), 'custom');
      return;
    }
    const data = PV.world.clone(PV.world.SAMPLES[key]);
    loadData(data, key);
  }

  function loadData(data, key) {
    // 换世界时收起属性检查器，避免停在上个世界的实体上
    if (ui) ui.hideInspect();
    // 卸载旧世界
    if (world) PV.world.disposeWorld(scene, phys, world);
    // 旧控制器挂的接触阴影也要一起回收，否则每换一次世界就漏一张贴图
    if (controller && controller.shadow) {
      scene.remove(controller.shadow);
      controller.shadow.geometry.dispose();
      controller.shadow.material.map.dispose();
      controller.shadow.material.dispose();
    }

    // 每个世界重置规则冷却，避免上一局的冷却影响这一局
    engine = new PV.rules.RuleEngine(PV.rules.RULES);
    explainCount = 0;

    world = PV.world.loadWorldFromJSON(scene, phys, data);

    // 天空色跟随世界数据（岩浆世界是暗的，草原是亮的）
    // 注意：scene.background 是"清屏色"，不经过 sRGB 输出编码，所以这里不转线性；
    // 而 fog 是在着色器里混合的，必须用线性值。两者处理方式不同，别搞混。
    scene.background = new THREE.Color(data.sky || '#dfe9ea');
    scene.fog.color = new THREE.Color(data.sky || '#dfe9ea').convertSRGBToLinear();

    controller = new PV.pet.PetController(world, engine, fx);
    controller.onExplain = (chain) => {
      explainCount++;
      ui.pushExplain(chain);
      ui.setStatus('ready:' + explainCount);
    };

    // 决策层：需要 world.props 与 controller，所以放在这里创建
    brain = new PV.brain.Brain(world.pet, controller, world, registry, fx);
    controller.brain = brain;

    ui.setWorldMeta(data);
    ui.setStatus('ready:0');

    // 自定义世界要在下拉框里补一个条目，否则切换器显示不出来
    if (key === 'custom') {
      let opt = ui.el.worldSelect.querySelector('option[value="custom"]');
      const title = (data.meta && data.meta.title) || '自定义世界';
      if (!opt) {
        opt = document.createElement('option');
        opt.value = 'custom';
        ui.el.worldSelect.appendChild(opt);
      }
      opt.textContent = 'AI · ' + title;
      ui.el.worldSelect.value = 'custom';
    }
  }

  /* =========================================================================
   * AI 造物：一句话 -> 华为云 MaaS -> 世界 JSON
   * 前端不持有任何密钥，只调用同源代理 /api/world
   * ====================================================================== */
  /* =========================================================================
   * AI 设计玩法：把当前世界交给模型，让它产出新的 affordance
   * ====================================================================== */
  async function aiLearn() {
    if (!world) return;
    ui.setLearnBusy(true);
    ui.setAiStatus('AI 正在为这个世界设计新玩法…', 'busy');

    try {
      const resp = await fetch('/api/affordances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ world: world.raw })
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || ('HTTP ' + resp.status));

      let added = 0;
      let skipped = 0;
      const errs = [];
      data.affordances.forEach((entry) => {
        const r = registry.add(entry, 'ai');
        if (r.ok) {
          const dup = (r.warnings || []).some((w) => w.code === 'W002');
          if (dup) skipped++; else added++;
        } else {
          errs.push(entry.name + '：' + (r.errors[0] ? r.errors[0].msg : '未通过校验'));
        }
      });

      ui.renderAudit(brain.audit());
      const tok = data.usage ? data.usage.total_tokens : '?';
      let msg = 'AI 设计了 ' + data.affordances.length + ' 条玩法，载入 ' + added + ' 条';
      if (skipped) msg += '，跳过 ' + skipped + ' 条重复';
      if (errs.length) msg += '，' + errs.length + ' 条未通过校验';
      ui.setAiStatus(msg + ' · ' + tok + ' tokens' + (errs.length ? '（' + errs[0] + '）' : ''), errs.length ? 'err' : '');
    } catch (err) {
      const m = String(err && err.message || err);
      if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
        ui.setAiStatus('连不上本地服务。请在项目目录运行：python server/petverse_server.py', 'err');
      } else {
        ui.setAiStatus('设计失败：' + m, 'err');
      }
    } finally {
      ui.setLearnBusy(false);
    }
  }

  async function aiGenerate(prompt) {
    prompt = (prompt || '').trim();
    if (!prompt) { ui.setAiStatus('先写一句你想要的世界吧', 'err'); return; }

    ui.setAiBusy(true);
    ui.setAiStatus('正在请大模型造物… 通常 10~30 秒', 'busy');
    const t0 = performance.now();

    try {
      const resp = await fetch('/api/world', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt })
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || ('HTTP ' + resp.status));

      loadData(data.world, 'custom');
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      const tok = data.usage && data.usage.total_tokens ? data.usage.total_tokens : '?';
      ui.setAiStatus('已生成《' + data.world.meta.title + '》 · ' + sec + 's · ' + tok + ' tokens', '');
      ui.el.aiPrompt.value = prompt;

      // 造完世界顺手让它学会玩：这是"动态行为扩展"的完整闭环
      await aiLearn();
    } catch (err) {
      // 最常见的两种失败：没起服务、Key 失效
      const msg = String(err && err.message || err);
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
        ui.setAiStatus('连不上本地服务。请在项目目录运行：python server/petverse_server.py', 'err');
      } else {
        ui.setAiStatus('生成失败：' + msg, 'err');
      }
    } finally {
      ui.setAiBusy(false);
    }
  }

  /* =========================================================================
   * 按文本新增物体：一句话 -> /api/objects -> 增量装配，不重建世界
   * ====================================================================== */
  async function aiAddObject(text) {
    text = (text || '').trim();
    if (!text) { ui.setAiStatus('先写一句你想添加的东西吧', 'err'); return; }
    if (!world) { ui.setAiStatus('还没有世界可以添加', 'err'); return; }

    ui.setAddObjectBusy(true);
    ui.setAiStatus('正在按描述添加物体…', 'busy');

    try {
      const resp = await fetch('/api/objects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text, world: world.raw })
      });
      const data = await resp.json();
      if (!data.ok) throw new Error(data.error || ('HTTP ' + resp.status));

      const added = PV.world.addEntities(scene, phys, world, data.objects || []);
      ui.renderAudit(brain.audit());
      const tok = data.usage && data.usage.total_tokens ? data.usage.total_tokens : '?';
      const names = (data.objects || []).map((o) => o.name).join('、');
      ui.setAiStatus('已添加 ' + added + ' 个物体：' + names + ' · ' + tok + ' tokens', '');
      ui.el.objPrompt.value = '';
    } catch (err) {
      const m = String(err && err.message || err);
      if (/Failed to fetch|NetworkError|Load failed/i.test(m)) {
        ui.setAiStatus('连不上本地服务。请在项目目录运行：python server/app.py', 'err');
      } else {
        ui.setAiStatus('添加失败：' + m, 'err');
      }
    } finally {
      ui.setAddObjectBusy(false);
    }
  }

  /* =========================================================================
   * 事件绑定
   * ====================================================================== */
  function wireEvents() {
    // ---- 世界切换 ----
    ui.el.worldSelect.addEventListener('change', (e) => {
      loadSample(e.target.value);
    });
    ui.el.btnReload.addEventListener('click', () => {
      const key = ui.el.worldSelect.value;
      loadSample(key);
    });

    // ---- JSON 抽屉 ----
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
        const data = JSON.parse(ui.getJson());
        const err = validateWorld(data);
        if (err) { ui.setStatus('invalid:' + err); alert('世界 JSON 有问题：' + err); return; }
        ui.el.worldSelect.value = 'custom';
        loadData(data, 'custom');
        ui.closeDrawer();
      } catch (ex) {
        ui.setStatus('invalid:parse');
        alert('JSON 解析失败：' + ex.message);
      }
    });

    // ---- 重置 ----
    ui.el.btnReset.addEventListener('click', () => {
      loadSample(ui.el.worldSelect.value);
    });

    // ---- AI 造物 ----
    ui.el.btnAi.addEventListener('click', () => aiGenerate(ui.el.aiPrompt.value));
    ui.el.btnLearn.addEventListener('click', () => aiLearn());
    ui.el.aiPrompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        aiGenerate(ui.el.aiPrompt.value);
      }
    });

    // ---- 按描述添加物体 ----
    ui.el.btnAddObject.addEventListener('click', () => aiAddObject(ui.el.objPrompt.value));
    ui.el.objPrompt.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        aiAddObject(ui.el.objPrompt.value);
      }
    });

    // ---- 行为审计 ----
    ui.el.btnAudit.addEventListener('click', () => {
      ui.renderAudit(brain.audit());
      ui.openAudit();
      ui.closeDrawer();
    });
    ui.el.btnAuditClose.addEventListener('click', () => ui.closeAudit());

    // ---- 侧边栏折叠 ----
    ui.el.btnSidebarToggle.addEventListener('click', () => {
      const collapsed = ui.el.sidebar.classList.toggle('collapsed');
      document.body.classList.toggle('sb-collapsed', collapsed);
      ui.el.btnSidebarToggle.textContent = collapsed ? '☰' : '×';
      ui.el.btnSidebarToggle.title = collapsed ? '展开侧边栏' : '收起侧边栏';
    });

    // ---- 属性检查器关闭 ----
    ui.el.inspectClose.addEventListener('click', () => ui.hideInspect());

    // ---- 相机/拾取交互：拖拽旋转 · 点击静物看属性 · 拎起宠物 · 滚轮缩放 · 双击复位 ----
    const dom = renderer.domElement;

    // 拾取用：屏幕坐标 -> NDC -> 正交相机发射线
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.5);
    const hitPoint = new THREE.Vector3();

    let dragging = false, lx = 0, ly = 0;
    let downX = 0, downY = 0, clickCandidate = null;
    // 抓取状态机：点击抓起/再点放下，同时兼容按住拖拽（松手放下）
    let pressActive = false, pressMode = '', pressMoved = false;
    const PRESS_MOVE = 6;   // 按下到松开的位移阈值，超过视为拖拽

    const isGrabbed = () => !!(controller && controller.grabbed);

    function castRay(clientX, clientY) {
      const rect = dom.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
    }

    /** 命中地形/静物则返回实体；宠物不在此列（单独判定，避免和抓取冲突） */
    function pickEntity(clientX, clientY) {
      if (!world) return null;
      castRay(clientX, clientY);
      const meshes = [];
      world.terrain.forEach((t) => { if (t.mesh) meshes.push(t.mesh); });
      world.props.forEach((p) => { if (p.mesh) meshes.push(p.mesh); });
      const hits = raycaster.intersectObjects(meshes, false);
      if (!hits.length) return null;
      const id = hits[0].object.userData.entityId;
      return world.entities.find((e) => e.id === id) || null;
    }

    function pickPet(clientX, clientY) {
      if (!world || !world.pet || !world.pet.mesh) return false;
      castRay(clientX, clientY);
      return raycaster.intersectObject(world.pet.mesh, true).length > 0;
    }

    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;   // 只响应左键
      downX = e.clientX; downY = e.clientY;
      pressMoved = false;
      pressActive = false;

      // 已经抓起：这次按下可能是"再点一下放下"，先记下，松开时判定
      if (isGrabbed()) {
        pressMode = 'release';
        pressActive = true;
        dom.setPointerCapture(e.pointerId);
        return;
      }

      // 未抓起：点到宠物就立即抓起（之后鼠标移动宠物跟随）
      if (pickPet(e.clientX, e.clientY)) {
        pressMode = 'grab';
        pressActive = true;
        clickCandidate = null;
        controller.grab();
        dom.style.cursor = 'grabbing';
        dom.setPointerCapture(e.pointerId);
        return;
      }

      // 其余先当作可能的拖拽；命中实体则在"点击"判定里打开检查器
      clickCandidate = pickEntity(e.clientX, e.clientY);
      dragging = true; lx = e.clientX; ly = e.clientY;
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener('pointermove', (e) => {
      // 1) 抓起中：宠物跟随鼠标，落在与悬停高度相同的水平面上
      if (isGrabbed()) {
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
      // 2) 正在旋转相机
      if (dragging) {
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        cam.theta -= dx * 0.006;
        cam.phi = Math.max(0.22, Math.min(1.42, cam.phi - dy * 0.004));
        updateCamera();
        return;
      }
      // 3) 空闲：只在悬停宠物时提示"可抓取"，属性改为点击才看
      dom.style.cursor = pickPet(e.clientX, e.clientY) ? 'grab' : 'default';
    });

    dom.addEventListener('pointerup', (e) => {
      if (isGrabbed()) {
        if (pressActive) {
          if (pressMode === 'grab') {
            // 未抓起时按下：拖拽过 → 松手放下；只是点一下 → 保持抓起
            if (pressMoved) controller.release();
          } else if (pressMode === 'release') {
            // 已抓起后：再点一下（无拖动）→ 放下；拖动 → 继续抓着调整位置
            if (!pressMoved) controller.release();
          }
        }
        pressActive = false; pressMode = '';
        dom.style.cursor = isGrabbed() ? 'grabbing' : 'default';
        dragging = false; clickCandidate = null;
        try { dom.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        return;
      }
      if (dragging) {
        // 位移很小 = 点击（而非拖拽旋转）：点击实体看属性，点空白关掉
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved < PRESS_MOVE) {
          if (clickCandidate) ui.showInspect(clickCandidate);
          else ui.hideInspect();
        }
      }
      dragging = false;
      clickCandidate = null;
      pressActive = false; pressMode = '';
      try { dom.releasePointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    });

    dom.addEventListener('pointerleave', () => {
      if (isGrabbed()) return;   // 抓起时靠 pointer capture 继续跟随
      dom.style.cursor = 'default';
    });

    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      cam.viewSize = Math.max(12, Math.min(46, cam.viewSize * (1 + e.deltaY * 0.0012)));
      applyViewport();
    }, { passive: false });
    dom.addEventListener('dblclick', () => {
      if (isGrabbed()) return;
      cam.theta = Math.PI * 0.28;
      cam.phi = 0.92;
      cam.viewSize = 26;
      updateCamera();
      applyViewport();
    });
  }

  /** 世界 JSON 的最小校验：只检查结构，不检查内容语义 */
  function validateWorld(d) {
    if (!d || typeof d !== 'object') return '不是对象';
    if (!Array.isArray(d.terrain) || d.terrain.length === 0) return '缺少 terrain 数组';
    for (let i = 0; i < d.terrain.length; i++) {
      const t = d.terrain[i];
      if (!t.id) return '第 ' + (i + 1) + ' 块地形缺少 id';
      if (!Array.isArray(t.tags)) return t.id + ' 缺少 tags';
      if (!Array.isArray(t.pos) || !Array.isArray(t.size)) return t.id + ' 缺少 pos / size';
    }
    const p = d.pet;
    if (!p || !Array.isArray(p.tags)) return '缺少 pet.tags';
    if (!Array.isArray(p.pos)) return 'pet 缺少 pos';
    return null;
  }

  /* =========================================================================
   * 主循环
   * ====================================================================== */
  function frame(now) {
    rafId = requestAnimationFrame(frame);

    let dt = (now - lastTime) / 1000;
    lastTime = now;
    if (!isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.08);   // 切标签页回来时防止时间跳跃

    // ---- 固定步长推进物理，保证不同刷新率下手感一致 ----
    accumulator += dt;
    let guard = 0;
    while (accumulator >= FIXED_STEP && guard < 5) {
      phys.step(FIXED_STEP);
      accumulator -= FIXED_STEP;
      guard++;
    }

    // 决策层先跑：它设定目标，控制器再执行移动
    if (brain) brain.update(dt);
    if (controller) controller.update(dt);
    if (world) PV.status.homeostasis(world.pet, world.ambient, dt);

    engine.tick(dt);
    fx.update(dt);

    // ---- 面板刷新节流到 8Hz，别让 DOM 拖慢渲染 ----
    if (now - lastUiUpdate > 120) {
      lastUiUpdate = now;
      if (brain) controller.report.action = brain.statusLine();
      ui.updatePet(world.pet, controller.report, world.pet.color);
    }

    renderer.render(scene, camera);
  }

  /* =========================================================================
   * 启动 + 错误兜底
   * ====================================================================== */
  global.addEventListener('error', (e) => {
    const msg = 'error:' + (e.message || 'unknown');
    const el = document.getElementById('status');
    if (el) el.textContent = msg;
    global.__PV_STATUS__ = msg;
    global.__PV_ERROR__ = e.message;
    console.error('[PetVerse]', e.error || e.message);
  });

  function boot() {
    try {
      init();
      // 自检模式：index.html?selftest=1
      // 依次把宠物放到每块地形上，跑若干帧，统计哪些规则被触发。
      // 用途：改完规则表后一键回归，答辩前也能当"系统健康检查"。
      if (/[?&]selftest=1/.test(location.search)) {
        runSelfTest();
      }
      // 行为层自检：?selftest=brain —— 不开窗口，直接把宠物丢进庭院跑 3 分钟
      if (/[?&]selftest=brain/.test(location.search)) {
        runBrainTest();
      }
    } catch (err) {
      global.__PV_STATUS__ = 'fatal:' + err.message;
      global.__PV_ERROR__ = err.message;
      const el = document.getElementById('status');
      if (el) el.textContent = 'fatal: ' + err.message;
      console.error(err);
    }
  }

  /**
   * 行为层自检：?selftest=brain
   * 把宠物丢进"午后庭院"，以固定步长模拟 180 秒，
   * 统计它选了哪些行为、被什么打断 —— 用来验证 needs + 打分 + 打断三件事。
   */
  function runBrainTest() {
    loadSample('playground');
    const dt = 1 / 30;
    const steps = 30 * 180;
    const trace = [];

    for (let i = 0; i < steps; i++) {
      brain.update(dt);
      controller.update(dt);
      phys.step(dt);
      // 每秒记一次位置，用来排查"走不过去"
      if (i % 30 === 0 && trace.length < 16) {
        const p = world.pet.body.position;
        const v = world.pet.body.velocity;
        trace.push({
          t: +(i / 30).toFixed(0), x: +p.x.toFixed(2), z: +p.z.toFixed(2),
          vz: +v.z.toFixed(2), sr: +controller.report.speedRatio.toFixed(2),
          st: controller.state, busy: controller._busy,
          act: brain.statusLine()
        });
      }
    }

    const byVerb = {};
    brain.log.forEach((l) => {
      if (l.result === 'finish') byVerb[l.verb] = (byVerb[l.verb] || 0) + 1;
    });
    const summary = {
      started: brain.stats.started,
      finished: brain.stats.finished,
      interrupted: brain.stats.interrupted,
      byVerb: byVerb,
      needs: {
        hunger: +brain.needs.hunger.toFixed(2),
        energy: +brain.needs.energy.toFixed(2),
        curiosity: +brain.needs.curiosity.toFixed(2),
        mood: +brain.needs.mood.toFixed(2)
      },
      audit: brain.audit(),
      sample: brain.log.slice(0, 14),
      trace: trace
    };
    // 先切回默认世界（loadData 会把状态栏刷成 ready），再写自检结果，否则会被覆盖
    loadSample('meadow');
    ui.setStatus('braintest:' + JSON.stringify(summary));
    global.__PV_BRAINTEST__ = summary;
  }


  function runSelfTest() {
    const results = {};
    const t0 = performance.now();

    Object.keys(PV.world.SAMPLES).forEach((key) => {
      loadSample(key);
      const fired = new Set();
      controller.onExplain = (chain) => { fired.add(chain.ruleId); };

      // 关闭巡逻，避免宠物自己走开
      controller._enter(PV.pet.STATE.IDLE, 999);

      world.terrain.forEach((t) => {
        const top = t.body.position.y + (t.size ? t.size[1] / 2 : 0);
        world.pet.body.position.set(t.body.position.x, top + 0.9, t.body.position.z);
        world.pet.body.velocity.set(0, 0, 0);
        // 注意：这里故意不清空状态，模拟"从上一块地形走过去"的真实链路
        for (let i = 0; i < 90; i++) {
          controller.update(1 / 60);
          engine.tick(1 / 60);
        }
      });
      results[key] = Array.from(fired).sort();
    });

    // 恢复到默认世界，避免自检后停在奇怪的状态
    loadSample('meadow');

    const cost = Math.round(performance.now() - t0);
    const text = JSON.stringify({ rules: results, ms: cost });
    ui.setStatus('selftest:' + text);
    global.__PV_SELFTEST__ = results;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // 给无头测试和调试用的入口
  global.PV.app = {
    get world() { return world; },
    get controller() { return controller; },
    get engine() { return engine; },
    get explainCount() { return explainCount; },
    loadSample: loadSample,
    loadJSON: (d) => loadData(d, 'custom')
  };
})(window);
