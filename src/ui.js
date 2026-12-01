/* =============================================================================
 * ui.js —— 界面层（PetVerse 的"讲解器"）
 * -----------------------------------------------------------------------------
 * 这一层只做展示，不参与任何规则判断。
 * 但它是答辩的关键：评委看不懂你的代码，但看得懂"因为 A 的毛皮 × B 的液态，
 * 命中 R01，所以速度降到 55%"。
 */
(function (global) {
  'use strict';

  const T = global.PV.tags;

  class UI {
    constructor() {
      this.el = {
        worldSelect: document.getElementById('world-select'),
        btnReload: document.getElementById('btn-reload'),
        btnJson: document.getElementById('btn-json'),
        btnReset: document.getElementById('btn-reset'),
        metaTitle: document.getElementById('meta-title'),
        metaStory: document.getElementById('meta-story'),
        metaChips: document.getElementById('meta-chips'),
        explainList: document.getElementById('explain-list'),
        petName: document.getElementById('pet-name'),
        petStateText: document.getElementById('pet-state-text'),
        petChips: document.getElementById('pet-chips'),
        petFace: document.getElementById('pet-face'),
        mTemp: document.getElementById('m-temp'),
        vTemp: document.getElementById('v-temp'),
        mHunger: document.getElementById('m-hunger'),
        vHunger: document.getElementById('v-hunger'),
        mEnergy: document.getElementById('m-energy'),
        vEnergy: document.getElementById('v-energy'),
        mCuriosity: document.getElementById('m-curiosity'),
        vCuriosity: document.getElementById('v-curiosity'),
        mMood: document.getElementById('m-mood'),
        vMood: document.getElementById('v-mood'),
        drawer: document.getElementById('drawer'),
        editor: document.getElementById('json-editor'),
        btnApply: document.getElementById('btn-apply'),
        btnClose: document.getElementById('btn-close'),
        btnAi: document.getElementById('btn-ai'),
        btnLearn: document.getElementById('btn-learn'),
        btnAddObject: document.getElementById('btn-add-object'),
        objPrompt: document.getElementById('obj-prompt'),
        btnAudit: document.getElementById('btn-audit'),
        btnAuditClose: document.getElementById('btn-audit-close'),
        audit: document.getElementById('audit'),
        auditSummary: document.getElementById('audit-summary'),
        auditList: document.getElementById('audit-list'),
        aiPrompt: document.getElementById('ai-prompt'),
        aiStatus: document.getElementById('ai-status'),
        aiLabel: document.getElementById('ai-label'),
        status: document.getElementById('status'),
        inspect: document.getElementById('inspect-panel'),
        inspectBody: document.getElementById('inspect-body'),
        inspectClose: document.getElementById('inspect-close'),
        sidebar: document.getElementById('sidebar'),
        btnSidebarToggle: document.getElementById('sidebar-toggle')
      };
      this.logCount = 0;
    }

    /* ---------------- 世界选择 ---------------- */
    setWorldOptions(items, currentId) {
      this.el.worldSelect.innerHTML = '';
      items.forEach((it) => {
        const opt = document.createElement('option');
        opt.value = it.id;
        opt.textContent = it.title;
        if (it.id === currentId) opt.selected = true;
        this.el.worldSelect.appendChild(opt);
      });
    }

    /* ---------------- 世界说明 ---------------- */
    setWorldMeta(data) {
      const meta = data.meta || {};
      this.el.metaTitle.textContent = meta.title || '未命名世界';
      this.el.metaStory.textContent = meta.story || '';
      this.el.metaChips.innerHTML = '';
      (meta.tags || []).forEach((t) => {
        const c = document.createElement('span');
        c.className = 'chip';
        c.textContent = t;
        this.el.metaChips.appendChild(c);
      });
      // 地形清单：名字 + 标签，证明"世界是由标签描述的"
      (data.terrain || []).forEach((t) => {
        const c = document.createElement('span');
        c.className = 'chip tag';
        c.textContent = t.name;
        c.title = (t.tags || []).join(' / ');
        this.el.metaChips.appendChild(c);
      });
      this.el.editor.value = JSON.stringify(data, null, 2);
    }

    /* ---------------- 推理链 ---------------- */
    pushExplain(chain) {
      const div = document.createElement('div');
      div.className = 'log-item';
      const a = chain.aLabels.join(' + ');
      const b = chain.bLabels.join(' + ');
      div.innerHTML =
        '<span class="pair">' + escapeHtml(a) + '</span>' +
        ' <span style="color:#9aa6b0">×</span> ' +
        '<span class="pair">' + escapeHtml(b) + '</span>' +
        ' → <span class="rule">[' + chain.ruleId + '] ' + escapeHtml(chain.ruleName) + '</span>' +
        ' → <span class="eff">' + escapeHtml(chain.effects.join('、')) + '</span>' +
        '<div style="color:#8b96a0;font-size:10.5px;margin-top:3px">' + escapeHtml(chain.why) + '</div>';
      this.el.explainList.insertBefore(div, this.el.explainList.firstChild);
      this.logCount++;
      while (this.el.explainList.children.length > 6) {
        this.el.explainList.removeChild(this.el.explainList.lastChild);
      }
    }

    /* ---------------- 宠物卡片 ---------------- */
    updatePet(pet, report, color) {
      this.el.petName.textContent = pet.name;
      this.el.petStateText.textContent =
        (report.action || report.stateLabel) + ' · 速度 ' + Math.round(report.speedRatio * 100) + '%';

      // 状态标签（红色）—— 这是"涌现"的可视化证据
      this.el.petChips.innerHTML = '';
      const statuses = pet.board.labels();
      statuses.forEach((s) => {
        const c = document.createElement('span');
        c.className = 'chip state';
        c.textContent = s.label + ' ' + s.remain.toFixed(1) + 's';
        this.el.petChips.appendChild(c);
      });
      if (!statuses.length) {
        const c = document.createElement('span');
        c.className = 'chip tag';
        c.textContent = '状态正常';
        this.el.petChips.appendChild(c);
      }

      // 宠物身上的固有标签也要展示：证明"它只是标签的组合"
      pet.tags.list()
        .filter((t) => T.dimOf(t) !== 'state')
        .forEach((t) => {
          const c = document.createElement('span');
          c.className = 'chip tag';
          c.textContent = T.labelOf(t);
          this.el.petChips.appendChild(c);
        });

      // 数值条
      const st = pet.stats;
      const tempPct = Math.max(0, Math.min(1, (st.temperature - 0) / 80));
      this.el.mTemp.style.width = (tempPct * 100).toFixed(1) + '%';
      this.el.mTemp.style.background = tempColor(st.temperature);
      this.el.vTemp.textContent = st.temperature.toFixed(0) + '°';

      // 四条需求：数值越大颜色越"急"
      const nd = pet.needs;
      if (nd) {
        this._needBar(this.el.mHunger, this.el.vHunger, nd.hunger, true);
        this._needBar(this.el.mEnergy, this.el.vEnergy, nd.energy, false);
        this._needBar(this.el.mCuriosity, this.el.vCuriosity, nd.curiosity, true);
        this._needBar(this.el.mMood, this.el.vMood, nd.mood, false);
      }

      // 头像颜色跟随实体主色（状态色偏由 3D 里的材质表现）
      const vis = pet.board.visual();
      this.el.petFace.style.background = vis.tint != null
        ? '#' + new THREE.Color(vis.tint).getHexString()
        : color;
    }

    /* ---------------- 静物属性检查器（点击触发，固定位置） ---------------- */
    /**
     * 把实体的标签、数值、状态摊开给用户看。
     * 只读 entity.tags / entity.stats / entity.board，不认识任何物体名，
     * 所以换成 AI 生成的任意世界都能正常显示。
     * 面板固定在右侧，不跟随鼠标；内容每次点击更新。
     */
    showInspect(entity) {
      const body = this.el.inspectBody;
      if (!body || !this.el.inspect) return;
      const T = global.PV.tags;
      const kindLabel = entity.kind === 'terrain' ? '地形'
        : (entity.kind === 'prop' ? '静物' : (entity.kind === 'pet' ? '宠物' : '实体'));

      const tags = entity.tags.list().filter((t) => T.dimOf(t) !== 'state');
      const statuses = entity.board ? entity.board.labels() : [];
      const s = entity.stats || {};

      let html = '<div class="ht-name">' + escapeHtml(entity.name) + '</div>';
      html += '<div class="ht-kind">' + kindLabel + ' · ' + escapeHtml(entity.id || '') + '</div>';

      if (tags.length) {
        html += '<div class="ht-sec"><div class="ht-sec-title">标签（属性组合）</div><div class="ht-tags">';
        tags.forEach((t) => {
          html += '<span class="ht-tag" title="' + escapeHtml(t) + '">' + escapeHtml(T.labelOf(t)) + '</span>';
        });
        html += '</div></div>';
      }

      html += '<div class="ht-sec"><div class="ht-sec-title">数值</div><div class="ht-stats">';
      html += '<span>温度</span><b>' + (s.temperature != null ? s.temperature.toFixed(1) + '°' : '—') + '</b>';
      html += '<span>湿度</span><b>' + (s.moisture != null ? Math.round(s.moisture * 100) + '%' : '—') + '</b>';
      html += '<span>完整度</span><b>' + (s.integrity != null ? Math.round(s.integrity * 100) + '%' : '—') + '</b>';
      html += '<span>状态数</span><b>' + statuses.length + '</b>';
      html += '</div></div>';

      if (statuses.length) {
        html += '<div class="ht-sec"><div class="ht-sec-title">当前状态</div><div class="ht-tags">';
        statuses.forEach((st) => {
          html += '<span class="ht-tag state">' + escapeHtml(st.label) + ' ' + st.remain.toFixed(1) + 's</span>';
        });
        html += '</div></div>';
      }

      body.innerHTML = html;
      this.el.inspect.classList.add('open');
    }

    hideInspect() {
      if (this.el.inspect) this.el.inspect.classList.remove('open');
    }

    /* ---------------- JSON 抽屉 ---------------- */
    openDrawer() { this.el.drawer.classList.add('open'); }
    closeDrawer() { this.el.drawer.classList.remove('open'); }
    getJson() { return this.el.editor.value; }
    setJson(obj) { this.el.editor.value = JSON.stringify(obj, null, 2); }

    /* ---------------- 状态提示（也给无头测试用） ---------------- */
    setStatus(text) {
      this.el.status.textContent = text;
      // 无头冒烟测试会读这个属性
      global.__PV_STATUS__ = text;
    }

    /* ---------------- AI 造物提示 ---------------- */
    setAiStatus(text, kind) {
      this.el.aiStatus.textContent = text;
      this.el.aiStatus.className = 'ai-status' + (kind ? ' ' + kind : '');
      global.__PV_AI_STATUS__ = text;
    }

    setAiBusy(busy) {
      this.el.btnAi.disabled = !!busy;
      this.el.btnAi.textContent = busy ? '生成中…' : '用一句话生成世界';
    }

    setLearnBusy(busy) {
      this.el.btnLearn.disabled = !!busy;
      this.el.btnLearn.textContent = busy ? 'AI 正在设计…' : '让 AI 为当前世界设计新玩法';
    }

    setAddObjectBusy(busy) {
      this.el.btnAddObject.disabled = !!busy;
      this.el.btnAddObject.textContent = busy ? '添加中…' : '按描述添加物体';
    }

    /* ---------------- 行为审计 ---------------- */
    openAudit() { this.el.audit.classList.add('open'); }
    closeAudit() { this.el.audit.classList.remove('open'); }

    /**
     * 渲染审计面板。
     * 三种状态：
     *   绿 = 有目标且触发过
     *   橙 = 有目标但从没被选中（需求不足 / 太远）
     *   灰 = 场景里根本没有匹配的物体，永远触发不了
     */
    renderAudit(audit) {
      const s = this.el.auditSummary;
      s.innerHTML =
        '<b>' + audit.total + '</b> 条行为 · 本轮可执行 <b>' + audit.available + '</b> 条 · ' +
        '从未触发 <b>' + audit.neverFired + '</b> 条 · 无匹配目标 <b>' + audit.dead.length + '</b> 条';

      const list = this.el.auditList;
      list.innerHTML = '';
      audit.rows.forEach((r) => {
        const dead = r.targets === 0 && !r.fired;
        const warn = r.targets > 0 && !r.fired;
        const state = dead ? 'dead' : (warn ? 'warn' : 'ok');

        const row = document.createElement('div');
        row.className = 'audit-row';
        row.innerHTML =
          '<span class="dot ' + state + '"></span>' +
          '<span class="nm">' + escapeHtml(r.name) + '</span>' +
          '<span class="src">' + escapeHtml(r.source) + '</span>' +
          '<span class="cnt">' + (r.targets > 0 ? r.targets + ' 个目标' : '无目标') + '</span>';
        list.appendChild(row);

        if (dead || warn) {
          const why = document.createElement('div');
          why.className = 'audit-why';
          if (dead) {
            why.textContent = '场景里没有匹配的物体，这条行为永远不会触发';
          } else if (r.inRange === 0) {
            why.textContent = '目标在范围外，走过去才会触发';
          } else {
            why.textContent = '有目标但还没被选中（需求权重低，或者被别的行为抢了）';
          }
          list.appendChild(why);
        }
      });
    }

    /** 需求条：highIsBad=true 时越满越红（饥饿/好奇），否则越低越红（体力/心情） */
    _needBar(barEl, valEl, v, highIsBad) {
      const pct = Math.max(0, Math.min(1, v || 0));
      barEl.style.width = (pct * 100).toFixed(1) + '%';
      let color = '#2f7d6d';
      if (highIsBad) {
        color = pct > 0.75 ? '#c2543a' : (pct > 0.5 ? '#e8a04c' : '#2f7d6d');
      } else {
        color = pct < 0.25 ? '#c2543a' : (pct < 0.5 ? '#e8a04c' : '#2f7d6d');
      }
      barEl.style.background = color;
      valEl.textContent = Math.round(pct * 100) + '%';
    }
  }

  function tempColor(t) {
    if (t > 45) return '#e8663c';
    if (t > 30) return '#e8a04c';
    if (t < 12) return '#5aa9ff';
    return '#2f7d6d';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[m]));
  }

  global.PV.ui = { UI };
})(window);
