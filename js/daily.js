// Reto diario (v1.118): circuito + clima + vueltas deterministas por fecha
// (semilla FNV-1a + mulberry32) y racha de días jugados. Lógica PURA: nada de
// DOM ni three.js; el almacenamiento entra por localStorage si existe.
//
//   import { todayKey, dailySpec, loadDaily, recordDaily } from './daily.js';

export const WEATHERS = ['clear', 'rain', 'dusk', 'night', 'snow'];

export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const yesterdayKey = (key) => {
  const d = new Date(key + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return todayKey(d);
};

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};
const mulberry = (a) => () => {
  a |= 0; a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Spec del día: mismo resultado para cualquier jugador en la misma fecha.
export function dailySpec(key, trackCount) {
  const r = mulberry(hash('karts-daily-' + key));
  return {
    track: Math.floor(r() * trackCount),
    weather: WEATHERS[Math.floor(r() * WEATHERS.length)],
    laps: [2, 3, 5][Math.floor(r() * 3)],
  };
}

const KEY = 'karts-daily';
export function loadDaily() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

// Registra una partida de hoy (timeMs): racha = días consecutivos jugados;
// mejor de hoy = mínimo. Devuelve el estado guardado.
export function recordDaily(timeMs) {
  const key = todayKey();
  const d = loadDaily() || {};
  const sameDay = d.date === key;
  const streak = sameDay ? (d.streak || 1) : (d.date === yesterdayKey(key) ? (d.streak || 0) + 1 : 1);
  const out = {
    date: key,
    streak,
    bestMs: sameDay && d.bestMs ? Math.min(d.bestMs, timeMs) : timeMs,
    plays: (sameDay ? d.plays || 0 : 0) + 1,
  };
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* sin almacenamiento */ }
  return out;
}