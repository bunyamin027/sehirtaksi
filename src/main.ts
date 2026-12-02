import * as THREE from 'three';
import { Car } from './car/physics';
import { Input } from './car/input';
import { makeCar } from './car/taxiModel';
import { cachedFetch, fetchBinary, parseGraph, type Graph, type Manifest } from './world/format';
import { TileManager } from './world/TileManager';
import { baseOf, lastCity, loadCatalog, setLastCity, stateOf } from './world/cityStore';
import { pickCity } from './ui/citySelect';
import { CASTLE_R } from './world/landmarks';
import { Hud } from './ui/hud';
import { MissionUi } from './ui/missionUi';
import { Missions, JOB_INFO } from './game/missions';
import { Router } from './game/router';
import { initStorage, load as loadSave, save as writeSave, upgradesOf } from './game/save';
import { CARS, PAINTS, PRODUCTS, effectiveStats, type ProductId } from './game/catalog';
import { checkLogin, ensureDaily, trackTrip } from './game/daily';
import { ads, store, notify, askNotificationPermission, ADS_TEST_MODE, TEST_MODE } from './monetization';
import { Capacitor } from '@capacitor/core';
import { initNative } from './native';
import { Garage } from './ui/garage';
import { Beacon, GpsLine } from './world/markers';
import { Traffic } from './game/traffic';
import { Sky } from './world/sky';
import { Sound } from './audio/sound';

// ---------------------------------------------------------------- şehir
const catalog = await loadCatalog();
const want = new URLSearchParams(location.search).get('city') ?? lastCity();
let pickReq = false; try { pickReq = sessionStorage.getItem('pickCity') === '1'; sessionStorage.removeItem('pickCity'); } catch { /* */ }
const playable = (k: string | null) => !!k && !!catalog.cities[k] && stateOf(k, catalog.cities[k]) === 'play';
const chosen = !pickReq && playable(want) ? { slug: want!, entry: catalog.cities[want!] }
  : !pickReq && !want && playable('gaziantep') && Object.keys(catalog.cities).length <= 1 ? { slug: 'gaziantep', entry: catalog.cities.gaziantep }
  : await pickCity(catalog, playable(want) ? want : null);
const CITY = chosen.slug;
setLastCity(CITY);
const BASE = baseOf(CITY, chosen.entry);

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

const hemi = new THREE.HemisphereLight('#d6e8ff', '#bfa983', 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d8', 2.6);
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
loadingEl.textContent = `${chosen.entry.name} yükleniyor…`;
const manifest: Manifest = await (await cachedFetch(BASE + 'manifest.json')).json();
const graph: Graph = parseGraph(await fetchBinary(BASE + 'graph.bin'));
document.getElementById('credit')!.textContent = manifest.attribution;

const tiles = new TileManager(scene, BASE, manifest, VIEW, HIGH ? 3 : 2);
tiles.shadows = HIGH;
tiles.detailRadius = HIGH ? 650 : 380;
const hud = new Hud(manifest.pois);

// ---------------------------------------------------------------- araç
const car = new Car();
await initStorage();
const saveData = loadSave();
ensureDaily(saveData);
let taxi = makeCar('#f5c400', true);
scene.add(taxi);
// farlar: gece açılır
const headlight = new THREE.SpotLight('#fff4d6', 0, 70, 0.55, 0.5, 1.2);
headlight.position.set(0, 0.9, 2.2); headlight.target.position.set(0, 0, 14);
taxi.add(headlight, headlight.target);
const beamMat = new THREE.MeshBasicMaterial({ color: '#fff3c8', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
const beam = new THREE.Mesh(new THREE.PlaneGeometry(6, 16).rotateX(-Math.PI / 2).translate(0, 0.35, 10.5), beamMat);
taxi.add(beam);

/** Garaj seçimlerini modele ve fiziğe uygula. */
function applyGarage() {
  const model = CARS.find(c => c.id === saveData.car) ?? CARS[0];
  const paint = PAINTS.find(p => p.id === saveData.paint) ?? PAINTS[0];
  const next = makeCar(paint.hex, true, model.dims, saveData.wrap);
  next.position.copy(taxi.position); next.rotation.copy(taxi.rotation);
  scene.remove(taxi); taxi = next; scene.add(taxi);
  headlight.position.set(0, 0.9, model.dims.l / 2); taxi.add(headlight, headlight.target, beam);
  Object.assign(car.mul, effectiveStats(model, upgradesOf(saveData)));
  car.len = model.dims.l; car.wid = model.dims.w;
}
applyGarage();

const sky = new Sky(scene, hemi, sun, renderer);
const sound = new Sound();
const unlockAudio = () => sound.unlock();
addEventListener('pointerdown', unlockAudio); addEventListener('keydown', unlockAudio);
input.onHorn = () => sound.horn();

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

// başlangıç: merkeze yakın kale varsa önü (Gaziantep, Ankara), yoksa şehir merkezi
const castle = manifest.pois.find(p => p.type === 'kale' && Math.hypot(p.x, p.y) < 1500);
const start = castle ?? { x: 0, y: 0 };
placeOnRoad(start.x, start.y, 3, castle ? { x: castle.x, y: castle.y, r: CASTLE_R + 40 } : undefined);
input.onReset = () => placeOnRoad(car.x, car.y);

// ---------------------------------------------------------------- görevler
const router = new Router(graph);
const beacon = new Beacon(scene);
const gps = new GpsLine(scene);
let missions: Missions;
/** Ödüllü reklam: reklamsız paket varsa doğrudan ver. Reklam sırasında oyun duraklar. */
async function rewarded(reason: string): Promise<boolean> {
  if (saveData.noAds) return true;
  paused = true; sound.setMuted(true);
  const ok = await ads.showRewarded(reason);
  paused = garage.isOpen; sound.setMuted(false);
  return ok;
}
const ui = new MissionUi({
  accept: () => missions.accept(), decline: () => missions.decline(),
  double: async amount => { if (await rewarded('Ücretin 2 katı')) { missions.grantExtra(amount); ui.toast(`+₺${amount.toLocaleString('tr-TR')}`); sound.cash(); } },
  retry: async () => { if (await rewarded('Görevi tekrar dene')) missions.retry(); else missions.giveUp(); },
  giveUp: () => missions.giveUp(),
});
ui.noAds = () => saveData.noAds;
missions = new Missions(car, router, manifest.pois, saveData, ui, beacon, gps);
missions.onEvent = ev => { if (ev === 'offer') sound.offer(); else if (ev === 'pickup') sound.ding(); else if (ev === 'paid') sound.cash(); };
missions.fareMul = j => (j.type === 'vip' && CARS.find(c => c.id === saveData.car)?.perk === 'vip' ? 1.2 : 1);
Object.defineProperty(missions, 'crashTolerance', { get: () => (CARS.find(c => c.id === saveData.car)?.perk === 'tough' ? 2 : 1) });
missions.onTrip = info => {
  if (saveData.trips === 0) setTimeout(() => askNotificationPermission(), 4000); // ilk yolculuktan sonra
  return trackTrip(saveData, { ...info, hour: sky.hour });
};

// ---------------------------------------------------------------- garaj + mağaza
let paused = false;
async function grant(id: ProductId) {
  const p = PRODUCTS.find(x => x.id === id)!;
  if ('amount' in p) saveData.money += p.amount;
  if (id === 'no_ads') saveData.noAds = true;
  if (id === 'vip_taxi' && !saveData.ownedCars.includes('vip')) { saveData.ownedCars.push('vip'); saveData.car = 'vip'; applyGarage(); }
  writeSave(saveData); ui.wallet(saveData);
}
const garage = new Garage(saveData, {
  apply: applyGarage,
  wallet: () => ui.wallet(saveData),
  price: id => store.price(id),
  purchase: async id => { const ok = await store.purchase(id); if (ok) { await grant(id); ui.toast('Satın alındı'); } return ok; },
  restore: async () => { const owned = await store.restore(); for (const id of owned) await grant(id); ui.toast(owned.length ? 'Satın alımlar geri yüklendi' : 'Geri yüklenecek satın alım yok'); },
  ad: rewarded,
  toast: t => ui.toast(t),
  onOpenChange: open => { paused = open; missions.paused = open; snapCam = true; if (open) camMode = 'garage'; else camMode = 'chase'; },
});
document.getElementById('gBtn')!.addEventListener('click', () => garage.toggle());

// ---------------------------------------------------------------- künye / ayarlar
const about = document.getElementById('about')!;
document.getElementById('aVer')!.textContent = `Sürüm ${__APP_VERSION__} · ${Capacitor.getPlatform()} · grafik: ${HIGH ? 'yüksek' : 'düşük'}`
  + (TEST_MODE ? ' · satın alma: test' : '') + (ADS_TEST_MODE ? ' · reklam: test' : '');
const qBtn = document.getElementById('aQuality')!;
qBtn.textContent = `Grafik: ${HIGH ? 'Yüksek' : 'Düşük'}`;
qBtn.onclick = () => input.onQuality?.();
const sBtn = document.getElementById('aSound')!;
const sLabel = () => { sBtn.textContent = `Ses: ${sound.muted ? 'Kapalı' : 'Açık'}`; };
sLabel(); sBtn.onclick = () => { sound.setMuted(!sound.muted); sLabel(); };
document.getElementById('aClose')!.onclick = () => about.classList.remove('show');
document.getElementById('aCity')!.onclick = () => { try { sessionStorage.setItem('pickCity', '1'); } catch { /* */ } location.reload(); };
document.getElementById('aBtn')!.onclick = () => about.classList.add('show');
initNative({ back: () => { if (about.classList.contains('show')) { about.classList.remove('show'); return true; } if (garage.isOpen) { garage.close(); return true; } return false; } });

// günlük giriş ödülü
const login = checkLogin(saveData);
writeSave(saveData);
if (login) {
  const el = document.getElementById('login')!;
  document.getElementById('lDay')!.textContent = `${saveData.loginStreak}. gün · seri devam ettikçe ödül büyür`;
  document.getElementById('lAmt')!.textContent = `₺${login.reward.toLocaleString('tr-TR')}`;
  const take = async (mult: number) => {
    el.classList.remove('show');
    if (mult === 2 && !(await rewarded('Giriş ödülü 2×'))) mult = 1;
    saveData.money += login.reward * mult; saveData.loginClaimed = saveData.lastLogin;
    writeSave(saveData); ui.wallet(saveData); sound.cash();
  };
  document.getElementById('lTake')!.onclick = () => take(1);
  const dbl = document.getElementById('lDouble')!;
  dbl.textContent = saveData.noAds ? '2× al' : '📺 2× al';
  dbl.onclick = () => take(2);
  el.classList.add('show');
}

// geri çağırma bildirimi: uygulama arka plana geçince yarına bir hatırlatma kur
addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    const spots = manifest.pois.filter(p => ['carsi', 'muze', 'kale', 'avm'].includes(p.type));
    const p = spots[Math.floor(Math.random() * spots.length)];
    notify.scheduleComeback(`${p?.name ?? 'Şehirde'}'nda yolcu bekliyor`, 22);
  } else notify.cancelAll();
});

const traffic = new Traffic(scene, router, car, HIGH ? 60 : 28, HIGH ? 50 : 24);
traffic.onHonk = (x, y) => sound.hornAt(Math.hypot(x - car.x, y - car.y));
// çarpışma dünyası: binalar + trafik
const world = {
  solidAt: (x: number, y: number) => tiles.solidAt(x, y) || traffic.solidAt(x, y),
  roadDistance: (x: number, y: number) => tiles.roadDistance(x, y),
};
let crashSeen = 0;
addEventListener('keydown', e => {
  if (e.repeat) return;
  if (e.code === 'KeyE' || e.code === 'Enter') missions.accept();
  if (e.code === 'KeyQ') missions.decline();
  if (e.code === 'KeyX') missions.abandon();
  if (e.code === 'KeyH') sound.horn();
  if (e.code === 'KeyM') sound.setMuted(!sound.muted);
  if (e.code === 'KeyN') sky.hour = (sky.hour + 3) % 24;
  if (e.code === 'KeyP') garage.toggle();
  if (e.code === 'Escape' && garage.isOpen) garage.close();
});

// ---------------------------------------------------------------- kamera
let camMode: 'chase' | 'top' | 'garage' = 'chase';
input.onCamera = () => { if (camMode === 'garage') return; camMode = camMode === 'chase' ? 'top' : 'chase'; camera.up.set(0, 1, 0); snapCam = true; };
let snapCam = true;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function updateCamera(dt: number) {
  const fx = Math.cos(car.heading), fz = -Math.sin(car.heading);
  const cp = taxi.position;
  if (camMode === 'chase') {
    const back = 9 + car.kmh * 0.03;
    tmp.set(cp.x - fx * back, cp.y + 4 + car.kmh * 0.01, cp.z - fz * back);
    tmp2.set(cp.x + fx * 4, cp.y + 1.2, cp.z + fz * 4);
  } else if (camMode === 'garage') {
    // aracın etrafında yavaşça dön; araç ekranın solunda kalsın (panel sağda)
    const a = performance.now() / 4000;
    tmp.set(cp.x + Math.cos(a) * 8, cp.y + 2.6, cp.z + Math.sin(a) * 8);
    // bakış noktasını kameranın sağına kaydır → araç ekranın sol yarısında görünür
    const sideK = innerWidth > 700 ? 3.2 : 0;
    tmp2.set(cp.x + Math.sin(a) * sideK, cp.y + 0.9, cp.z - Math.cos(a) * sideK);
  } else {
    tmp.set(cp.x - fx * 15, 150, cp.z - fz * 15);
    tmp2.set(cp.x + fx * 10, 0, cp.z + fz * 10);
  }
  const k = snapCam ? 1 : 1 - Math.exp(-dt * (camMode === 'top' ? 3 : 6));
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
const clockEl = document.getElementById('clock')!;
const STEP = 1 / 60;
let acc = 0, last = performance.now(), tileTimer = 0, ready = false, minimapT = 0;
tiles.update(car.x, car.y);

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000); last = now;

  if (!ready) {
    // başlangıç karoları gelene kadar bekle
    const T = manifest.tileSize, k = `${Math.floor(car.x / T)}_${Math.floor(car.y / T)}`;
    loadingEl.textContent = `Şehir yükleniyor… ${tiles.tiles.size} karo${tiles.lastError ? " · " + tiles.lastError : ""}`;
    if (tiles.tiles.has(k) && tiles.loadingCount < 12) { ready = true; loadingEl.style.display = 'none'; }
  }

  input.update();
  if (ready && !paused) {
    acc += dt;
    while (acc >= STEP) { car.step(STEP, input, world); acc -= STEP; }
    traffic.update(dt);
    if (car.crashes !== crashSeen) { crashSeen = car.crashes; sound.crash(car.lastImpact); }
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
  sky.update(dt);
  tiles.setNight(sky.night);
  headlight.intensity = sky.night * 60;
  beamMat.opacity = sky.night * 0.16;
  traffic.lightMat.color.set(sky.night > 0.3 ? '#fff6c0' : '#d8d8cc');
  sound.update(car.speed, input.throttle, input.handbrake && car.kmh > 15 ? 1 : Math.min(1, Math.abs(car.steer) * car.kmh / 60) * 0.6, sky.night);
  clockEl.textContent = sky.clock;
  sun.position.copy(taxi.position).addScaledVector(sky.sunDir, 300);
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
Object.assign(window, { __game: { car, tiles, renderer, camera, missions, router, scene, traffic, sky, sound, garage, saveData, get taxi() { return taxi; } } });
