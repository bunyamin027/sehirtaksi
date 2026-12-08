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
    localStorage.setItem('starterShown', '1');
    localStorage.setItem('timeMode', 'day');
    if (!sessionStorage.getItem('keepPos')) Object.keys(localStorage).filter(k => k.startsWith('pos_')).forEach(k => localStorage.removeItem(k));
  } catch {}
  addEventListener('DOMContentLoaded', () => { const st = document.createElement('style');
    st.textContent = '#login,#fps,#help,.tmodal,#toast,#mWarn{display:none!important}' + (${JSON.stringify(dev === 'header' || dev === 'search')} ? '.ov:not(#credit),#touch,#speedo,#mini,.lbl3d{visibility:hidden!important}' : ''); document.head.appendChild(st); });
` });

const shot = async name => {
  await sleep(400);
  const r = await s.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${dev}-${lang}-${name}.png`, Buffer.from(r.data, 'base64'));
  console.log('✓', dev, lang, name);
};
const ev = s.evaluate;

async function boot(city = 'gaziantep', at = '') {
  await s.send('Page.navigate', { url: `${URL}?city=${city}&q=high${at ? '&at=' + at : ''}` });
  await sleep(1500);
  await s.waitFor('window.__dbg && __dbg.ready()', 90000);
  await ev(`(() => { const d = __dbg; d.saveData.money = 48750; d.saveData.xp = 5200; d.ui.wallet(d.saveData);
    document.querySelectorAll('.tmodal').forEach(e => e.remove()); return 1; })()`);
  await sleep(4000);
}
const drive = async (sec, speed = 11) => { await ev(`__dbg.dbg.auto = true; __dbg.dbg.speed = ${speed}`); await sleep(sec * 1000); };

if (want.some(w => w !== 'cities')) {
  await boot();
  await drive(6);
  if (want.includes('offer') || want.includes('drive') || want.includes('top')) {
    await ev('__dbg.offer()');
    await s.waitFor(`document.getElementById('notif').classList.contains('show')`, 20000);
    await sleep(900);
    if (want.includes('offer')) await shot('offer');
    await ev('__dbg.missions.accept()');
    await drive(8);
    await s.waitFor('__dbg.car.kmh > 22', 25000).catch(() => {});
    if (want.includes('drive')) await shot('drive');
    if (want.includes('top')) { await ev(`__dbg.cam('top')`); await sleep(2500); await shot('top'); await ev(`__dbg.cam('chase')`); }
  }
  if (want.includes('cockpit')) { await ev(`__dbg.cam('cockpit')`); await drive(4); await s.waitFor('__dbg.car.kmh > 22', 20000).catch(() => {}); await shot('cockpit'); await ev(`__dbg.cam('chase')`); }
  if (want.includes('night')) { await ev(`__dbg.sky.setMode('night')`); await drive(6); await s.waitFor('__dbg.car.kmh > 22', 20000).catch(() => {}); await shot('night'); await ev(`__dbg.sky.setMode('day')`); }
  if (want.includes('garage')) {
    await ev('__dbg.dbg.auto = false; __dbg.input.throttle = 0; __dbg.input.brake = 1'); await sleep(2500);
    await ev(`__dbg.garage.open('cars')`); await sleep(2500); await shot('garage'); await ev('__dbg.garage.close()');
  }
}
if (want.includes('cities')) {
  await ev(`localStorage.removeItem('sehir-taksi-city')`);
  await s.send('Page.navigate', { url: URL });
  await s.waitFor(`document.querySelector('#citySel.show .csRow')`, 30000);
  await sleep(1200); await shot('cities');
}
s.close();
process.exit(0);
