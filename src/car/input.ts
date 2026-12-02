// Klavye + dokunmatik kontroller.
import type { Controls } from './physics';

export class Input implements Controls {
  throttle = 0; brake = 0; steer = 0; handbrake = false;
  private keys = new Set<string>();
  private touch = { left: false, right: false, gas: false, brake: false };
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
    addEventListener('blur', () => this.keys.clear());
  }

  /** Dokunmatik düğmeleri bağla: data-ctl="left|right|gas|brake|cam|reset" */
  bindTouch(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-ctl]').forEach(el => {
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
    this.throttle = k('KeyW', 'ArrowUp') || this.touch.gas ? 1 : 0;
    this.brake = k('KeyS', 'ArrowDown') || this.touch.brake ? 1 : 0;
    this.steer = (k('KeyA', 'ArrowLeft') || this.touch.left ? 1 : 0) - (k('KeyD', 'ArrowRight') || this.touch.right ? 1 : 0);
    this.handbrake = k('Space');
  }
}
