// Lightweight visual effects: a pooled CPU particle system (additive Points —
// dead particles fade to black, which is invisible under additive blending),
// expanding shockwave rings, and short-lived point lights for flashes.

import * as THREE from 'three';

const MAX_PARTICLES = 1400;

export class FX {
  constructor(scene) {
    this.scene = scene;

    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    for (let i = 0; i < MAX_PARTICLES; i++) this.positions[i * 3 + 1] = -9999;
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.vel = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.grav = new Float32Array(MAX_PARTICLES);
    this.baseColor = new Float32Array(MAX_PARTICLES * 3);
    this.cursor = 0;

    this.rings = [];
    this.lights = [];
  }

  burst(pos, colorHex, { count = 20, speed = 5, life = 0.7, gravity = 6, spread = 1 } = {}) {
    const c = new THREE.Color(colorHex);
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      this.positions[i * 3] = pos.x + (Math.random() - 0.5) * spread * 0.5;
      this.positions[i * 3 + 1] = pos.y + (Math.random() - 0.5) * spread * 0.5;
      this.positions[i * 3 + 2] = pos.z + (Math.random() - 0.5) * spread * 0.5;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const s = speed * (0.35 + Math.random() * 0.65);
      this.vel[i * 3] = Math.sin(phi) * Math.cos(theta) * s;
      this.vel[i * 3 + 1] = Math.abs(Math.cos(phi)) * s * 0.9 + speed * 0.15;
      this.vel[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * s;
      const l = life * (0.6 + Math.random() * 0.4);
      this.life[i] = l;
      this.maxLife[i] = l;
      this.grav[i] = gravity;
      const shade = 0.7 + Math.random() * 0.3;
      this.baseColor[i * 3] = c.r * shade;
      this.baseColor[i * 3 + 1] = c.g * shade;
      this.baseColor[i * 3 + 2] = c.b * shade;
    }
  }

  ring(pos, colorHex, { maxRadius = 4, dur = 0.5, y = 0.15 } = {}) {
    const geo = new THREE.TorusGeometry(1, 0.09, 8, 40);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, pos.y + y, pos.z);
    this.scene.add(mesh);
    this.rings.push({ mesh, t: 0, dur, maxRadius });
  }

  flash(pos, colorHex, { intensity = 60, distance = 16, dur = 0.25 } = {}) {
    const light = new THREE.PointLight(colorHex, intensity, distance, 2);
    light.position.copy(pos);
    this.scene.add(light);
    this.lights.push({ light, t: 0, dur, intensity });
  }

  update(dt) {
    const pos = this.positions;
    const col = this.colors;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        pos[i * 3 + 1] = -9999;
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0;
        continue;
      }
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      pos[i * 3] += this.vel[i * 3] * dt;
      pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      col[i * 3] = this.baseColor[i * 3] * f;
      col[i * 3 + 1] = this.baseColor[i * 3 + 1] * f;
      col[i * 3 + 2] = this.baseColor[i * 3 + 2] * f;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const f = r.t / r.dur;
      if (f >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const radius = 0.2 + f * r.maxRadius;
      r.mesh.scale.set(radius, radius, 1);
      r.mesh.material.opacity = 0.9 * (1 - f);
    }

    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.t += dt;
      const f = l.t / l.dur;
      if (f >= 1) {
        this.scene.remove(l.light);
        l.light.dispose();
        this.lights.splice(i, 1);
        continue;
      }
      l.light.intensity = l.intensity * (1 - f);
    }
  }
}

// Soft radial glow texture shared by sprites (crystals, wisps, fireballs, sun…).
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

export function makeGlowSprite(colorHex, scale = 2) {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: colorHex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(scale, scale, 1);
  return s;
}
