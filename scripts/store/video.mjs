// App Preview kaydı: node scripts/store/video.mjs <iphone|ipad> <tr|en>
// Oyun kendi kendine bir yolculuk yapar; kareler CDP screencast ile alınır, ffmpeg ile 30 fps H.264'e çevrilir.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { launch, sleep } from './cdp.mjs';

const [dev = 'iphone', lang = 'tr'] = process.argv.slice(2);
const V = { iphone: { w: 874, h: 402, dpr: 2, out: [1920, 886] }, ipad: { w: 1376, h: 1032, dpr: 1.2, out: [1600, 1200] } }[dev];
const TMP = `store/ios/tmp-${dev}-${lang}`; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true });
mkdirSync('store/ios/out/' + lang, { recursive: true });

const s = await launch(9700 + Math.floor(Math.random() * 100), false);
await s.send('Emulation.setDeviceMetricsOverride', { width: V.w, height: V.h, deviceScaleFactor: V.dpr, mobile: true });
await s.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await s.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try { localStorage.setItem('sehirtaksi.lang', ${JSON.stringify(lang)}); localStorage.setItem('starterShown', '1'); localStorage.setItem('timeMode', 'dusk');
    Object.keys(localStorage).filter(k => k.startsWith('pos_')).forEach(k => localStorage.removeItem(k)); } catch {}
  addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#login,#fps,#help,.tmodal,#mWarn{display:none!important}'; document.head.appendChild(st); });` });
await s.send('Page.navigate', { url: 'http://localhost:5173/?city=gaziantep&q=high' });
await sleep(1500);
await s.waitFor('window.__dbg && __dbg.ready()', 90000);
const ev = s.evaluate;
await ev(`(() => { const d = __dbg; d.saveData.money = 48750; d.saveData.xp = 5200; d.ui.wallet(d.saveData); d.dbg.speed = 12; d.dbg.rail = true; d.dbg.auto = true; return 1; })()`);
await sleep(7000); // karolar yüklensin, araç hızlansın

const frames = [];
s.on('Page.screencastFrame', async p => {
  frames.push({ t: p.metadata.timestamp, data: p.data });
  s.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
});
await s.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 });
// senaryo (~26 sn): sürüş → çağrı → kabul → GPS ile sürüş → kuşbakışı → kokpit → garaj
await sleep(2500);
await ev('__dbg.offer()');
await sleep(3200);
await ev('__dbg.missions.accept()');
await sleep(6000);
await ev(`__dbg.cam('top')`); await sleep(4000);
await ev(`__dbg.cam('cockpit')`); await sleep(4500);
await ev(`__dbg.cam('chase')`); await sleep(2500);
await ev(`__dbg.dbg.auto = false; __dbg.input.throttle = 0; __dbg.input.brake = 1`); await sleep(400);
await ev(`__dbg.garage.open('cars')`); await sleep(3200);
await s.send('Page.stopScreencast');
s.close();

// kareleri süreleriyle birlikte birleştir
let list = '';
frames.forEach((f, i) => {
  const name = `${String(i).padStart(5, '0')}.jpg`; writeFileSync(`${TMP}/${name}`, Buffer.from(f.data, 'base64'));
  const d = i + 1 < frames.length ? frames[i + 1].t - f.t : 0.04;
  list += `file '${name}'\nduration ${Math.max(0.001, d).toFixed(4)}\n`;
});
writeFileSync(`${TMP}/list.txt`, list);
const dur = frames.at(-1).t - frames[0].t;
console.log('kare', frames.length, 'süre', dur.toFixed(1), 'ort fps', (frames.length / dur).toFixed(1));
const [W, H] = V.out, out = `store/ios/out/${lang}/preview-${dev}.mp4`;
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${TMP}/list.txt`,
  '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest',
  '-vf', `scale=${W}:${H}:flags=lanczos,fps=30,format=yuv420p`, '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-b:v', '10M', '-maxrate', '12M', '-bufsize', '20M',
  '-c:a', 'aac', '-b:a', '256k', '-t', '29.5', '-movflags', '+faststart', out]);
rmSync(TMP, { recursive: true, force: true });
console.log('✓', out);
process.exit(0);
