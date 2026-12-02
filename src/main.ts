import * as THREE from 'three';
import { Car } from './car/physics';
import { Input } from './car/input';
import { makeCar } from './car/taxiModel';
import { fetchBinary, parseGraph, type Graph, type Manifest } from './world/format';
import { TileManager } from './world/TileManager';
import { CASTLE_R } from './world/landmarks';
import { Hud } from './ui/hud';
import { MissionUi } from './ui/missionUi';
import { Missions, JOB_INFO } from './game/missions';
import { Router } from './game/router';
import { load as loadSave } from './game/save';
import { Beacon, GpsLine } from './world/markers';

const CITY = new URLSearchParams(location.search).get('city') ?? 'gaziantep';
const BASE = `${import.meta.env.BASE_URL}cities/${CITY}/`;

// ---------------------------------------------------------------- kalite
const input = new Input();
type Quality = 'low' | 'high';
const stored = (() => { try { return localStorage.getItem('quality') as Quality | null; } catch { return null; } })();
const quality: Quality = (new URLSearchParams(location.search).get('q') as Quality) ?? stored ?? (input.isTouch ? 'low' : 'high');
const HIGH = quality === 'high';
input.onQuality = () => {
  try { localStorage.setItem('quality', HIGH ? 'low' : 'high'); } catch { /* yok say */ }
  location.reload();
};

// ---------------------------------------------------------------- sahne
const renderer = new THREE.WebGLRenderer({ antialias: HIGH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, HIGH ? 2 : 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = HIGH;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app')!.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#bfd8ef');
const VIEW = HIGH ? 1500 : 950;
scene.fog = new THREE.Fog('#d3dfe9', VIEW * 0.35, VIEW * 0.95);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, VIEW * 1.1);

scene.add(new THREE.HemisphereLight('#d6e8ff', '#bfa983', 1.25));
const sun = new THREE.DirectionalLight('#fff0d8', 2.6);
const SUN_DIR = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();
if (HIGH) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
}
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(VIEW * 3, VIEW * 3), new THREE.MeshStandardMaterial({ color: '#cdbb96', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- veri
const loadingEl = document.getElementById('loading')!;
const manifest: Manifest = await (await fetch(BASE + 'manifest.json')).json();
const graph: Graph = parseGraph(await fetchBinary(BASE + 'graph.bin'));
document.getElementById('credit')!.textContent = manifest.attribution;

const tiles = new TileManager(scene, BASE, manifest, VIEW, HIGH ? 3 : 2);
tiles.shadows = HIGH;
const hud = new Hud(manifest.pois);

// ---------------------------------------------------------------- araç
const car = new Car();
const taxi = makeCar('#f5c400', true);
scene.add(taxi);

/** (x,y)'ye en yakın grafik kenarını bul; aracı o kenarın üstüne, kenar yönünde koy. */
function placeOnRoad(x: number, y: number, maxCls = 9, avoid?: { x: number; y: number; r: number }) {
  let best = { d: Infinity, x: 0, y: 0, h: 0 };
  for (const e of graph.edges) {
    if (e.cls > maxCls) continue;
    const p = e.pts;
    for (let i = 0; i < p.length / 2 - 1; i++) {
      const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy; if (L2 < 1) continue;
      const t = Math.max(0.1, Math.min(0.9, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + dx * t, py = ay + dy * t;
      if (avoid && Math.hypot(px - avoid.x, py - avoid.y) < avoid.r) continue;
      const d = Math.hypot(px - x, py - y);
      if (d < best.d) best = { d, x: px, y: py, h: Math.atan2(dy, dx) };
    }
  }
  car.place(best.x, best.y, best.h);
}

const castle = manifest.pois.find(p => p.type === 'kale');
const start = castle ?? { x: 0, y: 0 };
placeOnRoad(start.x, start.y, 3, castle ? { x: castle.x, y: castle.y, r: CASTLE_R + 40 } : undefined);
input.onReset = () => placeOnRoad(car.x, car.y);

// ---------------------------------------------------------------- görevler
const router = new Router(graph);
const beacon = new Beacon(scene);
const gps = new GpsLine(scene);
let missions: Missions;
const ui = new MissionUi(() => missions.accept(), () => missions.decline());
missions = new Missions(car, router, manifest.pois, loadSave(), ui, beacon, gps);
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'KeyE' || e.code === 'Enter') missions.accept();
  if (e.code === 'KeyQ') missions.decline();
  if (e.code === 'KeyX') missions.abandon();
});

// ---------------------------------------------------------------- kamera
let camMode: 'chase' | 'top' = 'chase';
input.onCamera = () => { camMode = camMode === 'chase' ? 'top' : 'chase'; camera.up.set(0, 1, 0); snapCam = true; };
let snapCam = true;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function updateCamera(dt: number) {
  const fx = Math.cos(car.heading), fz = -Math.sin(car.heading);
  const cp = taxi.position;
  if (camMode === 'chase') {
    const back = 9 + car.kmh * 0.03;
    tmp.set(cp.x - fx * back, cp.y + 4 + car.kmh * 0.01, cp.z - fz * back);
    tmp2.set(cp.x + fx * 4, cp.y + 1.2, cp.z + fz * 4);
  } else {
    tmp.set(cp.x - fx * 15, 150, cp.z - fz * 15);
    tmp2.set(cp.x + fx * 10, 0, cp.z + fz * 10);
  }
  const k = snapCam ? 1 : 1 - Math.exp(-dt * (camMode === 'chase' ? 6 : 3));
  camPos.lerp(tmp, k); camLook.lerp(tmp2, k);
  // kamera binanın içine girmesin: araca doğru yaklaştır
  if (camMode === 'chase') {
    for (let s = 0; s < 6 && tiles.solidAt(camPos.x, -camPos.z); s++) camPos.lerp(tmp.set(cp.x, camPos.y, cp.z), 0.3);
  }
  snapCam = false;
  camera.position.copy(camPos);
  camera.lookAt(camLook);
}

// ---------------------------------------------------------------- dokunmatik
if (input.isTouch) document.body.classList.add('touch');
input.bindTouch(document.getElementById('touch')!);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- döngü
const STEP = 1 / 60;
let acc = 0, last = performance.now(), tileTimer = 0, ready = false, minimapT = 0;
tiles.update(car.x, car.y);

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;

  if (!ready) {
    // başlangıç karoları gelene kadar bekle
    const T = manifest.tileSize, k = `${Math.floor(car.x / T)}_${Math.floor(car.y / T)}`;
    loadingEl.textContent = `Şehir yükleniyor… ${tiles.tiles.size} karo`;
    if (tiles.tiles.has(k) && tiles.loadingCount < 12) { ready = true; loadingEl.style.display = 'none'; }
  }

  input.update();
  if (ready) {
    acc += dt;
    while (acc >= STEP) { car.step(STEP, input, tiles); acc -= STEP; }
    missions.update(dt);
  }
  beacon.update(now / 1000, taxi.position);

  tileTimer -= dt;
  if (tileTimer <= 0) { tiles.update(car.x, car.y); tileTimer = 0.4; }

  // araç modeli
  taxi.position.set(car.x, 0.18, -car.y);
  taxi.rotation.y = car.heading + Math.PI / 2;
  taxi.rotation.z = car.bump * 0.04 * Math.sin(now / 30);
  const wheels = taxi.userData.wheels as THREE.Object3D[];
  wheels[0].rotation.y = wheels[1].rotation.y = car.steer;
  for (const w of wheels) w.children[0].rotation.x += car.speed * dt / 0.36;

  updateCamera(dt);
  sun.position.copy(taxi.position).addScaledVector(SUN_DIR, 300);
  sun.target.position.copy(taxi.position);
  ground.position.set(Math.round(car.x / 50) * 50, 0, -Math.round(car.y / 50) * 50);

  hud.speed(car.kmh);
  minimapT -= dt;
  if (minimapT <= 0) { const j = missions.job, active = missions.phase === 'pickup' || missions.phase === 'dropoff';
    hud.minimap(tiles, car.x, car.y, car.heading, active ? missions.route?.pts : null,
      active && j ? (missions.phase === 'pickup' ? { ...j.fromPt, color: JOB_INFO[j.type].color } : { ...j.toPt, color: '#f7c600' }) : null); minimapT = 1 / 20; }
  renderer.render(scene, camera);
  hud.tick(`${tiles.tiles.size} karo · ${renderer.info.render.calls} çizim · ${quality === 'high' ? 'yüksek' : 'düşük'} (G)${car.offRoad ? ' · yol dışı' : ''}`);
});

// test / hata ayıklama için
Object.assign(window, { __game: { car, tiles, renderer, camera, missions, router, scene } });
