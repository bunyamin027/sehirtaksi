// Şehir seçimi: açılan şehirler OYNA / İNDİR, diğerleri YAKINDA.
import { downloadCity, removeCity, stateOf, type Catalog, type CityEntry, type CityState } from '../world/cityStore';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fold = (s: string) => s.toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');
const ORDER: Record<CityState, number> = { play: 0, update: 1, download: 2, soon: 3 };

export function pickCity(cat: Catalog, current: string | null): Promise<{ slug: string; entry: CityEntry }> {
  const root = document.getElementById('citySel')!;
  root.innerHTML = `
    <div class="csHead"><div><div class="csSub">ŞEHİR SEÇ</div><b>Nerede taksi çalıştıracaksın?</b></div>
      ${current ? '<button class="gX" data-act="close">✕</button>' : ''}</div>
    <input class="csFind" type="search" placeholder="İl ara…" autocomplete="off">
    <div class="csList"></div>
    <div class="csFoot">Harita verisi © OpenStreetMap katkıcıları (ODbL)</div>`;
  const list = root.querySelector<HTMLElement>('.csList')!;
  const find = root.querySelector<HTMLInputElement>('.csFind')!;
  const busy = new Map<string, AbortController>();
  root.classList.add('show');

  const render = () => {
    const q = fold(find.value.trim());
    const rows = Object.entries(cat.cities)
      .filter(([, c]) => !q || fold(c.name).includes(q) || String(c.plate).padStart(2, '0').startsWith(q))
      .map(([k, c]) => ({ k, c, s: stateOf(k, c) }))
      .sort((a, b) => ORDER[a.s] - ORDER[b.s] || a.c.plate - b.c.plate);
    list.innerHTML = rows.map(({ k, c, s }) => {
      const dl = busy.has(k);
      const btn = dl ? `<button data-act="cancel" data-id="${k}">İptal</button>`
        : s === 'play' ? `<button class="p" data-act="play" data-id="${k}">OYNA ▸</button>`
        : s === 'update' ? `<button class="p" data-act="dl" data-id="${k}">GÜNCELLE</button>`
        : s === 'download' ? `<button class="p" data-act="dl" data-id="${k}">İNDİR · ${c.sizeMB.toFixed(0)} MB</button>`
        : '<button disabled>YAKINDA</button>';
      const del = !c.bundled && (s === 'play' || s === 'update') && !dl ? `<button class="csDel" data-act="del" data-id="${k}" title="Paketi sil">🗑</button>` : '';
      const meta = s === 'soon' ? '' : `${c.pois} yolcu noktası · ${c.bundled ? 'uygulamada' : s === 'download' ? 'indirilecek' : 'cihazda'}`;
      return `<div class="csRow${k === current ? ' cur' : ''}${s === 'soon' ? ' soon' : ''}" data-k="${k}">
        <span class="csPlate">${String(c.plate).padStart(2, '0')}</span>
        <div class="csInfo"><b>${esc(c.name)}</b><small>${meta}</small><div class="csBar"${dl ? '' : ' hidden'}><i></i></div></div>
        ${del}${btn}</div>`;
    }).join('') || '<div class="csEmpty">Sonuç yok</div>';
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
        if (!confirm(`${c.name} paketi silinsin mi? (${c.sizeMB.toFixed(0)} MB yer açılır, tekrar indirilebilir)`)) return;
        await removeCity(id, c); render(); return;
      }
      if (act === 'dl') {
        const ctl = new AbortController(); busy.set(id, ctl); render();
        try {
          await downloadCity(id, c, (d, t) => {
            const row = list.querySelector<HTMLElement>(`[data-k="${id}"]`);
            if (!row) return;
            row.querySelector<HTMLElement>('.csBar i')!.style.width = `${(d / t) * 100}%`;
            row.querySelector('small')!.textContent = `İndiriliyor… %${Math.floor((d / t) * 100)}`;
          }, ctl.signal);
          busy.delete(id); render();
        } catch (err) {
          busy.delete(id); render();
          if (!ctl.signal.aborted) alert(`${c.name} indirilemedi. İnternet bağlantını kontrol edip tekrar dene; kaldığı yerden devam eder.`);
          console.warn('indirme', err);
        }
      }
    };
  });
}
