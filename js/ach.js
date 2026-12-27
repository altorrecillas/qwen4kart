// Logros (v1.119): 10 metas que premian la variedad de juego (victorias,
// medallas, racha diaria, derrape, monedas…) con recompensa en monedas, que
// alimentan la tienda de lacas. Lógica PURA: sin DOM ni three.js; el
// almacenamiento entra por localStorage si existe.
//
//   import { ACH, loadAch, saveAch, evalAch } from './ach.js';
//   const nuevos = evalAch(ctx, loadAch());   // logros recién cumplidos
//   saveAch([...loadAch(), ...nuevos.map(a => a.id)]);
//
// ctx: { carreras, victorias, vueltas, golds, allGold, streak, turbos, elimWin, winSnow, winDusk }

export const ACH = [
  { id: 'primera', icon: '🏁', name: 'Primera carrera', desc: 'Completa tu primera carrera', coins: 5, test: (c) => c.carreras >= 1 },
  { id: 'victoria', icon: '🏆', name: 'Primera victoria', desc: 'Gana una carrera', coins: 10, test: (c) => c.victorias >= 1 },
  { id: 'campeon', icon: '👑', name: 'Campeón de barrio', desc: 'Gana 5 carreras', coins: 25, test: (c) => c.victorias >= 5 },
  { id: 'oro', icon: '🥇', name: 'Cazador de oro', desc: 'Consigue una medalla de oro', coins: 15, test: (c) => c.golds >= 1 },
  { id: 'vitrina', icon: '🎖️', name: 'Vitrina llena', desc: 'Oro en los 6 circuitos', coins: 60, test: (c) => !!c.allGold },
  { id: 'racha', icon: '🔥', name: 'Costumbre', desc: 'Juega 3 días seguidos', coins: 20, test: (c) => c.streak >= 3 },
  { id: 'derrapador', icon: '💨', name: 'Rey del derrape', desc: '5 mini-turbos en una carrera', coins: 10, test: (c) => c.turbos >= 5 },
  { id: 'hucha', icon: '🪙', name: 'Hucha llena', desc: 'Ahorra 100 monedas a la vez', coins: 25, test: (c) => c.bank >= 100 },
  { id: 'superviviente', icon: '💀', name: 'Superviviente', desc: 'Gana una eliminación', coins: 15, test: (c) => !!c.elimWin },
  { id: 'maraton', icon: '🏃', name: 'Maratoniano', desc: 'Completa 50 vueltas en total', coins: 20, test: (c) => c.vueltas >= 50 },
  { id: 'ventisca', icon: '❄️', name: 'Ventisca', desc: 'Gana una carrera nevando', coins: 20, test: (c) => !!c.winSnow },
  { id: 'ocaso', icon: '🌇', name: 'Piloto del ocaso', desc: 'Gana al atardecer', coins: 20, test: (c) => !!c.winDusk },
];

const KEY = 'karts-ach';
const VALID = new Set(ACH.map((a) => a.id));

export function loadAch() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((id) => VALID.has(id)) : [];
  } catch { return []; }
}

export function saveAch(ids) {
  try { localStorage.setItem(KEY, JSON.stringify(ids.filter((id) => VALID.has(id)))); } catch { /* sin almacenamiento */ }
}

// Logros cumplidos que aún no están desbloqueados (no guarda: decide main.js)
export function evalAch(ctx, unlocked = []) {
  const has = new Set(unlocked);
  return ACH.filter((a) => !has.has(a.id) && a.test(ctx || {}));
}
