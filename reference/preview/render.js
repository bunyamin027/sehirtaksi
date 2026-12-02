// usage: node render.js stills t1,t2,...   |  node render.js seg <t0> <t1> <out.mp4>
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const { spawn } = require('child_process');
const fs = require('fs');

(async () => {
  const mode = process.argv[2];
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-vsync'],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('console', m => { if (m.type() === 'error') console.error('PAGE:', m.text()); });
  page.on('pageerror', e => console.error('PAGEERR:', e.message));
  await page.goto('http://localhost:8765/index.html');
  await page.waitForFunction('window.ready === true', null, { timeout: 180000 });

  if (mode === 'stills') {
    for (const t of process.argv[3].split(',').map(Number)) {
      const t0 = Date.now();
      await page.evaluate(t => window.setTime(t), t);
      await page.screenshot({ path: `stills/f_${t.toFixed(2)}.jpg`, type: 'jpeg', quality: 88 });
      console.log('still', t, Date.now() - t0, 'ms');
    }
  } else {
    const t0 = parseFloat(process.argv[3]), t1 = parseFloat(process.argv[4]), out = process.argv[5];
    const tmp = out.replace(/\.mp4$/, '.part.mp4');
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n = Math.round((t1 - t0) * 30);
    const start = Date.now();
    for (let f = 0; f < n; f++) {
      const t = t0 + f / 30;
      await page.evaluate(t => window.setTime(t), t);
      const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
      if (f % 60 === 0) console.log(out, f, '/', n, ((Date.now() - start) / 1000).toFixed(0) + 's');
    }
    ff.stdin.end();
    const code = await new Promise(r => ff.on('close', r));
    if (code === 0) fs.renameSync(tmp, out); else console.error('ffmpeg failed', code);
  }
  await browser.close();
})();
