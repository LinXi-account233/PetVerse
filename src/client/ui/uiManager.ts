import * as THREE from 'three';
import type { AuditReport, RuleExplainChain, WorldData } from '../../shared/types.js';
import { dimOf, labelOf } from '../../shared/tags.js';
import type { PetRuntimeEntity, RuntimeEntity } from '../world/worldLoader.js';
import type { PetReport } from '../engine/petController.js';

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element: #${id}`);
  return el as T;
}

function escapeHtml(s: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(s).replace(/[&<>"']/g, (m) => map[m] ?? m);
}

function tempColor(t: number): string {
  if (t > 45) return '#e8663c';
  if (t > 30) return '#e8a04c';
  if (t < 12) return '#5aa9ff';
  return '#2f7d6d';
}

export class UIManager {
  readonly el = {
    worldSelect: byId<HTMLSelectElement>('world-select'),
    btnReload: byId<HTMLButtonElement>('btn-reload'),
    btnJson: byId<HTMLButtonElement>('btn-json'),
    btnReset: byId<HTMLButtonElement>('btn-reset'),
    metaTitle: byId<HTMLElement>('meta-title'),
    metaStory: byId<HTMLElement>('meta-story'),
    metaChips: byId<HTMLElement>('meta-chips'),
    explainList: byId<HTMLElement>('explain-list'),
    petName: byId<HTMLElement>('pet-name'),
    petStateText: byId<HTMLElement>('pet-state-text'),
    petChips: byId<HTMLElement>('pet-chips'),
    petFace: byId<HTMLElement>('pet-face'),
    mTemp: byId<HTMLElement>('m-temp'),
    vTemp: byId<HTMLElement>('v-temp'),
    mHunger: byId<HTMLElement>('m-hunger'),
    vHunger: byId<HTMLElement>('v-hunger'),
    mEnergy: byId<HTMLElement>('m-energy'),
    vEnergy: byId<HTMLElement>('v-energy'),
    mCuriosity: byId<HTMLElement>('m-curiosity'),
    vCuriosity: byId<HTMLElement>('v-curiosity'),
    mMood: byId<HTMLElement>('m-mood'),
    vMood: byId<HTMLElement>('v-mood'),
    drawer: byId<HTMLElement>('drawer'),
    editor: byId<HTMLTextAreaElement>('json-editor'),
    btnApply: byId<HTMLButtonElement>('btn-apply'),
    btnClose: byId<HTMLButtonElement>('btn-close'),
    btnAi: byId<HTMLButtonElement>('btn-ai'),
    btnLearn: byId<HTMLButtonElement>('btn-learn'),
    btnAddObject: byId<HTMLButtonElement>('btn-add-object'),
    objPrompt: byId<HTMLInputElement>('obj-prompt'),
    btnAudit: byId<HTMLButtonElement>('btn-audit'),
    btnAuditClose: byId<HTMLButtonElement>('btn-audit-close'),
    audit: byId<HTMLElement>('audit'),
    auditSummary: byId<HTMLElement>('audit-summary'),
    auditList: byId<HTMLElement>('audit-list'),
    aiPrompt: byId<HTMLTextAreaElement>('ai-prompt'),
    aiStatus: byId<HTMLElement>('ai-status'),
    aiLabel: byId<HTMLElement>('ai-label'),
    status: byId<HTMLElement>('status'),
    inspect: byId<HTMLElement>('inspect-panel'),
    inspectBody: byId<HTMLElement>('inspect-body'),
    inspectClose: byId<HTMLButtonElement>('inspect-close'),
    sidebar: byId<HTMLElement>('sidebar'),
    btnSidebarToggle: byId<HTMLButtonElement>('sidebar-toggle')
  };

  logCount = 0;

  setWorldOptions(items: Array<{ id: string; title: string }>, currentId: string): void {
    this.el.worldSelect.innerHTML = '';
    for (const it of items) {
      const opt = document.createElement('option');
      opt.value = it.id;
      opt.textContent = it.title;
      if (it.id === currentId) opt.selected = true;
      this.el.worldSelect.appendChild(opt);
    }
  }

  setWorldMeta(data: WorldData): void {
    const meta = data.meta ?? { title: '未命名世界', story: '', tags: [] };
    this.el.metaTitle.textContent = meta.title || '未命名世界';
    this.el.metaStory.textContent = meta.story || '';
    this.el.metaChips.innerHTML = '';

    for (const t of meta.tags ?? []) {
      const c = document.createElement('span');
      c.className = 'chip';
      c.textContent = t;
      this.el.metaChips.appendChild(c);
    }

    for (const t of data.terrain ?? []) {
      const c = document.createElement('span');
      c.className = 'chip tag';
      c.textContent = t.name;
      c.title = (t.tags ?? []).join(' / ');
      this.el.metaChips.appendChild(c);
    }
    this.el.editor.value = JSON.stringify(data, null, 2);
  }

  pushExplain(chain: RuleExplainChain): void {
    const div = document.createElement('div');
    div.className = 'log-item';
    const a = chain.aLabels.join(' + ');
    const b = chain.bLabels.join(' + ');
    div.innerHTML =
      `<span class="pair">${escapeHtml(a)}</span>` +
      ` <span style="color:#9aa6b0">×</span> ` +
      `<span class="pair">${escapeHtml(b)}</span>` +
      ` → <span class="rule">[${escapeHtml(chain.ruleId)}] ${escapeHtml(chain.ruleName)}</span>` +
      ` → <span class="eff">${escapeHtml(chain.effects.join('、'))}</span>` +
      `<div style="color:#8b96a0;font-size:10.5px;margin-top:3px">${escapeHtml(chain.why)}</div>`;

    this.el.explainList.insertBefore(div, this.el.explainList.firstChild);
    this.logCount++;
    while (this.el.explainList.children.length > 6 && this.el.explainList.lastChild) {
      this.el.explainList.removeChild(this.el.explainList.lastChild);
    }
  }

  updatePet(pet: PetRuntimeEntity, report: PetReport, color: string): void {
    this.el.petName.textContent = pet.name;
    this.el.petStateText.textContent = `${report.action || report.stateLabel} · 速度 ${Math.round(report.speedRatio * 100)}%`;

    this.el.petChips.innerHTML = '';
    const statuses = pet.board.labels();
    for (const s of statuses) {
      const c = document.createElement('span');
      c.className = 'chip state';
      c.textContent = `${s.label} ${s.remain.toFixed(1)}s`;
      this.el.petChips.appendChild(c);
    }
    if (!statuses.length) {
      const c = document.createElement('span');
      c.className = 'chip tag';
      c.textContent = '状态正常';
      this.el.petChips.appendChild(c);
    }

    for (const t of pet.tags.list().filter((x) => dimOf(x) !== 'state')) {
      const c = document.createElement('span');
      c.className = 'chip tag';
      c.textContent = labelOf(t);
      this.el.petChips.appendChild(c);
    }

    const st = pet.stats;
    const tempPct = Math.max(0, Math.min(1, st.temperature / 80));
    this.el.mTemp.style.width = `${(tempPct * 100).toFixed(1)}%`;
    this.el.mTemp.style.background = tempColor(st.temperature);
    this.el.vTemp.textContent = `${st.temperature.toFixed(0)}°`;

    const nd = pet.needs;
    if (nd) {
      this.needBar(this.el.mHunger, this.el.vHunger, nd.hunger, true);
      this.needBar(this.el.mEnergy, this.el.vEnergy, nd.energy, false);
      this.needBar(this.el.mCuriosity, this.el.vCuriosity, nd.curiosity, true);
      this.needBar(this.el.mMood, this.el.vMood, nd.mood, false);
    }

    const vis = pet.board.visual();
    this.el.petFace.style.background =
      vis.tint != null ? `#${new THREE.Color(vis.tint as THREE.ColorRepresentation).getHexString()}` : color;
  }

  showInspect(entity: RuntimeEntity): void {
    const kindLabel =
      entity.kind === 'terrain'
        ? '地形'
        : entity.kind === 'prop'
          ? '静物'
          : entity.kind === 'pet'
            ? '宠物'
            : '实体';

    const tags = entity.tags.list().filter((t) => dimOf(t) !== 'state');
    const statuses = entity.board.labels();
    const s = entity.stats;

    let html = `<div class="ht-name">${escapeHtml(entity.name)}</div>`;
    html += `<div class="ht-kind">${kindLabel} · ${escapeHtml(entity.id)}</div>`;

    if (tags.length) {
      html += '<div class="ht-sec"><div class="ht-sec-title">标签（属性组合）</div><div class="ht-tags">';
      for (const t of tags) {
        html += `<span class="ht-tag" title="${escapeHtml(t)}">${escapeHtml(labelOf(t))}</span>`;
      }
      html += '</div></div>';
    }

    html += '<div class="ht-sec"><div class="ht-sec-title">数值</div><div class="ht-stats">';
    html += `<span>温度</span><b>${s.temperature.toFixed(1)}°</b>`;
    html += `<span>湿度</span><b>${Math.round(s.moisture * 100)}%</b>`;
    html += `<span>完整度</span><b>${Math.round(s.integrity * 100)}%</b>`;
    html += `<span>状态数</span><b>${statuses.length}</b>`;
    html += '</div></div>';

    if (statuses.length) {
      html += '<div class="ht-sec"><div class="ht-sec-title">当前状态</div><div class="ht-tags">';
      for (const st of statuses) {
        html += `<span class="ht-tag state">${escapeHtml(st.label)} ${st.remain.toFixed(1)}s</span>`;
      }
      html += '</div></div>';
    }

    this.el.inspectBody.innerHTML = html;
    this.el.inspect.classList.add('open');
  }

  hideInspect(): void {
    this.el.inspect.classList.remove('open');
  }

  openDrawer(): void {
    this.el.drawer.classList.add('open');
  }

  closeDrawer(): void {
    this.el.drawer.classList.remove('open');
  }

  getJson(): string {
    return this.el.editor.value;
  }

  setStatus(text: string): void {
    this.el.status.textContent = text;
    window.__PV_STATUS__ = text;
  }

  setAiStatus(text: string, kind = ''): void {
    this.el.aiStatus.textContent = text;
    this.el.aiStatus.className = `ai-status${kind ? ` ${kind}` : ''}`;
    window.__PV_AI_STATUS__ = text;
  }

  setAiBusy(busy: boolean): void {
    this.el.btnAi.disabled = busy;
    this.el.btnAi.textContent = busy ? '生成中…' : '用一句话生成世界';
  }

  setLearnBusy(busy: boolean): void {
    this.el.btnLearn.disabled = busy;
    this.el.btnLearn.textContent = busy ? 'AI 正在设计…' : '让 AI 为当前世界设计新玩法';
  }

  setAddObjectBusy(busy: boolean): void {
    this.el.btnAddObject.disabled = busy;
    this.el.btnAddObject.textContent = busy ? '添加中…' : '按描述添加物体';
  }

  openAudit(): void {
    this.el.audit.classList.add('open');
  }

  closeAudit(): void {
    this.el.audit.classList.remove('open');
  }

  renderAudit(audit: AuditReport): void {
    this.el.auditSummary.innerHTML =
      `<b>${audit.total}</b> 条行为 · 本轮可执行 <b>${audit.available}</b> 条 · ` +
      `从未触发 <b>${audit.neverFired}</b> 条 · 无匹配目标 <b>${audit.dead.length}</b> 条`;

    this.el.auditList.innerHTML = '';
    for (const r of audit.rows) {
      const dead = r.targets === 0 && !r.fired;
      const warn = r.targets > 0 && !r.fired;
      const state = dead ? 'dead' : warn ? 'warn' : 'ok';

      const row = document.createElement('div');
      row.className = 'audit-row';
      row.innerHTML =
        `<span class="dot ${state}"></span>` +
        `<span class="nm">${escapeHtml(r.name)}</span>` +
        `<span class="src">${escapeHtml(r.source)}</span>` +
        `<span class="cnt">${r.targets > 0 ? `${r.targets} 个目标` : '无目标'}</span>`;
      this.el.auditList.appendChild(row);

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
        this.el.auditList.appendChild(why);
      }
    }
  }

  private needBar(barEl: HTMLElement, valEl: HTMLElement, v: number, highIsBad: boolean): void {
    const pct = Math.max(0, Math.min(1, v || 0));
    barEl.style.width = `${(pct * 100).toFixed(1)}%`;
    let color = '#2f7d6d';
    if (highIsBad) {
      color = pct > 0.75 ? '#c2543a' : pct > 0.5 ? '#e8a04c' : '#2f7d6d';
    } else {
      color = pct < 0.25 ? '#c2543a' : pct < 0.5 ? '#e8a04c' : '#2f7d6d';
    }
    barEl.style.background = color;
    valEl.textContent = `${Math.round(pct * 100)}%`;
  }
}
