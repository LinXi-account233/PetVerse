/* =============================================================================
 * appearance.js —— 外观层（形态由标签决定，姿态交给 animation.js）
 * -----------------------------------------------------------------------------
 * 宠物不是"猫的模型"或"史的模型"，它是 [furry, warm_blooded, quadruped]
 * 这组标签渲染出来的结果。换一组标签，外观自己就变了：
 *
 *   quadruped -> 四足方块身体 + 四条腿 + 可转动的头
 *   blob      -> 不定形球体（没有腿和头，靠压扁/回弹表现情绪）
 *   furry     -> 高粗糙度毛毡质感 + 耳朵
 *   machine   -> 高金属度 + 发光眼 + 天线
 *   liquid    -> 半透明胶质
 *
 * 这里只负责"长出什么零件"，以及把颜色交给状态系统。
 * "怎么动"全部在 animation.js —— 两者解耦，加动作不用改这个文件。
 * ========================================================================== */
(function (global) {
  'use strict';

  // Three r128 不会自动把 sRGB 十六进制色转成线性空间，
  // 不手动转的话，渲染出来会整体偏白偏灰（这也是很多 r128 项目"颜色不对"的根因）
  const C = (hex) => new THREE.Color(hex).convertSRGBToLinear();

  /** 根据标签推导材质参数，纯查表，没有任何实体名判断 */
  function materialFor(tags, baseColor) {
    const mat = new THREE.MeshStandardMaterial({
      color: C(baseColor),
      roughness: 0.9,
      metalness: 0.05
    });
    if (tags.has('machine')) {            // 机械体：金属感 + 冷色
      mat.roughness = 0.35;
      mat.metalness = 0.85;
    } else if (tags.has('liquid')) {      // 液体生物：半透明
      mat.roughness = 0.15;
      mat.transparent = true;
      mat.opacity = 0.86;
    } else if (tags.has('furry')) {       // 毛皮：高粗糙度
      mat.roughness = 0.98;
      mat.metalness = 0.0;
    }
    return mat;
  }

  /**
   * 构建宠物外形。
   * 返回 { root, pivot, parts, materials, update(dt, opts) }
   * parts 暴露给动画层：{ pivot, body, head, legs, tail }
   */
  function buildPet(entity) {
    const tags = entity.tags;
    const baseColor = entity.color;
    const root = new THREE.Group();
    root.name = 'pet-' + entity.id;
    root.scale.setScalar(1.18);   // 微缩世界里宠物太小会看不清动作，统一放大一点

    // pivot 是"身体的支点"：所有姿态动画都作用在它上面，不影响物理位置
    const pivot = new THREE.Group();
    root.add(pivot);

    const bodyMat = materialFor(tags, baseColor);
    const materials = [bodyMat];
    const legs = [];
    let bodyMesh = null;
    let headGroup = null;
    let tail = null;

    const isBlob = tags.has('blob');
    const isQuad = tags.has('quadruped');
    const isFurry = tags.has('furry');
    const isMachine = tags.has('machine');

    if (isBlob) {
      /* ---------- 不定形体：压低的大球 ---------- */
      const geo = new THREE.SphereGeometry(0.52, 24, 18);
      bodyMesh = new THREE.Mesh(geo, bodyMat);
      bodyMesh.scale.set(1.05, 0.82, 1.05);
      bodyMesh.position.y = 0.42;
      pivot.add(bodyMesh);
    } else {
      /* ---------- 立方体躯干（四足或直立） ---------- */
      const bodyGeo = new THREE.BoxGeometry(0.86, 0.66, 1.1);
      bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.position.y = 0.5;
      pivot.add(bodyMesh);

      // 头做成一个独立 Group，方便整体俯仰/转头；眼睛和耳朵挂在它下面
      headGroup = new THREE.Group();
      headGroup.position.set(0, 0.78, 0.62);
      pivot.add(headGroup);

      const headMat = materialFor(tags, baseColor).clone();
      headMat.color.offsetHSL(0, 0, 0.06);
      materials.push(headMat);
      const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.54, 0.5), headMat);
      headGroup.add(headMesh);

      // 眼睛（机械体是发光的）
      const eyeMat = new THREE.MeshStandardMaterial({
        color: isMachine ? 0x66f0ff : 0x252a2e,
        emissive: isMachine ? 0x2299bb : 0x000000,
        emissiveIntensity: isMachine ? 1.4 : 0,
        roughness: 0.3
      });
      materials.push(eyeMat);
      [-0.16, 0.16].forEach((x) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), eyeMat);
        eye.position.set(x, 0.06, 0.25);
        headGroup.add(eye);
      });

      // 两只耳朵（毛皮生物的标志）
      if (isFurry) {
        const earMat = bodyMat.clone();
        earMat.color.offsetHSL(0, 0, -0.04);
        materials.push(earMat);
        [-0.19, 0.19].forEach((x) => {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4), earMat);
          ear.position.set(x, 0.34, -0.02);
          ear.rotation.z = x > 0 ? -0.18 : 0.18;
          headGroup.add(ear);
        });
      }

      if (isQuad) {
        // 四条腿，走动时摆动
        const legMat = bodyMat.clone();
        legMat.color.offsetHSL(0, 0, -0.08);
        materials.push(legMat);
        const legGeo = new THREE.BoxGeometry(0.17, 0.42, 0.17);
        [[-0.3, 0.42], [0.3, 0.42], [-0.3, -0.36], [0.3, -0.36]].forEach((p, i) => {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(p[0], 0.21, p[1]);
          leg.userData.phase = i * Math.PI / 2;   // 四条腿错开相位
          pivot.add(leg);
          legs.push(leg);
        });
      }

      // 尾巴
      const tailMat = bodyMat.clone();
      tailMat.color.offsetHSL(0, 0, -0.04);
      materials.push(tailMat);
      tail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.42), tailMat);
      tail.position.set(0, 0.62, -0.72);
      tail.rotation.x = 0.4;
      pivot.add(tail);

      if (isMachine) {
        // 天线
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
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });

    /* ---------------- 姿态层 ---------------- */
    const parts = { pivot: pivot, body: bodyMesh, head: headGroup, legs: legs, tail: tail };
    const anim = new global.PV.animation.Animation(parts);

    const baseColors = materials.map((m) => m.color.clone());
    const tmpColor = new THREE.Color();
    let clock = 0;

    /**
     * 每帧更新。
     * opts: { verb, moving, speedRatio, visual }
     *   verb      —— 决策层给的动作原语（sniff / push / sit ...）
     *   visual    —— 状态系统给的颜色/抖动指令
     * 本函数只做三件事：切动词、贴颜色、叠加抖动。
     */
    function update(dt, opts) {
      clock += dt;
      const vis = opts.visual || { tint: null, wobble: 0, particles: [] };

      // 1) 动词：有明确动作就用它，否则走路/发呆
      const verb = opts.verb || (opts.moving ? 'walk' : 'idle');
      anim.play(verb);
      anim.update(dt, { speedRatio: opts.speedRatio, moving: opts.moving });

      // 2) 状态抖动叠加在姿态之上（失温、短路会抖得厉害）
      if (vis.wobble > 0) {
        const f = 14 + vis.wobble * 6;
        pivot.rotation.z += Math.sin(clock * f) * 0.035 * vis.wobble;
        pivot.rotation.x += Math.cos(clock * f * 0.8) * 0.02 * vis.wobble;
      }

      // 3) 颜色：所有材质向状态色靠拢
      if (vis.tint != null) {
        tmpColor.set(vis.tint).convertSRGBToLinear();
        materials.forEach((m, i) => {
          m.color.copy(baseColors[i]).lerp(tmpColor, 0.55);
        });
      } else {
        materials.forEach((m, i) => m.color.lerp(baseColors[i], 0.12));
      }
    }

    return { root: root, pivot: pivot, parts: parts, materials: materials, anim: anim, update: update };
  }

  global.PV.appearance = { buildPet, materialFor };
})(window);
