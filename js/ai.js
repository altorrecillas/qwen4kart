import * as THREE from 'three';

// Piloto IA: sigue la línea de carrera con anticipación según la velocidad,
// frena antes de curvas y tiene un poco de "goma elástico" para que la carrera sea reñida.
export class AIDriver {
  constructor(kart, seed = Math.random() * 100, skill = 1) {
    this.kart = kart;
    this.seed = seed;
    this.skill = skill;
    this.bandMul = 1;      // fuerza de la goma elástica (según dificultad)
    this.itemTimer = 1 + Math.random() * 2;
  }

  update(dt, track, playerProgress, now) {
    const k = this.kart;
    if (k.finished) return { throttle: 0.4, steer: 0, drift: false };

    const i = k.hint;
    const la = THREE.MathUtils.clamp(Math.round(Math.abs(k.speed) * 1.1), 7, 26);
    const ti = (i + la) % track.N;
    const target = track.pts[ti];
    const wander = Math.sin(now * 0.6 + this.seed) * 2.2;
    const n = track.nrm[ti];
    const tx = target.x + n.x * wander;
    const tz = target.z + n.z * wander;

    const dx = tx - k.pos.x, dz = tz - k.pos.z;
    const desired = Math.atan2(dx, dz);
    let diff = desired - k.heading;
    diff = ((diff + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const steer = THREE.MathUtils.clamp(diff * 2.6, -1, 1);

    // Velocidad límite en la curva próxima
    let limit = Infinity;
    for (let j = 2; j < 28; j++) {
      const lim = track.limit[(i + j) % track.N];
      if (lim < limit) limit = lim;
    }

    // Goma elástica: si va muy lejos del jugador, se ajusta (según dificultad)
    const gap = (playerProgress - k._progress) / 100;
    const band = THREE.MathUtils.clamp(gap, -0.12 * this.bandMul, 0.22 * this.bandMul);
    limit *= (1 + band) * this.skill;

    let throttle = 1;
    if (k.speed > limit + 2) throttle = -0.5;
    else if (k.speed > limit) throttle = 0.3;

    // Uso de objetos
    this.itemTimer -= dt;
    let usedItem = false;
    if (k.item && this.itemTimer <= 0) {
      this.itemTimer = 1.5 + Math.random() * 2.5;
      usedItem = true;
    }

    return { throttle, steer, drift: false, usedItem };
  }
}
