// Enemy bestiary + AI. Goblins chase and bite, wisps hover and hurl magic
// bolts, and the Crystal Guardian is a slow rock colossus with a stomp
// shockwave and lobbed boulders. All models are built from primitives.

import * as THREE from 'three';
import { clamp, angleLerp } from './utils.js';
import { makeGlowSprite } from './fx.js';

const XP = { goblin: 18, wisp: 26, boss: 300 };

// Geometries are shared across all enemies of a type (never disposed);
// materials that hit-flash are cloned per enemy and disposed on death.
const GOBLIN_GEO = {
  body: new THREE.SphereGeometry(0.42, 12, 10),
  loin: new THREE.CylinderGeometry(0.4, 0.46, 0.22, 10),
  head: new THREE.SphereGeometry(0.3, 12, 10),
  ear: new THREE.ConeGeometry(0.09, 0.4, 5),
  eye: new THREE.SphereGeometry(0.055, 6, 6),
  leg: new THREE.CylinderGeometry(0.09, 0.11, 0.4, 6),
  club: new THREE.CylinderGeometry(0.06, 0.13, 0.85, 6),
};
const GOBLIN_CLOTH_MAT = new THREE.MeshLambertMaterial({ color: 0x6b4a2e });
const GOBLIN_EYE_MAT = new THREE.MeshStandardMaterial({
  color: 0x200000,
  emissive: 0xff3020,
  emissiveIntensity: 1.6,
});
const WISP_GEO = new THREE.IcosahedronGeometry(0.26, 0);
const BOLT_GEO = new THREE.SphereGeometry(0.14, 8, 6);
const BOLT_MAT = new THREE.MeshBasicMaterial({ color: 0xd0a0ff });
const ROCK_GEO = new THREE.DodecahedronGeometry(0.5, 0);
const ROCK_MAT = new THREE.MeshLambertMaterial({ color: 0x5a564c });
const BOSS_GEO = {
  leg: new THREE.BoxGeometry(0.9, 1.7, 1.0),
  body: new THREE.BoxGeometry(2.6, 2.4, 1.7),
  shoulder: new THREE.DodecahedronGeometry(0.75, 0),
  arm: (() => {
    const g = new THREE.BoxGeometry(0.7, 2.2, 0.8);
    g.translate(0, -1.1, 0);
    return g;
  })(),
  head: new THREE.DodecahedronGeometry(0.65, 0),
  core: new THREE.OctahedronGeometry(0.45, 0),
};
const BOSS_CORE_MAT = new THREE.MeshStandardMaterial({
  color: 0x301000,
  emissive: 0xff7020,
  emissiveIntensity: 2.4,
  roughness: 0.4,
});

export class Enemies {
  constructor(scene, world, fx, audio, rng) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.audio = audio;
    this.rng = rng;
    this.list = [];
    this.bolts = [];
    this.rocks = [];
    this.boss = null;
    this.shakeRequest = 0;
    this.onDeath = null; // set by main: (enemy) => {}
    this._t = 0;
  }

  aliveCount() {
    return this.list.filter((e) => !e.dead && e.dying <= 0).length;
  }

  // ---- population ------------------------------------------------------------

  populate(crystals, avoidPos) {
    // Guards around every crystal.
    for (const c of crystals) {
      for (let i = 0; i < 3; i++) {
        const a = this.rng() * Math.PI * 2;
        const r = 4 + this.rng() * 4;
        this._spawnOnGround('goblin', c.basePos.x + Math.cos(a) * r, c.basePos.z + Math.sin(a) * r);
      }
      const a = this.rng() * Math.PI * 2;
      this._spawnOnGround('wisp', c.basePos.x + Math.cos(a) * 6, c.basePos.z + Math.sin(a) * 6);
    }
    // Wanderers scattered across the isle.
    let placed = 0;
    let guard = 0;
    while (placed < 12 && guard++ < 300) {
      const p = this.world._scatter(35, 135, 1.4, 11, 3);
      if (!p) continue;
      if (avoidPos && Math.hypot(p.x - avoidPos.x, p.z - avoidPos.z) < 28) continue;
      this._spawnOnGround('goblin', p.x, p.z);
      placed++;
    }
    placed = 0;
    guard = 0;
    while (placed < 5 && guard++ < 200) {
      const p = this.world._scatter(40, 130, 1.4, 11, 3);
      if (!p) continue;
      if (avoidPos && Math.hypot(p.x - avoidPos.x, p.z - avoidPos.z) < 28) continue;
      this._spawnOnGround('wisp', p.x, p.z);
      placed++;
    }
  }

  _spawnOnGround(type, x, z) {
    if (this.world.isBlocked(x, z)) return null;
    const y = this.world.getHeight(x, z);
    if (type === 'goblin') return this._spawnGoblin(x, y, z);
    return this._spawnWisp(x, y, z);
  }

  _spawnGoblin(x, y, z) {
    const group = new THREE.Group();
    const skinMat = new THREE.MeshLambertMaterial({ color: 0x5e8c3a });

    const body = new THREE.Mesh(GOBLIN_GEO.body, skinMat);
    body.scale.set(1, 0.92, 0.9);
    body.position.y = 0.62;
    group.add(body);
    const loin = new THREE.Mesh(GOBLIN_GEO.loin, GOBLIN_CLOTH_MAT);
    loin.position.y = 0.42;
    group.add(loin);
    const head = new THREE.Mesh(GOBLIN_GEO.head, skinMat);
    head.position.y = 1.18;
    group.add(head);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(GOBLIN_GEO.ear, skinMat);
      ear.position.set(0.3 * s, 1.32, 0);
      ear.rotation.z = -s * (Math.PI / 2 - 0.5);
      group.add(ear);
      const eye = new THREE.Mesh(GOBLIN_GEO.eye, GOBLIN_EYE_MAT);
      eye.position.set(0.12 * s, 1.22, 0.26);
      group.add(eye);
      const leg = new THREE.Mesh(GOBLIN_GEO.leg, skinMat);
      leg.position.set(0.16 * s, 0.2, 0);
      group.add(leg);
    }
    const club = new THREE.Mesh(GOBLIN_GEO.club, GOBLIN_CLOTH_MAT);
    club.position.set(0.48, 0.75, 0.15);
    club.rotation.z = -0.5;
    group.add(club);

    group.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    group.position.set(x, y, z);
    this.scene.add(group);

    const e = {
      type: 'goblin',
      group,
      hp: 42,
      maxHp: 42,
      hitRadius: 0.8,
      centerY: 0.8,
      home: new THREE.Vector3(x, y, z),
      wanderTarget: new THREE.Vector3(x, y, z),
      wanderT: this.rng() * 3,
      speed: 4.6,
      aggroT: 0,
      attackCd: 0,
      strikeT: -1, // >=0 counts down to the moment damage lands
      knock: new THREE.Vector3(),
      flashT: 0,
      dying: -1,
      dead: false,
      phase: this.rng() * Math.PI * 2,
      flashMats: [skinMat],
      ownMats: [skinMat],
      xp: XP.goblin,
    };
    this.list.push(e);
    return e;
  }

  _spawnWisp(x, y, z) {
    const group = new THREE.Group();
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x101030,
      emissive: 0x9a5cff,
      emissiveIntensity: 2.2,
      roughness: 0.3,
    });
    const core = new THREE.Mesh(WISP_GEO, coreMat);
    core.position.y = 0;
    group.add(core);
    group.add(makeGlowSprite(0x9a5cff, 2.2));
    group.position.set(x, y + 2.2, z);
    this.scene.add(group);

    const e = {
      type: 'wisp',
      group,
      core,
      hp: 26,
      maxHp: 26,
      hitRadius: 0.7,
      centerY: 0,
      home: new THREE.Vector3(x, y + 2.2, z),
      speed: 3.4,
      aggroT: 0,
      attackCd: 1 + this.rng() * 2,
      knock: new THREE.Vector3(),
      flashT: 0,
      dying: -1,
      dead: false,
      phase: this.rng() * Math.PI * 2,
      flashMats: [coreMat],
      ownMats: [coreMat],
      xp: XP.wisp,
    };
    this.list.push(e);
    return e;
  }

  spawnBoss(pos) {
    const group = new THREE.Group();
    const rockMat = new THREE.MeshLambertMaterial({ color: 0x6e6a60 });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x4a463e });

    const legL = new THREE.Mesh(BOSS_GEO.leg, darkMat);
    legL.position.set(-0.75, 0.85, 0);
    group.add(legL);
    const legR = legL.clone();
    legR.position.x = 0.75;
    group.add(legR);
    const body = new THREE.Mesh(BOSS_GEO.body, rockMat);
    body.position.y = 2.9;
    group.add(body);
    const shoulderL = new THREE.Mesh(BOSS_GEO.shoulder, rockMat);
    shoulderL.position.set(-1.6, 3.9, 0);
    group.add(shoulderL);
    const shoulderR = shoulderL.clone();
    shoulderR.position.x = 1.6;
    group.add(shoulderR);

    const armL = new THREE.Group();
    armL.position.set(-1.6, 3.9, 0);
    armL.add(new THREE.Mesh(BOSS_GEO.arm, darkMat));
    group.add(armL);
    const armR = new THREE.Group();
    armR.position.set(1.6, 3.9, 0);
    armR.add(new THREE.Mesh(BOSS_GEO.arm, darkMat));
    group.add(armR);

    const head = new THREE.Mesh(BOSS_GEO.head, rockMat);
    head.position.y = 4.55;
    group.add(head);
    const core = new THREE.Mesh(BOSS_GEO.core, BOSS_CORE_MAT);
    core.position.set(0, 2.9, 0.9);
    group.add(core);
    // Chest glow comes from the shared pool so the light count stays constant.
    const light = this.fx.lightPool.acquire(0xff7020, 30, 16);

    group.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    group.position.copy(pos);
    group.position.y = this.world.getHeight(pos.x, pos.z);
    this.scene.add(group);

    const e = {
      type: 'boss',
      group,
      armL,
      armR,
      core,
      light,
      hp: 700,
      maxHp: 700,
      hitRadius: 2.3,
      centerY: 2.6,
      home: group.position.clone(),
      speed: 4.0,
      aggroT: 999,
      attackCd: 2,
      stompT: -1,
      rockCd: 3,
      knock: new THREE.Vector3(),
      flashT: 0,
      dying: -1,
      dead: false,
      phase: 0,
      flashMats: [rockMat, darkMat],
      ownMats: [rockMat, darkMat],
      xp: XP.boss,
    };
    this.list.push(e);
    this.boss = e;
    this.audio.bossRoar();
    this.shakeRequest = Math.max(this.shakeRequest, 0.8);
    return e;
  }

  // ---- damage interface --------------------------------------------------------

  meleeStrike(fromPos, yaw, range, dmg) {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    let hits = 0;
    for (const e of this.list) {
      if (e.dead || e.dying >= 0) continue;
      const dx = e.group.position.x - fromPos.x;
      const dz = e.group.position.z - fromPos.z;
      const d = Math.hypot(dx, dz);
      if (d > range + e.hitRadius) continue;
      const dot = (dx * fwdX + dz * fwdZ) / (d || 1);
      if (dot < 0.35 && d > 1.2) continue; // ~70° half-angle, forgiving up close
      this._takeHit(e, dmg, fromPos, 6);
      hits++;
    }
    return hits;
  }

  damageInRadius(pos, radius, dmg, fromPos) {
    let hits = 0;
    for (const e of this.list) {
      if (e.dead || e.dying >= 0) continue;
      const c = e.group.position;
      const d = Math.hypot(c.x - pos.x, (c.y + e.centerY - pos.y) * 0.7, c.z - pos.z);
      if (d > radius + e.hitRadius) continue;
      this._takeHit(e, dmg, fromPos || pos, 5);
      hits++;
    }
    return hits;
  }

  anyWithin(pos, radius) {
    for (const e of this.list) {
      if (e.dead || e.dying >= 0) continue;
      const c = e.group.position;
      const d = Math.hypot(c.x - pos.x, c.y + e.centerY - pos.y, c.z - pos.z);
      if (d < radius + e.hitRadius) return true;
    }
    return false;
  }

  _takeHit(e, dmg, fromPos, knockPower) {
    e.hp -= dmg;
    e.flashT = 0.14;
    e.aggroT = 8;
    for (const m of e.flashMats) {
      m.emissive = m.emissive || new THREE.Color(0);
      m._savedEmissive = m._savedEmissive || m.emissive.clone();
      m._baseEmissiveIntensity = m._baseEmissiveIntensity ?? m.emissiveIntensity;
      m.emissive.setHex(0xffffff);
      m.emissiveIntensity = e.type === 'boss' ? 0.35 : 0.8;
    }
    if (e.type !== 'boss' && fromPos) {
      const away = e.group.position.clone().sub(fromPos).setY(0).normalize();
      e.knock.addScaledVector(away, knockPower);
    }
    this.fx.burst(e.group.position.clone().add(new THREE.Vector3(0, e.centerY, 0)), 0xffe0a0, {
      count: 8,
      speed: 3.5,
      life: 0.4,
    });
    if (e.hp <= 0) this._startDeath(e);
  }

  _startDeath(e) {
    e.dying = e.type === 'boss' ? 1.6 : 0.55;
    const at = e.group.position.clone().add(new THREE.Vector3(0, e.centerY, 0));
    if (e.type === 'boss') {
      if (e.light) {
        this.fx.lightPool.release(e.light);
        e.light = null;
      }
      // The fight is won — clear anything still lethal in the air so a
      // posthumous rock can't kill the player during the victory delay.
      for (const r of this.rocks) {
        this.scene.remove(r.mesh);
      }
      this.rocks.length = 0;
      for (const b of this.bolts) {
        this.scene.remove(b.group);
      }
      this.bolts.length = 0;
      this.fx.burst(at, 0xff7020, { count: 80, speed: 10, life: 1.2, gravity: 6 });
      this.fx.ring(e.group.position, 0xff7020, { maxRadius: 9, dur: 1.0 });
      this.fx.flash(at, 0xff7020, { intensity: 160, distance: 30, dur: 1.0 });
      this.audio.explosion();
      this.shakeRequest = Math.max(this.shakeRequest, 1.0);
    } else {
      const color = e.type === 'wisp' ? 0x9a5cff : 0x7fae4a;
      this.fx.burst(at, color, { count: 22, speed: 5, life: 0.7 });
    }
    if (this.onDeath) this.onDeath(e);
    if (e === this.boss) this.boss = null;
  }

  // ---- projectile helpers --------------------------------------------------------

  _fireBolt(from, target) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(BOLT_GEO, BOLT_MAT));
    group.add(makeGlowSprite(0x9a5cff, 1.2));
    group.position.copy(from);
    this.scene.add(group);
    const dir = target.clone().sub(from).normalize();
    this.bolts.push({ group, vel: dir.multiplyScalar(15), life: 3 });
    this.audio.boltCast();
  }

  _throwRock(from, targetPos) {
    const rock = new THREE.Mesh(ROCK_GEO, ROCK_MAT);
    rock.castShadow = true;
    rock.position.copy(from);
    this.scene.add(rock);
    // Lob: solve a simple arc that lands near the target in ~1.1s.
    const T = 1.1;
    const vel = new THREE.Vector3(
      (targetPos.x - from.x) / T,
      (targetPos.y - from.y) / T + 0.5 * 22 * T,
      (targetPos.z - from.z) / T
    );
    this.rocks.push({ mesh: rock, vel, life: 4 });
  }

  // ---- per-frame -------------------------------------------------------------------

  update(dt, player) {
    this._t += dt;
    const pp = player.pos;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      if (e.dead) continue;

      // Hit flash decay.
      if (e.flashT > 0) {
        e.flashT -= dt;
        if (e.flashT <= 0) {
          for (const m of e.flashMats) {
            if (m._savedEmissive) m.emissive.copy(m._savedEmissive);
            m.emissiveIntensity = m._baseEmissiveIntensity ?? 1;
          }
        }
      }

      // Death animation → removal.
      if (e.dying >= 0) {
        e.dying -= dt;
        const s = Math.max(0.01, e.dying / (e.type === 'boss' ? 1.6 : 0.55));
        e.group.scale.set(s, s, s);
        e.group.rotation.x = (1 - s) * 0.6;
        if (e.dying <= 0) {
          e.dead = true;
          this.scene.remove(e.group);
          // Geometries are shared per enemy type; only the per-enemy
          // (hit-flash) materials belong to this instance.
          if (e.ownMats) for (const m of e.ownMats) m.dispose();
          this.list.splice(i, 1);
        }
        continue;
      }

      // Knockback.
      if (e.knock.lengthSq() > 0.001) {
        const nx = e.group.position.x + e.knock.x * dt;
        const nz = e.group.position.z + e.knock.z * dt;
        if (!this.world.isBlocked(nx, nz)) {
          e.group.position.x = nx;
          e.group.position.z = nz;
        }
        e.knock.multiplyScalar(Math.pow(0.002, dt));
      }

      if (e.type === 'goblin') this._updateGoblin(e, dt, player);
      else if (e.type === 'wisp') this._updateWisp(e, dt, player);
      else this._updateBoss(e, dt, player);
    }

    this._updateProjectiles(dt, player);
  }

  _moveToward(e, tx, tz, speed, dt) {
    const dx = tx - e.group.position.x;
    const dz = tz - e.group.position.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const step = Math.min(speed * dt, d);
    const nx = e.group.position.x + (dx / d) * step;
    const nz = e.group.position.z + (dz / d) * step;
    // Axis-separated like the player, so enemies slide along water edges
    // instead of stalling when the straight line is blocked.
    if (!this.world.isBlocked(nx, nz)) {
      e.group.position.x = nx;
      e.group.position.z = nz;
    } else if (!this.world.isBlocked(nx, e.group.position.z)) {
      e.group.position.x = nx;
    } else if (!this.world.isBlocked(e.group.position.x, nz)) {
      e.group.position.z = nz;
    }
    e.group.rotation.y = angleLerp(e.group.rotation.y, Math.atan2(dx, dz), 1 - Math.pow(0.001, dt));
    return d;
  }

  _updateGoblin(e, dt, player) {
    const pp = player.pos;
    const distP = Math.hypot(pp.x - e.group.position.x, pp.z - e.group.position.z);
    e.aggroT = Math.max(0, e.aggroT - dt);
    e.attackCd = Math.max(0, e.attackCd - dt);
    const aggro = !player.dead && (distP < 13 || e.aggroT > 0) && distP < 50;

    let moving = false;
    if (aggro) {
      if (distP > 1.9) {
        this._moveToward(e, pp.x, pp.z, e.speed, dt);
        moving = true;
      } else {
        // Face the player.
        const dx = pp.x - e.group.position.x;
        const dz = pp.z - e.group.position.z;
        e.group.rotation.y = angleLerp(e.group.rotation.y, Math.atan2(dx, dz), 1 - Math.pow(0.001, dt));
        if (e.attackCd <= 0 && e.strikeT < 0) {
          e.attackCd = 1.3;
          e.strikeT = 0.3; // windup — damage lands when it hits 0
        }
      }
    } else {
      e.wanderT -= dt;
      if (e.wanderT <= 0) {
        e.wanderT = 2.5 + this.rng() * 3.5;
        const a = this.rng() * Math.PI * 2;
        const r = this.rng() * 9;
        e.wanderTarget.set(e.home.x + Math.cos(a) * r, 0, e.home.z + Math.sin(a) * r);
      }
      const d = Math.hypot(e.wanderTarget.x - e.group.position.x, e.wanderTarget.z - e.group.position.z);
      if (d > 0.6) {
        this._moveToward(e, e.wanderTarget.x, e.wanderTarget.z, 1.6, dt);
        moving = true;
      }
    }

    if (e.strikeT >= 0) {
      e.strikeT -= dt;
      if (e.strikeT < 0) {
        const d2 = Math.hypot(pp.x - e.group.position.x, pp.z - e.group.position.z);
        if (d2 < 2.6 && !player.dead) player.takeDamage(10, e.group.position);
      }
    }

    // Ground + hop animation.
    const ground = this.world.getHeight(e.group.position.x, e.group.position.z);
    const hop = moving ? Math.abs(Math.sin(this._t * 9 + e.phase)) * 0.18 : 0;
    const lungeF = e.strikeT >= 0 ? Math.sin(((0.3 - e.strikeT) / 0.3) * Math.PI) * 0.35 : 0;
    e.group.position.y = ground + hop + lungeF;
  }

  _updateWisp(e, dt, player) {
    const pp = player.pos;
    const dx = pp.x - e.group.position.x;
    const dz = pp.z - e.group.position.z;
    const distP = Math.hypot(dx, dz);
    e.attackCd = Math.max(0, e.attackCd - dt);

    const engaged = !player.dead && distP < 26;
    let vx = 0;
    let vz = 0;
    if (engaged) {
      if (distP < 7) {
        vx = -dx / distP;
        vz = -dz / distP;
      } else if (distP > 15) {
        vx = dx / distP;
        vz = dz / distP;
      } else {
        // Strafe in a lazy circle.
        vx = -dz / distP * 0.6;
        vz = dx / distP * 0.6;
      }
      if (e.attackCd <= 0) {
        e.attackCd = 2.6;
        const from = e.group.position.clone();
        const target = pp.clone().add(new THREE.Vector3(0, 1.3, 0));
        this._fireBolt(from, target);
      }
    } else {
      vx = Math.sin(this._t * 0.4 + e.phase) * 0.4;
      vz = Math.cos(this._t * 0.33 + e.phase) * 0.4;
    }
    const nx = e.group.position.x + vx * e.speed * dt;
    const nz = e.group.position.z + vz * e.speed * dt;
    // Wisps float, but keeping them off deep water means the melee player can
    // always reach them and their drops never sink out of reach.
    if (!this.world.isBlocked(nx, nz)) {
      e.group.position.x = nx;
      e.group.position.z = nz;
    }
    const ground = Math.max(this.world.getHeight(e.group.position.x, e.group.position.z), 0);
    const targetY = ground + 2.4 + Math.sin(this._t * 1.7 + e.phase) * 0.35;
    e.group.position.y += (targetY - e.group.position.y) * Math.min(1, dt * 3);
    e.core.rotation.y += dt * 2;
    e.core.rotation.x += dt * 1.3;
  }

  _updateBoss(e, dt, player) {
    const pp = player.pos;
    const dx = pp.x - e.group.position.x;
    const dz = pp.z - e.group.position.z;
    const distP = Math.hypot(dx, dz);
    e.attackCd = Math.max(0, e.attackCd - dt);
    e.rockCd = Math.max(0, e.rockCd - dt);

    // Stomp windup / slam.
    if (e.stompT >= 0) {
      e.stompT -= dt;
      const f = clamp(1 - e.stompT / 0.7, 0, 1);
      e.armL.rotation.x = -f * 2.2;
      e.armR.rotation.x = -f * 2.2;
      if (e.stompT < 0) {
        e.armL.rotation.x = 0.4;
        e.armR.rotation.x = 0.4;
        this.audio.stomp();
        this.shakeRequest = Math.max(this.shakeRequest, 0.55);
        this.fx.ring(e.group.position, 0xffa060, { maxRadius: 7, dur: 0.55 });
        this.fx.burst(e.group.position.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xbbaa88, {
          count: 30,
          speed: 7,
          life: 0.7,
        });
        const d2 = Math.hypot(pp.x - e.group.position.x, pp.z - e.group.position.z);
        if (d2 < 6.5 && !player.dead) player.takeDamage(26, e.group.position);
      }
    } else if (!player.dead) {
      if (distP > 4.2) {
        this._moveToward(e, pp.x, pp.z, e.speed, dt);
        // Heavy tread.
        e.phase += dt * 5;
        e.group.rotation.z = Math.sin(e.phase) * 0.05;
        e.armL.rotation.x = Math.sin(e.phase) * 0.4;
        e.armR.rotation.x = -Math.sin(e.phase) * 0.4;
      } else if (e.attackCd <= 0) {
        e.attackCd = 2.6;
        e.stompT = 0.7;
      }
      if (e.rockCd <= 0 && distP > 9 && distP < 34) {
        e.rockCd = 5;
        const from = e.group.position.clone().add(new THREE.Vector3(0, 4.4, 0));
        this._throwRock(from, pp.clone());
      }
      const dxr = pp.x - e.group.position.x;
      const dzr = pp.z - e.group.position.z;
      if (distP < 20) {
        e.group.rotation.y = angleLerp(e.group.rotation.y, Math.atan2(dxr, dzr), 1 - Math.pow(0.01, dt));
      }
    }

    e.group.position.y = this.world.getHeight(e.group.position.x, e.group.position.z);
    e.core.rotation.y += dt * 2.5;
    if (e.light) {
      // Pool lights live at scene level; follow the chest core.
      e.light.position.copy(e.group.position);
      e.light.position.y += 3.0;
    }
  }

  _updateProjectiles(dt, player) {
    const pp = player.pos;

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.group.position.addScaledVector(b.vel, dt);
      const g = b.group.position;
      const hitPlayer =
        !player.dead &&
        Math.hypot(g.x - pp.x, g.y - (pp.y + 1.2), g.z - pp.z) < 1.0;
      const hitGround = g.y <= this.world.getHeight(g.x, g.z) + 0.1;
      if (hitPlayer) player.takeDamage(7, g);
      if (b.life <= 0 || hitGround || hitPlayer) {
        this.fx.burst(g, 0x9a5cff, { count: 8, speed: 3, life: 0.35 });
        this.scene.remove(b.group);
        this.bolts.splice(i, 1);
      }
    }

    for (let i = this.rocks.length - 1; i >= 0; i--) {
      const r = this.rocks[i];
      r.life -= dt;
      r.vel.y -= 22 * dt;
      r.mesh.position.addScaledVector(r.vel, dt);
      r.mesh.rotation.x += dt * 5;
      r.mesh.rotation.z += dt * 4;
      const g = r.mesh.position;
      const ground = this.world.getHeight(g.x, g.z);
      if (g.y <= ground + 0.3 || r.life <= 0) {
        this.fx.burst(g, 0xbbaa88, { count: 20, speed: 6, life: 0.6 });
        this.fx.ring(new THREE.Vector3(g.x, ground, g.z), 0xbbaa88, { maxRadius: 3, dur: 0.4 });
        this.audio.stomp();
        if (!player.dead && Math.hypot(g.x - pp.x, g.z - pp.z) < 3.2) {
          player.takeDamage(18, g);
        }
        this.scene.remove(r.mesh); // geometry/material are shared constants
        this.rocks.splice(i, 1);
      }
    }
  }
}
