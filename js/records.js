// Récords y medallas: mejores vueltas por circuito, tiempos de referencia
// estimados y estadísticas de carrera. Se guarda en localStorage
// («karts-records»); en modo privado (o sin localStorage) funciona solo en
// memoria. Sin dependencias de three.js ni del DOM (inspirado en el perfil
// de gavacircuit: medallas por circuito + acumulados).
//
// API (pensada para main.js, que hace la integración):
//   import { getBest, saveBest, references, medalFor, medal, stats, addRace } from './records.js';
//   getBest(trackId)          → mejor vuelta del jugador en segundos (0 si nada)
//   saveBest(trackId, s)      → { record, best }; guarda solo si mejora
//   references(trackId)       → { oro, plata, bronce } en segundos (estimación)
//   medalFor(trackId, s)      → 'oro' | 'plata' | 'bronce' | null
//   medal(trackId)            → medalla de la mejor vuelta guardada (atajo)
//   stats()                   → { carreras, victorias, vueltas } (copia)
//   addRace({ pos, laps })    → acumula stats y las devuelve
//   lapLength(trackId)        → longitud de vuelta en metros (atajo, para UI)
// trackId: índice de TRACKS (0..3) o nombre sin mayúsculas («Valle Verde»,
// «cañón rojo»…). Ejemplo de integración: en el evento 'lap' del jugador,
// saveBest(TRACK_INDEX, raceTime - lapStart); al terminar, addRace({ pos, laps: LAPS }).

import { TRACKS } from './tracks-data.js';

const KEY = 'karts-records';

// Velocidades de referencia (m/s) para estimar los tiempos de medalla. El kart
// llega a 30 m/s en pista (42 con turbo + rebufo) y frena mucho en curva, así
// que una vuelta buena ronda los 23-26 m/s de media: el oro exige ir casi
// perfecto, la plata una vuelta limpia y el bronce se alcanza conduciendo bien.
const VEL = { oro: 26, plata: 23, bronce: 20 };

// ---- Longitud de vuelta: Catmull-Rom centrípeta cerrada por los controls
// (la misma curva que usa track.js con THREE, recalculada en JS plano para no
// depender de three.js). Suficientemente precisa para estimar medallas.
const SUB = 32;                 // muestras por tramo de control
const _longitudes = [];         // caché por índice de circuito

function splinePoint(p0, p1, p2, p3, w) {
  // Knots centrípetos (alpha = 0.5) y pirámide de de Boor, como el paper
  // «One Dimensional Catmull-Rom Spline» (implementación de THREE).
  const t1 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), 0.5);
  const t2 = t1 + Math.pow(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), 0.5);
  const t3 = t2 + Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), 0.5);
  const x = t1 + w * (t2 - t1);
  const mix = (a, b, ta, tb) => [
    (a[0] * (tb - x) + b[0] * (x - ta)) / (tb - ta),
    (a[1] * (tb - x) + b[1] * (x - ta)) / (tb - ta)
  ];
  const A1 = mix(p0, p1, 0, t1);
  const A2 = mix(p1, p2, t1, t2);
  const A3 = mix(p2, p3, t2, t3);
  const B1 = mix(A1, A2, 0, t2);
  const B2 = mix(A2, A3, t1, t3);
  return mix(B1, B2, t1, t2);
}

function trackLength(idx) {
  if (_longitudes[idx] != null) return _longitudes[idx];
  const def = TRACKS[idx];
  const scale = def.scale || 1;
  const pts = def.controls.map(p => [p[0] * scale, p[1] * scale]);
  const n = pts.length;
  let L = 0, prev = null;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let s = 0; s < SUB; s++) {
      const q = splinePoint(p0, p1, p2, p3, s / SUB);
      if (prev) L += Math.hypot(q[0] - prev[0], q[1] - prev[1]);
      prev = q;
    }
  }
  if (prev) L += Math.hypot(pts[0][0] - prev[0], pts[0][1] - prev[1]); // cierre del bucle
  _longitudes[idx] = L;
  return L;
}

// Índice de circuito a partir de índice numérico o nombre (case-insensitive)
function trackIndex(trackId) {
  if (typeof trackId === 'number' && Number.isInteger(trackId) && trackId >= 0 && trackId < TRACKS.length) return trackId;
  if (typeof trackId === 'string') {
    const nombre = trackId.trim().toLowerCase();
    const i = TRACKS.findIndex(t => t.name.toLowerCase() === nombre);
    if (i >= 0) return i;
    const n = parseInt(nombre, 10);
    if (Number.isInteger(n) && n >= 0 && n < TRACKS.length) return n;
  }
  return -1;
}

// ---- Persistencia (localStorage «karts-records»; modo privado → memoria)
let _d = null;
function datos() {
  if (_d) return _d;
  _d = { mejores: {}, sectores: {}, stats: { carreras: 0, victorias: 0, vueltas: 0 } };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (p && typeof p === 'object') {
      if (p.mejores && typeof p.mejores === 'object') {
        for (const k in p.mejores) {
          const i = trackIndex(k), s = p.mejores[k];
          if (i >= 0 && typeof s === 'number' && isFinite(s) && s > 0) _d.mejores[i] = s;
        }
      }
      if (p.sectores && typeof p.sectores === 'object') {
        for (const k in p.sectores) {
          const i = trackIndex(k), arr = p.sectores[k];
          if (i >= 0 && Array.isArray(arr) && arr.length === 3 && arr.every(valido)) _d.sectores[i] = arr.slice();
        }
      }
      const st = p.stats || {};
      for (const k of ['carreras', 'victorias', 'vueltas']) {
        const v = Math.floor(+st[k]);
        if (isFinite(v) && v > 0) _d.stats[k] = v;
      }
    }
  } catch { /* JSON corrupto o modo privado: se empieza de cero */ }
  return _d;
}

function guardar() {
  try { localStorage.setItem(KEY, JSON.stringify(_d)); } catch { /* modo privado: solo memoria */ }
}

const valido = (s) => typeof s === 'number' && isFinite(s) && s > 0;

// ---- API pública

// Longitud de vuelta del circuito en metros (0 si el id no existe)
export function lapLength(trackId) {
  const i = trackIndex(trackId);
  return i < 0 ? 0 : trackLength(i);
}

// Tiempos de medalla calibrados a mano por circuito (segundos de la vuelta
// más rápida). Derivados de mediciones reales de ritmo de la IA (2 vueltas,
// dificultad normal) menos ~1.3 s de salida lanzada, ajustadas al carácter
// de cada circuito. Plata ≈ ritmo del mejor piloto de la IA; oro = superarlo
// ~6% (vuelta casi perfecta); bronce = 14% holgado (buena conducción).
// Clave = nombre del circuito (sobrevive a reordenaciones). Sin dato → L/VEL.
// Referencia: vuelta limpia en contrarreloj con la mejor IA (skill 1.05),
// medida con 2 vueltas. Oro = superarla ~3% (casi perfecto), plata ≈ su
// ritmo, bronce = 18% holgado.
const MEDALS = {
  'Autodromo di Monza': { oro: 46, plata: 48.5, bronce: 55.5 },    // rectas largas, la más rápida
  'Silverstone': { oro: 58.5, plata: 62, bronce: 71 },             // lluvia, agarre 0.72
  'Spa-Francorchamps': { oro: 52.3, plata: 55.5, bronce: 63.5 },   // elevarda, atardecer
  'Circuit de Catalunya': { oro: 51, plata: 54.2, bronce: 62 },    // nocturno, curvas lentas
  'Circuito de Gava': { oro: 44.5, plata: 47, bronce: 54 },        // de casa, el mas rapido
};

// Tiempos de referencia en segundos: calibration por circuito o estimación
// por longitud (null si el circuito no existe)
export function references(trackId) {
  const i = trackIndex(trackId);
  if (i < 0) return null;
  const m = MEDALS[TRACKS[i].name];
  if (m) return { ...m };
  const L = trackLength(i);
  return { oro: L / VEL.oro, plata: L / VEL.plata, bronce: L / VEL.bronce };
}

// Medalla que merece un tiempo en ese circuito (null si no hay medalla o datos)
export function medalFor(trackId, seconds) {
  if (!valido(seconds)) return null;
  const r = references(trackId);
  if (!r) return null;
  if (seconds <= r.oro) return 'oro';
  if (seconds <= r.plata) return 'plata';
  if (seconds <= r.bronce) return 'bronce';
  return null;
}

// Medalla de la mejor vuelta guardada (atajo para la UI)
export function medal(trackId) {
  return medalFor(trackId, getBest(trackId));
}

// Mejor vuelta del jugador en segundos (0 si no tiene)
export function getBest(trackId) {
  const i = trackIndex(trackId);
  if (i < 0) return 0;
  const s = datos().mejores[i];
  return valido(s) ? s : 0;
}

// Guarda la vuelta solo si mejora la marca previa
export function saveBest(trackId, seconds) {
  const i = trackIndex(trackId);
  if (i < 0 || !valido(seconds)) return { record: false, best: getBest(trackId) };
  const d = datos();
  const prev = d.mejores[i] || 0;
  if (!prev || seconds < prev) {
    d.mejores[i] = seconds;
    guardar();
    return { record: true, best: seconds };
  }
  return { record: false, best: prev };
}

// Mejores tiempos por sector (array de 3 en segundos; null si no hay)
export function getSectors(trackId) {
  const i = trackIndex(trackId);
  if (i < 0) return null;
  const s = datos().sectores[i];
  return Array.isArray(s) ? s.slice() : null;
}

// Guarda los sectores si la suma mejora la previa. Devuelve { record, prev }
export function saveSectors(trackId, sectors) {
  const i = trackIndex(trackId);
  if (i < 0 || !Array.isArray(sectors) || sectors.length !== 3 || !sectors.every(valido)) return { record: false, prev: getSectors(trackId) };
  const d = datos();
  const prev = d.sectores[i] || null;
  const suma = sectors.reduce((a, b) => a + b, 0);
  if (!prev || suma < prev.reduce((a, b) => a + b, 0)) {
    d.sectores[i] = sectors.slice();
    guardar();
    return { record: true, prev };
  }
  return { record: false, prev };
}

// Acumulados de carrera (copia)
export function stats() {
  return { ...datos().stats };
}

// Suma el resultado de una carrera: pos = puesto final (1 cuenta victoria),
// laps = vueltas completadas por el jugador
export function addRace({ pos, laps } = {}) {
  const d = datos();
  d.stats.carreras += 1;
  if (pos === 1) d.stats.victorias += 1;
  const vueltas = Math.floor(+laps);
  if (isFinite(vueltas) && vueltas > 0) d.stats.vueltas += vueltas;
  guardar();
  return stats();
}
