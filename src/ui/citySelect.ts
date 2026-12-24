// Şehir seçimi: açılan şehirler OYNA / İNDİR, diğerleri YAKINDA.
import { downloadCity, removeCity, stateOf, type Catalog, type CityEntry, type CityState } from '../world/cityStore';
import { L } from '../i18n';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const EN_META = (n: number, w: 0 | 1 | 2) => L(`${n} yolcu noktası · ${['uygulamada', 'indirilecek', 'cihazda'][w]}`, `${n} pickup spots · ${['built-in', 'to download', 'on device'][w]}`);
const ORDER: Record<CityState, number> = { play: 0, update: 1, download: 2, soon: 3 };

export function pickCity(cat: Catalog, current: string | null): Promise<{ slug: string; entry: CityEntry }> {
  const root = document.getElementById('citySel')!;
  root.innerHTML = `
    <div class="csHead"><div><div class="csSub">${L('ŞEHİR SEÇ', 'CHOOSE A CITY')}</div><b>${L('Nerede taksi çalıştıracaksın?', 'Where will you drive your cab?')}</b></div>
      ${current ? '<button class="gX" data-act="close">✕</button>' : ''}</div>
    <input class="csFind" type="search" placeholder="${L('İl ara…', 'Search city…')}" autocomplete="off">
    <div class="csList"></div>
    <div class="csFoot">${L('Yeni şehirler güncellemelerle geliyor', 'More cities arrive with updates')} · ${L('Harita verisi © OpenStreetMap katkıcıları (ODbL)', 'Map data © OpenStreetMap contributors (ODbL)')}</div>`;
  const list = root.querySelector<HTMLElement>('.csList')!;
  const find = root.querySelector<HTMLInputElement>('.csFind')!;
  const busy = new Map<string, AbortController>();
  root.classList.add('show');

  // yalnız oynanabilen/indirilebilen şehirler listelenir; arama kutusu liste uzayınca gelir
  const all = Object.entries(cat.cities).map(([k, c]) => ({ k, c, s: stateOf(k, c) })).filter(r => r.s !== 'soon');
  if (all.length <= 8) root.querySelector<HTMLElement>('.csFind')!.style.display = 'none';
  const render = () => {
    const q = fold(find.value.trim());
    const rows = all
      .filter(({ c }) => !q || fold(c.name).includes(q) || String(c.plate).padStart(2, '0').startsWith(q))
      .map(({ k, c }) => ({ k, c, s: stateOf(k, c) }))
      .sort((a, b) => ORDER[a.s] - ORDER[b.s] || a.c.plate - b.c.plate);
    list.innerHTML = rows.map(({ k, c, s }) => {
      const dl = busy.has(k);
      const btn = dl ? `<button data-act="cancel" data-id="${k}">${L('İptal', 'Cancel')}</button>`
        : s === 'play' ? `<button class="p" data-act="play" data-id="${k}">${L('OYNA ▸', 'PLAY ▸')}</button>`
        : s === 'update' ? `<button class="p" data-act="dl" data-id="${k}">${L('GÜNCELLE', 'UPDATE')}</button>`
        : s === 'download' ? `<button class="p" data-act="dl" data-id="${k}">${L('İNDİR', 'DOWNLOAD')} · ${c.sizeMB.toFixed(0)} MB</button>`
        : `<button disabled>${L('YAKINDA', 'SOON')}</button>`;
      const del = !c.bundled && (s === 'play' || s === 'update') && !dl ? `<button class="csDel" data-act="del" data-id="${k}" title="${L('Paketi sil', 'Delete package')}">🗑</button>` : '';
      const meta = c.bundled ? L(`${c.pois.toLocaleString('tr-TR')} yolcu noktası`, `${c.pois.toLocaleString('en-US')} pickup spots`) : EN_META(c.pois, s === 'download' ? 1 : 2);
      return `<div class="csRow${k === current ? ' cur' : ''}${s === 'soon' ? ' soon' : ''}" data-k="${k}">
        <span class="csPlate">${String(c.plate).padStart(2, '0')}</span>
        <div class="csInfo"><b>${esc(c.name)}</b><small>${meta}</small><div class="csBar"${dl ? '' : ' hidden'}><i></i></div></div>
        ${del}${btn}</div>`;
    }).join('') || `<div class="csEmpty">${L('Sonuç yok', 'No results')}</div>`;
  };
  render();
  find.oninput = render;

  return new Promise(resolve => {
    root.onclick = async e => {
      const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!b) return;
      const { act, id } = b.dataset;
      if (act === 'close' && current) { root.classList.remove('show'); resolve({ slug: current, entry: cat.cities[current] }); return; }
      if (!id) return;
      const c = cat.cities[id];
      if (act === 'play') { root.classList.remove('show'); resolve({ slug: id, entry: c }); return; }
      if (act === 'cancel') { busy.get(id)?.abort(); return; }
      if (act === 'del') {
        if (!confirm(L(`${c.name} paketi silinsin mi? (${c.sizeMB.toFixed(0)} MB yer açılır, tekrar indirilebilir)`, `Delete the ${c.name} package? (frees ${c.sizeMB.toFixed(0)} MB, can be downloaded again)`))) return;
        await removeCity(id, c); render(); return;
      }
      if (act === 'dl') {
        const ctl = new AbortController(); busy.set(id, ctl); render();
        try {
          await downloadCity(id, c, (d, t) => {
            const row = list.querySelector<HTMLElement>(`[data-k="${id}"]`);
            if (!row) return;
            row.querySelector<HTMLElement>('.csBar i')!.style.width = `${(d / t) * 100}%`;
            row.querySelector('small')!.textContent = L(`İndiriliyor… %${Math.floor((d / t) * 100)}`, `Downloading… ${Math.floor((d / t) * 100)}%`);
          }, ctl.signal);
          busy.delete(id); render();
        } catch (err) {
          busy.delete(id); render();
          if (!ctl.signal.aborted) alert(L(`${c.name} indirilemedi. İnternet bağlantını kontrol edip tekrar dene; kaldığı yerden devam eder.`, `${c.name} could not be downloaded. Check your connection and try again; it resumes where it left off.`));
          console.warn('indirme', err);
        }
      }
    };
  });
}
