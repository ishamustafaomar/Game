// DOM-based heads-up display: bars, quest text, crystal tally, boss bar,
// transient messages, damage vignette and a canvas minimap.

import { clamp, formatTime } from './utils.js';
import { WORLD_RADIUS } from './world.js';

export class HUD {
  constructor() {
    this.el = {
      hud: document.getElementById('hud'),
      hpFill: document.getElementById('hp-fill'),
      hpLbl: document.getElementById('hp-lbl'),
      mpFill: document.getElementById('mp-fill'),
      mpLbl: document.getElementById('mp-lbl'),
      xpFill: document.getElementById('xp-fill'),
      levelBadge: document.getElementById('level-badge'),
      quest: document.getElementById('quest-text'),
      crystals: document.getElementById('crystals'),
      bossbar: document.getElementById('bossbar'),
      bossFill: document.getElementById('boss-fill'),
      vignette: document.getElementById('vignette'),
      msg: document.getElementById('msg'),
      title: document.getElementById('title'),
      pause: document.getElementById('pause'),
      death: document.getElementById('death'),
      victory: document.getElementById('victory'),
      victoryStats: document.getElementById('victory-stats'),
    };
    this.minimap = document.getElementById('minimap');
    this.mctx = this.minimap.getContext('2d');
    this.msgT = 0;
    this.vignetteOpacity = 0;

    this.gems = [];
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div');
      d.className = 'cgem';
      this.el.crystals.appendChild(d);
      this.gems.push(d);
    }
  }

  // Show one of the overlay screens ('title' | 'pause' | 'death' | 'victory')
  // or none. The HUD stays visible behind the translucent in-game screens.
  showScreen(name) {
    for (const k of ['title', 'pause', 'death', 'victory']) {
      this.el[k].classList.toggle('hidden', k !== name);
    }
    this.el.hud.classList.toggle('hidden', name === 'title');
  }

  setHealth(cur, max) {
    this.el.hpFill.style.transform = `scaleX(${clamp(cur / max, 0, 1)})`;
    this.el.hpLbl.textContent = `${Math.ceil(cur)} / ${max}`;
  }

  setMana(cur, max) {
    this.el.mpFill.style.transform = `scaleX(${clamp(cur / max, 0, 1)})`;
    this.el.mpLbl.textContent = `${Math.floor(cur)} / ${max}`;
  }

  setXP(xp, next, level) {
    this.el.xpFill.style.width = `${clamp((xp / next) * 100, 0, 100)}%`;
    this.el.levelBadge.textContent = level;
  }

  setQuest(text) {
    this.el.quest.textContent = text;
  }

  setCrystals(count) {
    this.gems.forEach((g, i) => g.classList.toggle('got', i < count));
  }

  setBoss(frac) {
    if (frac === null) {
      this.el.bossbar.classList.add('hidden');
    } else {
      this.el.bossbar.classList.remove('hidden');
      this.el.bossFill.style.transform = `scaleX(${clamp(frac, 0, 1)})`;
    }
  }

  damageFlash() {
    this.vignetteOpacity = 0.85;
  }

  message(text, dur = 3.2) {
    this.el.msg.textContent = text;
    this.msgT = dur;
    this.el.msg.style.opacity = '1';
  }

  setVictoryStats(seconds, level, kills) {
    this.el.victoryStats.innerHTML =
      `Time — <span>${formatTime(seconds)}</span><br>` +
      `Level reached — <span>${level}</span><br>` +
      `Foes vanquished — <span>${kills}</span>`;
  }

  update(dt) {
    if (this.vignetteOpacity > 0) {
      this.vignetteOpacity = Math.max(0, this.vignetteOpacity - dt * 1.6);
      this.el.vignette.style.opacity = this.vignetteOpacity.toFixed(3);
    }
    if (this.msgT > 0) {
      this.msgT -= dt;
      if (this.msgT <= 0.6) {
        this.el.msg.style.opacity = Math.max(0, this.msgT / 0.6).toFixed(3);
      }
    }
  }

  drawMinimap(playerPos, camYaw, crystals, boss, enemies) {
    const ctx = this.mctx;
    const S = this.minimap.width;
    const C = S / 2;
    const scale = C / (WORLD_RADIUS + 15);
    const toMap = (x, z) => [C + x * scale, C + z * scale];

    ctx.clearRect(0, 0, S, S);
    // Sea + island silhouette.
    ctx.fillStyle = 'rgba(12, 32, 52, 0.85)';
    ctx.beginPath();
    ctx.arc(C, C, C - 1, 0, Math.PI * 2);
    ctx.fill();
    const grad = ctx.createRadialGradient(C, C, 8, C, C, WORLD_RADIUS * scale);
    grad.addColorStop(0, 'rgba(72, 104, 58, 0.95)');
    grad.addColorStop(0.75, 'rgba(58, 88, 48, 0.9)');
    grad.addColorStop(0.92, 'rgba(140, 128, 84, 0.85)');
    grad.addColorStop(1, 'rgba(140, 128, 84, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(C, C, WORLD_RADIUS * scale * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // Ruins mark.
    ctx.strokeStyle = 'rgba(220, 210, 180, 0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(C, C, 5, 0, Math.PI * 2);
    ctx.stroke();

    // Crystals still in the wild.
    for (const c of crystals) {
      if (c.collected) continue;
      const [x, y] = toMap(c.basePos.x, c.basePos.z);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#4fd8f0';
      ctx.shadowColor = '#4fd8f0';
      ctx.shadowBlur = 6;
      ctx.fillRect(-2.6, -2.6, 5.2, 5.2);
      ctx.restore();
    }

    // Nearby enemies.
    ctx.fillStyle = 'rgba(220, 80, 60, 0.85)';
    for (const e of enemies) {
      if (e.dead || e.dying >= 0 || e.type === 'boss') continue;
      const dx = e.group.position.x - playerPos.x;
      const dz = e.group.position.z - playerPos.z;
      if (dx * dx + dz * dz > 55 * 55) continue;
      const [x, y] = toMap(e.group.position.x, e.group.position.z);
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Boss.
    if (boss) {
      const [x, y] = toMap(boss.group.position.x, boss.group.position.z);
      ctx.fillStyle = '#ff5030';
      ctx.shadowColor = '#ff5030';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Player arrow. Map +x → right, +z → down; camera ground-forward is
    // (-sin(camYaw), -cos(camYaw)), and the triangle points up at rotation 0.
    const [px, py] = toMap(playerPos.x, playerPos.z);
    ctx.save();
    ctx.translate(px, py);
    const ang = Math.atan2(-Math.cos(camYaw), -Math.sin(camYaw));
    ctx.rotate(ang + Math.PI / 2);
    ctx.fillStyle = '#f5eeda';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 5;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3.6, 4);
    ctx.lineTo(-3.6, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
