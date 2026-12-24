// Oyundan ham mağaza karelerini çeker: node scripts/store/raw.mjs <cihaz> <dil> [sahne,...]
// Geliştirme sunucusu (npm run dev) açık olmalı. Çıktı: store/ios/raw/<cihaz>-<dil>-<sahne>.png
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

export const DEVICES = {
  iphone: { w: 874, h: 402, dpr: 3 },     // 2622×1206
  duo: { w: 951, h: 669, dpr: 3 },        // 2853×2007
  ipad: { w: 1376, h: 1032, dpr: 2 },     // 2752×2064
  header: { w: 1280, h: 549, dpr: 3 },    // 3840×1647 → 3840×1646
  search: { w: 960, h: 640, dpr: 2 },     // 1920×1280
};
const [dev = 'iphone', lang = 'tr', only] = process.argv.slice(2);
const D = DEVICES[dev];
const want = only ? only.split(',') : ['drive', 'offer', 'top', 'cockpit', 'night', 'garage', 'cities'];
const OUT = 'store/ios/raw'; mkdirSync(OUT, { recursive: true });
const URL = 'http://localhost:5173/';

const s = await launch(9333 + Math.floor(Math.random() * 500));
await s.send('Emulation.setDeviceMetricsOverride', { width: D.w, height: D.h, deviceScaleFactor: D.dpr, mobile: true, screenOrientation: { type: D.w > D.h ? 'landscapePrimary' : 'portraitPrimary', angle: 90 } });
await s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
// her yüklemede: dil, ilerlemiş bir kayıt, açılış pencereleri kapalı
await s.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try {
    localStorage.setItem('sehirtaksi.lang', ${JSON.stringify(lang)});
    localStorage.setItem('starterShown', '1'); localStorage.setItem('coach', '1');
    localStorage.setItem('timeMode', 'day');
    if (!sessionStorage.getItem('keepPos')) Object.keys(localStorage).filter(k => k.startsWith('pos_')).forEach(k => localStorage.removeItem(k));
  } catch {}
  addEventListener('DOMContentLoaded', () => { const st = document.createElement('style');
    st.textContent = '#login,#fps,#help,.tmodal,#toast,#mWarn,#banner{display:none!important}' + (${JSON.stringify(dev === 'header' || dev === 'search')} ? '.ov:not(#credit),#touch,#speedo,#mini,.lbl3d{visibility:hidden!important}' : ''); document.head.appendChild(st); });
` });

const shot = async name => {
  // dibimizde trafik aracı varken çekme (düğmelerin altına giriyor)
  if (name !== 'cities') for (let i = 0; i < 40; i++) { if (await s.evaluate(`!__dbg.traffic.cars.some(c => Math.hypot(c.x - __dbg.car.x, c.y - __dbg.car.y) < 14)`)) break; await sleep(250); }
  const r = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${dev}-${lang}-${name}.png`, Buffer.from(r.data, 'base64'));
  console.log('✓', dev, lang, name);
};
const ev = s.evaluate;

// her sahne başka bir şehirde: [şehir, x,y,yön, günün saati, ivmelenme süresi]
const SCENES = {
  drive: ['izmir', '428,896,-0.32', 'day', 3],
  offer: ['istanbul', '1119.5,285.4,0.3', 'day', 4],
  top: ['gaziantep', '41.3,184.5,0.25', 'day', 4],
  garage: ['izmir', '1071.3,1903.7,-1.9', 'day', 1],
  night: ['ankara', '-75.6,20.7,2.9', 'night', 4],
  cockpit: ['gaziantep', '-30,160,0.1', 'day', 5],
};
const show = id => `document.getElementById('${id}').classList.contains('show')`;
async function boot(city, at, mode) {
  await s.send('Page.navigate', { url: `${URL}?city=${city}&q=high&at=${at}` });
  await sleep(1200);
  await s.waitFor('window.__dbg && __dbg.ready()', 90000);
  await ev(`(() => { const d = __dbg; d.saveData.money = 48750; d.saveData.xp = 5200; d.ui.wallet(d.saveData); d.sky.setMode('${mode}');
    // mağaza karesinde marka adı olmasın: yalnız park, müze, çarşı, istasyon, turistik yer
    const ok = p => ['park', 'muze', 'turistik', 'istasyon', 'carsi'].includes(p.type) && !/arkas|ziraat|banka|center|sanat|sabanc|koç|kilise|hotel|otel|a\\.?ş/i.test(p.name) && p.name.length < 30;
    const mk = d.missions.makeJob.bind(d.missions); d.missions.makeJob = h => { for (let i = 0; i < 400; i++) { const j = mk(h); if (j && j.type !== 'havalimani' && ok(j.from) && ok(j.to)) return j; } return null; };
    d.labels.cand = d.labels.cand.filter(ok);
    if (${show('login')}) document.getElementById('lTake').click(); document.querySelectorAll('.tmodal').forEach(e => e.remove()); return 1; })()`);
  await sleep(3500);
}
const drive = async (sec, speed = 11) => { await ev(`__dbg.dbg.rail = true; __dbg.dbg.auto = true; __dbg.dbg.speed = ${speed}`); await sleep(sec * 1000); };

for (const w of want.filter(w => SCENES[w])) {
  const [city, at, mode, sec] = SCENES[w];
  await boot(city, at, mode);
  if (w === 'garage') {
    await ev(`__dbg.input.throttle = 0; __dbg.garage.open('cars')`); await sleep(2500); await shot(w); continue;
  }
  await ev('__dbg.offer()'); await s.waitFor(show('notif'), 20000);
  if (w === 'offer') { await drive(sec, 9); if (!(await ev(show('notif')))) { await ev('__dbg.offer()'); await s.waitFor(show('notif'), 20000); } await sleep(700); await shot(w); continue; }
  await ev('__dbg.missions.accept()'); if (w !== 'drive') await ev(`__dbg.cam('${{ top: 'top', cockpit: 'cockpit' }[w] ?? 'chase'}')`);
  await drive(sec); await s.waitFor('__dbg.car.kmh > 22', 12000).catch(() => {}); await shot(w);
}
if (want.includes('cities')) {
  await s.send('Page.navigate', { url: 'about:blank' }); await s.send('Page.navigate', { url: URL });
  await s.waitFor('document.body', 5000); await ev(`localStorage.removeItem('sehir-taksi-city')`);
  await s.send('Page.navigate', { url: URL });
  await s.waitFor(`document.querySelector('#citySel.show .csRow')`, 30000);
  await sleep(1200); await shot('cities');
}
s.close();
process.exit(0);
