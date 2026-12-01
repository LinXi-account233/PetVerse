/* =============================================================================
 * world.js —— 世界装配层（PetVerse 的"数据入口"）
 * -----------------------------------------------------------------------------
 * 这是整个系统唯一接受外部数据的地方：
 *
 *     loadWorldFromJSON(worldData)
 *
 * 大模型只需要产出这种结构的 JSON，前端就能生成一整个世界。
 * 注意 JSON 里 **没有** "这是一只猫" 这种话，只有标签；
 * 也没有任何渲染分支 —— 颜色要么来自 JSON 的 color 字段，
 * 要么由 appearance.js 按标签推导。
 * ========================================================================== */
(function (global) {
  'use strict';

  const T = global.PV.tags;

  /** 物理材质：优先用 main.js 建好的共享材质，保证接触对配置生效 */
  function matFor(kind, fallback) {
    if (global.PV.mats && global.PV.mats[kind]) return global.PV.mats[kind];
    return new CANNON.Material(fallback);
  }

  /* ---------------------------------------------------------------------------
   * 内置样例世界：换一份 JSON 就是一个新世界
   * ------------------------------------------------------------------------ */
  const SAMPLES = {
    meadow: {
      meta: {
        title: '朝露草原',
        story: '一只毛茸茸的小兽在晨露未干的草原上巡逻。它不知道的是：踩进浅塘会湿透，湿透的毛皮会失温，而湿漉漉的脚印会让金属甲板悄悄生锈。',
        tags: ['基线场景', 'R01 浸湿', 'R02 失温', 'R05 锈蚀']
      },
      sky: '#cfe0d8',
      ambient: { temperature: 22 },
      terrain: [
        { id: 'grass', name: '草原', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#a9cc72', tags: ['solid', 'plant', 'warm'] },
        { id: 'pond', name: '浅塘', pos: [5, 0.3, 3], size: [7, 0.6, 7], color: '#7fb6d6', tags: ['liquid', 'cold', 'smooth'] },
        { id: 'plate', name: '金属甲板', pos: [-5.5, 0.24, -3.5], size: [6, 0.48, 4], color: '#9aa4ad', tags: ['solid', 'metal', 'conductive'] }
      ],
      pet: {
        id: 'pet', name: '团子', pos: [0, 1.4, 0],
        tags: ['furry', 'warm_blooded', 'quadruped', 'flammable'],
        color: '#f0b070'
      }
    },

    elements: {
      meta: {
        title: '元素之隙',
        story: '一只由低温胶质构成的史莱姆，遇见一池熔岩。它身上没有写"会沸腾"，熔岩上也没有写"能让别人沸腾"——是 R08 在两者相遇的瞬间推演出了相变。',
        tags: ['组合爆炸', 'R08 沸腾', 'R07 迟钝', 'R10 冻结']
      },
      sky: '#3b3437',
      ambient: { temperature: 40 },
      terrain: [
        { id: 'basalt', name: '玄武岩台', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#5b5560', tags: ['solid', 'mineral', 'hot'] },
        { id: 'lava', name: '熔岩池', pos: [5, 0.34, 3], size: [8, 0.68, 8], color: '#e8663c', tags: ['liquid', 'hot'] },
        { id: 'ice', name: '冰面', pos: [-5.5, 0.3, -3], size: [7, 0.6, 7], color: '#cfe9f4', tags: ['solid', 'cold', 'smooth'] }
      ],
      pet: {
        id: 'pet', name: '霜霜', pos: [0, 1.4, 0],
        tags: ['liquid', 'cold', 'cold_blooded', 'blob'],
        color: '#9fd8e8'
      }
    },

    factory: {
      meta: {
        title: '锈蚀工厂',
        story: '一台仍在执行为宠物设计的巡逻程序的侦察单元。它巡逻的路线穿过一片积水和裸露的金属甲板——对机械体来说，这两样东西的含义与对毛皮动物完全不同。',
        tags: ['同一套规则', 'R06 短路', 'R05 锈蚀']
      },
      sky: '#cdd6dc',
      ambient: { temperature: 18 },
      terrain: [
        { id: 'floor', name: '水泥地', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#9b9992', tags: ['solid', 'mineral', 'warm'] },
        { id: 'water', name: '积水', pos: [4.5, 0.3, 3.5], size: [7, 0.6, 6], color: '#7c9fb4', tags: ['liquid', 'cold'] },
        { id: 'deck', name: '金属甲板', pos: [-4.5, 0.28, -3.5], size: [8, 0.56, 5], color: '#8d949b', tags: ['solid', 'metal', 'conductive'] }
      ],
      pet: {
        id: 'pet', name: '侦察单元 S-07', pos: [0, 1.4, 0],
        tags: ['machine', 'conductive', 'quadruped'],
        color: '#c8ced4'
      }
    },

    /* 静物交互场景：验证"行为表 + 动机"整套机制 */
    playground: {
      meta: {
        title: '午后庭院',
        story: '一块石头、两簇野花、一只皮球和半截原木。没有人告诉它该玩什么——好奇、饥饿和体力各自在打分，它只是选了分数最高的那件事。',
        tags: ['静物交互', '行为打分', '自主选择']
      },
      sky: '#dbe8de',
      ambient: { temperature: 24 },
      terrain: [
        { id: 'lawn', name: '草坪', pos: [0, 0.2, 0], size: [24, 0.4, 24], color: '#a9cc72', tags: ['solid', 'plant', 'warm'] }
      ],
      props: [
        { id: 'rock1', name: '河卵石', pos: [3.2, 0.55, 2.2], size: [0.9, 0.7, 0.8], color: '#9aa4ad',
          tags: ['solid', 'mineral', 'rough', 'heavy', 'flat'] },
        { id: 'flower1', name: '野雏菊', pos: [-3.2, 0.45, 2.0], size: [0.5, 0.5, 0.5], color: '#f4d35e',
          tags: ['plant', 'fragrant', 'colorful', 'edible', 'soft'] },
        { id: 'flower2', name: '小雏菊', pos: [-3.9, 0.45, 2.8], size: [0.45, 0.45, 0.45], color: '#f7e07a',
          tags: ['plant', 'fragrant', 'colorful', 'edible', 'soft'] },
        { id: 'ball1', name: '皮球', pos: [0.2, 0.45, -3.2], size: [0.55, 0.55, 0.55], color: '#e8663c',
          tags: ['round', 'rollable', 'light'] },
        { id: 'log1', name: '倒下的原木', pos: [-4.4, 0.5, -3.0], size: [2.6, 0.5, 0.55], color: '#8a6a4f',
          tags: ['solid', 'plant', 'flat', 'heavy'] }
      ],
      pet: {
        id: 'pet', name: '团子', pos: [0, 1.3, 0],
        tags: ['furry', 'warm_blooded', 'quadruped', 'herbivore'],
        color: '#f0b070'
      }
    }
  };

  /**
   * 把一个实体（地形块 / 静物 / 宠物）的通用字段整理出来。
   * 这里不出现任何具体物体，只有"标签 + 数值 + 几何"。
   */
  function makeEntity(def, kind) {
    const tags = new T.TagSet(def.tags || []);
    return {
      id: def.id,
      name: def.name || def.id,
      kind: kind,
      tags: tags,
      stats: {
        temperature: (def.stats && def.stats.temperature) || 20,
        moisture: (def.stats && def.stats.moisture) || 0,
        integrity: 1
      },
      color: def.color || '#cccccc',
      mesh: null,
      body: null,
      board: new global.PV.status.StatusBoard(null)
    };
  }

  /**
   * 世界装配核心。为每个地形块生成 Mesh + 静态刚体，
   * 把标签注入 mesh.userData 与 body.userData 两条链路，
   * 让"渲染"和"物理"都能顺着 id 找回语义。
   */
  function loadWorldFromJSON(scene, physWorld, data) {
    const group = new THREE.Group();
    group.name = 'world';

    const entities = [];
    const terrain = [];
    const props = [];

    // ---------- 1. 地形 ----------
    (data.terrain || []).forEach((def) => {
      const e = makeEntity(def, 'terrain');
      const size = def.size || [1, 1, 1];
      const geo = new THREE.BoxGeometry(size[0], size[1], size[2]);

      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(e.color).convertSRGBToLinear(),
        roughness: 0.86,
        metalness: e.tags.has('metal') ? 0.45 : 0.05,
        flatShading: false
      });
      // 液体：半透明 + 轻微自发光，视觉上"能淹进去"
      if (e.tags.has('liquid')) {
        mat.transparent = true;
        mat.opacity = 0.82;
        mat.roughness = 0.25;
        // 高温液体（熔岩）额外发光，这样它自己就是场景里的光源感
        const glow = e.tags.has('hot') ? 0.55 : 0.18;
        mat.emissive = new THREE.Color(e.color).convertSRGBToLinear().multiplyScalar(glow);
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.pos[0], def.pos[1], def.pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.entityId = e.id;
      mesh.userData.tags = e.tags.list();
      group.add(mesh);

      // 物理：静态盒子
      const shape = new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2));
      const body = new CANNON.Body({ mass: 0, material: matFor('terrain', 'terrain') });
      body.addShape(shape);
      body.position.set(def.pos[0], def.pos[1], def.pos[2]);
      body.userData = { entityId: e.id };
      physWorld.addBody(body);

      e.mesh = mesh;
      e.body = body;
      e.size = size;
      e.board.entity = e;
      e.board.onChange = () => applyEntityVisual(e);

      entities.push(e);
      terrain.push(e);
    });

    // ---------- 2. 静物（可被宠物玩的东西）----------
    // 用真实物理体：宠物走过去撞它，它真的会被推动

    // 静物的 pos.y 是"中心高度"，但数据（尤其 AI 生成的）经常直接给地面高度，
    // 结果半个物体陷进地里、或与地面共面闪烁。这里按落点最高地形顶面把静物"扶正"。
    function terrainTopAt(x, z) {
      let top = -Infinity;
      terrain.forEach((t) => {
        const p = t.mesh.position;
        const s = t.size;
        if (Math.abs(x - p.x) <= s[0] / 2 && Math.abs(z - p.z) <= s[2] / 2) {
          top = Math.max(top, p.y + s[1] / 2);
        }
      });
      return top;
    }

    (data.props || []).forEach((def) => {
      const e = makeEntity(def, 'prop');
      const size = def.size || [0.6, 0.6, 0.6];
      // 圆的东西画成球、物理也用球；其余用方块
      const isRound = e.tags.has('round') || e.tags.has('rollable');
      const geo = isRound
        ? new THREE.SphereGeometry(size[0] / 2, 20, 14)
        : new THREE.BoxGeometry(size[0], size[1], size[2]);
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(e.color).convertSRGBToLinear(),
        roughness: e.tags.has('metal') ? 0.45 : 0.85,
        metalness: e.tags.has('metal') ? 0.6 : 0.05
      });
      if (e.tags.has('plant')) mat.roughness = 0.7;

      // 中心高度至少放到"地面顶面 + 自身半高 + 一点缝隙"，避免陷入/共面闪烁
      const halfH = isRound ? size[0] / 2 : size[1] / 2;
      const groundTop = terrainTopAt(def.pos[0], def.pos[2]);
      const hasGround = isFinite(groundTop);
      const minY = hasGround ? groundTop + halfH + 0.02 : -Infinity;
      const centerY = (hasGround && def.pos[1] < minY) ? minY : def.pos[1];

      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.pos[0], centerY, def.pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.entityId = e.id;
      mesh.userData.tags = e.tags.list();
      group.add(mesh);

      // 质量按体积估算：重的石头推起来费劲，轻的花一碰就倒
      const mass = def.mass !== undefined ? def.mass : Math.max(0.2, size[0] * size[1] * size[2] * 3);
      const body = new CANNON.Body({
        mass: mass,
        material: matFor('prop', 'prop'),
        linearDamping: 0.45,
        angularDamping: 0.5
      });
      body.addShape(isRound
        ? new CANNON.Sphere(size[0] / 2)
        : new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)));
      body.position.set(def.pos[0], centerY, def.pos[2]);
      body.userData = { entityId: e.id, kind: 'prop' };
      physWorld.addBody(body);

      e.mesh = mesh;
      e.body = body;
      e.size = size;
      e.board.entity = e;
      e.board.onChange = () => applyEntityVisual(e);

      entities.push(e);
      props.push(e);
    });

    // ---------- 3. 宠物 ----------
    const petDef = data.pet || { id: 'pet', name: '宠物', tags: ['furry'], pos: [0, 1.4, 0] };
    const pet = makeEntity(petDef, 'pet');
    pet.tags.addAll(petDef.tags || []);

    // 能力标签：优先用 JSON 显式声明的 caps，否则由体质标签推导
    const explicitCaps = Array.isArray(petDef.caps) ? petDef.caps : null;
    pet.tags.addAll(explicitCaps || T.deriveCaps(pet.tags));
    pet.capsSource = explicitCaps ? 'explicit' : 'derived';
    pet.needsInit = petDef.needs || null;

    pet.appearance = global.PV.appearance.buildPet(pet);
    group.add(pet.appearance.root);
    pet.mesh = pet.appearance.root;
    pet.mesh.position.set(petDef.pos[0], petDef.pos[1], petDef.pos[2]);

    // 宠物的物理体：用球体最稳，位置由物理引擎驱动
    const petBody = new CANNON.Body({
      mass: 1.2,
      material: matFor('pet', 'pet'),
      fixedRotation: true,
      linearDamping: 0.62,
      angularDamping: 1
    });
    petBody.addShape(new CANNON.Sphere(0.42));
    petBody.position.set(petDef.pos[0], petDef.pos[1], petDef.pos[2]);
    petBody.userData = { entityId: pet.id, kind: 'pet' };
    physWorld.addBody(petBody);
    pet.body = petBody;
    pet.board.entity = pet;
    pet.board.onChange = () => { /* 宠物的视觉由主循环统一刷新，这里留空 */ };

    entities.push(pet);
    scene.add(group);

    return {
      /** 原始数据留着，JSON 抽屉要显示它 */
      raw: data,
      group: group,
      entities: entities,
      terrain: terrain,
      props: props,
      pet: pet,
      ambient: Object.assign({ temperature: 22 }, data.ambient || {})
    };
  }

  /* -------------------------------------------------------------------------
   * 运行期增量装配：用户按描述新增物体时，不重建整个世界，只把新实体加进来。
   * 逻辑与 loadWorldFromJSON 保持一致（同样的材质 / 物理 / 静物扶正），
   * 所以"生成的物体"和"后加的物体"行为完全一致。
   * ---------------------------------------------------------------------- */
  function addEntities(scene, physWorld, world, defs) {
    if (!world || !Array.isArray(defs) || !defs.length) return 0;
    const group = world.group;
    let added = 0;

    // 当前世界某坐标上方最高的地形顶面（用于把静物扶正到地面上）
    function topAt(x, z) {
      let top = -Infinity;
      world.terrain.forEach((t) => {
        const p = t.mesh.position;
        const s = t.size;
        if (Math.abs(x - p.x) <= s[0] / 2 && Math.abs(z - p.z) <= s[2] / 2) {
          top = Math.max(top, p.y + s[1] / 2);
        }
      });
      return top;
    }

    defs.forEach((raw) => {
      if (!raw || !Array.isArray(raw.tags) || !raw.tags.length) return;
      const kind = raw.kind === 'terrain' ? 'terrain' : 'prop';

      // id 去重，避免与现有实体冲突
      let id = String(raw.id || (kind + '_new'));
      const used = new Set(world.entities.map((e) => e.id));
      while (used.has(id)) id += '_2';
      const def = Object.assign({}, raw, { id: id });

      const e = makeEntity(def, kind);
      const size = def.size || (kind === 'terrain' ? [4, 0.4, 4] : [0.6, 0.6, 0.6]);
      let geo, mat, mesh, body, centerY;
      let isRound = false;

      if (kind === 'terrain') {
        geo = new THREE.BoxGeometry(size[0], size[1], size[2]);
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(e.color).convertSRGBToLinear(),
          roughness: 0.86,
          metalness: e.tags.has('metal') ? 0.45 : 0.05,
          flatShading: false
        });
        if (e.tags.has('liquid')) {
          mat.transparent = true;
          mat.opacity = 0.82;
          mat.roughness = 0.25;
          mat.emissive = new THREE.Color(e.color).convertSRGBToLinear()
            .multiplyScalar(e.tags.has('hot') ? 0.55 : 0.18);
        }
        centerY = def.pos[1];
      } else {
        isRound = e.tags.has('round') || e.tags.has('rollable');
        geo = isRound
          ? new THREE.SphereGeometry(size[0] / 2, 20, 14)
          : new THREE.BoxGeometry(size[0], size[1], size[2]);
        mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(e.color).convertSRGBToLinear(),
          roughness: e.tags.has('metal') ? 0.45 : 0.85,
          metalness: e.tags.has('metal') ? 0.6 : 0.05
        });
        if (e.tags.has('plant')) mat.roughness = 0.7;
        const halfH = isRound ? size[0] / 2 : size[1] / 2;
        const gt = topAt(def.pos[0], def.pos[2]);
        const hasGround = isFinite(gt);
        const minY = hasGround ? gt + halfH + 0.02 : -Infinity;
        centerY = (hasGround && def.pos[1] < minY) ? minY : def.pos[1];
      }

      mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(def.pos[0], centerY, def.pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.entityId = e.id;
      mesh.userData.tags = e.tags.list();
      group.add(mesh);

      if (kind === 'terrain') {
        body = new CANNON.Body({ mass: 0, material: matFor('terrain', 'terrain') });
        body.addShape(new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)));
        body.userData = { entityId: e.id };
      } else {
        const mass = def.mass !== undefined ? def.mass : Math.max(0.2, size[0] * size[1] * size[2] * 3);
        body = new CANNON.Body({
          mass: mass,
          material: matFor('prop', 'prop'),
          linearDamping: 0.45,
          angularDamping: 0.5
        });
        body.addShape(isRound
          ? new CANNON.Sphere(size[0] / 2)
          : new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)));
        body.userData = { entityId: e.id, kind: 'prop' };
      }
      body.position.set(def.pos[0], centerY, def.pos[2]);
      physWorld.addBody(body);

      e.mesh = mesh;
      e.body = body;
      e.size = size;
      e.board.entity = e;
      e.board.onChange = () => applyEntityVisual(e);

      world.entities.push(e);
      if (kind === 'terrain') world.terrain.push(e); else world.props.push(e);

      // 同步原始数据：JSON 抽屉、存档、后续"设计玩法"都要能看到新物体
      if (world.raw) {
        const bucket = kind === 'terrain' ? 'terrain' : 'props';
        if (!Array.isArray(world.raw[bucket])) world.raw[bucket] = [];
        world.raw[bucket].push(def);
      }
      added++;
    });
    return added;
  }

  /**
   * 状态变化后刷新实体外观。
   * 只读 visual.tint —— 不认识任何状态名。
   */
  function applyEntityVisual(entity) {
    if (!entity.mesh) return;
    const v = entity.board.visual();
    const mat = entity.mesh.material;
    if (!mat || !mat.color) return;
    if (!entity._baseColor) entity._baseColor = mat.color.clone();
    if (v.tint != null) {
      mat.color.copy(entity._baseColor).lerp(new THREE.Color(v.tint).convertSRGBToLinear(), 0.72);
    } else {
      mat.color.copy(entity._baseColor);
    }
  }

  /** 卸载旧世界：几何体、材质、刚体全部回收 */
  function disposeWorld(scene, physWorld, world) {
    if (!world) return;
    scene.remove(world.group);
    world.entities.forEach((e) => {
      if (e.body) physWorld.removeBody(e.body);
      if (e.mesh) {
        e.mesh.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
      }
    });
  }

  global.PV.world = {
    SAMPLES: SAMPLES,
    loadWorldFromJSON: loadWorldFromJSON,
    addEntities: addEntities,
    disposeWorld: disposeWorld,
    applyEntityVisual: applyEntityVisual,
    makeEntity: makeEntity,
    clone: (o) => JSON.parse(JSON.stringify(o))
  };
})(window);
