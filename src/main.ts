import * as THREE from 'three';
import { Car } from './car/physics';
import { Input } from './car/input';
import { makeCar, buildCar, loadCarModels, setPlateCode } from './car/taxiModel';
import { initEnv } from './world/env';
import { grain } from './world/grain';
import { textTexture } from './world/textures';
import { cachedFetch, fetchBinary, parseGraph, type Graph, type Manifest } from './world/format';
import { hasTerrain, heightAt, loadHeight } from './world/terrain';
import { TileManager } from './world/TileManager';
import { baseOf, lastCity, loadCatalog, setLastCity, stateOf } from './world/cityStore';
import { pickCity } from './ui/citySelect';
import { LandmarkLabels, Locator } from './world/labels';
import { Fuel, LOW, PRICE_PER_L, TANK_L, nearestStation, type FuelStation } from './game/fuel';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { CASTLE_R } from './world/landmarks';
import { Hud } from './ui/hud';
import { MissionUi } from './ui/missionUi';
import { Missions, JOB_INFO } from './game/missions';
import { Router } from './game/router';
import { initStorage, load as loadSave, save as writeSave, upgradesOf } from './game/save';
import { CARS, PAINTS, PRODUCTS, effectiveStats, type ProductId } from './game/catalog';
import { checkLogin, ensureDaily, setAirport, trackTrip } from './game/daily';
import { ads, store, notify, askNotificationPermission, ADS_TEST_MODE, TEST_MODE, modal } from './monetization';
import { Capacitor } from '@capacitor/core';
import { hideSplash, initNative } from './native';
import { Garage } from './ui/garage';
import { Beacon, GpsLine } from './world/markers';
import { Traffic } from './game/traffic';
import { Sky, TIME_LABEL, type TimeMode } from './world/sky';
import { Sound } from './audio/sound';
import { L, LANG, TOUCH, applyStatic, num, setLang } from './i18n';

applyStatic();
hideSplash(); // durum çubuğu şehir seçiminde de gizli olsun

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
const renderer = new THREE.WebGLRenderer({ antialias: HIGH || input.isTouch, powerPreference: 'high-performance' });
// telefon: keskin başla, kare hızı düşerse çözünürlüğü kademeli azalt (adaptRes)
let pxr = Math.min(devicePixelRatio, HIGH ? 2 : input.isTouch ? 1.75 : 1.25);
renderer.setPixelRatio(pxr);
renderer.setSize(innerWidth, innerHeight);
// gölge telefonda da açık (küçük harita, yakın çevre); yavaş cihazda adaptRes kapatır ve bunu hatırlar
const SHADOWS = HIGH || localStorage.getItem('noShadow') !== '1';
renderer.shadowMap.enabled = SHADOWS;
renderer.shadowMap.type = HIGH ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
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
const SHADOW_R = HIGH ? 90 : 55, SHADOW_PX = HIGH ? 2048 : 1024;
if (SHADOWS) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX);
  const sc = sun.shadow.camera; sc.left = -SHADOW_R; sc.right = SHADOW_R; sc.top = SHADOW_R; sc.bottom = -SHADOW_R; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.12; sun.shadow.intensity = 0.72; // kışın alçak güneşte sokaklar kararmasın
}
scene.add(sun, sun.target);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(VIEW * 3, VIEW * 3), grain(new THREE.MeshStandardMaterial({ color: '#cdbb96', roughness: 1 }), 0.5));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- veri
const loadingEl = document.getElementById('loading')!;
loadingEl.textContent = L(`${chosen.entry.name} yükleniyor…`, `Loading ${chosen.entry.name}…`);
/** Paket okunamazsa oyuncu boş yükleme ekranında kalmasın: yeniden dene ya da başka şehir seç. */
function showLoadError() {
  loadingEl.innerHTML = `<div class="loadErr"><b>${L('Şehir yüklenemedi', 'Could not load the city')}</b><p>${L('Bağlantını kontrol edip yeniden dene.', 'Check your connection and try again.')}</p>
    <div class="tbtns"><button data-a="city">${L('Şehir seç', 'Choose a city')}</button><button class="p" data-a="retry">${L('Yeniden dene', 'Try again')}</button></div></div>`;
  loadingEl.onclick = ev => {
    const a = (ev.target as HTMLElement).dataset?.a; if (!a) return;
    if (a === 'city') try { sessionStorage.setItem('pickCity', '1'); } catch { /* */ }
    location.reload();
  };
}
function loadFailed(e: unknown): never { console.error('şehir', e); showLoadError(); throw e; }
const manifest: Manifest = await cachedFetch(BASE + 'manifest.json').then(r => { if (!r.ok) throw new Error(`manifest ${r.status}`); return r.json(); }).catch(loadFailed);
const graph: Graph = await fetchBinary(BASE + 'graph.bin').then(parseGraph).catch(loadFailed);
await loadHeight(manifest.terrain ? BASE + manifest.terrain : undefined);
document.getElementById('credit')!.textContent = L(manifest.attribution, '© OpenStreetMap contributors (ODbL)');

const tiles = new TileManager(scene, BASE, manifest, VIEW, HIGH ? 3 : 2);
tiles.shadows = SHADOWS;
tiles.detailRadius = HIGH ? 650 : 380;
const hud = new Hud(manifest.pois);
const labels = new LandmarkLabels(scene, manifest.pois);
const locator = new Locator(manifest);
const whereEl = document.getElementById('where')!, bannerEl = document.getElementById('banner')!;
let streetT = 0;
const buzz = (style: ImpactStyle) => { if (Capacitor.isNativePlatform()) Haptics.impact({ style }).catch(() => {}); else navigator.vibrate?.(30); };

// ---------------------------------------------------------------- araç
const car = new Car();
const carAlt = () => (Number.isNaN(car.alt) ? heightAt(car.x, car.y) + car.z : car.alt);
if (import.meta.env.DEV) Object.assign(window, { __car: car, __scene: scene }); // geliştirme: konsoldan inceleme
await initStorage();
const saveData = loadSave();
setAirport(manifest.pois.some(p => p.type === 'havalimani'));
ensureDaily(saveData);
// TEST: gerçekçi modelli araçlar denemek için ücretsiz açık. Mağaza sürümünden önce false yap.
const TEST_UNLOCK_REAL_CARS = false;
if (TEST_UNLOCK_REAL_CARS) for (const id of ['elektrik', 'vip']) if (!saveData.ownedCars.includes(id)) saveData.ownedCars.push(id);
initEnv(renderer);
setPlateCode(chosen.entry.plate);
await loadCarModels(CARS.filter(c => c.glb).map(c => c.glb!));
let taxi = makeCar('#f5b400', true);
scene.add(taxi);
// farlar: gece açılır
const headlight = new THREE.SpotLight('#fff4d6', 0, 70, 0.55, 0.5, 1.2);
headlight.position.set(0, 0.9, 2.2); headlight.target.position.set(0, 0, 14);
taxi.add(headlight, headlight.target);
const beamTex = (() => { // öne doğru açılıp sönen huzme (düz dikdörtgen halı gibi duruyordu)
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d')!, im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const far = 1 - y / 127, half = 0.3 + 0.7 * far, u = Math.abs(x / 31.5 - 1) / half; // tuval üstü = uzak uç
    const v = Math.max(0, 1 - u * u) * Math.pow(1 - far, 0.8) * 255, o = (y * 64 + x) * 4;
    im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); return new THREE.CanvasTexture(c);
})();
const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, color: '#fff3c8', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
const beam = new THREE.Mesh(new THREE.PlaneGeometry(6, 16).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.35, 10.5), beamMat);
taxi.add(beam);

/** Garaj seçimlerini modele ve fiziğe uygula. */
function applyGarage() {
  const model = CARS.find(c => c.id === saveData.car) ?? CARS[0];
  const paint = PAINTS.find(p => p.id === saveData.paint) ?? PAINTS[0];
  const next = buildCar(paint.hex, true, model.dims, saveData.wrap, model.glb);
  next.position.copy(taxi.position); next.rotation.copy(taxi.rotation);
  scene.remove(taxi);
  taxi.remove(headlight, headlight.target, beam);
  taxi.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) for (const t of [m.material].flat()) t.dispose(); }); // eski boya/yansıma kayıtları birikmesin
  taxi = next; scene.add(taxi);
  headlight.position.set(0, 0.9, model.dims.l / 2); taxi.add(headlight, headlight.target, beam);
  Object.assign(car.mul, effectiveStats(model, upgradesOf(saveData)));
  car.len = model.dims.l; car.wid = model.dims.w; car.allTerrain = !!model.offroad;
}
applyGarage();

const sky = new Sky(scene, hemi, sun, renderer, manifest.center[1], manifest.center[0]);
const TIME_MODES: TimeMode[] = ['random', 'day', 'dusk', 'night'];
const savedTime = localStorage.getItem('timeMode');
sky.setMode((TIME_MODES as string[]).includes(localStorage.getItem('timeMode') ?? '') ? localStorage.getItem('timeMode') as TimeMode : 'random');
if (!savedTime && saveData.trips < 3) { sky.setMode('day'); sky.mode = 'random'; } // ilk izlenim karanlıkta olmasın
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
// kaldığın yerden devam: konum her şehir için ayrı saklanır
const POS_KEY = `pos_${manifest.city}`;
let saved: { x: number; y: number; h: number } | null = null;
try { saved = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null'); } catch { /* */ }
// geliştirme: ?at=x,y,yön ile belirli bir yerden başla
const at = import.meta.env.DEV ? new URLSearchParams(location.search).get('at')?.split(',').map(Number) : undefined;
if (at && at.length >= 2) saved = { x: at[0], y: at[1], h: at[2] ?? 0 };
if (saved && Number.isFinite(saved.x) && Math.abs(saved.x) < 1e6) {
  placeOnRoad(saved.x, saved.y);
  const d = Math.atan2(Math.sin(saved.h - car.heading), Math.cos(saved.h - car.heading));
  if (Math.abs(d) > Math.PI / 2) car.place(car.x, car.y, car.heading + Math.PI); // eski yönüne bak
} else placeOnRoad(start.x, start.y, 3, castle ? { x: castle.x, y: castle.y, r: CASTLE_R + 40 } : undefined);
const savePos = () => { try { localStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(car.x * 10) / 10, y: Math.round(car.y * 10) / 10, h: car.heading })); } catch { /* */ } };
setInterval(savePos, 3000);
addEventListener('pagehide', savePos);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePos(); });
/** Rastgele bir mahallede, ara yol/cadde üstünde başla. */
function randomStart() {
  const pl: { name: string; x: number; y: number }[] = manifest.places?.length ? manifest.places : manifest.pois;
  // her seferinde farklı yön ve uzaklık: son 8 semt tekrar etmez, şehrin 8 diliminden son kullanılmayan seçilir,
  // yarı yarıya şehrin dış halkası (uç semtler) tercih edilir
  const recent: string[] = JSON.parse(localStorage.getItem('recentStarts') ?? '[]');
  const cx = pl.reduce((a, p) => a + p.x, 0) / pl.length, cy = pl.reduce((a, p) => a + p.y, 0) / pl.length;
  const rOf = (p: { x: number; y: number }) => Math.hypot(p.x - cx, p.y - cy);
  const sector = (p: { x: number; y: number }) => Math.floor(((Math.atan2(p.y - cy, p.x - cx) + Math.PI) / (2 * Math.PI)) * 8) % 8;
  const rs = pl.map(rOf).sort((a, b) => a - b), outer = rs[Math.floor(rs.length * 0.6)] ?? 0;
  const lastSec: number[] = JSON.parse(localStorage.getItem('recentSectors') ?? '[]');
  let cand = pl.filter(p => !recent.includes(p.name) && Math.hypot(p.x - car.x, p.y - car.y) > 2000 && !lastSec.includes(sector(p)));
  if (Math.random() < 0.5 && cand.some(p => rOf(p) >= outer)) cand = cand.filter(p => rOf(p) >= outer);
  if (!cand.length) cand = pl.filter(p => !recent.includes(p.name));
  if (!cand.length) cand = pl;
  const p = cand[Math.floor(Math.random() * cand.length)];
  localStorage.setItem('recentStarts', JSON.stringify([p.name, ...recent].slice(0, 8)));
  localStorage.setItem('recentSectors', JSON.stringify([sector(p), ...lastSec].slice(0, 3)));
  ui.toast(`📍 ${p.name}`);
  placeOnRoad(p.x, p.y, 6);
  prevX = car.x; prevY = car.y; prevZ = carAlt(); prevH = rH = camH = car.heading; snapCam = true;
  tiles.update(car.x, car.y); savePos();
}
input.onReset = () => placeOnRoad(car.x, car.y);

// ---------------------------------------------------------------- görevler
const router = new Router(graph);
const beacon = new Beacon(scene);
const gps = new GpsLine(scene);
gps.heightAt = (x, y, z) => { const s = tiles.surface(x, y, z); return s.d < 3 ? s.z : z; };
let missions: Missions;
// Duraklatma: açık panel/pencere başına bir tutucu; hepsi kapanınca oyun sürer.
const holds = new Set<string>();
let paused = false;
function hold(k: string, on: boolean) {
  if (on) holds.add(k); else holds.delete(k);
  paused = holds.size > 0; missions.paused = paused; if (paused) input.release();
  document.body.classList.toggle('paused', paused); // sürüş düğmeleri gizlenir
}
async function ask(html: string, btns: { label: string; value: string; primary?: boolean }[]) {
  hold('modal', true); const v = await modal(html, btns); hold('modal', false); return v;
}
/** Bekleme perdesi: reklam ya da satın alma hazırlanırken ekran donmuş görünmesin. */
async function busy<T>(text: string, job: Promise<T>): Promise<T> {
  const el = document.createElement('div'); el.className = 'tmodal'; el.innerHTML = '<div class="tbox"><div class="spin"></div></div>';
  el.firstElementChild!.append(text); document.body.appendChild(el); hold('busy', true);
  try { return await job; } finally { el.remove(); hold('busy', false); }
}
/** Ödüllü reklam: reklamsız paket varsa doğrudan ver. Reklam sırasında oyun duraklar. */
async function rewarded(reason: string): Promise<boolean> {
  if (saveData.noAds) return true;
  sound.setHush(true);
  const r = await busy(L('Reklam yükleniyor…', 'Loading ad…'), ads.showRewarded(reason)).catch(() => 'unavailable' as const);
  sound.setHush(false); sound.unlock();
  if (r === 'unavailable') ui.toast(L('Şu an reklam yok, biraz sonra tekrar dene', 'No ad available right now, try again later'));
  else if (r === 'closed') ui.toast(L('Ödül için reklamı sonuna kadar izle', 'Watch the whole ad to get the reward'));
  return r === 'ok';
}
/** Satın al + sonucu oyuncuya söyle. Aynı anda tek işlem. */
let buying = false;
async function buy(id: ProductId): Promise<boolean> {
  if (buying) return false;
  buying = true;
  const r = await busy(L('Mağazaya bağlanılıyor…', 'Connecting to the store…'), store.purchase(id)).catch(() => 'error' as const);
  buying = false;
  if (r === 'ok') { await grant(id); return true; }
  if (r === 'pending') ui.toast(L('Ödeme onay bekliyor', 'Payment is waiting for approval'));
  else if (r !== 'cancelled') ui.toast(r === 'unavailable' ? L('Mağazaya ulaşılamadı, daha sonra dene', 'Store unavailable, try again later') : L('Satın alma tamamlanamadı', 'Purchase could not be completed'));
  return false;
}
const ui = new MissionUi({
  accept: () => missions.accept(), decline: () => missions.decline(),
  double: async amount => { if (await rewarded(L('Ücretin 2 katı', 'Double fare'))) { missions.grantExtra(amount); ui.toast(`+₺${num(amount)}`); sound.cash(); } },
  retry: async () => { if (await rewarded(L('Görevi tekrar dene', 'Retry the job'))) missions.retry(); else if (missions.failedJob) ui.failed(missions.failedJob); },
  giveUp: () => missions.giveUp(),
  end: () => missions.abandon(),
});
ui.noAds = () => saveData.noAds;
missions = new Missions(car, router, manifest.pois, saveData, ui, beacon, gps, manifest.places ?? []);
ui.penalty = () => missions.penalty;
missions.isNight = () => sky.nightTariff;
missions.onEvent = ev => {
  if (ev === 'offer') sound.offer(); else if (ev === 'pickup') { sound.ding(); buzz(ImpactStyle.Light); } else if (ev === 'paid') { sound.cash(); buzz(ImpactStyle.Medium); } else if (ev === 'reroute') { sound.reroute(); buzz(ImpactStyle.Light); } else if (ev === 'hotspot') sound.ding();
};
missions.fareMul = j => (j.type === 'vip' && CARS.find(c => c.id === saveData.car)?.perk === 'vip' ? 1.2 : 1) * (navOff ? 1.3 : 1);
// sokak adı: en yakın grafik kenarının adı
function streetAt(x: number, y: number, r = 30) {
  const h = router.nearestEdge(x, y, r), i = h ? manifest.edgeNames?.[h.edge] ?? -1 : -1;
  return i >= 0 ? manifest.streetNames![i] : '';
}
ui.describe = p => {
  const { mahalle, ilce } = locator.at(p.x, p.y), st = streetAt(p.x, p.y, 60);
  return [st, mahalle && L(`${mahalle} Mah.`, mahalle), !mahalle ? ilce : ''].filter(Boolean).join(' · ');
};
// GPS'siz sürüş: yol çizgisi ve mini harita rotası gizlenir, ücret %30 fazla
let navOff = localStorage.getItem('navOff') === '1';
const navBtn = document.getElementById('navBtn')!;
function applyNav() {
  gps.hidden = navOff; if (navOff) gps.set(null);
  navBtn.classList.toggle('off', navOff); navBtn.textContent = navOff ? '🧭̸' : '🧭';
}
navBtn.onclick = () => {
  navOff = !navOff; localStorage.setItem('navOff', navOff ? '1' : '0'); applyNav();
  ui.toast(navOff ? L('GPS kapalı: yolu kendin bul, ücret +%30', 'GPS off: find the way yourself, fare +30%') : L('GPS açık', 'GPS on'));
};
applyNav();
Object.defineProperty(missions, 'crashTolerance', { get: () => (CARS.find(c => c.id === saveData.car)?.perk === 'tough' ? 2 : 1) });
missions.onTrip = info => {
  // sayaç bu çağrıdan önce artar: ilk yolculuk = 1
  if (saveData.trips === 1) setTimeout(() => askNotificationPermission(), 4000); // ilk yolculuktan sonra
  if (saveData.trips === 5) setTimeout(offerStarter, 6000);                     // 5. yolculuktan sonra bir kez
  return trackTrip(saveData, { ...info, hour: sky.hour });
};

// ---------------------------------------------------------------- garaj + mağaza
async function grant(id: ProductId, restoring = false) {
  const p = PRODUCTS.find(x => x.id === id)!;
  if ('amount' in p && !restoring) saveData.money += p.amount; // geri yüklemede para tekrar verilmez
  if (id === 'no_ads' || id === 'starter_pack') saveData.noAds = true;
  if ((id === 'vip_taxi' || id === 'starter_pack') && !saveData.ownedCars.includes('vip')) { saveData.ownedCars.push('vip'); saveData.car = 'vip'; applyGarage(); }
  writeSave(saveData); ui.wallet(saveData);
}
/** Başlangıç paketi: 5. yolculuktan sonra bir kez gösterilir; sonra yalnız garaj mağazasında. */
async function offerStarter() {
  if (localStorage.getItem('starterShown') || (saveData.noAds && saveData.ownedCars.includes('vip'))) return;
  if (missions.active || paused || store.price('starter_pack') === '…') { setTimeout(offerStarter, 20000); return; } // uygun ana ertele
  localStorage.setItem('starterShown', '1');
  const v = await ask(L(`<b>🎁 Başlangıç Paketi</b><p>VIP Siyah Taksi + ₺100.000 + reklamsız</p><p class="small">Yalnız bir kez gösterilir · ${store.price('starter_pack')}</p>`, `<b>🎁 Starter Pack</b><p>VIP Black Cab + ₺100,000 + no ads</p><p class="small">Shown only once · ${store.price('starter_pack')}</p>`),
    [{ label: L('Belki sonra', 'Maybe later'), value: 'no' }, { label: L('Satın al', 'Buy'), value: 'yes', primary: true }]);
  if (v === 'yes' && await buy('starter_pack')) { ui.toast(L('Başlangıç paketi açıldı', 'Starter pack unlocked')); sound.cash(); }
}
const garage = new Garage(saveData, {
  apply: applyGarage,
  wallet: () => ui.wallet(saveData),
  price: id => store.price(id),
  purchase: async id => { const ok = await buy(id); if (ok) ui.toast(L('Satın alındı', 'Purchased')); return ok; },
  refreshPrices: () => store.refresh?.() ?? Promise.resolve(false),
  privacyRequired: () => ads.privacyRequired?.() ?? false,
  showPrivacy: async () => { await ads.showPrivacy?.(); },
  restore: async () => {
    const owned = await busy(L('Mağazaya bağlanılıyor…', 'Connecting to the store…'), store.restore()).catch(() => null);
    if (!owned) { ui.toast(L('Mağazaya ulaşılamadı, daha sonra dene', 'Store unavailable, try again later')); return; }
    for (const id of owned) await grant(id, true); ui.toast(owned.length ? L('Satın alımlar geri yüklendi', 'Purchases restored') : L('Geri yüklenecek satın alım yok', 'No purchases to restore')); },
  ad: rewarded,
  toast: t => ui.toast(t),
  onOpenChange: open => { hold('garage', open); document.body.classList.toggle('garage', open); snapCam = true; if (open) camMode = 'garage'; else camMode = 'chase'; setCockpit(false); },
});
document.getElementById('gBtn')!.addEventListener('click', () => garage.toggle());

// ---------------------------------------------------------------- künye / ayarlar
const about = document.getElementById('about')!;
document.getElementById('aVer')!.textContent = L(`Sürüm ${__APP_VERSION__} · ${Capacitor.getPlatform()} · grafik: ${HIGH ? 'yüksek' : 'düşük'}`, `Version ${__APP_VERSION__} · ${Capacitor.getPlatform()} · graphics: ${HIGH ? 'high' : 'low'}`)
  + (TEST_MODE ? L(' · satın alma: test', ' · purchases: test') : '') + (ADS_TEST_MODE ? L(' · reklam: test', ' · ads: test') : '');
const qBtn = document.getElementById('aQuality')!;
qBtn.textContent = L(`Grafik: ${HIGH ? 'Yüksek' : 'Düşük'}`, `Graphics: ${HIGH ? 'High' : 'Low'}`);
qBtn.onclick = () => input.onQuality?.();
const tBtn = document.getElementById('aTime')!;
const tLabel = () => { tBtn.textContent = `${L('Zaman', 'Time')}: ${TIME_LABEL[sky.mode]}`; };
function cycleTime() {
  const m = TIME_MODES[(TIME_MODES.indexOf(sky.mode) + 1) % TIME_MODES.length];
  sky.setMode(m); localStorage.setItem('timeMode', m); tLabel();
  ui.toast(m === 'random' ? L('Zaman: her açılışta rastgele', 'Time: random on each launch') : `${L('Zaman', 'Time')}: ${TIME_LABEL[m]}${m === 'night' ? L(' · gece tarifesi %50 fazla', ' · night fare +50%') : ''}`);
}
tLabel(); tBtn.onclick = cycleTime;
const sBtn = document.getElementById('aSound')!;
const sLabel = () => { sBtn.textContent = L(`Ses: ${sound.muted ? 'Kapalı' : 'Açık'}`, `Sound: ${sound.muted ? 'Off' : 'On'}`); };
sLabel(); sBtn.onclick = () => { sound.setMuted(!sound.muted); sLabel(); };
const langBtn = document.getElementById('aLang')!;
langBtn.textContent = L('🌐 Dil: Türkçe', '🌐 Language: English');
langBtn.onclick = () => setLang(LANG === 'tr' ? 'en' : 'tr');
const showAbout = (on: boolean) => { about.classList.toggle('show', on); if (on) about.scrollTop = 0; hold('about', on); };
for (const id of ['aClose', 'aX']) document.getElementById(id)!.onclick = () => showAbout(false);
document.getElementById('aRandom')!.onclick = () => {
  showAbout(false);
  if (missions.active) { ui.toast(L('Önce yolculuğu bitir', 'Finish the ride first')); return; }
  missions.decline(); stopFuelNav(); randomStart();
};
document.getElementById('aCity')!.onclick = () => { try { sessionStorage.setItem('pickCity', '1'); } catch { /* */ } location.reload(); };
document.getElementById('aBtn')!.onclick = () => showAbout(true);
initNative({ back: () => { if (about.classList.contains('show')) { showAbout(false); return true; } if (garage.isOpen) { garage.close(); return true; } return false; } });

// günlük giriş ödülü
const login = checkLogin(saveData);
writeSave(saveData);
if (login) {
  const el = document.getElementById('login')!;
  document.getElementById('lDay')!.textContent = L(`${saveData.loginStreak}. gün · seri devam ettikçe ödül büyür`, `Day ${saveData.loginStreak} · the reward grows as your streak continues`);
  document.getElementById('lAmt')!.textContent = `₺${num(login.reward)}`;
  const take = async (mult: number) => {
    el.classList.remove('show'); hold('login', false);
    if (mult === 2 && !(await rewarded(L('Giriş ödülü 2×', 'Login reward 2×')))) mult = 1;
    saveData.money += login.reward * mult; saveData.loginClaimed = saveData.lastLogin;
    writeSave(saveData); ui.wallet(saveData); sound.cash();
  };
  document.getElementById('lTake')!.onclick = () => take(1);
  const dbl = document.getElementById('lDouble')!;
  dbl.textContent = saveData.noAds ? L('2× al', 'Take 2×') : L('📺 2× al', '📺 Take 2×');
  dbl.onclick = () => take(2);
  if (saveData.trips > 0 || coachSeen()) { el.classList.add('show'); hold('login', true); }
  else showCoach(() => { el.classList.add('show'); hold('login', true); });
}
function coachSeen() { return localStorage.getItem('coach') === '1'; }
/** İlk açılış: oyunun üç adımı. */
function showCoach(then: () => void) {
  const row = (i: string, t: string) => `<div class="cRow"><span>${i}</span><div>${t}</div></div>`;
  ask(`<div class="cT">${L('Direksiyon sende!', 'You take the wheel!')}</div>`
    + row('🎮', TOUCH ? L('Solda yön, sağda <b>gaz</b> ve <b>fren</b>. Durunca fren geri vites olur.', 'Steer on the left, <b>gas</b> and <b>brake</b> on the right. Hold brake to reverse.') : L('<b>WASD</b> ya da ok tuşlarıyla sür.', 'Drive with <b>WASD</b> or the arrow keys.'))
    + row('📞', L('Çağrı gelince kabul et, <b>sarı çizgiyi</b> izle.', 'Accept a call and follow the <b>yellow line</b>.'))
    + row('🧍', L('Işık sütununda <b>tamamen dur</b>, yolcu binsin.', '<b>Stop completely</b> at the light beam to pick up.')),
    [{ label: L('Başla', "Let's go"), value: 'ok', primary: true }]).then(() => { localStorage.setItem('coach', '1'); then(); });
}

// geri çağırma bildirimi: uygulama arka plana geçince yarına bir hatırlatma kur
document.addEventListener('visibilitychange', () => {
  sound.setBackground(document.hidden); if (document.hidden) writeSave(saveData);
  if (document.visibilityState === 'hidden') {
    const spots = manifest.pois.filter(p => ['carsi', 'muze', 'kale', 'avm'].includes(p.type));
    const p = spots[Math.floor(Math.random() * spots.length)];
    notify.scheduleComeback(L(p?.name ? `Yolcu bekliyor: ${p.name}` : 'Şehirde yolcu bekliyor', `A passenger is waiting${p?.name ? ` at ${p.name}` : ''}`), 22);
  } else notify.cancelAll();
});

const traffic = new Traffic(scene, router, car, HIGH ? 60 : 28, HIGH ? 50 : 24);
traffic.onHonk = (x, y) => sound.hornAt(Math.hypot(x - car.x, y - car.y));
// çarpışma dünyası: binalar + trafik
const world = {
  // köprü üstündeyken (z yüksek) alttaki binalar engel değil; trafik yalnız aynı katmanda
  solidAt: (x: number, y: number, z: number) => (z < 1.2 && tiles.solidAt(x, y)) || traffic.solidAt(x, y, z),
  surface: (x: number, y: number, z: number) => tiles.surface(x, y, z),
  ground: heightAt,
};
let crashSeen = 0;

// ---------------------------------------------------------------- yakıt
const stations: FuelStation[] = (manifest as unknown as { fuel?: FuelStation[] }).fuel ?? [];
const fuel = new Fuel(car, () => saveData.fuel, l => { saveData.fuel = l; });
const fuelBtn = document.getElementById('fuelBtn')!;
let fuelNav: FuelStation | null = null, fuelRouteT = 0, fuelSaveT = 0, fuelWarned = false, fuelAsked: FuelStation | null = null, fuelCheckT = 0, emptyNav = false;
const missionBusy = () => ['pickup', 'boarding', 'dropoff'].includes(missions.phase);
function startFuelNav() {
  const n = nearestStation(stations, car.x, car.y);
  if (!n) { ui.toast(L('Bu şehirde benzinlik verisi yok', 'No gas station data in this city')); return; }
  if (missionBusy()) { ui.toast(L('Önce yolcuyu bırak, sonra petrole git', 'Drop off the passenger first, then go refuel')); return; }
  if (missions.phase === 'offer') missions.decline();
  fuelNav = n.station; missions.noOffers = true; fuelRouteT = 0;
  beacon.show(n.station.x, n.station.y, '#2f80ed', false);
  ui.toast(`⛽ ${n.station.name} · ${(n.dist / 1000).toFixed(1)} km`);
}
function stopFuelNav() { if (!fuelNav) return; fuelNav = null; missions.noOffers = false; beacon.hide(); gps.set(null); }
fuelBtn.onclick = () => (fuelNav ? stopFuelNav() : startFuelNav());
async function refuelAt(st: FuelStation) {
  fuelAsked = st;
  const q = fuel.quote(saveData.money);
  if (q.need < 0.5) { ui.toast(L('Depo zaten dolu', 'Tank is already full')); return; }
  const full = Math.round(q.need * PRICE_PER_L);
  const canFull = saveData.money >= full;
  const btns = [{ label: L('Vazgeç', 'Cancel'), value: 'no' }];
  if (q.liters >= 0.5) btns.push({ label: canFull ? L(`Doldur · ₺${num(full)}`, `Fill up · ₺${num(full)}`) : L(`₺${num(q.cost)} kadar al`, `Buy ₺${num(q.cost)} worth`), value: 'buy', primary: true } as never);
  if (!canFull) btns.push({ label: saveData.noAds ? L('🎁 10 L hediye', '🎁 10 L free') : L('📺 10 L hediye', '📺 10 L free'), value: 'ad' });
  const v = await ask(L(`<b>⛽ ${st.name}</b><p>Depo %${Math.round(fuel.ratio * 100)} · ${q.need.toFixed(1)} L eksik<br>
    Benzin ₺${PRICE_PER_L.toFixed(2).replace('.', ',')}/L · tam depo ${TANK_L} L ≈ 500 km</p>`, `<b>⛽ ${st.name}</b><p>Tank ${Math.round(fuel.ratio * 100)}% · ${q.need.toFixed(1)} L missing<br>
    Fuel ₺${PRICE_PER_L.toFixed(2)}/L · full tank ${TANK_L} L ≈ 500 km</p>`), btns);
  if (v === 'buy') {
    saveData.money -= canFull ? full : q.cost; fuel.add(canFull ? q.need : q.liters);
    ui.toast(L(`Depo %${Math.round(fuel.ratio * 100)} · ${Math.round(fuel.rangeKm)} km menzil`, `Tank ${Math.round(fuel.ratio * 100)}% · ${Math.round(fuel.rangeKm)} km range`)); sound.cash();
  } else if (v === 'ad' && await rewarded(L('10 L yakıt', '10 L fuel'))) { fuel.add(10); ui.toast(L('+10 L yakıt', '+10 L fuel')); }
  writeSave(saveData); ui.wallet(saveData);
  if (fuel.ratio > LOW) { stopFuelNav(); fuelWarned = emptyNav = false; }
}
function updateFuel(dt: number) {
  fuelSaveT -= dt; if (fuelSaveT <= 0) { writeSave(saveData); fuelSaveT = 15; }
  const low = fuel.ratio < LOW;
  fuelBtn.classList.toggle('show', low || !!fuelNav);
  fuelBtn.classList.toggle('nav', !!fuelNav);
  if (low && !fuelWarned) { fuelWarned = true; ui.toast(fuel.empty ? L('Yakıt bitti! Yedekle petrole git', 'Out of fuel! Limp to a gas station') : L(`Yakıt azaldı · ${Math.round(fuel.rangeKm)} km menzil`, `Low fuel · ${Math.round(fuel.rangeKm)} km range`)); buzz(ImpactStyle.Medium); }
  if (fuel.empty && !emptyNav && !fuelNav && !missionBusy()) { emptyNav = true; startFuelNav(); } // bir kez; oyuncu iptal edebilir
  if (fuelNav) {
    fuelRouteT -= dt;
    if (fuelRouteT <= 0) { const r = router.route(car.x, car.y, fuelNav.node, car.heading); gps.set(r?.pts ?? null, 0, { x: car.x, y: car.y }); fuelRouteT = 1.5; }
    fuelBtn.textContent = `⛽ ${(Math.hypot(fuelNav.x - car.x, fuelNav.y - car.y) / 1000).toFixed(1)} km · ${L('iptal', 'cancel')}`;
  } else fuelBtn.textContent = L(`⛽ Petrole git · %${Math.round(fuel.ratio * 100)}`, `⛽ Go refuel · ${Math.round(fuel.ratio * 100)}%`);
  // herhangi bir benzinliğe gelip durunca dolum teklif et
  fuelCheckT -= dt;
  if (fuelCheckT <= 0) {
    fuelCheckT = 0.4;
    const n = nearestStation(stations, car.x, car.y);
    if (n && n.dist > 45 && fuelAsked === n.station) fuelAsked = null;
    if (n && n.dist < 28 && car.kmh < 3 && fuelAsked !== n.station && fuel.ratio < 0.92 && !missionBusy()) refuelAt(n.station);
  }
}
addEventListener('keydown', e => {
  if (e.repeat || (e.target as HTMLElement).tagName === 'INPUT') return;
  if (e.code === 'KeyE' || e.code === 'Enter') missions.accept();
  if (e.code === 'KeyQ') missions.decline();
  if (e.code === 'KeyX') (document.getElementById('mEnd') as HTMLButtonElement).click();
  if (e.code === 'KeyH') sound.horn();
  if (e.code === 'KeyM') sound.setMuted(!sound.muted);
  if (e.code === 'KeyN') cycleTime();
  if (e.code === 'KeyP') garage.toggle();
  if (e.code === 'Escape' && garage.isOpen) garage.close();
});

// ---------------------------------------------------------------- kamera
let camMode: 'chase' | 'cockpit' | 'top' | 'garage' = 'chase';
// kokpit: gövde gizlenir, önde basit bir gösterge paneli görünür
// Kokpit iç mekânı (taksinin yerel ekseni: ön = +z, +x = sürücü tarafı/sol). Göz: (0.38, 1.08, 0.1)
const cockpit = new THREE.Group(); cockpit.visible = false;
const steerWheel = new THREE.Group();
{
  const dark = new THREE.MeshStandardMaterial({ color: '#3b3d44', roughness: 0.8 });
  const soft = new THREE.MeshStandardMaterial({ color: '#4d5058', roughness: 0.55 });
  const trim = new THREE.MeshStandardMaterial({ color: '#8d9096', roughness: 0.35, metalness: 0.6 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); cockpit.add(o); return o;
  };
  box(1.75, 0.2, 0.7, dark, 0, 0.7, 0.95);                       // torpido
  box(1.7, 0.03, 0.03, trim, 0, 0.81, 0.62);                      // torpido kenar çıtası
  const hood = box(0.42, 0.1, 0.22, soft, 0.38, 0.84, 0.74); hood.rotation.x = -0.25; // gösterge siperi
  // gösterge ekranı
  const gc = document.createElement('canvas'); gc.width = 256; gc.height = 96;
  const gx = gc.getContext('2d')!; gx.fillStyle = '#05070a'; gx.fillRect(0, 0, 256, 96);
  gx.strokeStyle = '#3fd0ff'; gx.lineWidth = 5; for (const cx of [64, 192]) { gx.beginPath(); gx.arc(cx, 52, 34, Math.PI * 0.8, Math.PI * 2.2); gx.stroke(); }
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.13), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(gc), toneMapped: false }));
  gauge.position.set(0.38, 0.83, 0.64); gauge.rotation.y = Math.PI; gauge.rotation.x = 0.3; cockpit.add(gauge);
  // taksimetre (orta konsol üstü)
  const tm = textTexture('₺ TAKSİMETRE', 256, 64, '#0b0b0b', '#ff3b30', 30);
  const meter = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.07, 0.12), [dark, dark, dark, dark, new THREE.MeshBasicMaterial({ map: tm, toneMapped: false }), dark]);
  meter.position.set(0, 0.84, 0.7); meter.rotation.y = Math.PI; cockpit.add(meter);
  // ön cam direkleri + tavan çıtası + iç dikiz aynası
  for (const sx of [-1, 1]) {
    const p = box(0.07, 0.62, 0.08, dark, sx * 0.76, 1.22, 0.62); p.rotation.x = -0.62; p.rotation.z = sx * 0.08;
    const door = box(0.06, 0.24, 1.6, soft, sx * 0.84, 0.78, -0.1); door.rotation.z = sx * 0.05; // kapı paneli
  }
  box(1.5, 0.07, 0.35, dark, 0, 1.44, 0.36);
  box(0.24, 0.07, 0.03, dark, 0, 1.33, 0.5);
  box(0.03, 0.08, 0.03, dark, 0, 1.39, 0.42);
  // direksiyon: simit + 3 kol + göbek, sürücüye dönük ve hafif yatık
  steerWheel.position.set(0.38, 0.84, 0.5); steerWheel.rotation.x = -0.35;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 32), soft); steerWheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 16).rotateX(Math.PI / 2), dark); steerWheel.add(hub);
  for (const a of [0, Math.PI * 0.85, -Math.PI * 0.85]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.028, 0.02), dark);
    sp.position.set(Math.cos(a + Math.PI / 2) * -0.0, 0, 0); sp.rotation.z = a; sp.translateX(0.09); steerWheel.add(sp);
  }
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.3, 10).rotateX(Math.PI / 2), dark); col.position.set(0, 0, 0.17); steerWheel.add(col);
  cockpit.add(steerWheel);
}
const setCockpit = (on: boolean) => {
  const body = taxi.userData.body as THREE.Object3D; body.visible = !on;
  for (const w of taxi.userData.wheels as THREE.Object3D[]) w.visible = !on;
  if (cockpit.parent !== taxi) taxi.add(cockpit);
  cockpit.visible = on;
  camera.near = on ? 0.08 : 0.5; camera.updateProjectionMatrix(); // yakın düzlem: direksiyon kesilmesin
};
input.onCamera = () => { if (camMode === 'garage') return; camMode = camMode === 'chase' ? 'cockpit' : camMode === 'cockpit' ? 'top' : 'chase'; setCockpit(camMode === 'cockpit'); camera.up.set(0, 1, 0); snapCam = true; };
let snapCam = true;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

function updateCamera(dt: number) {
  // kamera yönü yumuşak döner, konumu araca katı bağlı (gecikmeli takip titreme yapıyordu)
  let d = rH - camH; d = Math.atan2(Math.sin(d), Math.cos(d));
  camH += d * Math.min(1, dt * 7);
  if (snapCam) camH = rH;
  const fx = Math.cos(camH), fz = -Math.sin(camH);
  const cp = taxi.position;
  if (camMode === 'chase') {
    // hızlandıkça biraz uzaklaşır ve alçalır; virajda bakış yönü direksiyona doğru kayar
    const back = 7.6 + car.kmh * 0.035, side = car.steer * Math.min(1, car.kmh / 40) * 2.2;
    const sx = Math.sin(camH), sz = Math.cos(camH);
    tmp.set(cp.x - fx * back, cp.y + 3.1 + car.kmh * 0.008, cp.z - fz * back);
    tmp2.set(cp.x + fx * 7 - sx * side, cp.y + 1.3, cp.z + fz * 7 - sz * side);
  } else if (camMode === 'cockpit') {
    // sürücü koltuğu (sol), göz yüksekliği; yön araca katı bağlı
    const hx = Math.cos(rH), hz = -Math.sin(rH), sx = Math.sin(rH), sz = Math.cos(rH);
    tmp.set(cp.x + hx * 0.1 - sx * 0.38, cp.y + 1.08, cp.z + hz * 0.1 - sz * 0.38);
    tmp2.set(tmp.x + hx * 20, cp.y + 0.6, tmp.z + hz * 20);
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
  const k = snapCam || camMode === 'chase' || camMode === 'cockpit' ? 1 : 1 - Math.exp(-dt * (camMode === 'top' ? 3 : 6));
  camPos.lerp(tmp, k); camLook.lerp(tmp2, k);
  // kamera binanın içine girmesin: araca doğru yaklaştır
  if (camMode === 'chase') {
    for (let s = 0; s < 6 && tiles.solidAt(camPos.x, -camPos.z); s++) camPos.lerp(tmp.set(cp.x, camPos.y, cp.z), 0.3);
  }
  // yokuşta kamera tepenin içine girmesin
  if (camMode === 'chase') camPos.y = Math.max(camPos.y, heightAt(camPos.x, -camPos.z) + 1.5);
  snapCam = false;
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake * 0.5; camera.position.y += (Math.random() - 0.5) * shake * 0.3; shake = Math.max(0, shake - dt * 2.5); }
  camera.lookAt(camLook);
  if (import.meta.env.DEV && dbg.free) { // [yan, yükseklik, ileri] araç ekseninde: konum + bakış
    const at = (v: number[]) => { const f = [Math.cos(rH), -Math.sin(rH)]; return tmp.set(cp.x + f[0] * v[2] + f[1] * v[0], cp.y + v[1], cp.z + f[1] * v[2] - f[0] * v[0]); };
    camera.position.copy(at(dbg.free)); camera.lookAt(at(dbg.free.slice(3)));
  }
  // hız hissi: görüş açısı hızla genişler
  const fov = camMode === 'chase' ? 58 + Math.min(14, car.kmh * 0.12) : camMode === 'cockpit' ? 70 + Math.min(8, car.kmh * 0.06) : 55;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------- dokunmatik
if (input.isTouch) {
  document.body.classList.add('touch');
  document.querySelector('#mission .meta')!.appendChild(document.getElementById('timer')!); // süre kartın içinde
}
input.bindTouch(document.getElementById('touch')!);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- döngü
const clockEl = document.getElementById('clock')!;
let resT = -8, resN = 0; // ilk 8 sn karo yükleniyor: ölçme
/** 3 sn'lik ortalama 45 FPS altındaysa çözünürlüğü bir kademe düşür (en az 1×). */
function adaptRes(dt: number) {
  if (!input.isTouch || (pxr <= 1 && !sun.castShadow) || dt >= 0.1) return;
  resT += dt; if (resT > 0) resN++;
  if (resT < 3) return;
  if (resN / resT < 45) {
    if (pxr > 1) { pxr = Math.max(1, pxr - 0.25); renderer.setPixelRatio(pxr); }
    else if (!HIGH) { sun.castShadow = false; try { localStorage.setItem('noShadow', '1'); } catch { /* */ } }
  }
  resT = resN = 0;
}
/** Cihaz denemesi derlemesi: her 5 sn'de akıcılığı konsola yazar (devicectl --console ile okunur). */
const perf = { t: 0, n: 0, worst: 0, slow: 0 };
function perfLog(dt: number) {
  perf.t += dt; perf.n++; perf.worst = Math.max(perf.worst, dt); if (dt > 0.034) perf.slow++;
  if (perf.t < 5) return;
  console.log(`AKICILIK ${(perf.n / perf.t).toFixed(1)} fps · en uzun ${(perf.worst * 1000).toFixed(0)} ms · >34ms ${perf.slow} · px ${pxr} · gölge ${sun.castShadow} · ${renderer.info.render.calls} çizim · ${Math.round(renderer.info.render.triangles / 1000)}k üçgen · ${Math.round(car.kmh)} km/s · ${ready ? 'oyun' : 'yükleme'}`);
  perf.t = perf.n = perf.worst = perf.slow = 0;
}
const STEP = 1 / 60;
const sunRot = new THREE.Matrix4(), sunInv = new THREE.Matrix4(), sunO = new THREE.Vector3(), sunUp = new THREE.Vector3(0, 1, 0);
let loadT = 0, loadErr = false;
let acc = 0, last = performance.now(), tileTimer = 0, ready = false, minimapT = 0;
// fizik 60 Hz sabit adımla, çizim ekran hızında: iki adım arası ara-değerleme (kare kare görünmesin)
let prevX = car.x, prevY = car.y, prevZ = carAlt(), prevH = car.heading, rH = car.heading, camH = car.heading;
const noJob = new Set<string>(), jobNames = new Set<string>();
let lastSpeed = 0, rollS = 0, pitchS = 0, shake = 0, pushT = 0;
tiles.update(car.x, car.y);

renderer.setAnimationLoop(() => {
  const now = performance.now();
  const rawDt = (now - last) / 1000, dt = Math.min(0.1, rawDt); last = now;

  if (!ready) {
    // başlangıç karoları gelene kadar bekle
    const T = manifest.tileSize, k = `${Math.floor(car.x / T)}_${Math.floor(car.y / T)}`;
    loadT += dt;
    if (loadT > 25 && tiles.lastError) { if (!loadErr) { loadErr = true; console.error('karo', tiles.lastError); showLoadError(); } }
    else { const pct = Math.min(99, Math.round(tiles.tiles.size / Math.max(1, tiles.tiles.size + tiles.loadingCount - 11) * 100)); loadingEl.textContent = `${chosen.entry.name} · ${L(`yükleniyor %${pct}`, `loading ${pct}%`)}`; }
    if (tiles.tiles.has(k) && tiles.loadingCount < 12) { ready = true; loadingEl.style.display = 'none'; }
  }

  input.update();
  if (import.meta.env.DEV && dbg.auto) autopilot(dt);
  if (ready && !paused) {
    acc += dt;
    while (acc >= STEP) { prevX = car.x; prevY = car.y; prevZ = carAlt(); prevH = car.heading; car.step(STEP, input, world); fuel.burn(STEP, input.throttle); acc -= STEP; }
    updateFuel(dt);
    // gaza basılı ama bir trafik aracına dayanıp kaldıysan, araç 0,7 sn'de çekilir
    const ahead = car.speed >= -0.1 ? 1 : -1, fx = Math.cos(car.heading) * ahead, fy = Math.sin(car.heading) * ahead;
    const px = car.x + fx * (car.len / 2 + 0.8), py = car.y + fy * (car.len / 2 + 0.8);
    const pushing = (input.throttle > 0 || input.brake > 0) && car.kmh < 3 && (traffic.solidAt(px, py) || traffic.solidAt(car.x, car.y));
    pushT = pushing ? pushT + dt : 0;
    if (pushT > 0.7) { traffic.clearNear(px, py, 4); traffic.clearNear(car.x, car.y, 3); pushT = 0; }
    traffic.update(dt);
    if (car.crashes !== crashSeen) { crashSeen = car.crashes; sound.crash(car.lastImpact); buzz(car.lastImpact > 8 ? ImpactStyle.Heavy : ImpactStyle.Medium); shake = Math.min(1, car.lastImpact / 10); }
    missions.update(dt);
  }
  beacon.update(now / 1000, taxi.position, paused ? 0 : dt);

  if (ready) tiles.flush(); else for (let i = 0; i < 4; i++) tiles.flush();
  tileTimer -= dt;
  if (tileTimer <= 0) { tiles.update(car.x, car.y); tileTimer = 0.4; }

  // araç modeli
  const al = paused || !ready ? 1 : acc / STEP;
  let dh = car.heading - prevH; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  rH = prevH + dh * al;
  taxi.position.set(prevX + (car.x - prevX) * al, 0.18 + prevZ + (carAlt() - prevZ) * al, -(prevY + (car.y - prevY) * al));
  taxi.rotation.set(-car.pitch, rH + Math.PI / 2, 0, 'YXZ');
  // gövde: virajda dışa yatar, gaz/frende arkaya/öne eğilir, çarpınca sarsılır
  const lat = car.speed * car.speed / 2.85 * Math.tan(car.steer);            // yanal ivme
  const lon = dt > 0 ? (car.speed - lastSpeed) / dt : 0; lastSpeed = car.speed;
  rollS += (THREE.MathUtils.clamp(-lat * 0.006, -0.07, 0.07) - rollS) * Math.min(1, dt * 6);
  pitchS += (THREE.MathUtils.clamp(lon * 0.006, -0.05, 0.05) - pitchS) * Math.min(1, dt * 5);
  const bodyG = taxi.userData.body as THREE.Object3D;
  bodyG.rotation.set(-pitchS, 0, rollS + car.bump * 0.04 * Math.sin(now / 30));
  const braking = input.brake > 0 && car.speed > 0.5;
  (taxi.userData.tail as THREE.MeshBasicMaterial).color.set(braking ? '#ff2a1f' : sky.night > 0.3 ? '#c0221c' : '#8a1712');
  const wheels = taxi.userData.wheels as THREE.Object3D[];
  wheels[0].rotation.y = wheels[1].rotation.y = car.steer;
  if (cockpit.visible) steerWheel.rotation.z = -car.steer * 5; // direksiyon simidi teker açısının ~5 katı döner
  for (const w of wheels) w.children[0].rotation.x += car.speed * dt / 0.36;

  gps.update(taxi.position.x, -taxi.position.z, car.z); // rota çizgisi her karede aracın çizilen konumundan
  updateCamera(dt);
  sky.update(dt);
  tiles.setNight(sky.night); if (!paused) tiles.time.value += dt;
  headlight.intensity = sky.night * 60;
  beamMat.opacity = sky.night * 0.4;
  traffic.setLights(sky.night > 0.3); (taxi.userData.head as { color: THREE.Color } | undefined)?.color.set(sky.night > 0.3 ? '#fff0c0' : '#000');
  if (!paused && ready) adaptRes(dt);
  if (import.meta.env.VITE_DEVICE_TEST === '1') perfLog(rawDt);
  if (paused) sound.update(0, 0, 0, sky.night); else sound.update(car.speed, input.throttle, input.handbrake && car.kmh > 15 ? 1 : Math.min(1, Math.abs(car.steer) * car.kmh / 60) * 0.6, sky.night);
  clockEl.textContent = sky.clock;
  // gölge haritası dünyaya kilitli adımlarla ilerler: sürerken gölge kenarları titremesin
  sun.target.position.copy(taxi.position);
  if (SHADOWS) {
    const f = SHADOW_R * 0.45; sun.target.position.x += Math.cos(camH) * f; sun.target.position.z -= Math.sin(camH) * f; // kameranın baktığı yön öncelikli
    sunRot.lookAt(sky.sunDir, sunO, sunUp); sunInv.copy(sunRot).invert();
    const px = 2 * SHADOW_R / SHADOW_PX, t = sun.target.position.applyMatrix4(sunInv);
    t.x = Math.round(t.x / px) * px; t.y = Math.round(t.y / px) * px; t.applyMatrix4(sunRot);
  }
  sun.position.copy(sun.target.position).addScaledVector(sky.sunDir, 300);
  ground.position.set(Math.round(car.x / 50) * 50, hasTerrain() ? heightAt(car.x, car.y) - 6 : 0, -Math.round(car.y / 50) * 50);

  let hidden = noJob;
  if (missions.job) { jobNames.clear(); jobNames.add(missions.job.from.name); jobNames.add(missions.job.to.name); hidden = jobNames; }
  labels.update(dt, car.x, car.y, hidden);
  const prevMah = locator.mahalle;
  const areaChanged = locator.update(dt, car.x, car.y);
  streetT -= dt;
  if (areaChanged || streetT <= 0) {
    streetT = 0.5;
    const st = streetAt(car.x, car.y, 18);
    const area = [locator.mahalle && L(`${locator.mahalle} Mah.`, locator.mahalle), locator.ilce].filter(Boolean).join(' · ');
    const html = st || area ? `<b>${st || locator.mahalle || locator.ilce}</b>${st && area ? `<small>${area}</small>` : !st && locator.mahalle && locator.ilce ? `<small>${locator.ilce}</small>` : ''}` : '';
    if (html !== whereEl.innerHTML) whereEl.innerHTML = html;
    whereEl.classList.toggle('show', !!html);
    if (areaChanged && locator.mahalle && locator.mahalle !== prevMah && ready && !paused && missions.phase !== 'offer' && missions.phase !== 'done') {
      // yeni mahalleye girince büyük karşılama yazısı
      bannerEl.innerHTML = `<small>${locator.ilce || manifest.name}</small>${locator.mahalle}<em>${L('MAHALLESİ', 'NEIGHBORHOOD')}</em>`;
      bannerEl.classList.remove('show'); void bannerEl.offsetWidth; bannerEl.classList.add('show');
    }
  }
  hud.speed(car.kmh, fuel.ratio, car.reversing);
  minimapT -= dt;
  if (minimapT <= 0) { const j = missions.job, active = missions.phase === 'pickup' || missions.phase === 'boarding' || missions.phase === 'dropoff';
    if (fuelNav) hud.minimap(tiles, car.x, car.y, car.heading, null, { x: fuelNav.x, y: fuelNav.y, color: '#2f80ed' });
    else hud.minimap(tiles, car.x, car.y, car.heading, active && !navOff ? missions.route?.pts : null,
      active && j ? (missions.phase !== 'dropoff' ? { ...j.fromPt, color: JOB_INFO[j.type].color } : { ...j.toPt, color: '#f7c600' })
        : missions.hot && !missions.inHot ? { x: missions.hot.x, y: missions.hot.y, color: '#b78cff' } : null); minimapT = 1 / 10; }
  renderer.render(scene, camera);
  hud.tick(L(`${tiles.tiles.size} karo · ${renderer.info.render.calls} çizim · ${quality === 'high' ? 'yüksek' : 'düşük'} (G)${car.offRoad ? ' · yol dışı' : ''}`, `${tiles.tiles.size} tiles · ${renderer.info.render.calls} draws · ${quality === 'high' ? 'high' : 'low'} (G)${car.offRoad ? ' · off road' : ''}`));
});

// test / hata ayıklama için
Object.assign(window, { __game: { car, tiles, renderer, camera, missions, router, scene, traffic, sky, sound, garage, saveData, get taxi() { return taxi; } } });

// ---------------------------------------------------------------- geliştirme: mağaza çekimi (yalnız DEV)
// window.__dbg ile kamera, görev, saat ve otomatik sürüş kontrol edilir (scripts/shots.mjs).
const dbg = { auto: false, rail: false, speed: 11, route: null as import('./game/router').Route | null, idx: 0, s: 0, h: NaN, free: null as number[] | null };
/** Ray modu: araç rotanın üstünde birebir ilerler (video çekimi için). */
function railStep(rt: import('./game/router').Route, dt: number) {
  const at = (s: number) => { s = Math.max(0, Math.min(rt.length, s)); let i = 1; while (i < rt.cum.length - 1 && rt.cum[i] < s) i++;
    const t = (s - rt.cum[i - 1]) / Math.max(1e-6, rt.cum[i] - rt.cum[i - 1]);
    return [rt.pts[(i - 1) * 2] + (rt.pts[i * 2] - rt.pts[(i - 1) * 2]) * t, rt.pts[(i - 1) * 2 + 1] + (rt.pts[i * 2 + 1] - rt.pts[(i - 1) * 2 + 1]) * t]; };
  const [ax, ay] = at(dbg.s + 6), [bx, by] = at(dbg.s - 2);
  const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(ay - by, ax - bx) - (Number.isNaN(dbg.h) ? 0 : dbg.h)), Math.cos(Math.atan2(ay - by, ax - bx) - (Number.isNaN(dbg.h) ? 0 : dbg.h))));
  const v = dbg.speed * (1 - Math.min(0.55, turn * 1.5));
  dbg.s += v * dt;
  const [x, y] = at(dbg.s), th = Math.atan2(ay - by, ax - bx);
  dbg.h = Number.isNaN(dbg.h) ? th : dbg.h + Math.atan2(Math.sin(th - dbg.h), Math.cos(th - dbg.h)) * Math.min(1, dt * 6);
  car.x = x; car.y = y; car.heading = dbg.h; car.speed = v;
  input.throttle = 0; input.brake = 0; input.steer = 0; input.handbrake = false;
}
let railRoute: import('./game/router').Route | null = null;
function autopilot(dt: number) {
  if (dbg.rail) {
    const rt = missions.route ?? dbg.route;
    if (rt !== railRoute || !rt || dbg.s >= rt.length - 3) {
      if (!rt || (rt === railRoute && dbg.s >= rt.length - 3)) { const n = graph.nodes.length / 2; for (let i = 0; i < 20 && !(dbg.route = router.route(car.x, car.y, Math.floor(Math.random() * n), car.heading)); i++); }
      railRoute = missions.route ?? dbg.route; dbg.s = 0;
      if (railRoute) { let best = 1e9; for (let i = 0; i < railRoute.pts.length / 2; i++) { const d = Math.hypot(railRoute.pts[i * 2] - car.x, railRoute.pts[i * 2 + 1] - car.y); if (d < best) { best = d; dbg.s = railRoute.cum[i]; } } }
    }
    if (railRoute) railStep(railRoute, Math.min(dt, 0.05));
    return;
  }
  const r = missions.route ?? dbg.route;
  if (!r || dbg.idx >= r.pts.length / 2 - 2) {
    const n = graph.nodes.length / 2;
    for (let i = 0; i < 20 && !(dbg.route = router.route(car.x, car.y, Math.floor(Math.random() * n), car.heading)); i++);
    dbg.idx = 0; if (!dbg.route) return;
  }
  const rt = missions.route ?? dbg.route!;
  // en yakın noktayı ilerlet, 14 m ötesini hedefle
  let best = 1e9, bi = 0;
  for (let i = 0; i < rt.pts.length / 2; i++) { const d = Math.hypot(rt.pts[i * 2] - car.x, rt.pts[i * 2 + 1] - car.y); if (d < best) { best = d; bi = i; } }
  let j = bi; while (j < rt.pts.length / 2 - 1 && Math.hypot(rt.pts[j * 2] - car.x, rt.pts[j * 2 + 1] - car.y) < 14) j++;
  dbg.idx = rt === dbg.route ? bi : dbg.idx;
  const ang = Math.atan2(rt.pts[j * 2 + 1] - car.y, rt.pts[j * 2] - car.x);
  const d = Math.atan2(Math.sin(ang - car.heading), Math.cos(ang - car.heading));
  input.steer = Math.max(-1, Math.min(1, d * 2.2));
  const want = dbg.speed * (1 - Math.min(0.6, Math.abs(d)));
  input.throttle = car.speed < want ? 0.8 : 0; input.brake = car.speed > want + 2 ? 0.6 : 0; input.handbrake = false;
}
if (import.meta.env.DEV) Object.assign(window, { __dbg: { tiles, renderer, scene, camera, traffic, labels,
  dbg, missions, car, sky, garage, ui, input, fuel, saveData,
  cam(m: typeof camMode) { camMode = m; setCockpit(m === 'cockpit'); camera.up.set(0, 1, 0); snapCam = true; },
  offer() { (missions as unknown as { timer: number }).timer = 0; },
  ready: () => ready,
} });
