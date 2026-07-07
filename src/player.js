// The hero: a procedurally-modelled knight with walk/attack animations,
// camera-relative movement, jumping, sword combat, fireballs, mana/health
// regeneration and levelling.

import * as THREE from 'three';
import { clamp, lerp, angleLerp } from './utils.js';
import { makeGlowSprite } from './fx.js';
import { WATER_LEVEL } from './world.js';

const GRAVITY = 26;

// Every fireball is identical — share one geometry/material so casting
// allocates nothing that needs disposing.
const FIREBALL_GEO = new THREE.SphereGeometry(0.2, 10, 8);
const FIREBALL_MAT = new THREE.MeshBasicMaterial({ color: 0xffd080 });

export class Player {
  constructor(scene, world, input, fx, audio) {
    this.scene = scene;
    this.world = world;
    this.input = input;
    this.fx = fx;
    this.audio = audio;

    this.level = 1;
    this.xp = 0;
    this.xpNext = 50;
    this.maxHp = 100;
    this.hp = this.maxHp;
    this.maxMana = 60;
    this.mana = this.maxMana;
    this.dead = false;

    this.vy = 0;
    this.grounded = true;
    this.yaw = Math.PI; // model facing
    this.attackTimer = 0; // >0 while swinging
    this.attackCooldown = 0;
    this.fireCooldown = 0;
    this.hurtTimer = 0;
    this.sinceDamage = 99;
    this.walkPhase = 0;
    this.speedSmooth = 0;

    this.projectiles = [];
    this.pendingMelee = null; // set for one frame when a swing lands its active moment

    this._buildMesh();
    const s = world.spawnPoint;
    this.mesh.position.set(s.x, world.getHeight(s.x, s.z), s.z);
    scene.add(this.mesh);
  }

  get pos() {
    return this.mesh.position;
  }

  swordDamage() {
    return 14 + (this.level - 1) * 4;
  }

  fireballDamage() {
    return 26 + (this.level - 1) * 6;
  }

  // ---- procedural knight ----------------------------------------------------

  _buildMesh() {
    const g = new THREE.Group();
    const armor = new THREE.MeshStandardMaterial({ color: 0x7a8699, metalness: 0.55, roughness: 0.45 });
    const leather = new THREE.MeshLambertMaterial({ color: 0x5a3d24 });
    const skin = new THREE.MeshLambertMaterial({ color: 0xd9a878 });
    const capeMat = new THREE.MeshLambertMaterial({ color: 0x8a1f2a, side: THREE.DoubleSide });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.55, 6, 12), armor);
    body.position.y = 1.05;
    g.add(body);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.14, 12), leather);
    belt.position.y = 0.82;
    g.add(belt);

    const head = new THREE.Group();
    head.position.y = 1.72;
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), skin);
    head.add(face);
    const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.22, 10), armor);
    helm.position.y = 0.14;
    head.add(helm);
    const helmTop = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), armor);
    helmTop.position.y = 0.25;
    head.add(helmTop);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.42, 6), capeMat);
    plume.position.y = 0.6;
    head.add(plume);
    g.add(head);
    this.head = head;

    const armGeo = new THREE.CapsuleGeometry(0.11, 0.42, 4, 8);
    armGeo.translate(0, -0.3, 0);

    this.armL = new THREE.Group();
    this.armL.position.set(-0.45, 1.48, 0);
    this.armL.add(new THREE.Mesh(armGeo, armor));
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 12), leather);
    shield.rotation.z = Math.PI / 2;
    shield.position.set(-0.12, -0.45, 0);
    this.armL.add(shield);
    g.add(this.armL);

    this.armR = new THREE.Group();
    this.armR.position.set(0.45, 1.48, 0);
    this.armR.add(new THREE.Mesh(armGeo, armor));
    // Sword held in the right hand, blade up.
    const sword = new THREE.Group();
    sword.position.set(0, -0.62, 0);
    const blade = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 1.05, 0.02),
      new THREE.MeshStandardMaterial({ color: 0xcfd6e0, metalness: 0.85, roughness: 0.25 })
    );
    blade.position.y = 0.72;
    sword.add(blade);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06), leather);
    guard.position.y = 0.18;
    sword.add(guard);
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6), leather);
    sword.add(hilt);
    this.armR.add(sword);
    this.sword = sword;
    g.add(this.armR);

    const legGeo = new THREE.CapsuleGeometry(0.13, 0.5, 4, 8);
    legGeo.translate(0, -0.35, 0);
    this.legL = new THREE.Group();
    this.legL.position.set(-0.18, 0.78, 0);
    this.legL.add(new THREE.Mesh(legGeo, leather));
    g.add(this.legL);
    this.legR = new THREE.Group();
    this.legR.position.set(0.18, 0.78, 0);
    this.legR.add(new THREE.Mesh(legGeo, leather));
    g.add(this.legR);

    this.cape = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.95), capeMat);
    this.cape.position.set(0, 1.45, -0.22);
    this.cape.rotation.x = 0.15;
    g.add(this.cape);

    // Slash arc shown briefly during a swing.
    const slashGeo = new THREE.RingGeometry(0.9, 2.6, 24, 1, -Math.PI * 0.4, Math.PI * 0.8);
    slashGeo.rotateX(-Math.PI / 2);
    this.slash = new THREE.Mesh(
      slashGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff2c8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    this.slash.position.y = 1.1;
    this.slash.rotation.y = -Math.PI / 2; // ring arc opens toward +Z (model forward)
    g.add(this.slash);

    g.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    this.mesh = g;
  }

  // ---- combat ----------------------------------------------------------------

  tryAttack(camYaw) {
    if (this.attackCooldown > 0 || this.dead) return;
    this.attackCooldown = 0.48;
    this.attackTimer = 0.32;
    this.meleeApplied = false;
    // Face where the camera looks so the swing goes where the player aims.
    // Model-forward is +Z at yaw 0 while the camera sits opposite its view.
    this.yaw = camYaw + Math.PI;
    this.audio.sword();
  }

  tryFireball(camDir) {
    if (this.fireCooldown > 0 || this.dead || this.mana < 22) return;
    this.mana -= 22;
    this.fireCooldown = 0.7;
    this.audio.fireball();

    const origin = this.pos.clone().add(new THREE.Vector3(0, 1.5, 0)).addScaledVector(camDir, 0.9);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(FIREBALL_GEO, FIREBALL_MAT));
    group.add(makeGlowSprite(0xff8830, 1.7));
    // Borrowed from the fixed pool (kept in the scene) so the point-light
    // count never changes — adding/removing lights recompiles every shader.
    const light = this.fx.lightPool.acquire(0xff9040, 26, 14);
    if (light) light.position.copy(origin);
    group.position.copy(origin);
    this.scene.add(group);
    this.projectiles.push({
      group,
      light,
      vel: camDir.clone().multiplyScalar(30),
      life: 2.2,
      trail: 0,
    });
  }

  explodeFireball(p, enemies) {
    const at = p.group.position;
    this.fx.burst(at, 0xff9040, { count: 34, speed: 8, life: 0.6, gravity: 5 });
    this.fx.burst(at, 0xffe090, { count: 14, speed: 4, life: 0.4, gravity: 2 });
    this.fx.ring(at, 0xff8830, { maxRadius: 3.2, dur: 0.4 });
    this.fx.flash(at, 0xff9040, { intensity: 90, distance: 18, dur: 0.3 });
    this.audio.explosion();
    enemies.damageInRadius(at, 3.2, this.fireballDamage(), this.pos);
  }

  takeDamage(amount, fromPos) {
    if (this.dead || this.hurtTimer > 0) return;
    this.hp -= amount;
    this.hurtTimer = 0.45;
    this.sinceDamage = 0;
    this.audio.hurt();
    this.fx.burst(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xd03030, {
      count: 10,
      speed: 3,
      life: 0.5,
    });
    if (fromPos) {
      // Small knockback away from the source.
      const away = this.pos.clone().sub(fromPos).setY(0).normalize().multiplyScalar(1.4);
      const nx = this.pos.x + away.x;
      const nz = this.pos.z + away.z;
      if (!this.world.isBlocked(nx, nz)) {
        this.pos.x = nx;
        this.pos.z = nz;
      }
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
    }
  }

  gainXP(amount) {
    this.xp += amount;
    let leveled = false;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = 50 + (this.level - 1) * 45;
      this.maxHp += 18;
      this.maxMana += 8;
      this.hp = this.maxHp;
      this.mana = this.maxMana;
      leveled = true;
    }
    if (leveled) {
      this.audio.levelup();
      this.fx.burst(this.pos.clone().add(new THREE.Vector3(0, 1, 0)), 0xffe27a, {
        count: 40,
        speed: 6,
        life: 1.0,
        gravity: 2,
      });
      this.fx.ring(this.pos, 0xffe27a, { maxRadius: 3.5, dur: 0.7 });
    }
    return leveled;
  }

  heal(n) {
    this.hp = Math.min(this.maxHp, this.hp + n);
  }

  addMana(n) {
    this.mana = Math.min(this.maxMana, this.mana + n);
  }

  respawn() {
    const s = this.world.spawnPoint;
    this.mesh.position.set(s.x, this.world.getHeight(s.x, s.z), s.z);
    this.hp = this.maxHp;
    this.mana = this.maxMana;
    this.dead = false;
    this.vy = 0;
    this.hurtTimer = 0;
    this.sinceDamage = 99;
  }

  // ---- per-frame -------------------------------------------------------------

  update(dt, camYaw, camDir, enemies) {
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    this.sinceDamage += dt;

    // Regeneration.
    if (!this.dead) {
      if (this.sinceDamage > 5) this.hp = Math.min(this.maxHp, this.hp + 1.6 * dt);
      this.mana = Math.min(this.maxMana, this.mana + 5.5 * dt);
    }

    // Movement input relative to camera yaw.
    let mx = 0;
    let mz = 0;
    if (!this.dead) {
      if (this.input.isDown('KeyW')) mz -= 1;
      if (this.input.isDown('KeyS')) mz += 1;
      if (this.input.isDown('KeyA')) mx -= 1;
      if (this.input.isDown('KeyD')) mx += 1;
    }
    const moving = mx !== 0 || mz !== 0;
    const sprint = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    let speed = sprint ? 12.5 : 8;
    if (this.attackTimer > 0) speed *= 0.45;

    if (moving) {
      const len = Math.hypot(mx, mz);
      mx /= len;
      mz /= len;
      const sin = Math.sin(camYaw);
      const cos = Math.cos(camYaw);
      // camYaw is the camera's orbit angle: the camera sits at +(sin,cos)*R from
      // the player, so screen-forward on the ground is (-sin, -cos).
      const dx = (mx * cos + mz * sin) * speed * dt;
      const dz = (mz * cos - mx * sin) * speed * dt;
      // Axis-separated moves let the player slide along blocked edges.
      if (!this.world.isBlocked(this.pos.x + dx, this.pos.z)) this.pos.x += dx;
      if (!this.world.isBlocked(this.pos.x, this.pos.z + dz)) this.pos.z += dz;
      const targetYaw = Math.atan2(dx, dz);
      this.yaw = angleLerp(this.yaw, targetYaw, 1 - Math.pow(0.0001, dt));
    }
    if (this.attackTimer > 0) {
      // While swinging, keep facing the aim direction.
      this.yaw = angleLerp(this.yaw, camYaw + Math.PI, 1 - Math.pow(0.000001, dt));
    }
    this.mesh.rotation.y = this.yaw;
    this.speedSmooth = lerp(this.speedSmooth, moving ? speed : 0, 1 - Math.pow(0.001, dt));

    // Vertical: terrain following + jumping.
    const ground = this.world.getHeight(this.pos.x, this.pos.z);
    if (!this.dead && this.grounded && this.input.isDown('Space')) {
      this.vy = 9.5;
      this.grounded = false;
    }
    this.vy -= GRAVITY * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Combat inputs (hold-to-swing supported by cooldowns).
    if (!this.dead) {
      if (this.input.isMouse(0)) this.tryAttack(camYaw);
      if (this.input.isMouse(2) || this.input.isDown('KeyQ')) this.tryFireball(camDir);
    }

    // Swing animation + hit application at mid-swing.
    if (this.attackTimer > 0) {
      this.attackTimer -= dt;
      const f = 1 - Math.max(0, this.attackTimer) / 0.32; // 0 → 1 over the swing
      this.armR.rotation.x = lerp(-2.4, 0.7, Math.min(1, f * 1.35));
      this.armR.rotation.z = lerp(0.5, -0.3, f);
      this.slash.material.opacity = f < 0.25 ? f * 2.4 : Math.max(0, 0.6 * (1 - (f - 0.25) / 0.75));
      if (!this.meleeApplied && f > 0.35) {
        this.meleeApplied = true;
        const hits = enemies.meleeStrike(this.pos, this.yaw, 3.1, this.swordDamage());
        if (hits > 0) this.audio.hitEnemy();
      }
    } else {
      this.slash.material.opacity = Math.max(0, this.slash.material.opacity - dt * 6);
    }

    // Locomotion animation.
    this.walkPhase += dt * (4 + this.speedSmooth * 0.9);
    const swing = Math.sin(this.walkPhase) * clamp(this.speedSmooth / 9, 0, 1) * 0.65;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.7;
    if (this.attackTimer <= 0) {
      this.armR.rotation.x = swing * 0.7;
      this.armR.rotation.z = 0;
    }
    const bob = Math.abs(Math.sin(this.walkPhase)) * clamp(this.speedSmooth / 9, 0, 1) * 0.06;
    this.head.position.y = 1.72 + bob;
    this.cape.rotation.x = 0.15 + clamp(this.speedSmooth / 12, 0, 0.8) * 0.7 + Math.sin(this.walkPhase * 0.5) * 0.05;

    // Hurt flash: tip the body briefly.
    this.mesh.rotation.z = this.hurtTimer > 0 ? Math.sin(this.hurtTimer * 40) * 0.05 : 0;

    // Fireballs.
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.group.position.addScaledVector(p.vel, dt);
      p.trail += dt;
      if (p.trail > 0.04) {
        p.trail = 0;
        this.fx.burst(p.group.position, 0xff7a20, { count: 2, speed: 0.7, life: 0.35, gravity: -1, spread: 0.3 });
      }
      const gp = p.group.position;
      if (p.light) p.light.position.copy(gp);
      const hitGround = gp.y <= this.world.getHeight(gp.x, gp.z) + 0.15 || gp.y <= WATER_LEVEL + 0.1;
      const hitEnemy = enemies.anyWithin(gp, 1.1);
      if (p.life <= 0 || hitGround || hitEnemy) {
        if (p.light) this.fx.lightPool.release(p.light);
        this.explodeFireball(p, enemies);
        this.scene.remove(p.group);
        this.projectiles.splice(i, 1);
      }
    }
  }
}
