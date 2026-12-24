// Fantasmas de mejor vuelta: se graba la vuelta del jugador (una muestra cada
// 100 ms sobre una rejilla fija), se guarda la mejor en localStorage
// («karts-ghost-${trackId}» y su tiempo en «karts-ghost-best-${trackId}») y se
// reproduce como un kart translúcido. Toda la lógica (grabar, interpolar,
// guardar) es JS puro; three.js solo interviene en el mesh del fantasma
// (makeGhostMesh). Inspirado en gavacircuit/src/game/ghost.js (muestreo con
// rejilla + suavizado de teleports).
//
// API (pensada para main.js, que hace la integración):
//   import { GhostRecorder, GhostPlayer, makeGhostMesh, saveGhost, loadGhost, saveBestGhost, loadBestGhost } from './ghost.js';
//   const rec = new GhostRecorder();
//   rec.reset();                                        // al empezar la vuelta
//   rec.sample(kart.pos, kart.heading, kart.drifting, raceTime);  // cada frame
//   const data = rec.export(track.L);                   // { dt, x[], z[], h[] } | null
//   saveBestGhost(trackId, vueltas, data);              // guarda solo si mejora
//   const d = loadGhost(trackId);                       // data | null
//   const gp = new GhostPlayer(d); gp.at(t)             // { x, z, h } | null
//   const mesh = makeGhostMesh(); scene.add(mesh.group);
//   mesh.setPose(p.x, track.heightAt(p.x, p.z), p.z, p.h); // cada frame con gp.at(t)
// El rumbo se normaliza a [0, 2π) al exportar y se interpola por shortest-arc.

import * as THREE from 'three';

const PERIODO = 0.1;          // una muestra cada 100 ms
const TAU = Math.PI * 2;
const MAX_MUESTRAS = 7200;    // 12 min: tope de seguridad

// Diferencia angular en el arco corto: (-π, π]
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- grabación

export class GhostRecorder {
  constructor() { this.reset(); }

  // Vacía la grabación (llamar al empezar cada vuelta del jugador)
  reset() {
    this._t0 = 0;
    this._n = 0;
    this.x = [];
    this.z = [];
    this.h = [];
    this.drift = [];       // flags de derrape por muestra (no se exportan)
    this._prev = null;
  }

  // Llamada externa cada frame. `pos` (Vector3-like {x,z}), `heading` en rad,
  // `drifting` y `t` en segundos (reloj de la carrera). Las muestras caen en
  // una rejilla fija de 100 ms; si la llamada salta la rejilla, el estado se
  // interpola entre la llamada anterior y la actual (como gavacircuit).
  sample(pos, heading, drifting, t) {
    if (!pos || !(typeof t === 'number') || !isFinite(t)) return;
    const p = this._prev;
    if (!p) {
      this._t0 = t;
      this._push(pos.x, pos.z, heading, drifting);
    } else {
      for (;;) {
        const ts = this._t0 + this._n * PERIODO;
        if (ts > t + 1e-9 || this._n >= MAX_MUESTRAS) break;
        const k = t > p.t ? Math.max(0, Math.min(1, (ts - p.t) / (t - p.t))) : 1;
        this._push(
          p.x + (pos.x - p.x) * k,
          p.z + (pos.z - p.z) * k,
          p.h + wrap(heading - p.h) * k,
          drifting
        );
      }
    }
    this._prev = { t, x: pos.x, z: pos.z, h: heading };
  }

  _push(x, z, h, drifting) {
    this.x.push(x);
    this.z.push(z);
    this.h.push(h);
    this.drift.push(drifting ? 1 : 0);
    this._n++;
  }

  // Datos serializables compactos: { dt, x[], z[], h[] } (rumbo en [0, 2π),
  // x/z con precisión de cm, h con ~0.06°). Null si hay menos de 2 muestras.
  // `trackL` (longitud de vuelta en m) es opcional: si se pasa, los saltos de
  // posición mayores que media vuelta (teleports al respawn) se reparten
  // linealmente entre las muestras anteriores, como alisa() de gavacircuit.
  export(trackL = 0) {
    const n = this.x.length;
    if (n < 2) return null;
    const x = this.x.slice();
    const z = this.z.slice();
    const h = this.h.slice();
    if (trackL > 0) this._alisar(x, z, h, trackL);
    return {
      dt: PERIODO,
      x: x.map(v => Math.round(v * 100) / 100),
      z: z.map(v => Math.round(v * 100) / 100),
      h: h.map(v => {
        const a = ((v % TAU) + TAU) % TAU;
        return Math.round(a * 1000) / 1000;
      }),
    };
  }

  // Reparte un salto grande entre las muestras previas: para cada salto
  // > trackL/2 busca cuántas muestras k cubren el hueco con un paso legal
  // (<= PASO m) y las interpola en línea recta entre el ancla y el destino.
  _alisar(x, z, h, trackL) {
    const SALTO = trackL * 0.5;
    const PASO = 8;           // paso máximo legal: 42 m/s × 0.1 s con margen
    for (let i = 1; i < x.length; i++) {
      if (Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]) <= SALTO) continue;
      let k = 1;
      while (k < i && Math.hypot(x[i] - x[i - k], z[i] - z[i - k]) / k > PASO) k++;
      const ax = x[i - k], az = z[i - k], ah = h[i - k];
      for (let q = 1; q < k; q++) {
        const j = i - k + q, f = q / k;
        x[j] = ax + (x[i] - ax) * f;
        z[j] = az + (z[i] - az) * f;
        h[j] = ah + wrap(h[i] - ah) * f;
      }
    }
  }

  // Valida y normaliza datos guardados (objeto o string JSON); null si son
  // basura. Devuelve { dt, x[], z[], h[] } con números.
  static decode(data) {
    try {
      let d = data;
      if (typeof d === 'string') d = JSON.parse(d);
      if (!d || typeof d !== 'object') return null;
      const dt = +d.dt;
      if (!(dt > 0) || !isFinite(dt)) return null;
      const { x, z, h } = d;
      if (!Array.isArray(x) || !Array.isArray(z) || !Array.isArray(h)) return null;
      const n = x.length;
      if (n < 2 || z.length !== n || h.length !== n) return null;
      for (let i = 0; i < n; i++) {
        if (!isFinite(+x[i]) || !isFinite(+z[i]) || !isFinite(+h[i])) return null;
      }
      return { dt, x: x.map(Number), z: z.map(Number), h: h.map(Number) };
    } catch {
      return null;
    }
  }
}

// ---------------------------------------------------------------- reproducción

export class GhostPlayer {
  // `data` = { dt, x[], z[], h[] } (crudo o serializado; se valida al crear)
  constructor(data) {
    const d = GhostRecorder.decode(data);
    this.ok = !!d;
    this.dt = d ? d.dt : 0;
    this.x = d ? d.x : [];
    this.z = d ? d.z : [];
    this.h = d ? d.h : [];
    this.n = this.x.length;
    // Longitud total de la vuelta en segundos (0 si el fantasma no es jugable)
    this.length = this.n > 1 ? (this.n - 1) * this.dt : 0;
    // Longitud del trayecto en metros (suma de pasos entre muestras)
    let dist = 0;
    for (let i = 1; i < this.n; i++) {
      dist += Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    }
    this.distance = dist;
  }

  // Pose { x, z, h } en el instante t (s desde el inicio del fantasma); null
  // si t queda fuera de [0, length]. Lineal en posición; el rumbo por
  // shortest-arc entre dos muestras (sin saltos de 2π).
  at(t) {
    if (!this.ok || !(t >= 0) || t > this.length) return null;
    const f = t / this.dt;
    let i = Math.floor(f);
    if (i > this.n - 2) i = this.n - 2;
    const k = Math.min(1, f - i);
    const ax = this.x[i], az = this.z[i], ah = this.h[i];
    return {
      x: ax + (this.x[i + 1] - ax) * k,
      z: az + (this.z[i + 1] - az) * k,
      h: ah + wrap(this.h[i + 1] - ah) * k,
    };
  }
}

// ---------------------------------------------------------------- mesh fantasma

// Kart fantasma barato: caja + 4 ruedas + torso y casquete del conductor, todo
// con un único MeshBasicMaterial azul claro semitransparente (sin luces ni
// sombras). setPose(x, y, z, h) aplica posición y rumbo (h = yaw, como Kart).
export function makeGhostMesh() {
  const mat = new THREE.MeshBasicMaterial({
    color: 0x8fd6ff,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const g = new THREE.Group();
  const add = (geo, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.renderOrder = 2;
    g.add(m);
    return m;
  };

  // Chasis (caja redondeada simplificada)
  add(new THREE.BoxGeometry(1.9, 0.5, 3.1), 0, 0.55, 0);

  // Ruedas (cilindros con eje lateral, como en kart.js)
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.36, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  for (const [sx, sz] of [[-1, 0.95], [1, 0.95], [-1, -0.85], [1, -0.85]]) {
    add(wheelGeo, sx * 0.85, 0.36, sz);
  }

  // Conductor: torso y casquete (casco semiesférico)
  add(new THREE.BoxGeometry(0.62, 0.6, 0.5), 0, 1.05, -0.45);
  add(new THREE.SphereGeometry(0.32, 12, 8, 0, TAU, 0, Math.PI * 0.58), 0, 1.42, -0.45);

  const setPose = (x, y, z, h) => {
    g.position.set(x, y, z);
    g.rotation.y = h;
  };
  return { group: g, setPose, material: mat };
}

// ---------------------------------------------------------------- persistencia

const ghostKey = (trackId) => `karts-ghost-${trackId}`;
const bestKey = (trackId) => `karts-ghost-best-${trackId}`;

// Guarda el fantasma tal cual (sin comprobar tiempo); true si se escribió
export function saveGhost(trackId, data) {
  try {
    localStorage.setItem(ghostKey(trackId), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// Lee y valida el fantasma guardado; null si no hay o está corrupto
export function loadGhost(trackId) {
  try {
    const raw = localStorage.getItem(ghostKey(trackId));
    if (!raw) return null;
    return GhostRecorder.decode(raw);
  } catch {
    return null;
  }
}

// Mejor tiempo guardado para el circuito (segundos; 0 si no hay)
export function loadBestGhost(trackId) {
  try {
    const v = parseFloat(localStorage.getItem(bestKey(trackId)));
    return isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

// Guarda el fantasma solo si `seconds` mejora el mejor tiempo de la pista.
// Devuelve { record, best } (como records.js saveBest)
export function saveBestGhost(trackId, seconds, data) {
  const prev = loadBestGhost(trackId);
  if (!(typeof seconds === 'number' && isFinite(seconds) && seconds > 0)) {
    return { record: false, best: prev };
  }
  if (prev && seconds >= prev) return { record: false, best: prev };
  if (!saveGhost(trackId, data)) return { record: false, best: prev };
  try {
    localStorage.setItem(bestKey(trackId), String(seconds));
  } catch {
    /* el fantasma se guardó pero no el tiempo: se reintenta en la próxima */
  }
  return { record: true, best: seconds };
}
