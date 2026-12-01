/* =============================================================================
 * tags.js —— 标签系统（PetVerse 的"原子层"）
 * -----------------------------------------------------------------------------
 * 设计要点：
 *   1. 世界的一切语义都压缩成"标签"：材质、温度、生命形态、表面、性状、状态。
 *   2. 标签是"正交"的：liquid 与 hot 可以自由组合，组合出"岩浆"却不需要一个
 *      叫 lava 的标签。这正是组合爆炸的来源 —— 规则只需认识 liquid 和 hot。
 *   3. 词表（VOCAB）只负责"注册 + 中文显示名 + 维度"，不参与任何判断分支。
 *      规则引擎只看标签字符串，不看实体名字。
 *   4. 未登记的标签不会报错，会被自动归入 custom 维度 —— 这是给大模型留的
 *      扩展口：模型可以发明新标签，只需在规则表里补一条，而不用改代码。
 * ========================================================================== */
(function (global) {
  'use strict';

  /**
   * 标签词表。
   * key   : 标签原名（规则/JSON 里直接写这个）
   * dim   : 所属维度，用于 UI 分组与"同维度覆盖"的调试提示
   * label : 中文显示名
   */
  const VOCAB = {
    // ---- 材质维度：物体"是什么做的" ----
    solid:     { dim: 'material', label: '固态' },
    liquid:    { dim: 'material', label: '液态' },
    gas:       { dim: 'material', label: '气态' },
    metal:     { dim: 'material', label: '金属' },
    mineral:   { dim: 'material', label: '矿物' },
    plant:     { dim: 'material', label: '植物' },
    gel:       { dim: 'material', label: '胶质' },
    powder:    { dim: 'material', label: '粉末' },

    // ---- 表面维度：摸上去"什么感觉" ----
    furry:     { dim: 'surface', label: '毛皮' },
    smooth:    { dim: 'surface', label: '光滑' },
    rough:     { dim: 'surface', label: '粗糙' },
    porous:    { dim: 'surface', label: '多孔' },

    // ---- 温度维度 ----
    hot:       { dim: 'temp', label: '高温' },
    warm:      { dim: 'temp', label: '常温' },
    cold:      { dim: 'temp', label: '低温' },

    // ---- 生命维度 ----
    warm_blooded: { dim: 'life', label: '恒温动物' },
    cold_blooded: { dim: 'life', label: '冷血动物' },
    machine:      { dim: 'life', label: '机械体' },

    // ---- 体质维度：决定外观与运动方式 ----
    blob:      { dim: 'body', label: '不定形' },
    quadruped: { dim: 'body', label: '四足' },

    // ---- 性状维度：被动属性，参与规则匹配 ----
    waterproof:{ dim: 'trait', label: '防水' },
    flammable: { dim: 'trait', label: '可燃' },
    conductive:{ dim: 'trait', label: '导电' },
    brittle:   { dim: 'trait', label: '易碎' },

    // ---- 外观维度：静物可玩性的依据 ----
    colorful:  { dim: 'appearance', label: '色彩鲜艳' },
    dull:      { dim: 'appearance', label: '黯淡' },
    beautiful: { dim: 'appearance', label: '好看' },

    // ---- 气味维度 ----
    fragrant:  { dim: 'odor', label: '有香气' },
    stinky:    { dim: 'odor', label: '有异味' },

    // ---- 食性维度 ----
    edible:    { dim: 'food', label: '可食用' },
    toxic:     { dim: 'food', label: '有毒' },
    herbivore: { dim: 'diet', label: '食草' },
    carnivore: { dim: 'diet', label: '食肉' },
    omnivore:  { dim: 'diet', label: '杂食' },

    // ---- 形状维度：决定能玩出什么花样 ----
    flat:      { dim: 'shape', label: '平整' },
    round:     { dim: 'shape', label: '球形' },
    rollable:  { dim: 'shape', label: '可滚动' },
    hollow:    { dim: 'shape', label: '中空' },
    hanging:   { dim: 'shape', label: '悬挂' },

    // ---- 重量维度 ----
    heavy:     { dim: 'weight', label: '沉重' },
    light:     { dim: 'weight', label: '轻' },
    immovable: { dim: 'weight', label: '不可移动' },

    // ---- 触感维度 ----
    soft:      { dim: 'feel', label: '柔软' },
    hard:      { dim: 'feel', label: '坚硬' },
    sharp:     { dim: 'feel', label: '锋利' },
    sticky:    { dim: 'feel', label: '黏' },

    // ---- 宠物能力维度（由体质标签推导，可显式覆盖）----
    eyes:      { dim: 'cap', label: '有视觉' },
    nose:      { dim: 'cap', label: '有嗅觉' },
    paws:      { dim: 'cap', label: '有爪掌' },
    claws:     { dim: 'cap', label: '有利爪' },
    mouth:     { dim: 'cap', label: '有口' },

    // ---- 状态维度：只由规则动态添加，不对 JSON 暴露 ----
    wet:       { dim: 'state', label: '湿透' },
    chilled:   { dim: 'state', label: '失温' },
    torpid:    { dim: 'state', label: '迟钝' },
    burning:   { dim: 'state', label: '燃烧' },
    scorched:  { dim: 'state', label: '灼烧' },
    rusted:    { dim: 'state', label: '锈蚀' },
    shocked:   { dim: 'state', label: '触电' },
    frozen:    { dim: 'state', label: '冰冻' },
    boiling:   { dim: 'state', label: '沸腾' },
  };

  /**
   * 把 JSON 里写的简写标签规范化为 "维度:名字"。
   *   'furry'  -> 'surface:furry'
   *   'hot'    -> 'temp:hot'
   *   'x:foo'  -> 'x:foo'            （已带维度，原样保留）
   *   'magic'  -> 'custom:magic'     （未知标签，自动登记）
   */
  function normalize(raw) {
    if (typeof raw !== 'string') return null;
    const t = raw.trim();
    if (!t) return null;
    if (t.indexOf(':') > 0) return t;
    const meta = VOCAB[t];
    if (meta) return meta.dim + ':' + t;
    VOCAB[t] = { dim: 'custom', label: t };
    return 'custom:' + t;
  }

  /** 取标签的短名（去掉维度前缀），UI 显示用 */
  function shortName(tag) {
    const i = tag.indexOf(':');
    return i >= 0 ? tag.slice(i + 1) : tag;
  }

  function labelOf(tag) {
    const meta = VOCAB[shortName(tag)];
    return meta ? meta.label : shortName(tag);
  }

  function dimOf(tag) {
    const i = tag.indexOf(':');
    return i >= 0 ? tag.slice(0, i) : 'custom';
  }

  /**
   * 标签集合。用 Set 保证去重，并提供规则匹配需要的三种查询：
   *   all  : 必须全部持有
   *   any  : 至少持有其一
   *   none : 一个都不能持有
   * 这是整个规则 DSL 的匹配基础，没有任何实体名参与。
   */
  class TagSet {
    constructor(tags) {
      this.items = new Set();
      this.addAll(tags);
    }
    addAll(tags) {
      (tags || []).forEach((t) => {
        const n = normalize(t);
        if (n) this.items.add(n);
      });
      return this;
    }
    add(tag) { const n = normalize(tag); if (n) this.items.add(n); return this; }
    remove(tag) { this.items.delete(normalize(tag)); return this; }
    has(tag) { return this.items.has(normalize(tag)); }
    hasAny(list) { return (list || []).some((t) => this.has(t)); }
    hasAll(list) { return (list || []).every((t) => this.has(t)); }
    hasNone(list) { return !(list || []).some((t) => this.has(t)); }
    list() { return Array.from(this.items); }
    clone() { return new TagSet(this.list()); }

    /** 规则匹配的核心：{ all: [...], any: [...], none: [...] } */
    match(spec) {
      if (!spec) return true;
      if (spec.all && !this.hasAll(spec.all)) return false;
      if (spec.any && !this.hasAny(spec.any)) return false;
      if (spec.none && !this.hasNone(spec.none)) return false;
      return true;
    }
  }

  /**
   * 由体质标签推导宠物能力。
   * 这是"默认值"，不是硬编码物种：quadruped 是体型，不是"狗"。
   * JSON 里显式写了 cap 标签时，以显式为准（调用方先放推导、再放显式即可覆盖）。
   */
  const CAP_RULES = [
    { when: 'quadruped', caps: ['eyes', 'nose', 'paws', 'mouth'] },
    { when: 'blob',      caps: ['eyes', 'mouth'] },
    { when: 'machine',   caps: ['eyes'] },
    { when: 'furry',     caps: ['claws'] }
  ];

  function deriveCaps(tags) {
    const out = [];
    CAP_RULES.forEach((rule) => {
      if (tags.has(rule.when)) {
        rule.caps.forEach((c) => { if (out.indexOf(c) < 0) out.push(c); });
      }
    });
    return out;
  }

  global.PV = global.PV || {};
  global.PV.tags = { VOCAB, normalize, shortName, labelOf, dimOf, TagSet, deriveCaps };
})(window);
