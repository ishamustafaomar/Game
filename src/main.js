// Eldergrove — entry point. Owns the renderer, camera, game states
// (title / playing / paused / dead / victory), and glues the world, player,
// enemies, pickups and HUD together.

import * as THREE from 'three';
import { mulberry32, clamp, wrapAngle } from './utils.js';
import { Input } from './input.js';
import { AudioFX } from './audio.js';
import { FX, makeGlowSprite } from './fx.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Enemies } from './enemies.js';
import { HUD } from './hud.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 2000);

const rng = mulberry32(20260706);
const input = new Input(canvas);
const audio = new AudioFX();
const fx = new FX(scene);
const world = new World(scene, rng);
const player = new Player(scene, world, input, fx, audio);
const enemies = new Enemies(scene, world, fx, audio, rng);
enemies.populate(world.crystals, world.spawnPoint);
const hud = new HUD();

const TOTAL_CRYSTALS = world.crystals.length;

// ---- game state ---------------------------------------------------------------

let state = 'title';
let camYaw = 0;
let camPitch = 0.42;
let camDist = 7.5;
let shakeT = 0;
let crystalCount = 0;
let kills = 0;
let gameTime = 0;
let victoryDelay = -1;
let lastHp = player.hp;
let bossAwakened = false;

const pickups = [];

hud.setQuest(`Recover the ${TOTAL_CRYSTALS} Ancient Crystals`);
hud.setCrystals(0);
hud.showScreen('title');

// ---- pickups --------------------------------------------------------------------

// Shared across all drops so removal needs no dispose.
const HEART_GEO = new THREE.OctahedronGeometry(0.26, 0);
const HEART_MAT = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xe03030, emissiveIntensity: 1.6 });
const MANA_GEO = new THREE.IcosahedronGeometry(0.24, 0);
const MANA_MAT = new THREE.MeshStandardMaterial({ color: 0x000030, emissive: 0x3a7bd5, emissiveIntensity: 1.8 });

function spawnPickup(type, pos) {
  const group = new THREE.Group();
  if (type === 'heart') {
    group.add(new THREE.Mesh(HEART_GEO, HEART_MAT));
    group.add(makeGlowSprite(0xe03030, 1.4));
  } else {
    group.add(new THREE.Mesh(MANA_GEO, MANA_MAT));
    group.add(makeGlowSprite(0x3a7bd5, 1.4));
  }
  // Clamp to the water surface so drops from foes killed over the shallows
  // never sink below the (opaque) sea.
  const y = Math.max(world.getHeight(pos.x, pos.z), 0);
  group.position.set(pos.x, y + 0.7, pos.z);
  scene.add(group);
  pickups.push({ group, type, life: 35, baseY: y + 0.7, phase: rng() * Math.PI * 2 });
}

function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.life -= dt;
    p.group.rotation.y += dt * 2.2;
    p.group.position.y = p.baseY + Math.sin(world.elapsed * 2.4 + p.phase) * 0.14;
    const d = p.group.position.distanceTo(player.pos.clone().add(new THREE.Vector3(0, 1, 0)));
    if (d < 1.7 && !player.dead) {
      if (p.type === 'heart') {
        player.heal(28);
        fx.burst(p.group.position, 0xe03030, { count: 14, speed: 3, life: 0.5, gravity: -2 });
      } else {
        player.addMana(30);
        fx.burst(p.group.position, 0x3a7bd5, { count: 14, speed: 3, life: 0.5, gravity: -2 });
      }
      audio.pickup();
      p.life = 0;
    }
    if (p.life <= 0) {
      scene.remove(p.group);
      pickups.splice(i, 1);
    }
  }
}

// ---- combat glue ------------------------------------------------------------------

enemies.onDeath = (e) => {
  kills++;
  const leveled = player.gainXP(e.xp);
  if (leveled) hud.message(`⚔ Level ${player.level}! ⚔`);
  if (e.type === 'boss') {
    victoryDelay = 2.0;
    hud.setBoss(null);
    return;
  }
  const roll = rng();
  if (roll < 0.30) spawnPickup('heart', e.group.position);
  else if (roll < 0.60) spawnPickup('mana', e.group.position);
};

function checkCrystals() {
  if (player.dead) return; // a corpse shouldn't collect crystals or wake the boss
  for (const c of world.crystals) {
    if (c.collected) continue;
    if (player.pos.distanceTo(c.basePos) < 2.8) {
      world.collectCrystal(c);
      crystalCount++;
      audio.crystal();
      fx.burst(c.pos, c.color, { count: 46, speed: 6, life: 1.1, gravity: 1 });
      fx.ring(c.basePos, c.color, { maxRadius: 4, dur: 0.7 });
      hud.setCrystals(crystalCount);
      if (crystalCount < TOTAL_CRYSTALS) {
        hud.message(`Ancient Crystal recovered — ${TOTAL_CRYSTALS - crystalCount} remain`);
      } else {
        hud.setQuest('Slay the Crystal Guardian at the Elder Ruins!');
        hud.message('The Crystal Guardian has awakened!', 4.5);
        bossAwakened = true;
        enemies.spawnBoss(world.ruinsCenter);
      }
    }
  }
}

// ---- state transitions ---------------------------------------------------------------

// Pointer lock can be denied (iframes, permission policy) or refuse to
// re-engage for ~1.3s after the user pressed Esc. On repeated failure the
// game falls back to raw mouse-move look so it always stays playable.
let lockUnavailable = false;
let lockRetryPending = false;

function enableFreeLook() {
  lockUnavailable = true;
  input.freeLook = true;
}

function requestLock(retryOnFail = true) {
  if (lockUnavailable || document.pointerLockElement === canvas) return;
  if (!canvas.requestPointerLock) {
    enableFreeLook();
    return;
  }
  const onFail = () => {
    if (!retryOnFail) {
      enableFreeLook();
      return;
    }
    if (lockRetryPending) return;
    lockRetryPending = true;
    setTimeout(() => {
      lockRetryPending = false;
      if (state === 'playing' && document.pointerLockElement !== canvas) requestLock(false);
    }, 1400);
  };
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(onFail);
  } catch {
    onFail();
  }
}

function pauseGame() {
  state = 'paused';
  hud.showScreen('pause');
}

function startGame() {
  audio.init();
  input.buttons.clear();
  state = 'playing';
  hud.showScreen(null);
  hud.message('Recover the Ancient Crystals…', 4);
  requestLock();
}

function resumeGame() {
  input.buttons.clear();
  state = 'playing';
  hud.showScreen(null);
  requestLock();
}

function onPlayerDeath() {
  state = 'dead';
  shakeT = 0; // updateCamera runs with dt=0 on this screen — a pending shake would jitter forever
  audio.death();
  hud.showScreen('death');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function onVictory() {
  state = 'victory';
  shakeT = 0;
  victoryDelay = -1;
  audio.victory();
  hud.setVictoryStats(gameTime, player.level, kills);
  hud.showScreen('victory');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

document.getElementById('btn-play').addEventListener('click', startGame);
document.getElementById('btn-resume').addEventListener('click', resumeGame);
document.getElementById('btn-respawn').addEventListener('click', () => {
  player.respawn();
  lastHp = player.hp;
  resumeGame();
});
document.getElementById('btn-again').addEventListener('click', () => window.location.reload());

canvas.addEventListener('click', () => {
  if (state === 'playing') requestLock();
});

// When pointer lock is expected but currently off, a canvas click is a
// "re-capture the mouse" gesture — swallow the attack it would trigger.
// (Registered after Input's own mousedown listener, so it runs second.)
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0 && state === 'playing' && !lockUnavailable && document.pointerLockElement !== canvas) {
    input.buttons.delete(0);
  }
});

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && state === 'playing') {
    pauseGame();
  }
});

document.addEventListener('pointerlockerror', () => {
  // One retry is scheduled by requestLock's rejection handler; if the
  // browser also refuses via the error event while playing, fall back.
  if (state === 'playing' && !lockRetryPending) enableFreeLook();
});

// Any user gesture may be needed to (re)start a suspended AudioContext
// (Safari/iOS, or an 'interrupted' context after a phone call).
document.addEventListener('pointerdown', () => audio.unlock());

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyM') {
    const muted = audio.toggleMute();
    hud.message(muted ? 'Sound muted' : 'Sound on', 1.5);
  }
  // Esc pauses via the pointerlockchange path when locked; these cover
  // unlocked/fallback play where Esc reaches the page directly.
  if ((e.code === 'Escape' || e.code === 'KeyP') && state === 'playing') {
    pauseGame();
  }
  if (e.code === 'KeyR' && state === 'dead') {
    player.respawn();
    lastHp = player.hp;
    resumeGame();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- camera ----------------------------------------------------------------------------

const camTarget = new THREE.Vector3();
const camDirTmp = new THREE.Vector3();

function updateCamera(dt) {
  const m = input.consumeMouse();
  // Wrap so camYaw never drifts multiple turns from atan2-bounded angles.
  camYaw = wrapAngle(camYaw - m.dx * 0.0031);
  camPitch = clamp(camPitch + m.dy * 0.0027, -0.18, 1.25);
  camDist = clamp(camDist + input.consumeWheel() * 0.005, 3.5, 13);

  camTarget.copy(player.pos).add(new THREE.Vector3(0, 2.0, 0));
  const cp = Math.cos(camPitch);
  const offset = new THREE.Vector3(Math.sin(camYaw) * cp, Math.sin(camPitch), Math.cos(camYaw) * cp).multiplyScalar(camDist);
  const pos = camTarget.clone().add(offset);
  const minY = world.getHeight(pos.x, pos.z) + 0.5;
  if (pos.y < minY) pos.y = minY;

  if (shakeT > 0) {
    shakeT = Math.max(0, shakeT - dt);
    const s = shakeT * 0.35;
    pos.x += (Math.random() - 0.5) * s;
    pos.y += (Math.random() - 0.5) * s;
    pos.z += (Math.random() - 0.5) * s;
  }

  camera.position.copy(pos);
  camera.lookAt(camTarget);
}

// ---- main loop --------------------------------------------------------------------------

const clock = new THREE.Clock();

// One fixed step of gameplay simulation (only meaningful while playing).
function stepSim(dt) {
  gameTime += dt;
  updateCamera(dt);
  camera.getWorldDirection(camDirTmp);

  player.update(dt, camYaw, camDirTmp.clone(), enemies);
  enemies.update(dt, player);
  world.update(dt, player.pos);
  fx.update(dt);
  updatePickups(dt);
  checkCrystals();

  // Camera shake requested by heavy impacts.
  if (enemies.shakeRequest > 0) {
    shakeT = Math.max(shakeT, enemies.shakeRequest);
    enemies.shakeRequest = 0;
  }

  // Damage feedback.
  if (player.hp < lastHp - 0.01) hud.damageFlash();
  lastHp = player.hp;

  // HUD.
  hud.setHealth(player.hp, player.maxHp);
  hud.setMana(player.mana, player.maxMana);
  hud.setXP(player.xp, player.xpNext, player.level);
  hud.setBoss(enemies.boss ? enemies.boss.hp / enemies.boss.maxHp : null);
  hud.drawMinimap(player.pos, camYaw, world.crystals, enemies.boss, enemies.list);

  if (victoryDelay > 0) {
    victoryDelay -= dt;
    if (victoryDelay <= 0) onVictory();
  }

  if (player.dead && state === 'playing') {
    // A trade-kill after the boss is already slain is still a won game —
    // don't let a posthumous hit swallow the earned victory.
    if (victoryDelay > 0) onVictory();
    else onPlayerDeath();
  }
}

// Debug/testing handle (also handy in the browser console for tinkering).
window.__game = {
  player,
  enemies,
  world,
  fx,
  input,
  get state() {
    return state;
  },
  get crystalCount() {
    return crystalCount;
  },
  get kills() {
    return kills;
  },
  get camYaw() {
    return camYaw;
  },
  // Deterministically advance the simulation (for tests / experiments).
  step(seconds, h = 1 / 60) {
    const n = Math.max(1, Math.round(seconds / h));
    for (let i = 0; i < n && state === 'playing'; i++) stepSim(h);
  },
};

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (state === 'title') {
    // Slow showcase orbit around the island.
    const t = world.elapsed * 0.06;
    camera.position.set(Math.cos(t) * 85, 34, Math.sin(t) * 85);
    camera.lookAt(0, 9, 0);
    world.update(dt, camera.position);
    fx.update(dt);
  } else if (state === 'playing') {
    stepSim(dt);
  } else {
    // paused / dead / victory: keep the world breathing gently, no simulation.
    world.update(0, player.pos);
    if (state !== 'paused') updateCamera(0);
  }

  hud.update(dt);
  renderer.render(scene, camera);
}

tick();
