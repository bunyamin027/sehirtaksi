// Arazi yüksekliği (pipeline/terrain.py → height.bin). Paket koordinatında x doğu, y kuzey.
// Şehir merkezi 0 m; paket yoksa her yer düz (0). Ana iş parçacığında ve karo işçisinde ayrı ayrı yüklenir.
import { fetchBinary } from './format';

let nx = 0, ny = 0, x0 = 0, y0 = 0, step = 1;
let grid: Float32Array | null = null;

export function parseHeight(buf: ArrayBuffer) {
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'CTH1') throw new Error('height.bin biçimi');
  nx = dv.getUint16(4, true); ny = dv.getUint16(6, true);
  x0 = dv.getFloat32(8, true); y0 = dv.getFloat32(12, true); step = dv.getFloat32(16, true);
  const g = new Float32Array(nx * ny);
  let o = 24;
  for (let j = 0; j < ny; j++) {
    let acc = 0;
    for (let i = 0; i < nx; i++, o += 2) { acc += dv.getInt16(o, true); g[j * nx + i] = acc * 0.25; }
  }
  grid = g;
}

let loading: Promise<void> | null = null;
/** Bir kez yükler; dosya yoksa ya da bozuksa düz zemin kalır. */
export function loadHeight(url: string | undefined): Promise<void> {
  if (!url) return Promise.resolve();
  return (loading ??= fetchBinary(url).then(parseHeight).catch(e => { console.warn('arazi', e); }));
}

export const hasTerrain = () => grid !== null;

/** (x, y) noktasında zemin yüksekliği (m), çift doğrusal ara değer. */
export function heightAt(x: number, y: number): number {
  if (!grid) return 0;
  let fx = (x - x0) / step, fy = (y - y0) / step;
  fx = Math.max(0, Math.min(nx - 1.001, fx)); fy = Math.max(0, Math.min(ny - 1.001, fy));
  const i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, k = j * nx + i;
  return (grid[k] * (1 - tx) + grid[k + 1] * tx) * (1 - ty) + (grid[k + nx] * (1 - tx) + grid[k + nx + 1] * tx) * ty;
}
