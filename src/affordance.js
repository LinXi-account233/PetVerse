/* =============================================================================
 * affordance.js —— 行为表 + 校验器
 * -----------------------------------------------------------------------------
 * 一条 affordance（可供性行为）= 宠物满足什么条件 × 目标满足什么条件
 *                                → 做什么动作 → 产生什么效果
 *
 * 这里放三样东西：
 *   1. BUILTIN：内置行为（纯数据，不含任何物种名）
 *   2. validate()：结构 + 语义校验（对应 docs/affordance-schema.md 的 S01~S13）
 *   3. Registry：运行时行为表，支持热加载、按来源覆盖、卸载
 *
 * 关键约束：AI 只能组合动词与效果，不能发明动词，也不能永久改物体标签。
 * ========================================================================== */
(function (global) {
  'use strict';

  const T = global.PV.tags;

  /* ---------------------------------------------------------------------------
   * 动词白名单：必须在动画注册表里，否则走兜底动画
   * ------------------------------------------------------------------------ */
  const VERBS = ['idle', 'approach', 'circle', 'sniff', 'push', 'paw', 'sit', 'rear', 'chase', 'nibble', 'celebrate', 'flee'];

  const NEED_KEYS = ['hunger', 'curiosity', 'energy', 'mood'];

  const VFX_IDS = ['drip', 'steam', 'flame', 'ember', 'spark', 'smoke', 'frost', 'ripple', 'dust', 'petal'];

  /* ---------------------------------------------------------------------------
   * 内置行为
   * 所有标签都写短名，TagSet 会自动补维度前缀（paws -> cap:paws）
   * ------------------------------------------------------------------------ */
  const BUILTIN = [
    {
      id: 'builtin_admire_flower',
      name: '赏花',
      verb: 'sniff',
      requires: { self: ['eyes'], target: ['fragrant', 'colorful'] },
      select: { kinds: ['prop'], range: 1.9 },
      drive: { curiosity: 1.0, mood: 0.5 },
      timing: { duration: 2.6, cooldown: 15, priority: 0, interruptible: true },
      effects: [
        { target: 'self', kind: 'needs', needs: { curiosity: -0.35, mood: 0.18 } },
        { target: 'target', kind: 'status', status: {
            id: 'visited', label: '被探望', tags: ['state:visited'], duration: 30,
            visual: { wobble: 0.6 } } },
        { target: 'target', kind: 'vfx', vfx: 'petal', scale: 0.6 }
      ],
      why: '花香与色彩会诱发嗅探，这是探索行为的一种',
      source: 'builtin'
    },
    {
      id: 'builtin_push_rock',
      name: '推石头',
      verb: 'push',
      requires: { self: ['paws'], target: ['heavy', 'solid'] },
      select: { kinds: ['prop'], range: 2.2 },
      drive: { curiosity: 1.2, mood: 0.3 },
      timing: { duration: 1.8, cooldown: 8, priority: 0, interruptible: true },
      cost: { energy: 0.03 },
      effects: [
        { target: 'target', kind: 'physics', impulse: [0, 0, -1.6] },
        { target: 'self', kind: 'needs', needs: { curiosity: -0.3, mood: 0.05, energy: -0.01 } },
        { target: 'target', kind: 'vfx', vfx: 'dust', scale: 0.8 }
      ],
      why: '四足动物会用前爪拨弄有重量的固体',
      source: 'builtin'
    },
    {
      id: 'builtin_sit_rock',
      name: '趴下歇脚',
      verb: 'sit',
      requires: { self: ['quadruped'], target: ['flat'] },
      select: { kinds: ['prop', 'terrain'], range: 2.6 },
      drive: { energy: 1.4 },
      timing: { duration: 6, cooldown: 30, priority: 0, interruptible: true },
      cost: { energy: 0 },
      effects: [
        { target: 'self', kind: 'needs', needs: { energy: 0.3, mood: 0.05 } }
      ],
      why: '体力见底时会寻找平整表面休息',
      source: 'builtin'
    },
    {
      id: 'builtin_chase_ball',
      name: '追球',
      verb: 'chase',
      requires: { self: ['quadruped'], target: ['rollable'] },
      select: { kinds: ['prop'], range: 3.6 },
      drive: { curiosity: 1.15 },
      timing: { duration: 3.2, cooldown: 10, priority: 0, interruptible: true },
      cost: { energy: 0.05 },
      effects: [
        { target: 'self', kind: 'needs', needs: { curiosity: -0.4, mood: 0.22, energy: -0.03 } }
      ],
      why: '会滚动的东西触发追逐本能',
      source: 'builtin'
    },
    {
      id: 'builtin_nibble_flower',
      name: '啃花',
      verb: 'nibble',
      requires: { self: ['herbivore', 'mouth'], target: ['edible'] },
      select: { kinds: ['prop'], range: 1.7 },
      drive: { hunger: 1.6 },
      timing: { duration: 2.2, cooldown: 20, priority: 1, interruptible: false },
      effects: [
        { target: 'self', kind: 'needs', needs: { hunger: -0.45, mood: 0.05 } },
        // 这一条是"永久改变物体"：花被吃掉了。只允许 builtin / user 使用
        { target: 'target', kind: 'tags', remove: ['edible', 'colorful'], add: ['withered'] }
      ],
      why: '食草动物见到可食用植物会啃食，植物随之枯萎',
      source: 'builtin'
    }
  ];

  /* ---------------------------------------------------------------------------
   * 校验器
   * 返回 { ok, errors:[{code,msg}], warnings:[{code,msg}] }
   * ------------------------------------------------------------------------ */
  function validate(entry, ctx) {
    const errors = [];
    const warnings = [];
    const E = (code, msg) => errors.push({ code: code, msg: msg });
    const W = (code, msg) => warnings.push({ code: code, msg: msg });

    // 标签既允许短名（fragrant），也允许带维度前缀（state:visited）
    const TAG_RE = /^[a-z][a-z0-9_]*(:[a-z][a-z0-9_]*)?$/;
    const isTagList = (v) => Array.isArray(v) && v.length > 0 && v.every((t) => typeof t === 'string' && TAG_RE.test(t));

    // ---- 结构：必填字段 ----
    ['id', 'name', 'verb', 'requires', 'drive', 'timing', 'effects'].forEach((k) => {
      if (entry[k] === undefined || entry[k] === null) E('A001', '缺少必填字段 ' + k);
    });
    if (errors.length) return { ok: false, errors: errors, warnings: warnings };

    // ---- S01 动词白名单 ----
    if (VERBS.indexOf(entry.verb) < 0) E('A003', '动词不在白名单：' + entry.verb);

    // ---- id 格式 ----
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(entry.id)) E('A001', 'id 格式非法：' + entry.id);

    // ---- A010 requires 不能全空 ----
    const r = entry.requires || {};
    const groups = [r.self, r.selfNone, r.target, r.targetNone].filter(Boolean);
    if (!groups.length) E('A010', 'requires 全空，等于对任何东西都做');
    ['self', 'selfNone', 'target', 'targetNone'].forEach((k) => {
      if (r[k] !== undefined && !isTagList(r[k])) E('A011', 'requires.' + k + ' 不是合法标签数组');
    });

    // ---- A012 标签是否在词表 ----
    ['self', 'selfNone', 'target', 'targetNone'].forEach((k) => {
      (r[k] || []).forEach((tag) => {
        if (!T.VOCAB[T.shortName(T.normalize(tag))]) W('A012', '未登记标签：' + tag + '（会被收进 custom 维度，可能永远匹配不到）');
      });
    });

    // ---- A020 drive 至少一项 > 0 ----
    const drive = entry.drive || {};
    let driveSum = 0;
    Object.keys(drive).forEach((k) => {
      if (NEED_KEYS.indexOf(k) < 0) E('A020', 'drive 里有未知需求键：' + k);
      else driveSum += Math.max(0, drive[k] || 0);
    });
    if (driveSum <= 0) E('A020', 'drive 全为 0，这条行为永远不会被选中');

    // ---- A030 duration 越界 ----
    const tm = entry.timing || {};
    const dur = tm.duration;
    if (typeof dur !== 'number' || dur < 0.2 || dur > 30) E('A030', 'duration 必须在 0.2~30 之间');

    // ---- A031 cooldown >= duration ----
    const cd = tm.cooldown === undefined ? 0 : tm.cooldown;
    if (typeof cd !== 'number' || cd < 0) E('A031', 'cooldown 非法');
    else if (cd < dur) E('A031', 'cooldown(' + cd + ') 小于 duration(' + dur + ')，行为会重叠');

    // ---- A032 range 越界 ----
    const sel = entry.select || {};
    if (sel.range !== undefined && (sel.range < 0.5 || sel.range > 8)) E('A032', 'range 必须 0.5~8');

    // ---- A040 effects 非空 ----
    if (!Array.isArray(entry.effects) || entry.effects.length === 0) E('A040', 'effects 为空');
    if (errors.length) return { ok: false, errors: errors, warnings: warnings };

    const kindsSeen = {};
    entry.effects.forEach((eff, i) => {
      const where = 'effects[' + i + ']';

      // A041 效果类型
      const KINDS = ['needs', 'status', 'tags', 'physics', 'vfx'];
      if (KINDS.indexOf(eff.kind) < 0) { E('A041', where + ' 未知效果类型 ' + eff.kind); return; }
      if (['self', 'target', 'world'].indexOf(eff.target) < 0) E('A041', where + ' 非法的 target');

      // S12 重复效果
      const key = eff.target + '|' + eff.kind;
      if (kindsSeen[key]) W('W001', where + ' 与前面的效果重复（同 target + 同 kind）');
      kindsSeen[key] = true;

      if (eff.kind === 'needs') {
        if (!eff.needs || !Object.keys(eff.needs).length) E('A041', where + ' 缺少 needs');
        else Object.keys(eff.needs).forEach((k) => {
          if (NEED_KEYS.indexOf(k) < 0) E('A041', where + ' 未知需求键 ' + k);
          else if (Math.abs(eff.needs[k]) > 1) E('A041', where + ' needs.' + k + ' 超出 ±1');
        });
      }

      if (eff.kind === 'status') {
        const st = eff.status;
        if (!st || !st.id) E('A041', where + ' 缺少 status.id');
        // S07 状态必须带 tags
        if (!st || !isTagList(st.tags)) E('A043', where + ' status 缺 tags，挂上去也不会参与规则');
      }

      if (eff.kind === 'vfx') {
        if (VFX_IDS.indexOf(eff.vfx) < 0) E('A042', where + ' 未登记的 vfx：' + eff.vfx);
      }

      if (eff.kind === 'physics') {
        if (!Array.isArray(eff.impulse) || eff.impulse.length !== 3) E('A041', where + ' impulse 必须是三维数组');
      }

      // ---- S13 AI 不得永久改标签 ----
      if (eff.kind === 'tags' && entry.source === 'ai') {
        E('A013', where + ' AI 生成的行为不能使用 tags 效果（永久改变物体本质），请改用 status');
      }
    });

    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  /**
   * 行为签名：(动词 + 主体条件 + 客体条件)。
   * 用来判断两条行为是不是"换个名字的同一个东西"。
   */
  function signatureOf(e) {
    const norm = (arr) => (arr || []).map((t) => T.normalize(t)).sort().join(',');
    return [
      e.verb,
      norm(e.requires && e.requires.self),
      norm(e.requires && e.requires.target)
    ].join('|');
  }

  /* ---------------------------------------------------------------------------
   * 运行时行为表
   * ------------------------------------------------------------------------ */
  class Registry {
    constructor() {
      this.map = new Map();
      this.log = [];          // 加载记录，审计面板用
    }

    /**
     * 加载一条行为。
     * 覆盖策略：builtin 不可被覆盖；user 覆盖 user；ai 覆盖 ai。
     */
    add(entry, source) {
      const e = Object.assign({}, entry);
      e.source = source || e.source || 'user';

      const r = validate(e);
      if (!r.ok) {
        r.errors.forEach((x) => this.log.push({ level: 'error', id: e.id, code: x.code, msg: x.msg }));
        return r;
      }
      const old = this.map.get(e.id);
      if (old) {
        if (old.source === 'builtin' && e.source !== 'builtin') {
          const err = { code: 'A002', msg: '内置行为不可覆盖：' + e.id };
          this.log.push({ level: 'error', id: e.id, code: 'A002', msg: err.msg });
          return { ok: false, errors: [err], warnings: [] };
        }
        if (old.source === 'ai' && e.source === 'user') { /* 用户可覆盖 AI */ }
      }

      // S11 去重：动词 + 主体条件 + 客体条件完全相同的行为没有存在意义，
      // AI 很容易换个 id 再生成一条一样的（例如重复的"追球"），这里挡掉
      const sig = signatureOf(e);
      for (const other of this.map.values()) {
        if (other.id === e.id) continue;
        if (signatureOf(other) === sig) {
          const w = { code: 'W002', msg: '与「' + other.name + '」条件完全相同，已跳过' };
          this.log.push({ level: 'warn', id: e.id, code: 'W002', msg: w.msg });
          return { ok: true, errors: [], warnings: [w] };
        }
      }

      this.map.set(e.id, e);
      r.warnings.forEach((x) => this.log.push({ level: 'warn', id: e.id, code: x.code, msg: x.msg }));
      this.log.push({ level: 'ok', id: e.id, code: 'OK', msg: '已加载（' + e.source + '）' });
      return r;
    }

    /** 批量加载，任一失败则整批丢弃（防止半套规则进系统） */
    addBatch(list, source) {
      const results = list.map((e) => ({
        id: e.id,
        result: validate(Object.assign({}, e, { source: source }))
      }));
      if (results.some((x) => !x.result.ok)) {
        return { ok: false, results: results };
      }
      results.forEach((x) => {
        this.add(list.find((l) => l.id === x.id), source);
      });
      return { ok: true, results: results };
    }

    remove(id) {
      const e = this.map.get(id);
      if (!e || e.source === 'builtin') return false;
      return this.map.delete(id);
    }

    /** 卸载某个来源的全部行为（AI 批次回滚用） */
    removeBySource(source) {
      let n = 0;
      Array.from(this.map.values()).forEach((e) => {
        if (e.source === source) { this.map.delete(e.id); n++; }
      });
      return n;
    }

    all() { return Array.from(this.map.values()); }
    get(id) { return this.map.get(id); }
    size() { return this.map.size; }
  }

  global.PV.affordance = { VERBS, NEED_KEYS, VFX_IDS, BUILTIN, validate, Registry };
})(window);
