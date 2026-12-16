// Entrada unificada: teclado + controles táctiles (botones estilo gavacircuit)
export class Input {
  constructor() {
    this.keys = new Set();
    this.steerTouch = 0;
    this.gasTouch = false;
    this.brakeTouch = false;
    this.driftTouch = false;
    this.itemQueued = false;
    this.cameraQueued = false;
    this._steer = 0;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC') this.itemQueued = true;
      if (e.code === 'KeyV') this.cameraQueued = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.gasTouch = false; this.brakeTouch = false; this.driftTouch = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouch(ui) {
    const root = ui.el('touch');
    const all = (ctl) => root.querySelectorAll(`[data-ctl="${ctl}"]`);

    // Mantener pulsado: clase .on + setter (captura el puntero para no perder el release)
    const press = (ctl, setter) => {
      for (const el of all(ctl)) {
        el.addEventListener('pointerdown', (e) => {
          el.classList.add('on');
          el.setPointerCapture(e.pointerId);
          setter(true);
          e.preventDefault();
        });
        const off = (e) => { el.classList.remove('on'); setter(false); e.preventDefault(); };
        el.addEventListener('pointerup', off);
        el.addEventListener('pointercancel', off);
      }
    };

    // Dirección: botones izq/der (se pueden pulsar los dos; gana el último en sumarse)
    const steer = { left: false, right: false };
    const updSteer = () => { this.steerTouch = (steer.left ? 1 : 0) - (steer.right ? 1 : 0); };
    press('left', (v) => { steer.left = v; updSteer(); });
    press('right', (v) => { steer.right = v; updSteer(); });

    press('gas', (v) => { this.gasTouch = v; });
    press('brake', (v) => { this.brakeTouch = v; });
    press('drift', (v) => { this.driftTouch = v; });

    for (const el of all('item')) {
      el.addEventListener('pointerdown', (e) => {
        this.itemQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        e.preventDefault();
      });
    }
    for (const el of all('camera')) {
      el.addEventListener('pointerdown', (e) => {
        this.cameraQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        e.preventDefault();
      });
    }
    for (const el of all('pause')) {
      el.addEventListener('pointerdown', (e) => {
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        document.getElementById('btn-pause')?.click();
        e.preventDefault();
      });
    }
  }

  frame(dt = 0.016) {
    const k = this.keys;
    // Convención: steer positivo = girar hacia el izquierda de pantalla (heading+)
    let steer = this.steerTouch;
    if (k.has('ArrowLeft') || k.has('KeyA')) steer += 1;
    if (k.has('ArrowRight') || k.has('KeyD')) steer -= 1;
    steer = Math.max(-1, Math.min(1, steer));
    // Rampa analógica: la dirección se desliza hacia el objetivo (sensación de volante)
    this._steer += (steer - this._steer) * Math.min(1, 11 * dt);

    let throttle = 0;
    if (k.has('ArrowUp') || k.has('KeyW') || this.gasTouch) throttle = 1;
    else if (k.has('ArrowDown') || k.has('KeyS') || this.brakeTouch) throttle = -1;

    const drift = k.has('Space') || this.driftTouch;
    return { throttle, steer: this._steer, drift };
  }

  takeItem() {
    const v = this.itemQueued;
    this.itemQueued = false;
    return v;
  }

  takeCamera() {
    const v = this.cameraQueued;
    this.cameraQueued = false;
    return v;
  }
}
