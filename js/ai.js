import * as THREE from 'three';

// Piloto IA: sigue la línea de carrera con anticipación según la velocidad,
// frena antes de curvas y tiene "goma elástico" regulable por dificultad.
// opts: { skill, up, dn, wander, brake, itemCd:[min,max] }
export class AIDriver {
  constructor(kart, seed = Math.random() * 100, skill = 1, opts = null) {
    this.kart = kart;
    this.seed = seed;
    this.skill = skill;
    const o = opts || {};
    this.up = o.up ?? 0.16;        // acelerón cuando el jugador va delante (catch-up)
    this.dn = o.dn ?? 0.10;        // frenón cuando la IA va delante (catch-down)
    this.wander = o.wander ?? 2.2; // desvío de línea en metros (0 = línea óptima)
    this.brake = o.brake ?? -0.5;  // freno al pasarse del límite
    this.itemCd = o.itemCd ?? [1.5, 4];
    this.itemTimer = this.itemCd[0] + Math.random() * (this.itemCd[1] - this.itemCd[0]);
  }

  update(dt, track, playerProgress, now) {
    const k = this.kart;
    if (k.finished) return { throttle: 0.4, steer: 0, drift: false };

    const i = k.hint;
    const la = THREE.MathUtils.clamp(Math.round(Math.abs(k.speed) * 1.1), 7, 26);
    const ti = (i + la) % track.N;
    const target = track.pts[ti];
    const wander = Math.sin(now * 0.6 + this.seed) * this.wander;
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

    // Goma elástica asimétrica: catch-up al jugador / se frena si va demasiado delante
    const gap = (playerProgress - k._progress) / 100;
    const band = THREE.MathUtils.clamp(gap, -this.dn, this.up);
    // El grip del clima (lluvia 0.72) y las stats del piloto (agarre) bajan
    // la velocidad admisible en curva, alineando el limite con la fisica real
    limit *= (1 + band) * this.skill * (k.grip ?? 1) * (k.stats?.grip ?? 1);

    let throttle = 1;
    if (k.speed > limit + 2) throttle = this.brake;
    else if (k.speed > limit) throttle = 0.3;

    // Uso de objetos con criterio: defensivos si el jugador pega detrás,
    // ofensivos si va delante, turbo en rectas
    this.itemTimer -= dt;
    let usedItem = false;
    if (k.item && this.itemTimer <= 0) {
      const gapP = playerProgress - k._progress; // >0: el jugador va delante
      let use = false;
      if (k.item === 'escudo' || k.item === 'turbo3' || k.item === 'estrella' || k.item === 'concha') use = true;
      else if (k.item === 'rayo') use = gapP > -15 && gapP < 90;
      else if (k.item === 'turbo') {
        let mx = 0;
        for (let j = 2; j < 28; j++) mx = Math.max(mx, track.limit[(i + j) % track.N]);
        use = mx > 24 || gapP > 45;
      } else use = gapP < -6 || Math.random() < 0.35; // banana: se suelta con alguien detrás
      if (use) {
        this.itemTimer = this.itemCd[0] + Math.random() * (this.itemCd[1] - this.itemCd[0]);
        usedItem = true;
      }
    }

    return { throttle, steer, drift: false, usedItem };
  }
}