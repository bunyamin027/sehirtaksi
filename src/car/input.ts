// Klavye + dokunmatik kontroller.
import type { Controls } from './physics';

export class Input implements Controls {
  throttle = 0; brake = 0; steer = 0; handbrake = false;
  private keys = new Set<string>();
  private touch = { left: false, right: false, gas: false, brake: false };
  private wheel = 0;          // analog direksiyon (-1 sol … 1 sağ)
  private gasK = 0;           // dokunmatik gaz yumuşak basılır
  onCamera?: () => void;
  onReset?: () => void;
  onQuality?: () => void;
  onHorn?: () => void;
  readonly isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  constructor() {
    addEventListener('keydown', e => {
      this.keys.add(e.code);
      if (e.code === 'KeyC' && !e.repeat) this.onCamera?.();
      if (e.code === 'KeyR' && !e.repeat) this.onReset?.();
      if (e.code === 'KeyG' && !e.repeat) this.onQuality?.();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
  }

  /** Basılı kalmış her şeyi bırak (reklam, bildirim, arka plan: parmağın kalktığı haberi gelmeyebilir). */
  release() {
    this.keys.clear();
    this.touch.left = this.touch.right = this.touch.gas = this.touch.brake = false; this.wheel = 0;
    document.querySelectorAll('.tb.on').forEach(el => el.classList.remove('on'));
  }

  /** Dokunmatik düğmeleri bağla: data-ctl="left|right|gas|brake|cam|reset" */
  bindTouch(root: HTMLElement) {
    // analog direksiyon: simidi tut ve sağa sola sürükle; bırakınca ortalanır
    const wheel = root.querySelector<HTMLElement>('[data-ctl=wheel]');
    if (wheel) {
      const img = wheel.firstElementChild as HTMLElement;
      let id = -1, x0 = 0;
      const show = () => { img.style.transform = `rotate(${this.wheel * 120}deg)`; };
      wheel.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; x0 = e.clientX; wheel.setPointerCapture(id); wheel.classList.add('on'); });
      wheel.addEventListener('pointermove', e => {
        if (e.pointerId !== id) return;
        const d = (e.clientX - x0) / 70;
        this.wheel = Math.max(-1, Math.min(1, d)); show();
      });
      const up = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; this.wheel = 0; show(); wheel.classList.remove('on'); };
      wheel.addEventListener('pointerup', up); wheel.addEventListener('pointercancel', up);
    }
    root.querySelectorAll<HTMLElement>('[data-ctl]:not([data-ctl=wheel])').forEach(el => {
      const ctl = el.dataset.ctl as keyof typeof this.touch | 'cam' | 'reset' | 'horn';
      const set = (v: boolean) => (e: PointerEvent) => {
        e.preventDefault();
        if (ctl === 'cam') { if (v) this.onCamera?.(); return; }
        if (ctl === 'reset') { if (v) this.onReset?.(); return; }
        if (ctl === 'horn') { if (v) this.onHorn?.(); return; }
        this.touch[ctl] = v; el.classList.toggle('on', v);
        if (v) el.setPointerCapture(e.pointerId);
      };
      el.addEventListener('pointerdown', set(true));
      el.addEventListener('pointerup', set(false));
      el.addEventListener('pointercancel', set(false));
      el.addEventListener('contextmenu', e => e.preventDefault());
    });
  }

  update() {
    const k = (...c: string[]) => c.some(x => this.keys.has(x));
    // dokunmatik gaz ~0,3 sn'de tam basılır (ani kalkış yok)
    this.gasK = this.touch.gas ? Math.min(1, this.gasK + 0.06) : 0;
    this.throttle = k('KeyW', 'ArrowUp') ? 1 : this.gasK;
    this.brake = k('KeyS', 'ArrowDown') || this.touch.brake ? 1 : 0;
    const keys = (k('KeyA', 'ArrowLeft') || this.touch.left ? 1 : 0) - (k('KeyD', 'ArrowRight') || this.touch.right ? 1 : 0);
    // simit: küçük hareketlere hassas, uca doğru tam (karesel eğri)
    this.steer = keys || -Math.sign(this.wheel) * this.wheel * this.wheel * 0.35 - this.wheel * 0.65;
    this.handbrake = k('Space');
  }
}
