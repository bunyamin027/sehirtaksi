// Tüm sesler WebAudio ile üretilir: dosya indirmek/lisans gerekmez.
// Tarayıcılar sesi ancak kullanıcı etkileşiminden sonra başlatır → unlock().

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private eng?: { o1: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  private amb?: GainNode;
  private skid?: GainNode;
  /** oyuncunun tercihi (kalıcı) */
  muted = (() => { try { return localStorage.getItem('muted') === '1'; } catch { return false; } })();
  private hush = false; // geçici: reklam

  unlock() {
    // iOS: reklam ya da aramadan sonra durum 'interrupted' olur
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.muted || this.hush ? 0 : 0.6; this.master.connect(ctx.destination);

    // motor: iki testere dişi + alçak geçiren süzgeç
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; f.frequency.value = 400; f.Q.value = 3; g.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.master);
    o1.start(); o2.start();
    this.eng = { o1, o2, f, g };

    // ortam: kahverengi gürültü (uzak trafik uğultusu)
    const noise = this.noiseBuffer(4, true);
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true;
    const af = ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 500;
    this.amb = ctx.createGain(); this.amb.gain.value = 0.12;
    src.connect(af); af.connect(this.amb); this.amb.connect(this.master); src.start();

    // lastik sesi: bant geçiren beyaz gürültü
    const wn = ctx.createBufferSource(); wn.buffer = this.noiseBuffer(2, false); wn.loop = true;
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1800; sf.Q.value = 2;
    this.skid = ctx.createGain(); this.skid.gain.value = 0;
    wn.connect(sf); sf.connect(this.skid); this.skid.connect(this.master); wn.start();
  }

  private noiseBuffer(sec: number, brown: boolean) {
    const ctx = this.ctx!, b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return b;
  }

  setMuted(m: boolean) {
    this.muted = m;
    try { localStorage.setItem('muted', m ? '1' : '0'); } catch { /* yok say */ }
    this.applyGain();
  }
  /** Reklam sırasında geçici sus; oyuncunun ses tercihini değiştirmez. */
  setHush(h: boolean) { this.hush = h; this.applyGain(); }
  private applyGain() { if (this.ctx) this.master.gain.setTargetAtTime(this.muted || this.hush ? 0 : 0.6, this.ctx.currentTime, 0.05); }
  /** Uygulama arka plana geçince motor sesi sürmesin. */
  setBackground(hidden: boolean) {
    if (!this.ctx) return;
    (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  /** Her kare: hız (m/sn), gaz (0..1), kayma (0..1), gece (ortam sesini kısar). */
  update(speed: number, throttle: number, skid: number, night: number) {
    if (!this.ctx || !this.eng) return;
    const t = this.ctx.currentTime, v = Math.abs(speed);
    // basit vites: 5 vites, devir her viteste 0.3–1 arasında
    const gears = [0, 6, 12, 19, 26, 40];
    let gi = 1; while (gi < 5 && v > gears[gi]) gi++;
    const lo = gears[gi - 1], hi = gears[gi];
    const rpm = 0.25 + 0.75 * Math.min(1, (v - lo) / (hi - lo)) * (gi === 1 ? 1 : 0.8) + (gi > 1 ? 0.2 : 0);
    const base = 38 + rpm * 95;
    this.eng.o1.frequency.setTargetAtTime(base, t, 0.05);
    this.eng.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
    this.eng.f.frequency.setTargetAtTime(250 + rpm * 900 + throttle * 400, t, 0.08);
    this.eng.g.gain.setTargetAtTime(0.07 + throttle * 0.08 + rpm * 0.04, t, 0.08);
    this.skid!.gain.setTargetAtTime(skid * 0.15, t, 0.05);
    this.amb!.gain.setTargetAtTime(0.12 - night * 0.06, t, 0.5);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide?: number) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  horn(vol = 0.18) { this.tone(415, 0.45, 'square', vol); this.tone(523, 0.45, 'square', vol * 0.8); }
  /** Uzaktaki araç kornası: mesafeye göre kısık. */
  hornAt(dist: number) { if (dist < 120) this.horn(0.14 * (1 - dist / 140)); }
  crash(power: number) {
    if (!this.ctx) return;
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(0.4, false);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain(); g.gain.setValueAtTime(Math.min(0.6, 0.15 + power * 0.03), ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
    this.tone(90, 0.25, 'sine', 0.4, 0, 40);
  }
  ding() { this.tone(880, 0.25, 'sine', 0.25); this.tone(1320, 0.4, 'sine', 0.2, 0.12); }
  cash() { [1046, 1318, 1568, 2093].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.18, i * 0.07)); }
  /** yeni rota: iki inen ton */
  reroute() { this.tone(880, 0.1, 'sine', 0.18); this.tone(587, 0.16, 'sine', 0.18, 0.11); }
  offer() { this.tone(660, 0.12, 'sine', 0.2); this.tone(990, 0.2, 'sine', 0.2, 0.1); }
}
