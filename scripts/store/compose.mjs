// Ham karelerden altyazılı App Store görselleri: node scripts/store/compose.mjs
// Girdi store/ios/raw/*.png → çıktı store/ios/out/<dil>/<cihaz>/NN-<sahne>.png, header-*.png, search-*.png
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';

const RAW = 'store/ios/raw', OUT = 'store/ios/out';
const SIZES = { iphone: [2622, 1206], duo: [2853, 2007], ipad: [2752, 2064] };
const ORDER = ['drive', 'offer', 'top', 'garage', 'night', 'cockpit', 'cities'];
const CAP = {
  tr: {
    drive: ['Gerçek şehirde', 'taksi sür'], offer: ['Yolcu al,', 'para kazan'], top: ['GPS ile', 'hedefe ulaş'],
    garage: ['Taksini', 'geliştir ve boya'], night: ['Gündüz, akşam', 've gece'], cockpit: ['Kokpitten', 'sürüş keyfi'],
    cities: ['İstanbul, Ankara,', 'İzmir, Gaziantep'],
  },
  en: {
    drive: ['Drive a taxi in', 'real cities'], offer: ['Pick up passengers,', 'earn cash'], top: ['Follow the GPS', 'to every fare'],
    garage: ['Upgrade and', 'customize your cab'], night: ['Day, dusk', 'and night'], cockpit: ['Feel the road', 'from the cockpit'],
    cities: ['Istanbul, Ankara,', 'Izmir, Gaziantep'],
  },
};
const HERO = {
  tr: { osm: '© OpenStreetMap katkıcıları (ODbL)', title: 'Şehir Taksi', line: 'Türkiye\'nin gerçek sokaklarında taksi sür' },
  en: { osm: '© OpenStreetMap contributors (ODbL)', title: 'City Taxi', line: 'Drive a taxi through real Turkish streets' },
};
const ICON = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png';
const uri = p => 'data:image/png;base64,' + readFileSync(p).toString('base64');

const FACE = `<style>@font-face{font-family:Cap;src:url(data:font/ttf;base64,${readFileSync('/System/Library/Fonts/Supplemental/Arial Black.ttf').toString('base64')})}@font-face{font-family:CapB;src:url(data:font/ttf;base64,${readFileSync('/System/Library/Fonts/Supplemental/Arial Bold.ttf').toString('base64')})}</style>`;
const FONT = `font-family: Cap, sans-serif;`;
function shotHtml(W, H, img, [a, b], ar = W / H) {
  const band = Math.round(H * 0.2), gh = H - band - Math.round(H * 0.035), gw = Math.round(gh * ar);
  const fs = Math.round(band * 0.36);
  return `<html>${FACE}<body style="margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#111;${FONT}">
  <div style="position:absolute;inset:0;background:url(${img}) center/cover;filter:blur(40px) brightness(.45);transform:scale(1.1)"></div>
  <div style="position:absolute;left:0;right:0;top:0;height:${band}px;display:flex;align-items:center;justify-content:center;gap:${fs * 0.35}px;color:#fff;font-size:${fs * 0.92}px;font-weight:400;letter-spacing:-.01em">
    <span>${a}</span><span style="background:#f7c600;color:#15161a;padding:${fs * 0.08}px ${fs * 0.3}px;border-radius:${fs * 0.25}px">${b}</span></div>
  <img src="${img}" style="position:absolute;top:${band}px;left:${(W - gw) / 2}px;width:${gw}px;height:${gh}px;border-radius:${H * 0.03}px;box-shadow:0 ${H * 0.01}px ${H * 0.04}px rgba(0,0,0,.6)">
  </body></html>`;
}
function heroHtml(W, H, img, { title, line, osm }, wide) {
  const fs = Math.round(H * (wide ? 0.13 : 0.11));
  return `<html>${FACE}<body style="margin:0;width:${W}px;height:${H}px;overflow:hidden;${FONT}">
  <img src="${img}" style="position:absolute;left:0;top:-26%;width:136%;height:136%;object-fit:cover">
  <div style="position:absolute;inset:0;background:linear-gradient(90deg,rgba(10,10,14,.88) 0%,rgba(10,10,14,.55) ${wide ? 38 : 55}%,rgba(10,10,14,0) ${wide ? 62 : 85}%)"></div>
  <div style="position:absolute;left:${W * 0.06}px;top:50%;transform:translateY(-50%);color:#fff;max-width:${W * (wide ? 0.56 : 0.5)}px">
    <img src="${uri(ICON)}" style="width:${fs * 1.6}px;height:${fs * 1.6}px;border-radius:${fs * 0.36}px;box-shadow:0 8px 30px rgba(0,0,0,.5)">
    <div style="font-size:${fs}px;font-weight:400;margin-top:${fs * 0.3}px;letter-spacing:-.02em">${title}</div>
    <div style="font-size:${fs * 0.42}px;font-family:CapB,sans-serif;font-weight:700;color:#f7c600;margin-top:${fs * 0.12}px;line-height:1.2">${line}</div>
  </div><div style="position:absolute;right:${W * 0.015}px;bottom:${H * 0.02}px;color:#fff;font:${H * 0.024}px CapB,sans-serif;text-shadow:0 1px 4px #000">${osm}</div></body></html>`;
}

const HERO_ONLY = process.argv.includes('hero');
const s = await launch(9900 + Math.floor(Math.random() * 90));
async function render(html, W, H, file) {
  await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await s.send('Page.navigate', { url: 'about:blank' }); await sleep(150);
  const { frameTree } = await s.send('Page.getFrameTree');
  await s.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
  await sleep(700);
  const r = await s.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
  writeFileSync(file, Buffer.from(r.data, 'base64')); console.log('✓', file);
}

// Play: node scripts/store/compose.mjs play → store/play/<dil>/shot-N.png (1920×1080, iPhone hamlarından) + feature-1024x500.png
if (process.argv[2] === 'play') {
  for (const lang of ['tr', 'en']) {
    const dir = `store/play/${lang}`; mkdirSync(dir, { recursive: true }); let n = 0;
    for (const sc of ORDER) {
      const f = `${RAW}/iphone-${lang}-${sc}.png`; if (HERO_ONLY || !existsSync(f)) continue;
      await render(shotHtml(1920, 1080, uri(f), CAP[lang][sc], SIZES.iphone[0] / SIZES.iphone[1]), 1920, 1080, `${dir}/shot-${++n}.png`);
    }
    const hdr = `${RAW}/search-${lang}-drive.png`;
    if (existsSync(hdr)) await render(heroHtml(1024, 500, uri(hdr), HERO[lang], true), 1024, 500, `${dir}/feature-1024x500.png`);
  }
  s.close(); process.exit(0);
}

for (const lang of ['tr', 'en']) {
  for (const [dev, [W, H]] of Object.entries(SIZES)) {
    const dir = `${OUT}/${lang}/${dev}`; mkdirSync(dir, { recursive: true });
    let n = 0;
    for (const sc of ORDER) {
      const f = `${RAW}/${dev}-${lang}-${sc}.png`;
      if (HERO_ONLY) continue;
      if (!existsSync(f)) { console.log('yok', f); continue; }
      await render(shotHtml(W, H, uri(f), CAP[lang][sc]), W, H, `${dir}/${String(++n).padStart(2, '0')}-${sc}.png`);
    }
  }
  const hdr = `${RAW}/header-${lang}-drive.png`, sr = `${RAW}/search-${lang}-drive.png`;
  if (existsSync(hdr)) await render(heroHtml(3840, 1646, uri(hdr), HERO[lang], true), 3840, 1646, `${OUT}/${lang}/header.png`);
  if (existsSync(sr)) await render(heroHtml(1920, 1280, uri(sr), HERO[lang], false), 1920, 1280, `${OUT}/${lang}/search.png`);
}
s.close(); process.exit(0);
