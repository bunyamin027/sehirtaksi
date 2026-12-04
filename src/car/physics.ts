// Arcade araç fiziği. Paket koordinatında çalışır: x doğu, y kuzey, heading = kuzeyden saat yönünde değil,
// doğudan saat yönünün tersine radyan (yön vektörü = cos, sin).

export interface World {
  /** z: aracın yüksekliği; köprü üstündeyken alttaki bina/araçlar engel değildir */
  solidAt(x: number, y: number, z: number): boolean;
  /** aracın katmanındaki en yakın yol: kenara uzaklık (içindeyse ≤ 0) ve yol yüksekliği */
  surface(x: number, y: number, z: number): { d: number; z: number };
  /** arazi yüksekliği (m) */
  ground(x: number, y: number): number;
}
export interface Controls { throttle: number; brake: number; steer: number; handbrake: boolean }

export const CAR = {
  length: 4.5, width: 1.85, wheelBase: 2.85,
  maxSpeed: 33,        // m/sn ≈ 119 km/sa
  maxReverse: 7, reverseAccel: 5,
  accel: 6.5, brake: 9, drag: 1.2, roll: 0.8,
  offRoadMax: 9, offRoadDrag: 2.5,
  maxSteer: 0.6,
};

export class Car {
  x = 0; y = 0; z = 0; heading = 0; speed = 0; steer = 0;
  /** yokuş eğimi (radyan, burun yukarı +) */
  pitch = 0;
  /** mutlak yükseklik: arazi + köprü (çizim ve eğim için) */
  alt = 0;
  /** SUV: yol dışı (kaldırım, toprak) yavaşlatmaz */
  allTerrain = false;
  offRoad = false; bump = 0; // son çarpışmadan beri geçen süre için darbe gücü
  crashes = 0; lastImpact = 0;  // görev sistemi hasar için okur
  mul = { speed: 1, accel: 1, brake: 1, steer: 1 };
  /** Yakıt bitince motor gücü kesilir: en fazla bu hız (m/sn). */
  speedCap = Infinity;
  reversing = false;  // garaj: model + yükseltme çarpanları
  len = CAR.length; wid = CAR.width;
  private prev = { x: 0, y: 0, h: 0, z: 0 };

  place(x: number, y: number, heading: number, z = 0) { this.x = x; this.y = y; this.z = z; this.pitch = 0; this.alt = NaN; this.heading = heading; this.speed = 0; this.steer = 0; }

  get kmh() { return Math.abs(this.speed) * 3.6; }

  step(dt: number, c: Controls, world: World) {
    // direksiyon: hız arttıkça azalan açı, yumuşak geçiş
    const steerLimit = CAR.maxSteer * this.mul.steer / (1 + Math.abs(this.speed) / 14);
    const maxSpeed = CAR.maxSpeed * this.mul.speed, accel = CAR.accel * this.mul.accel, brake = CAR.brake * this.mul.brake;
    const target = c.steer * steerLimit;
    this.steer += (target - this.steer) * Math.min(1, dt * 8);

    // gaz / fren / geri
    const fwd = this.speed >= 0;
    if (c.throttle > 0) {
      const r = this.speed / maxSpeed;
      this.speed += (fwd ? accel * (1 - r * r) : brake) * c.throttle * dt;
    }
    // fren: ileri giderken yavaşlatır; durunca (veya geri giderken) basılı tutmak geri vitestir
    if (c.brake > 0) {
      if (this.speed > 0.3) this.speed = Math.max(0, this.speed - brake * c.brake * dt);
      else this.speed = Math.max(-CAR.maxReverse, this.speed - CAR.reverseAccel * c.brake * dt);
    }
    this.reversing = this.speed < -0.2;
    if (c.handbrake) this.speed -= Math.sign(this.speed) * Math.min(Math.abs(this.speed), 12 * dt);
    // sürtünme
    const roadD = world.surface(this.x, this.y, this.z).d;
    this.offRoad = roadD > 1.0;
    // gaz basılıyken hava direnci ivme eğrisinin içinde; bırakınca motor freni + yuvarlanma
    let drag = c.throttle > 0 ? 0 : CAR.drag * this.speed * Math.abs(this.speed) / maxSpeed + CAR.roll * Math.sign(this.speed);
    if (this.offRoad && !this.reversing && !this.allTerrain) {
      drag += CAR.offRoadDrag * Math.sign(this.speed);
      if (Math.abs(this.speed) > CAR.offRoadMax) drag += (Math.abs(this.speed) - CAR.offRoadMax) * 1.5 * Math.sign(this.speed);
    }
    if (c.throttle === 0 && c.brake === 0) {
      const d = drag * dt; this.speed = Math.abs(d) > Math.abs(this.speed) ? 0 : this.speed - d;
    } else this.speed -= drag * dt;
    this.speed = Math.max(-CAR.maxReverse, Math.min(maxSpeed, this.speedCap, this.speed));

    // bisiklet modeli
    this.prev = { x: this.x, y: this.y, h: this.heading, z: this.z };
    const stuck = this.hits(world); // zaten bir şeyin içindeysek (trafik aracı üstümüze geldi) kaçmaya izin ver
    const yawRate = (this.speed / CAR.wheelBase) * Math.tan(this.steer) * (c.handbrake ? 1.5 : 1);
    this.heading += yawRate * dt;
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;

    // çarpışma: köşe ve kenar ortası noktaları
    if (!stuck && this.hits(world)) {
      const impact = Math.abs(this.speed);
      // önce yalnız konumu geri al, dönüşü koru (duvar boyunca kayma hissi)
      this.x = this.prev.x; this.y = this.prev.y; this.z = this.prev.z;
      if (this.hits(world)) this.heading = this.prev.h;
      this.speed *= -0.25;
      this.bump = Math.min(1, impact / 15);
      if (impact > 2.5) { this.crashes++; this.lastImpact = impact; }
    } else {
      this.bump = Math.max(0, this.bump - dt * 2);
      if (stuck) this.speed = Math.max(-4, Math.min(4, this.speed)); // sıkışmışken yavaşça çık
    }
    // yol yüksekliği (köprü, rampa): yumuşak takip; yol dışında zemine iner
    const sf = world.surface(this.x, this.y, this.z), moved = Math.hypot(this.x - this.prev.x, this.y - this.prev.y);
    const tz = sf.d < 1.5 ? sf.z : 0;
    this.z += (tz - this.z) * Math.min(1, dt * 12);
    const alt = world.ground(this.x, this.y) + this.z;
    const slope = moved > 0.01 && !Number.isNaN(this.alt) ? Math.atan2(alt - this.alt, moved) * Math.sign(this.speed) : this.pitch;
    this.pitch += (Math.max(-0.35, Math.min(0.35, slope)) - this.pitch) * Math.min(1, dt * 6);
    this.alt = alt;
    // yerçekimi: yokuş yukarı yavaşlar, aşağı hızlanır (el freni tutar)
    if (!c.handbrake) this.speed -= 9.81 * Math.sin(this.pitch) * 0.55 * dt;
  }

  private hits(world: World) {
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    const hl = this.len / 2 - 0.1, hw = this.wid / 2 - 0.05;
    const pts = [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw], [hl, 0], [0, hw], [0, -hw], [-hl, 0]];
    const high = this.z > 1.2;
    for (const [f, l] of pts) {
      const px = this.x + c * f - s * l, py = this.y + s * f + c * l;
      if (world.solidAt(px, py, this.z)) return true;
      // köprü üstünde korkuluk: tabladan çıkılamaz
      if (high && world.surface(px, py, this.z).d > 0.9) return true;
    }
    return false;
  }
}
