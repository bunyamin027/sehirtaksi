# Şehir paketi biçimi (v1)

Koordinatlar: şehir merkezinden metre, `x` doğu, `y` kuzey (Three.js'te `z = -y`). Tüm sayılar little-endian.
`.bin` dosyaları gzip'lidir (ilk baytlar `1f 8b`). `pts` = `u16 n` + `n × (f32 x, f32 y)`.

## tiles/X_Y.bin — 512 m karo
```
"CTT1"
u32 yolSayısı   × { u8 sınıf, u8 tekYön, f32 genişlik, pts }
u32 binaSayısı  × { f32 yükseklik, pts }          // dış halka, saat yönü tersine, kapanış noktası yok
u32 alanSayısı  × { u8 tür, pts }                  // tür: manifest.areaKinds
```
Yol çizgileri karo sınırında bölünür; bina/alan merkezinin düştüğü karoya aittir.

## graph.bin — sürülebilir yol grafiği (ana bağlı bileşen)
```
"CTG1"
u32 düğümSayısı × { f32 x, f32 y }
u32 kenarSayısı × { u32 a, u32 b, u8 sınıf, u8 tekYön, f32 uzunluk, pts }   // tekYön ise yalnız a→b
```

## manifest.json
`tiles: [[tx, ty, yol, bina, alan], …]`, `pois: [{name, type, x, y, node, nodeDist, osm}]`, `bounds`, `roadClasses`, `stats`.
