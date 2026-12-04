// Sketchfab araç modellerini mobil oyuna hazırlar:
//  - marka izlerini siler (logo, amblem, yazı, plaka: ada göre + ön/arka ortadaki küçük parçalar)
//  - araç içini siler (koltuk, gösterge vb.: kabinin ortasında kalan parçalar)
//  - üçgen sayısını hedefe indirir, dokuları 512 px webp yapar, meshopt ile sıkıştırır
// Kullanım: node pipeline/cars.mjs   (girdi: data/work/models, çıktı: public/models/cars)
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, simplify, textureCompress, reorder, quantize, flatten, join, normals } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const CARS = [
  { id: 'elektrik', src: 'togg_t10f_fastback_-_ces2024.glb', tris: 40000, yaw: -45 },
  { id: 'luks', src: 'audi_a8_custom_2018.glb', tris: 45000, yaw: 180, coreCut: true },
];
const BRAND = /logo|emblem|badge|bmw|audi|togg|tesla|licen[cs]e|plate|letter|writing|cards/i;
const INTERIOR = /interior|seat|steer|dash|pedal|belt|carpet|console|gauge|screen/i;

await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
mkdirSync('public/models/cars', { recursive: true });

const triCount = doc => doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);

for (const c of CARS) {
  const doc = await io.read(`data/work/models/${c.src}`);
  const root = doc.getRoot(), scene = root.listScenes()[0];
  const before = triCount(doc);
  // önce aracı döndür: ön = +z (oyundaki eksen); kutu hesapları da eksene oturur
  if (c.yaw) {
    const r = c.yaw * Math.PI / 360, pivot = doc.createNode('yon').setRotation([0, Math.sin(r), 0, Math.cos(r)]);
    for (const ch of scene.listChildren()) { scene.removeChild(ch); pivot.addChild(ch); }
    scene.addChild(pivot);
  }
  // araç sınırı: üçgen sayısı en büyük 5 parçanın kutusu (sahnedeki uzak artıkları dışarıda bırakır)
  const tri = n => n.getMesh().listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0), 0);
  const meshNodes = root.listNodes().filter(n => n.getMesh());
  const big = [...meshNodes].sort((a, b) => tri(b) - tri(a)).slice(0, 5);
  const all = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] };
  for (const n of big) { const b = getBounds(n); for (let i = 0; i < 3; i++) { all.min[i] = Math.min(all.min[i], b.min[i]); all.max[i] = Math.max(all.max[i], b.max[i]); } }
  const size = all.max.map((v, i) => v - all.min[i]);
  const long = size[0] > size[2] ? 0 : 2, lat = long === 0 ? 2 : 0;
  const L = size[long], W = size[lat], H = size[1];
  let removed = 0;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const mats = mesh.listPrimitives().map(p => p.getMaterial()?.getName() ?? '').join(' ');
    const names = `${node.getName()} ${mesh.getName()} ${mats}`;
    const b = getBounds(node), s = b.max.map((v, i) => v - b.min[i]), ctr = b.max.map((v, i) => (v + b.min[i]) / 2);
    const rel = (i, v) => (v - all.min[i]) / size[i];
    const small = Math.max(...s) < 0.07 * L;
    const centred = Math.abs(rel(lat, ctr[lat]) - 0.5) < 0.12;
    const atEnd = rel(long, ctr[long]) < 0.08 || rel(long, ctr[long]) > 0.92;
    const outside = [0, 1, 2].some(i => rel(i, ctr[i]) < -0.15 || rel(i, ctr[i]) > 1.15);
    if (BRAND.test(names) || INTERIOR.test(names) || (small && centred && atEnd) || outside) { node.dispose(); removed++; }
  }
  if (c.stripAttrs) // dokusuz model: UV/normal dikişleri sadeleştirmeyi kilitliyor → at, sonra yeniden hesapla
    for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);
  await doc.transform(prune(), dedup(), flatten(), join(), weld());
  // Logo bölgeleri: ön ve arka yüzün ortası. Buradaki krom/metal üçgenler (amblem, halka, yazı) silinir.
  let cut = 0;
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial();
      const shiny = mat && /chrom|metal|logo|silver|alu|bron/i.test(mat.getName());
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      if (!idx) continue;
      const a = idx.getArray(), v = [0, 0, 0], keep = [];
      const world = i => { pos.getElement(i, v); return [0, 1, 2].map(k => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + M[12 + k]); };
      for (let t = 0; t < a.length; t += 3) {
        const w = [world(a[t]), world(a[t + 1]), world(a[t + 2])];
        const c3 = [0, 1, 2].map(k => (w[0][k] + w[1][k] + w[2][k]) / 3);
        const rl = (c3[long] - all.min[long]) / L, rt = (c3[lat] - all.min[lat]) / W, rh = (c3[1] - all.min[1]) / H;
        // geniş bölge: yalnız krom parçalar; dar çekirdek (amblemin tam yeri): tüm parçalar
        const logo = (shiny && (rl < 0.07 || rl > 0.93) && Math.abs(rt - 0.5) < 0.13 && rh > 0.2 && rh < 0.8)
          || (c.coreCut && rl > 0.955 && Math.abs(rt - 0.5) < 0.075 && rh > 0.36 && rh < 0.52);
        if (logo) cut++; else keep.push(a[t], a[t + 1], a[t + 2]);
      }
      idx.setArray(new (a.constructor)(keep));
    }
  }
  const mid = triCount(doc);
  const ratio = Math.min(1, c.tris / mid);
  await doc.transform(
    simplify({ simplifier: MeshoptSimplifier, ratio, error: c.error ?? 0.004, lockBorder: false }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
    ...(c.stripAttrs ? [normals({ overwrite: true })] : []),
    prune(), reorder({ encoder: MeshoptEncoder }), quantize(),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  // telif/lisans bilgisi korunur (CC-BY atfı)
  const out = `public/models/cars/${c.id}.glb`;
  await io.write(out, doc);
  console.log(`${c.id}: logo üçgeni −${cut}, ${Math.round(before)} → ${Math.round(mid)} (−${removed} parça) → ${Math.round(triCount(doc))} üçgen, boyut ${size.map(v => v.toFixed(2)).join('×')}`);
}
