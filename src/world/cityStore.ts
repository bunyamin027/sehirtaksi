// Şehir kataloğu ve paket indirme.
// Gömülü şehirler (bundled) uygulamanın içinden okunur; diğerleri CDN'den ilk seçimde indirilip
// Cache Storage'a yazılır. Oyun aynı URL'leri ister, fetchBinary önce önbelleğe bakar (format.ts).
export interface CityEntry {
  name: string; plate: number; version: number; sizeMB: number; files: number;
  tiles: number; pois: number; bundled: boolean; open: boolean;
}
export interface Catalog { updated: string; cities: Record<string, CityEntry> }

export const CACHE_NAME = 'sehir-taksi-cities';
const LOCAL = new URL(`${import.meta.env.BASE_URL}cities/`, location.href).href;
const env = import.meta.env as Record<string, string | undefined>;
// Geliştirmede vite, data/release/cities'i /cdn/cities/ altında sunar (vite.config.ts).
const CDN = env.VITE_CITY_CDN ?? (import.meta.env.DEV ? new URL('/cdn/cities/', location.href).href : '');
const DL_KEY = 'sehir-taksi-downloads';
const LAST_KEY = 'sehir-taksi-city';

function readJson<T>(key: string, def: T): T { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return def; } }
function writeJson(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* yok say */ } }

export const lastCity = () => { try { return localStorage.getItem(LAST_KEY); } catch { return null; } };
export const setLastCity = (slug: string) => { try { localStorage.setItem(LAST_KEY, slug); } catch { /* */ } };

/** Uzak katalog (yeni şehir açmak için uygulama güncellemesi gerekmez), olmazsa gömülü katalog. */
export async function loadCatalog(): Promise<Catalog> {
  const local: Catalog = await fetch(LOCAL + 'index.json').then(r => r.json()).catch(() => ({ updated: '', cities: {} }));
  if (!CDN) return local;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
    const remote: Catalog = await fetch(CDN + 'index.json', { cache: 'no-cache', signal: ctl.signal }).then(r => r.json());
    clearTimeout(t);
    // gömülü şehirler uygulamadaki sürümle kalır
    for (const [k, c] of Object.entries(local.cities)) if (c.bundled) remote.cities[k] = { ...remote.cities[k], ...c, open: true };
    return remote;
  } catch { return local; }
}

export const canDownload = () => !!CDN && typeof caches !== 'undefined';

export function baseOf(slug: string, c: CityEntry) { return c.bundled ? `${LOCAL}${slug}/` : `${CDN}${slug}/`; }

export type CityState = 'play' | 'download' | 'update' | 'soon';
export function stateOf(slug: string, c: CityEntry): CityState {
  if (c.bundled) return 'play';
  if (!c.open) return 'soon';
  const have = readJson<Record<string, number>>(DL_KEY, {})[slug];
  if (have === undefined) return canDownload() ? 'download' : 'soon';
  return have < c.version && canDownload() ? 'update' : 'play';
}

/** Paketin tüm dosyalarını önbelleğe indir. Yarıda kalırsa tekrar çağrılınca kalan dosyalardan devam eder. */
export async function downloadCity(slug: string, c: CityEntry, onProgress: (done: number, total: number) => void, signal?: AbortSignal) {
  const base = baseOf(slug, c);
  const cache = await caches.open(CACHE_NAME);
  const old = readJson<Record<string, number>>(DL_KEY, {})[slug];
  if (old !== undefined && old < c.version) await removeCity(slug, c); // eski sürümü temizle
  const mres = await fetch(base + 'manifest.json', { cache: 'no-cache', signal });
  if (!mres.ok) throw new Error(`manifest ${mres.status}`);
  const manifest = await mres.clone().json() as { tiles: [number, number][]; terrain?: string };
  await cache.put(base + 'manifest.json', mres);
  const urls = [base + 'graph.bin', ...(manifest.terrain ? [base + manifest.terrain] : []), ...manifest.tiles.map(([x, y]) => `${base}tiles/${x}_${y}.bin`)];
  let done = 0, i = 0;
  const total = urls.length;
  onProgress(0, total);
  const worker = async () => {
    while (i < urls.length) {
      const u = urls[i++];
      if (signal?.aborted) throw new DOMException('iptal', 'AbortError');
      if (!(await cache.match(u))) {
        let tries = 0;
        for (;;) {
          try {
            const r = await fetch(u, { signal });
            if (!r.ok) throw new Error(`${u}: ${r.status}`);
            await cache.put(u, r); break;
          } catch (e) { if (signal?.aborted || ++tries >= 3) throw e; await new Promise(res => setTimeout(res, 600 * tries)); }
        }
      }
      onProgress(++done, total);
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  const dl = readJson<Record<string, number>>(DL_KEY, {}); dl[slug] = c.version; writeJson(DL_KEY, dl);
}

export async function removeCity(slug: string, c: CityEntry) {
  const base = baseOf(slug, c);
  const cache = await caches.open(CACHE_NAME);
  for (const req of await cache.keys()) if (req.url.startsWith(base)) await cache.delete(req);
  const dl = readJson<Record<string, number>>(DL_KEY, {}); delete dl[slug]; writeJson(DL_KEY, dl);
}

/** İndirilmiş şehirler ve kapladıkları yer (MB, katalogdaki boyuta göre). */
export function downloaded(cat: Catalog) {
  const dl = readJson<Record<string, number>>(DL_KEY, {});
  return Object.keys(dl).filter(k => cat.cities[k]).map(k => ({ slug: k, sizeMB: cat.cities[k].sizeMB }));
}
