// The isle of Eldergrove: procedural heightfield island, water, sky with a
// full day/night cycle, instanced forests and rocks, the Elder Ruins, the five
// Ancient Crystals, fireflies, stars and drifting clouds. Everything is
// generated — no asset files.

import * as THREE from 'three';
import { clamp, lerp, smoothstep } from './utils.js';
import { makeGlowSprite } from './fx.js';

const SEED = 7;
export const WORLD_RADIUS = 160; // hard boundary for anything that walks
export const WATER_LEVEL = 0;
const TERRAIN_SIZE = 360;
const DAY_CYCLE = 200; // seconds for a full day+night

// Shared crystal geometries/materials — per-crystal materials (unique emissive
// colors) are disposed when the crystal is collected.
const CRYSTAL_GEO = {
  pedestal: new THREE.CylinderGeometry(0.75, 0.95, 0.6, 8),
  gem: new THREE.OctahedronGeometry(0.55, 0),
  beam: new THREE.CylinderGeometry(0.32, 0.6, 15, 10, 1, true),
};
const CRYSTAL_PEDESTAL_MAT = new THREE.MeshLambertMaterial({ color: 0x7d766a });
const _tmpVec = new THREE.Vector3();

function hash2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + SEED * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}

export function getHeight(x, z) {
  const d = Math.hypot(x, z);
  let h = 0;
  let amp = 1;
  let freq = 0.014;
  let norm = 0;
  for (let o = 0; o < 4; o++) {
    h += valueNoise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.13;
  }
  h /= norm;
  const island = Math.max(0, 1 - Math.pow(d / 172, 2.4));
  let y = (h * 1.35 + 0.12) * 19 * island - 4.8;
  // Flatten a circular arena at the island's heart for the Elder Ruins.
  if (d < 26) {
    y = lerp(y, 9.0, smoothstep(1 - d / 26));
  }
  return y;
}

export class World {
  constructor(scene, rng) {
    this.scene = scene;
    this.rng = rng;
    this.elapsed = DAY_CYCLE * 0.14; // start mid-morning

    this._buildLights();
    this._buildTerrain();
    this._buildWater();
    this._buildSky();
    this._buildForest();
    this._buildRuins();
    this._buildCrystals();
    this._buildFireflies();

    this.spawnPoint = this._findSpawn();
  }

  getHeight(x, z) {
    return getHeight(x, z);
  }

  isBlocked(x, z) {
    if (Math.hypot(x, z) > WORLD_RADIUS) return true;
    return getHeight(x, z) < WATER_LEVEL - 0.45; // deeper than wading depth
  }

  _findSpawn() {
    for (let r = 118; r > 40; r -= 2) {
      const y = getHeight(0, r);
      if (y > 2.2 && y < 9) return new THREE.Vector3(0, y, r);
    }
    return new THREE.Vector3(0, getHeight(0, 60), 60);
  }

  // ---- placement helper ----------------------------------------------------

  _scatter(minR, maxR, minH, maxH, maxSlope = 2.2) {
    for (let tries = 0; tries < 40; tries++) {
      const a = this.rng() * Math.PI * 2;
      const r = minR + this.rng() * (maxR - minR);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = getHeight(x, z);
      if (y < minH || y > maxH) continue;
      if (Math.abs(getHeight(x + 2, z) - y) > maxSlope) continue;
      if (Math.abs(getHeight(x, z + 2) - y) > maxSlope) continue;
      return { x, y, z };
    }
    return null;
  }

  // ---- lights ----------------------------------------------------------------

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0xbdd9ff, 0x4a5b3a, 0.7);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 260;
    this.sun.shadow.camera.left = -55;
    this.sun.shadow.camera.right = 55;
    this.sun.shadow.camera.top = 55;
    this.sun.shadow.camera.bottom = -55;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.5;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  // ---- terrain + water -------------------------------------------------------

  _buildTerrain() {
    const segs = 150;
    const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, getHeight(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();

    const colors = new Float32Array(pos.count * 3);
    const sand = new THREE.Color(0xcbbd7f);
    const grassA = new THREE.Color(0x5a9440);
    const grassB = new THREE.Color(0x3d7a32);
    const forest = new THREE.Color(0x2f6b30);
    const rock = new THREE.Color(0x7d766a);
    const snow = new THREE.Color(0xdde2e6);
    const tmp = new THREE.Color();
    const normals = geo.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const x = pos.getX(i);
      const z = pos.getZ(i);
      if (y < 1.0) tmp.copy(sand);
      else if (y < 5.5) tmp.lerpColors(grassA, grassB, clamp((y - 1) / 4.5, 0, 1));
      else if (y < 9.5) tmp.lerpColors(grassB, forest, clamp((y - 5.5) / 4, 0, 1));
      else if (y < 12.5) tmp.lerpColors(forest, rock, clamp((y - 9.5) / 3, 0, 1));
      else tmp.lerpColors(rock, snow, clamp((y - 12.5) / 3, 0, 1));
      // Slope shading + a touch of noise so fields aren't flat-looking.
      const ny = normals.getY(i);
      const v = 0.82 + 0.18 * ny + (valueNoise(x * 0.35, z * 0.35) - 0.5) * 0.14;
      colors[i * 3] = tmp.r * v;
      colors[i * 3 + 1] = tmp.g * v;
      colors[i * 3 + 2] = tmp.b * v;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.terrain = new THREE.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  _buildWater() {
    const geo = new THREE.CircleGeometry(420, 48);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshPhongMaterial({
      color: 0x2a6a9a,
      transparent: true,
      opacity: 0.82,
      shininess: 140,
      specular: 0x9fc8e8,
    });
    this.water = new THREE.Mesh(geo, mat);
    this.water.position.y = WATER_LEVEL;
    this.scene.add(this.water);
  }

  // ---- sky -------------------------------------------------------------------

  _buildSky() {
    this.scene.background = new THREE.Color(0x7db8e8);
    this.scene.fog = new THREE.Fog(0x7db8e8, 70, 400);

    this.sunSprite = makeGlowSprite(0xffedb8, 110);
    this.sunSprite.material.fog = false;
    this.scene.add(this.sunSprite);
    this.moonSprite = makeGlowSprite(0xcfe0ff, 60);
    this.moonSprite.material.fog = false;
    this.scene.add(this.moonSprite);

    // Stars on the upper hemisphere.
    const starCount = 700;
    const sp = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = this.rng() * Math.PI * 2;
      const e = Math.asin(this.rng()); // bias toward horizon is fine
      const r = 850;
      sp[i * 3] = Math.cos(a) * Math.cos(e) * r;
      sp[i * 3 + 1] = Math.sin(e) * r + 20;
      sp[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 1.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(sgeo, this.starMat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    // Puffy cloud sprites drifting overhead.
    const cloudTex = (() => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const ctx = c.getContext('2d');
      for (let i = 0; i < 18; i++) {
        const x = 40 + Math.random() * 176;
        const y = 45 + Math.random() * 40;
        const r = 18 + Math.random() * 26;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.55)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 128);
      }
      return new THREE.CanvasTexture(c);
    })();
    this.clouds = [];
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        fog: false,
      });
      const s = new THREE.Sprite(mat);
      const scale = 60 + this.rng() * 70;
      s.scale.set(scale, scale * 0.42, 1);
      s.position.set((this.rng() - 0.5) * 600, 85 + this.rng() * 45, (this.rng() - 0.5) * 600);
      s.userData.speed = 1.2 + this.rng() * 1.6;
      this.scene.add(s);
      this.clouds.push(s);
    }
  }

  // ---- vegetation + rocks ------------------------------------------------------

  _setInstance(mesh, idx, x, y, z, ry, sx, sy, sz) {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
    mesh.setMatrixAt(idx, m);
  }

  _buildForest() {
    const treeSpots = [];
    for (let i = 0; i < 240; i++) {
      const p = this._scatter(30, 148, 1.4, 11.5, 1.7);
      if (p) treeSpots.push(p);
    }
    const pines = [];
    const leafs = [];
    for (const p of treeSpots) (this.rng() < 0.62 ? pines : leafs).push(p);

    const barkMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2e });
    const pineMat = new THREE.MeshLambertMaterial({ color: 0x2d5c33 });
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x4a8a38 });

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 1.8, 6);
    trunkGeo.translate(0, 0.9, 0);
    const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, treeSpots.length);
    const coneLoGeo = new THREE.ConeGeometry(1.5, 2.7, 7);
    coneLoGeo.translate(0, 2.6, 0);
    const coneLo = new THREE.InstancedMesh(coneLoGeo, pineMat, pines.length);
    const coneHiGeo = new THREE.ConeGeometry(1.0, 2.1, 7);
    coneHiGeo.translate(0, 4.2, 0);
    const coneHi = new THREE.InstancedMesh(coneHiGeo, pineMat, pines.length);
    const ballGeo = new THREE.IcosahedronGeometry(1.5, 1);
    ballGeo.scale(1, 0.85, 1);
    ballGeo.translate(0, 2.6, 0);
    const balls = new THREE.InstancedMesh(ballGeo, leafMat, leafs.length);

    let t = 0;
    const place = (p, list, mesh, li) => {
      const s = 0.75 + this.rng() * 0.7;
      const ry = this.rng() * Math.PI * 2;
      this._setInstance(trunks, t++, p.x, p.y - 0.15, p.z, ry, s, s, s);
      this._setInstance(mesh, li, p.x, p.y - 0.15, p.z, ry, s, s, s);
      if (list === pines) this._setInstance(coneHi, li, p.x, p.y - 0.15, p.z, ry, s, s, s);
    };
    pines.forEach((p, i) => place(p, pines, coneLo, i));
    leafs.forEach((p, i) => place(p, leafs, balls, i));

    for (const m of [trunks, coneLo, coneHi, balls]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.instanceMatrix.needsUpdate = true;
      this.scene.add(m);
    }

    // Rocks with slight per-instance tinting.
    const rockGeo = new THREE.DodecahedronGeometry(0.8, 0);
    const rockMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const rockCount = 120;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    const rc = new THREE.Color();
    let placedRocks = 0;
    for (let i = 0; i < rockCount; i++) {
      const p = this._scatter(20, 152, 0.4, 14, 3);
      if (!p) continue;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(this.rng() * Math.PI, this.rng() * Math.PI, this.rng() * Math.PI)
      );
      const s = 0.4 + this.rng() * 1.6;
      m.compose(
        new THREE.Vector3(p.x, p.y - s * 0.3, p.z),
        q,
        new THREE.Vector3(s, s * (0.7 + this.rng() * 0.5), s)
      );
      rocks.setMatrixAt(placedRocks, m);
      const g = 0.45 + this.rng() * 0.3;
      rocks.setColorAt(placedRocks, rc.setRGB(g, g * 0.98, g * 0.92));
      placedRocks++;
    }
    rocks.count = placedRocks;
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    this.scene.add(rocks);

    // Grass tufts: three crossed triangular blades, vertex-color gradient.
    const gPos = [];
    const gCol = [];
    const base = new THREE.Color(0x2c5a24);
    const tip = new THREE.Color(0x7fae4a);
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI;
      const dx = Math.cos(a) * 0.14;
      const dz = Math.sin(a) * 0.14;
      gPos.push(-dx, 0, -dz, dx, 0, dz, 0, 0.55, 0);
      gCol.push(base.r, base.g, base.b, base.r, base.g, base.b, tip.r, tip.g, tip.b);
    }
    const grassGeo = new THREE.BufferGeometry();
    grassGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    grassGeo.setAttribute('color', new THREE.Float32BufferAttribute(gCol, 3));
    grassGeo.computeVertexNormals();
    const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const grassCount = 700;
    const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassCount);
    let placedGrass = 0;
    for (let i = 0; i < grassCount; i++) {
      const p = this._scatter(18, 145, 1.2, 9, 2.5);
      if (!p) continue;
      const s = 0.8 + this.rng() * 1.1;
      this._setInstance(grass, placedGrass++, p.x, p.y, p.z, this.rng() * Math.PI, s, s * (0.8 + this.rng() * 0.6), s);
    }
    grass.count = placedGrass;
    grass.receiveShadow = true;
    grass.instanceMatrix.needsUpdate = true;
    this.scene.add(grass);

    // Glowing mushrooms for the night forest.
    const stemGeo = new THREE.CylinderGeometry(0.06, 0.1, 0.35, 6);
    stemGeo.translate(0, 0.18, 0);
    const capGeo = new THREE.ConeGeometry(0.24, 0.26, 8);
    capGeo.translate(0, 0.44, 0);
    const stemMat = new THREE.MeshLambertMaterial({ color: 0xd8d2c0 });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x1c4a44,
      emissive: 0x2fe8c8,
      emissiveIntensity: 1.4,
      roughness: 0.6,
    });
    const mushCount = 48;
    const stems = new THREE.InstancedMesh(stemGeo, stemMat, mushCount);
    const caps = new THREE.InstancedMesh(capGeo, capMat, mushCount);
    let placedMush = 0;
    for (let i = 0; i < mushCount; i++) {
      const p = this._scatter(26, 140, 1.4, 10, 2.5);
      if (!p) continue;
      const s = 0.7 + this.rng() * 0.9;
      this._setInstance(stems, placedMush, p.x, p.y, p.z, 0, s, s, s);
      this._setInstance(caps, placedMush, p.x, p.y, p.z, 0, s, s, s);
      placedMush++;
    }
    stems.count = caps.count = placedMush;
    stems.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    this.scene.add(stems, caps);

    // Wildflowers with per-instance colors.
    const flowerGeo = new THREE.OctahedronGeometry(0.1, 0);
    flowerGeo.translate(0, 0.22, 0);
    const flowerMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const flowerCount = 170;
    const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    const palette = [0xe86a8a, 0xf0d060, 0xf5f0e0, 0x9a6ae8, 0xe89a50];
    const fc = new THREE.Color();
    let placedFlowers = 0;
    for (let i = 0; i < flowerCount; i++) {
      const p = this._scatter(16, 140, 1.2, 8, 2.5);
      if (!p) continue;
      this._setInstance(flowers, placedFlowers, p.x, p.y, p.z, 0, 1, 1, 1);
      flowers.setColorAt(placedFlowers, fc.setHex(palette[Math.floor(this.rng() * palette.length)]));
      placedFlowers++;
    }
    flowers.count = placedFlowers;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    this.scene.add(flowers);
  }

  // ---- ruins + crystals ---------------------------------------------------------

  _buildRuins() {
    const stone = new THREE.MeshLambertMaterial({ color: 0x8d8578 });
    const group = new THREE.Group();
    const ARENA_Y = 9.0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.cos(a) * 11;
      const z = Math.sin(a) * 11;
      const broken = this.rng() < 0.35;
      const h = broken ? 1.6 + this.rng() * 1.6 : 4.2 + this.rng() * 1.2;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.68, h, 10), stone);
      pillar.position.set(x, ARENA_Y + h / 2, z);
      pillar.castShadow = pillar.receiveShadow = true;
      group.add(pillar);
      if (!broken) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 1.6), stone);
        cap.position.set(x, ARENA_Y + h + 0.2, z);
        cap.castShadow = cap.receiveShadow = true;
        group.add(cap);
      }
    }
    // A couple of fallen pillars.
    for (let i = 0; i < 2; i++) {
      const a = this.rng() * Math.PI * 2;
      const len = 3.4;
      const fallen = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, len, 10), stone);
      fallen.rotation.z = Math.PI / 2;
      fallen.rotation.y = a;
      fallen.position.set(Math.cos(a) * 6.5, ARENA_Y + 0.55, Math.sin(a) * 6.5);
      fallen.castShadow = fallen.receiveShadow = true;
      group.add(fallen);
    }
    const altar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 2.6), stone);
    altar.position.set(0, ARENA_Y + 0.45, 0);
    altar.castShadow = altar.receiveShadow = true;
    group.add(altar);
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.35, 4.2), stone);
    step.position.set(0, ARENA_Y + 0.17, 0);
    step.receiveShadow = true;
    group.add(step);
    this.scene.add(group);
    this.ruinsCenter = new THREE.Vector3(0, ARENA_Y, 0);
  }

  _buildCrystals() {
    this.crystals = [];
    const colors = [0x35e0ff, 0x7a5cff, 0x3cff9e, 0xff5ce8, 0xffc84a];
    const spots = [];
    let guard = 0;
    while (spots.length < 5 && guard++ < 400) {
      const p = this._scatter(55, 122, 1.6, 11, 2.5);
      if (!p) continue;
      if (spots.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 48)) continue;
      spots.push(p);
    }
    // Extremely unlikely fallback: relax separation.
    while (spots.length < 5) {
      const p = this._scatter(45, 130, 1.2, 12, 3);
      if (p) spots.push(p);
    }

    spots.forEach((p, i) => {
      const color = colors[i];
      const group = new THREE.Group();
      group.position.set(p.x, p.y, p.z);

      const pedestal = new THREE.Mesh(CRYSTAL_GEO.pedestal, CRYSTAL_PEDESTAL_MAT);
      pedestal.position.y = 0.3;
      pedestal.castShadow = pedestal.receiveShadow = true;
      group.add(pedestal);

      const gem = new THREE.Mesh(
        CRYSTAL_GEO.gem,
        new THREE.MeshStandardMaterial({
          color: 0x0a2530,
          emissive: color,
          emissiveIntensity: 1.7,
          metalness: 0.1,
          roughness: 0.25,
        })
      );
      gem.scale.set(1, 1.6, 1);
      gem.position.y = 1.6;
      gem.castShadow = true;
      group.add(gem);

      const light = new THREE.PointLight(color, 26, 22, 2);
      light.position.y = 1.8;
      group.add(light);

      const beam = new THREE.Mesh(
        CRYSTAL_GEO.beam,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.13,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        })
      );
      beam.position.y = 7.5;
      group.add(beam);

      const glow = makeGlowSprite(color, 3.4);
      glow.position.y = 1.6;
      group.add(glow);

      this.scene.add(group);
      this.crystals.push({
        index: i,
        color,
        group,
        gem,
        beam,
        light,
        collected: false,
        pos: new THREE.Vector3(p.x, p.y + 1.6, p.z),
        basePos: new THREE.Vector3(p.x, p.y, p.z),
      });
    });
  }

  collectCrystal(c) {
    c.collected = true;
    // Keep the (darkened) light in the scene: changing the point-light count
    // forces Three.js to recompile every lit material's shader.
    c.light.getWorldPosition(_tmpVec);
    c.group.remove(c.light);
    c.light.intensity = 0;
    c.light.position.copy(_tmpVec);
    this.scene.add(c.light);
    this.scene.remove(c.group);
    c.gem.material.dispose();
    c.beam.material.dispose();
  }

  // ---- fireflies -----------------------------------------------------------------

  _buildFireflies() {
    const count = 110;
    this.fireflyBase = [];
    const fp = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const p = this._scatter(15, 140, 1.0, 10, 4) || { x: 0, y: 9, z: 10 };
      const y = p.y + 0.8 + this.rng() * 2.2;
      fp[i * 3] = p.x;
      fp[i * 3 + 1] = y;
      fp[i * 3 + 2] = p.z;
      this.fireflyBase.push({ x: p.x, y, z: p.z, phase: this.rng() * Math.PI * 2 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fireflyMat = new THREE.PointsMaterial({
      color: 0xbaff5e,
      size: 0.22,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fireflies = new THREE.Points(geo, this.fireflyMat);
    this.fireflies.frustumCulled = false;
    this.scene.add(this.fireflies);
  }

  // ---- per-frame update ------------------------------------------------------------

  update(dt, playerPos) {
    this.elapsed += dt;
    const t = this.elapsed;

    // Water shimmer.
    this.water.position.y = WATER_LEVEL + Math.sin(t * 0.7) * 0.06;

    // Day/night.
    const a = (this.elapsed / DAY_CYCLE) * Math.PI * 2;
    const elev = Math.sin(a);
    const dayF = clamp(elev * 1.7, 0, 1);
    const nightF = clamp(-elev * 1.7, 0, 1);
    this.dayFactor = dayF;
    this.nightFactor = nightF;

    const sunDir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0.35).normalize();
    const moonDir = new THREE.Vector3(-Math.cos(a), -Math.sin(a), 0.3).normalize();
    const lightDir = elev >= 0 ? sunDir : moonDir;

    this.sun.position.copy(playerPos).addScaledVector(lightDir, 110);
    this.sun.target.position.copy(playerPos);

    const skyDay = new THREE.Color(0x7db8e8);
    const skySet = new THREE.Color(0xe08a52);
    const skyNight = new THREE.Color(0x0a1228);
    const sky = new THREE.Color();
    if (elev >= 0) sky.lerpColors(skySet, skyDay, smoothstep(clamp(elev * 3, 0, 1)));
    else sky.lerpColors(skySet, skyNight, smoothstep(clamp(-elev * 3, 0, 1)));
    this.scene.background.copy(sky);
    this.scene.fog.color.copy(sky);

    if (elev >= 0) {
      const warm = new THREE.Color(0xffb070);
      const noon = new THREE.Color(0xfff2d8);
      this.sun.color.lerpColors(warm, noon, smoothstep(clamp(elev * 2.2, 0, 1)));
      this.sun.intensity = 0.25 + 2.6 * Math.pow(dayF, 0.7);
    } else {
      this.sun.color.set(0xa8c2ff);
      this.sun.intensity = 0.15 + 0.45 * Math.pow(nightF, 0.7);
    }
    this.hemi.intensity = 0.16 + 0.55 * dayF + 0.06 * nightF;

    this.sunSprite.position.copy(sunDir).multiplyScalar(720);
    this.sunSprite.material.opacity = clamp(elev * 4 + 0.4, 0, 1);
    this.moonSprite.position.copy(moonDir).multiplyScalar(720);
    this.moonSprite.material.opacity = clamp(-elev * 4 + 0.4, 0, 1);
    this.starMat.opacity = nightF * 0.9;
    this.fireflyMat.opacity = (nightF * 0.85 + Math.max(0, 0.35 - dayF)) * (0.75 + 0.25 * Math.sin(t * 3));

    for (const cl of this.clouds) {
      cl.position.x += cl.userData.speed * dt;
      if (cl.position.x > 340) cl.position.x = -340;
      cl.material.opacity = 0.14 + dayF * 0.38;
    }

    // Fireflies drift.
    if (nightF > 0.02 || this.fireflyMat.opacity > 0.02) {
      const fp = this.fireflies.geometry.attributes.position;
      for (let i = 0; i < this.fireflyBase.length; i++) {
        const b = this.fireflyBase[i];
        fp.setXYZ(
          i,
          b.x + Math.sin(t * 0.7 + b.phase) * 1.2,
          b.y + Math.sin(t * 1.1 + b.phase * 2) * 0.5,
          b.z + Math.cos(t * 0.6 + b.phase) * 1.2
        );
      }
      fp.needsUpdate = true;
    }

    // Crystals: rotate, bob, pulse.
    for (const c of this.crystals) {
      if (c.collected) continue;
      c.gem.rotation.y += dt * 1.2;
      c.gem.position.y = 1.6 + Math.sin(t * 1.8 + c.index * 1.3) * 0.18;
      c.light.intensity = 22 + Math.sin(t * 2.2 + c.index) * 7;
    }
  }
}
