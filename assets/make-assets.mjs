// Simge ve açılış ekranı kaynaklarını SVG'den üretir. Kullanım: node assets/make-assets.mjs
import sharp from 'sharp';
const taxi = (s) => `
  <g transform="translate(${512 - 300 * s} ${540 - 300 * s}) scale(${s * 9.4})">
    <rect x="8" y="26" width="48" height="20" rx="6" fill="#15161a"/>
    <path d="M16 26 L22 14 H42 L48 26Z" fill="#15161a"/>
    <rect x="24" y="6" width="16" height="7" rx="2" fill="#15161a"/>
    <circle cx="19" cy="48" r="6" fill="#15161a" stroke="#f7c600" stroke-width="3"/>
    <circle cx="45" cy="48" r="6" fill="#15161a" stroke="#f7c600" stroke-width="3"/>
  </g>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#f7c600"/>${taxi(1)}</svg>`;
const fg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${taxi(0.62)}</svg>`;
const bg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#f7c600"/></svg>`;
const splash = (dark) => `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732">
  <rect width="2732" height="2732" fill="#15161a"/>
  <rect x="1116" y="1006" width="500" height="500" rx="120" fill="#f7c600"/>
  <g transform="translate(854 760) scale(1)">${taxi(0.48)}</g>
  <text x="1366" y="1700" font-family="Helvetica, Arial, sans-serif" font-size="150" font-weight="900" fill="#fff" text-anchor="middle">ŞEHİR TAKSİ</text>
</svg>`;
await sharp(Buffer.from(icon)).png().toFile('assets/icon-only.png');
await sharp(Buffer.from(fg)).png().toFile('assets/icon-foreground.png');
await sharp(Buffer.from(bg)).png().toFile('assets/icon-background.png');
await sharp(Buffer.from(splash(false))).png().toFile('assets/splash.png');
await sharp(Buffer.from(splash(true))).png().toFile('assets/splash-dark.png');
console.log('ok');
