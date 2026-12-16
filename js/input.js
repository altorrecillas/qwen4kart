// Entrada unificada: teclado + controles táctiles (joystick y botones)
export class Input {
  constructor() {
    this.keys = new Set();
    this.steerTouch = 0;
    this.gasTouch = false;
    this.driftTouch = false;
    this.itemQueued = false;
    this.joyId = null;
    this.baseX = 0;
    this.baseY = 0;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC') this.itemQueued = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.gasTouch = false; this.driftTouch = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouch(ui) {
    const zone = ui.el('joy-zone');
    const base = ui.el('joy-base');
    const knob = ui.el('joy-knob');

    zone.addEventListener('pointerdown', (e) => {
      if (this.joyId !== null) return;
      this.joyId = e.pointerId;
      this.baseX = e.clientX;
      this.baseY = e.clientY;
      base.classList.remove('hidden');
      base.style.left = e.clientX + 'px';
      base.style.top = e.clientY + 'px';
      knob.style.left = '50%';
      knob.style.top = '50%';
      zone.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyId) return;
      let dx = e.clientX - this.baseX;
      const dy = e.clientY - this.baseY;
      dx = Math.max(-55, Math.min(55, dx));
      knob.style.left = `calc(50% + ${dx}px)`;
      knob.style.top = `calc(50% + ${Math.max(-55, Math.min(55, dy))}px)`;
      this.steerTouch = Math.max(-1, Math.min(1, -dx / 48));
      e.preventDefault();
    });
    const endJoy = (e) => {
      if (e.pointerId !== this.joyId) return;
      this.joyId = null;
      this.steerTouch = 0;
      base.classList.add('hidden');
    };
    zone.addEventListener('pointerup', endJoy);
    zone.addEventListener('pointercancel', endJoy);

    const hold = (id, setter) => {
      const el = ui.el(id);
      el.addEventListener('pointerdown', (e) => { setter(true); el.setPointerCapture(e.pointerId); e.preventDefault(); });
      const off = (e) => { setter(false); e.preventDefault(); };
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
    };
    hold('t-gas', (v) => { this.gasTouch = v; });
    hold('t-drift', (v) => { this.driftTouch = v; });
    ui.el('t-item').addEventListener('pointerdown', (e) => {
      this.itemQueued = true;
      e.preventDefault();
    });
  }

  frame() {
    const k = this.keys;
    // Convención: steer positivo = girar hacia el izquierda de pantalla (heading+)
    let steer = this.steerTouch;
    if (k.has('ArrowLeft') || k.has('KeyA')) steer += 1;
    if (k.has('ArrowRight') || k.has('KeyD')) steer -= 1;
    steer = Math.max(-1, Math.min(1, steer));

    let throttle = 0;
    if (k.has('ArrowUp') || k.has('KeyW') || this.gasTouch) throttle = 1;
    else if (k.has('ArrowDown') || k.has('KeyS')) throttle = -1;

    const drift = k.has('Space') || this.driftTouch;
    return { throttle, steer, drift };
  }

  takeItem() {
    const v = this.itemQueued;
    this.itemQueued = false;
    return v;
  }
}
