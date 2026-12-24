// Entrada unificada: teclado + controles táctiles (botones estilo gavacircuit)
export class Input {
  constructor() {
    this.keys = new Set();
    this.steerTouch = 0;
    this.gasTouch = false;
    this.brakeTouch = false;
    this.driftTouch = false;
    this.driftMode = 'mantener'; // mantener | auto | pulso (ajuste táctil)
    this.itemQueued = false;
    this.cameraQueued = false;
    this.respawnQueued = false;
    this.emoteQueued = false;
    this.steerRate = 11;      // sensibilidad de dirección (ajuste)
    this._steer = 0;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyC') this.itemQueued = true;
      if (e.code === 'KeyV') this.cameraQueued = true;
      if (e.code === 'KeyR') this.respawnQueued = true;
      if (e.code === 'KeyE') this.emoteQueued = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear(); this.gasTouch = false; this.brakeTouch = false;
      this.driftTouch = false; this.steerTouch = 0;
      document.querySelectorAll('[data-ctl="drift"].on').forEach((el) => el.classList.remove('on'));
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouch(ui) {
    const root = ui.el('touch');
    const all = (ctl) => root.querySelectorAll(`[data-ctl="${ctl}"]`);

    // "Pop" al soltar: sobre-escala + destello breve (CSS .pop, ~220ms)
    const pop = (el) => {
      el.classList.remove('pop');
      void el.offsetWidth; // reinicia la animación si se re-pulsa rápido
      el.classList.add('pop');
      clearTimeout(el._popT);
      el._popT = setTimeout(() => el.classList.remove('pop'), 240);
    };

    // Mantener pulsado: clase .on + setter (captura el puntero para no perder el release)
    const press = (ctl, setter) => {
      for (const el of all(ctl)) {
        el.addEventListener('pointerdown', (e) => {
          el.classList.add('on');
          el.setPointerCapture(e.pointerId);
          setter(true);
          e.preventDefault();
        });
        const off = (e) => { el.classList.remove('on'); pop(el); setter(false); e.preventDefault(); };
        el.addEventListener('pointerup', off);
        el.addEventListener('pointercancel', off);
      }
    };

    // Dirección por deslizamiento: arrastra el dedo sobre la zona libre de la
    // pantalla (los botones capturan su propio puntero por encima). El giro es
    // proporcional al desplazamiento horizontal desde el punto de contacto.
    const pad = root.querySelector('[data-ctl="steer"]');
    if (pad) {
      let steerId = null, steerX0 = 0;
      const span = () => Math.max(44, innerWidth * 0.085); // px de arrastre para giro pleno
      pad.addEventListener('pointerdown', (e) => {
        if (steerId !== null) return; // solo un dedo gira
        steerId = e.pointerId;
        steerX0 = e.clientX;
        pad.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      pad.addEventListener('pointermove', (e) => {
        if (e.pointerId !== steerId) return;
        const dx = steerX0 - e.clientX; // dedo a la izquierda → giro a la izquierda (+)
        this.steerTouch = Math.max(-1, Math.min(1, dx / span()));
        pad.classList.toggle('sl', dx > 10);
        pad.classList.toggle('sr', dx < -10);
      });
      const endSteer = (e) => {
        if (e.pointerId !== steerId) return;
        steerId = null;
        this.steerTouch = 0;
        pad.classList.remove('sl', 'sr');
      };
      pad.addEventListener('pointerup', endSteer);
      pad.addEventListener('pointercancel', endSteer);
    }

    press('gas', (v) => { this.gasTouch = v; });
    press('brake', (v) => { this.brakeTouch = v; });
    // Derrape: mantener (sostener + arrastrar sobre el botón para girar),
    // pulso (un toque activa, otro suelta)
    for (const el of all('drift')) {
      let dragId = null, dragX0 = 0;
      const span = () => Math.max(44, innerWidth * 0.085);
      el.addEventListener('pointerdown', (e) => {
        if (this.driftMode === 'pulso') {
          this.driftTouch = !this.driftTouch;
          el.classList.toggle('on', this.driftTouch);
          if (!this.driftTouch) pop(el); // suelta el pulso: pop de feedback
        } else {
          el.classList.add('on');
          this.driftTouch = true;
          // Captura + arrastre horizontal sobre el propio botón: se derrapa y
          // se gira con el mismo dedo (multi-touch: el otro dedo puede girar
          // en la zona libre como siempre)
          el.setPointerCapture(e.pointerId);
          dragId = e.pointerId; dragX0 = e.clientX;
        }
        e.preventDefault();
      });
      el.addEventListener('pointermove', (e) => {
        if (this.driftMode === 'pulso' || e.pointerId !== dragId || !this.driftTouch) return;
        const dx = dragX0 - e.clientX; // dedo a la izquierda → giro a la izquierda (+)
        this.steerTouch = Math.max(-1, Math.min(1, dx / span()));
      });
      const offDrift = (e) => {
        if (this.driftMode !== 'pulso') {
          this.driftTouch = false; el.classList.remove('on');
          if (e.pointerId === dragId) { dragId = null; this.steerTouch = 0; }
          pop(el);
        }
        e.preventDefault();
      };
      el.addEventListener('pointerup', offDrift);
      el.addEventListener('pointercancel', offDrift);
    }

    for (const el of all('item')) {
      el.addEventListener('pointerdown', (e) => {
        this.itemQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        pop(el);
        e.preventDefault();
      });
    }
    for (const el of all('camera')) {
      el.addEventListener('pointerdown', (e) => {
        this.cameraQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        pop(el);
        e.preventDefault();
      });
    }
    // Re-centrado manual (↺): igual que cámara, un toque → un re-centrado
    for (const el of all('respawn')) {
      el.addEventListener('pointerdown', (e) => {
        this.respawnQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        pop(el);
        e.preventDefault();
      });
    }
    // Emote (💬): un toque → un emote sobre el kart del jugador
    for (const el of all('emote')) {
      el.addEventListener('pointerdown', (e) => {
        this.emoteQueued = true;
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        pop(el);
        e.preventDefault();
      });
    }
    for (const el of all('pause')) {
      el.addEventListener('pointerdown', (e) => {
        el.classList.add('on');
        setTimeout(() => el.classList.remove('on'), 160);
        pop(el);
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

    let throttle = 0;
    if (k.has('ArrowUp') || k.has('KeyW') || this.gasTouch) throttle = 1;
    else if (k.has('ArrowDown') || k.has('KeyS') || this.brakeTouch) throttle = -1;

    let drift = k.has('Space') || this.driftTouch;
    // Auto: al girar con fuerza el kart derrapa solo (sin pulsar nada)
    if (this.driftMode === 'auto' && Math.abs(steer) > 0.25) drift = true;

    // Gamepad: eje izquierdo = dirección (con zona muerta), gatillos = gas/freno,
    // A = objeto, RB/LB o cross = derrape, Start = pausa
    try {
      const gp = navigator.getGamepads && navigator.getGamepads()[0];
      if (gp) {
        const ax = gp.axes[0] || 0;
        if (Math.abs(ax) > 0.15) steer = -ax;
        const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
        if (rt > 0.1) throttle = 1;
        else if (lt > 0.1) throttle = -1;
        if (gp.buttons[0]?.pressed) this.itemQueued = true;
        if (gp.buttons[1]?.pressed || gp.buttons[5]?.pressed || gp.buttons[4]?.pressed) drift = true;
        if (gp.buttons[9]?.pressed && !this._startHeld) { document.getElementById('btn-pause')?.click(); }
        this._startHeld = !!gp.buttons[9]?.pressed;
      }
    } catch { /* sin gamepad disponible */ }

    // Rampa analógica: la dirección se desliza hacia el objetivo (sensación de volante)
    this._steer += (steer - this._steer) * Math.min(1, this.steerRate * dt);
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

  takeRespawn() {
    const v = this.respawnQueued;
    this.respawnQueued = false;
    return v;
  }

  takeEmote() {
    const v = this.emoteQueued;
    this.emoteQueued = false;
    return v;
  }
}
