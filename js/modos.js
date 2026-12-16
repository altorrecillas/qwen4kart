// Tres modos arcade en lógica PURA (sin DOM, sin three.js, sin localStorage),
// inspirados en los modos de gavacircuit (src/game/modos/copa.js,
// eliminacion.js y derrape.js). Todo entra por parámetros y sale por retornos:
// nada de reloj real ni de azar, así las pruebas de Node son deterministas.
//
//   import { Copa, PUNTOS, Eliminacion, PuntosDerrape } from './modos.js';
//
//   Copa(pilots, { laps, pruebas })   puntos por puesto entre varias pruebas
//   Eliminacion(pilots)               cae el último de cada vuelta
//   PuntosDerrape()                   combo de derrape con ventana de enlace
//
// Verificación: /tmp/opencode/kartstest/modos.test.mjs

// Puntos por puesto (ocho pilotos como mucho), como en gavacircuit/campeonato.js
export const PUNTOS = [25, 18, 15, 12, 10, 8, 6, 4];

// ---------------------------------------------------------------- Copa
// Copa de varias pruebas: cada prueba se registra llamando record(pos) una vez
// por piloto EN ORDEN DE LLEGADA (pos = índice 1-based del piloto; el puesto de
// la prueba sale del orden de llamadas: la primera llamada vale 25, la segunda
// 18…). Cuando todos los pilotos están registrados, la prueba cuenta como
// completada. laps = vueltas de cada prueba (dato de UI); pruebas = nº de
// pruebas de la copa.
export class Copa {
  constructor(pilots, { laps = 3, pruebas = 3 } = {}) {
    if (!Array.isArray(pilots) || pilots.length === 0) throw new Error('Copa: se necesita al menos un piloto');
    this.pilots = pilots.slice();
    this.laps = laps;                       // vueltas de cada prueba
    this.pruebas = Math.max(1, pruebas | 0);
    this.puntos = this.pilots.map(() => 0);
    this.pruebasJugadas = 0;                // pruebas completas
    this.llamadas = 0;                      // pilotos ya registrados de la prueba en curso
    this.historial = [];                    // por prueba terminada: [{ piloto, puesto, puntos }]
    this._pendientes = [];
  }
  // Resultado de un piloto de la prueba en curso: pos = índice 1-based del
  // piloto. extraLapFast: +1 punto por la vuelta rápida.
  record(pos, extraLapFast = false) {
    const i = pos - 1;
    if (!(i >= 0 && i < this.pilots.length)) throw new Error('Copa.record: piloto fuera de la copa');
    if (this.isOver()) throw new Error('Copa.record: la copa ya está terminada');
    const puesto = this.llamadas + 1;       // orden de llegada de la prueba
    let pts = PUNTOS[puesto - 1] || 0;      // más allá del octavo puesto: 0
    if (extraLapFast) pts += 1;
    this.puntos[i] += pts;
    this._pendientes.push({ piloto: i, puesto, puntos: pts });
    this.llamadas++;
    if (this.llamadas >= this.pilots.length) {
      this.historial.push(this._pendientes);
      this._pendientes = [];
      this.llamadas = 0;
      this.pruebasJugadas++;
    }
  }
  // Clasificación ordenada por puntos (desc); a igualdad, orden de la parrilla
  standings() {
    return this.pilots
      .map((name, i) => ({ name, points: this.puntos[i], idx: i }))
      .sort((a, b) => b.points - a.points || a.idx - b.idx)
      .map(({ name, points }) => ({ name, points }));
  }
  isOver() { return this.pruebasJugadas >= this.pruebas; }
  // Guardado de la partida (JSON plano, sin localStorage): lo persiste quien
  // llame (main.js) en su clave.
  serial() {
    return JSON.stringify({
      v: 1,
      pilots: this.pilots,
      laps: this.laps,
      pruebas: this.pruebas,
      puntos: this.puntos,
      pruebasJugadas: this.pruebasJugadas,
      llamadas: this.llamadas,
      pendientes: this._pendientes,
      historial: this.historial,
    });
  }
  static load(json) {
    const d = typeof json === 'string' ? JSON.parse(json) : json;
    const c = new Copa(d.pilots, { laps: d.laps, pruebas: d.pruebas });
    c.puntos = d.puntos.slice();
    c.pruebasJugadas = d.pruebasJugadas | 0;
    c.llamadas = d.llamadas | 0;
    c._pendientes = (d.pendientes || []).slice();
    c.historial = (d.historial || []).slice();
    return c;
  }
}

// ---------------------------------------------------------------- Eliminacion
// Cada vuelta deja fuera al último: markLast(idx) apunta al último de cada
// vuelta; eliminate() saca al que más «lasts» tiene (empate: el de menor
// índice, determinista) y reinicia los contadores para la siguiente ronda.
export class Eliminacion {
  constructor(pilots) {
    if (!Array.isArray(pilots) || pilots.length === 0) throw new Error('Eliminacion: se necesita al menos un piloto');
    this.nombres = pilots.slice();
    this.lasts = this.nombres.map(() => 0);
    this.fuera = [];                        // índices eliminados, en orden de caída
  }
  _vivo(i) { return !this.fuera.includes(i); }
  alive() {
    const out = [];
    for (let i = 0; i < this.nombres.length; i++) if (this._vivo(i)) out.push(i);
    return out;
  }
  // El último de una vuelta; si ya cayó, no cuenta.
  markLast(pilotIdx) {
    if (this._vivo(pilotIdx)) this.lasts[pilotIdx]++;
  }
  // Devuelve el índice eliminado (null si ya no hay dos en carrera).
  eliminate() {
    const vivos = this.alive();
    if (vivos.length <= 1) return null;
    let max = -1;
    for (const i of vivos) if (this.lasts[i] > max) max = this.lasts[i];
    // vivos viene ordenado: el primero con máximos «lasts» es el de menor índice
    const elegido = vivos.find((i) => this.lasts[i] === max);
    this.fuera.push(elegido);
    for (let i = 0; i < this.lasts.length; i++) this.lasts[i] = 0;  // ronda nueva
    return elegido;
  }
  isOver() { return this.alive().length <= 1; }
  winner() {
    const vivos = this.alive();
    return vivos.length === 1 ? vivos[0] : null;
  }
}

// ---------------------------------------------------------------- PuntosDerrape
// Puntos por derrape encadenado. Solo puntúa con |driftAng| > 0.17 rad (~10°)
// y speed > 8.3 m/s (~30 km/h). Puntos = speed * dt * 10 * multiplier (en
// enteros). Entre derrapes hay una ventana de 1.2 s (windowLeft): si el
// siguiente derrape llega dentro, la cadena sube el multiplicador +0.5
// (x1 → x1.5 → x2 → x2.5 → x3, tope); si la ventana se vacía, la cadena se
// reinicia. Un derrape seguido de 1.5 s también sube +0.5 (tope igual).
const VENTANA = 1.2;        // s para enlazar el siguiente derrape
const ANG_MIN = 0.17;       // rad (~10°)
const VEL_MIN = 8.3;        // m/s (~30 km/h)
const MULT_TOPE = 3;
const CADA_BONO = 1.5;      // s de derrape seguido por cada +0.5 de multiplicador

export class PuntosDerrape {
  constructor() { this.reset(); }
  reset() {
    this.score = 0;           // float acumulado; state() redondea
    this.combo = 0;           // eslabones de la cadena en curso (0 = sin cadena)
    this.multiplier = 1;
    this.windowLeft = 0;      // s que quedan para enlazar (barra de UI)
    this._seguido = 0;        // s de derrape seguido (bonos de 1.5 s)
    this._derrapando = false; // si el derrape venía en el feed anterior
  }
  feed(driftAngRad, speedMs, dt) {
    if (!(dt > 0)) return;
    const derrape = Math.abs(driftAngRad) > ANG_MIN && speedMs > VEL_MIN;
    if (derrape) {
      if (!this._derrapando) {
        // entrada en derrape: si hay cadena viva (la ventana no se vació),
        // encadena y sube +0.5; si no, cadena nueva desde x1
        if (this.combo > 0 && this.windowLeft > 0) {
          this.combo++;
          this.multiplier = Math.min(MULT_TOPE, this.multiplier + 0.5);
        } else {
          this.combo = 1;
          this.multiplier = 1;
        }
        this._seguido = 0;
        this._derrapando = true;
      }
      this.windowLeft = VENTANA;
      this.score += speedMs * dt * 10 * this.multiplier;
      this._seguido += dt;
      // derrape seguido: cada 1.5 s +0.5 de multiplicador (tope x3)
      while (this._seguido >= CADA_BONO) {
        this._seguido -= CADA_BONO;
        this.multiplier = Math.min(MULT_TOPE, this.multiplier + 0.5);
      }
    } else {
      this._derrapando = false;
      this._seguido = 0;
      if (this.combo > 0) {
        // sin derrape: se vacía la ventana; al llegar a 0 se pierde la cadena
        this.windowLeft -= dt;
        if (this.windowLeft <= 0) {
          this.combo = 0;
          this.multiplier = 1;
          this.windowLeft = 0;
        }
      }
    }
  }
  state() {
    return {
      score: Math.round(this.score),
      combo: this.combo,
      multiplier: this.multiplier,
      windowLeft: this.windowLeft,
    };
  }
}
