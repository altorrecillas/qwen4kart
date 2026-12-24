// Velocímetro de aguja con anillo de turbo, en canvas 2D (130×130 CSS, nítido con devicePixelRatio).
// set(speedKmh, maxKmh, turbo01, boosting) redibuja la esfera en cada llamada: vidrio oscuro translúcido,
// marcas cada 20 km/h, aguja con inercia (guarda el valor mostrado y se acerca al objetivo según el tiempo
// real) y un anillo exterior de turbo que se rellena según turbo01 cambiando de azul → naranja → morado
// (mini-turbo cargado) y brilla mientras se gasta (boosting). Todo dibujado con ctx, sin imágenes.
const TAU = Math.PI * 2, G = Math.PI / 180;
const A0 = 150 * G, BARREDORA = 240 * G;         // el arco de la escala: de abajo-izquierda a abajo-derecha
const AMBAR = '#ffd54d', BLANCO = 'rgba(245,247,251,.95)';
const C = {
  azul: [34, 204, 255],                          // #22ccff
  naranja: [255, 138, 43],
  morado: [194, 107, 255]
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, f) => a + (b - a) * f;
const mezcla = (c1, c2, f) => [lerp(c1[0], c2[0], f), lerp(c1[1], c2[1], f), lerp(c1[2], c2[2], f)];
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// color del anillo según la carga: azul estable, transición a naranja y luego a morado (mini-turbo cargado)
function colorTurbo(t) {
  if (t < 0.45) return C.azul;
  if (t < 0.65) return mezcla(C.azul, C.naranja, (t - 0.45) / 0.2);
  if (t < 0.82) return C.naranja;
  return mezcla(C.naranja, C.morado, clamp((t - 0.82) / 0.18, 0, 1));
}

export class Gauge {
  // el canvas ya está en el DOM: el tamaño visual lo fija el CSS y el contexto
  // se escala por dpr para nitidez
  constructor(canvas) {
    this.canvas = canvas;
    this.dpr = window.devicePixelRatio || 1;
    // El tamaño visual lo fija el CSS (130 base, 76 táctil; zurda solo cambia
    // el lado); el backing store 130×dpr se reduce nítido en las tallas menores
    canvas.width = Math.round(130 * this.dpr);
    canvas.height = Math.round(130 * this.dpr);
    this.x = canvas.getContext('2d');
    this.x.scale(this.dpr, this.dpr);
    this.mostrado = 0;                           // velocidad que enseña la aguja (persigue al objetivo con inercia)
    this.t0 = 0;                                 // momento del último set(), para suavizar según el tiempo real
  }

  set(speedKmh = 0, maxKmh = 120, turbo01 = 0, boosting = false) {
    const x = this.x, S = 130, cx = S / 2, cy = S / 2;
    const max = maxKmh > 0 ? maxKmh : 120;
    const t = clamp(turbo01 || 0, 0, 1), ahora = performance.now();
    // inercia de la aguja: acercamiento exponencial al objetivo, independiente de los fotogramas por segundo
    const dt = this.t0 ? clamp((ahora - this.t0) / 1000, 0, 0.1) : 0;
    this.t0 = ahora;
    this.mostrado += (clamp(speedKmh, 0, max) - this.mostrado) * (1 - Math.exp(-dt * 9));
    const v = clamp(this.mostrado, 0, max);

    x.clearRect(0, 0, S, S);

    // esfera de vidrio oscuro translúcido, con un reflejo suave arriba
    const vidrio = x.createRadialGradient(cx, cy - 16, 4, cx, cy, 52);
    vidrio.addColorStop(0, 'rgba(30,40,64,.60)');
    vidrio.addColorStop(0.55, 'rgba(10,14,26,.55)');
    vidrio.addColorStop(1, 'rgba(10,14,26,.55)');
    x.beginPath(); x.arc(cx, cy, 52, 0, TAU);
    x.fillStyle = vidrio; x.fill();
    x.lineWidth = 1; x.strokeStyle = 'rgba(255,255,255,.12)'; x.stroke();
    x.beginPath(); x.arc(cx, cy, 49.5, 0, TAU);
    x.strokeStyle = 'rgba(255,255,255,.05)'; x.stroke();

    // marcas de escala cada 20 km/h (las de cada 40 más largas; las del tercio final, en ámbar)
    for (let k = 0; k * 20 <= max + 0.001; k++) {
      const val = k * 20, grande = val % 40 === 0, zona = val / max >= 0.75;
      const a = A0 + BARREDORA * (val / max), ca = Math.cos(a), sa = Math.sin(a);
      const r0 = grande ? 40 : 43.5, r1 = 49;
      x.strokeStyle = zona ? 'rgba(255,213,77,.85)' : grande ? 'rgba(245,247,251,.8)' : 'rgba(245,247,251,.32)';
      x.lineWidth = grande ? 2 : 1;
      x.beginPath();
      x.moveTo(cx + ca * r0, cy + sa * r0);
      x.lineTo(cx + ca * r1, cy + sa * r1);
      x.stroke();
    }

    // anillo exterior de turbo: carril completo y relleno desde arriba en el color de la carga
    const Rt = 60, wt = 5;
    x.lineWidth = wt;
    x.strokeStyle = 'rgba(255,255,255,.10)';
    x.beginPath(); x.arc(cx, cy, Rt, 0, TAU); x.stroke();
    if (t > 0.005) {
      const col = colorTurbo(t), late = boosting ? 0.72 + 0.28 * Math.sin(ahora / 90) : 1;
      const a1 = -90 * G + TAU * t;
      x.lineCap = 'round';
      // halo ancho y translúcido debajo (más brillante y palpitante mientras se gasta)
      x.strokeStyle = rgb(col, boosting ? 0.30 * late : 0.16);
      x.lineWidth = wt * 2;
      x.beginPath(); x.arc(cx, cy, Rt, -90 * G, a1); x.stroke();
      // el trazo principal: con brillo (shadowBlur) y color aclarado cuando hay boost
      if (boosting) { x.shadowColor = rgb(col, 0.9); x.shadowBlur = 10 * late; }
      x.strokeStyle = rgb(boosting ? mezcla(col, [255, 255, 255], 0.35) : col, 1);
      x.lineWidth = wt;
      x.beginPath(); x.arc(cx, cy, Rt, -90 * G, a1); x.stroke();
      x.shadowBlur = 0;
      x.lineCap = 'butt';
    }

    // aguja: punta en ámbar sobre cuerpo blanco cónico, con buje en el centro
    const a = A0 + BARREDORA * (v / max), ca = Math.cos(a), sa = Math.sin(a);
    const px = -sa, py = ca;
    x.beginPath();
    x.moveTo(cx + ca * 46, cy + sa * 46);
    x.lineTo(cx - ca * 8 + px * 3.2, cy - sa * 8 + py * 3.2);
    x.lineTo(cx - ca * 8 - px * 3.2, cy - sa * 8 - py * 3.2);
    x.closePath();
    x.fillStyle = BLANCO; x.fill();
    x.strokeStyle = AMBAR; x.lineWidth = 2.6; x.lineCap = 'round';
    x.beginPath();
    x.moveTo(cx + ca * 33, cy + sa * 33);
    x.lineTo(cx + ca * 44, cy + sa * 44);
    x.stroke();
    x.lineCap = 'butt';
    x.beginPath(); x.arc(cx, cy, 5.5, 0, TAU);
    x.fillStyle = '#0b0f1c'; x.fill();
    x.strokeStyle = 'rgba(255,255,255,.25)'; x.lineWidth = 1; x.stroke();

    // velocidad centrada abajo, en el hueco de la escala
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.font = '700 20px system-ui, sans-serif';
    x.fillStyle = '#f5f7fb';
    x.fillText(String(Math.round(v)), cx, cy + 31);
    x.font = '600 7px system-ui, sans-serif';
    x.fillStyle = 'rgba(245,247,251,.5)';
    x.fillText('km/h', cx, cy + 41);
  }
}
