// Niveles de calidad (inspirado en el quality.js de gavacircuit):
// se elige ANTES de crear el contexto WebGL (antialias es atributo del contexto) a partir de lo que
// reporta el dispositivo: nombre de GPU, móvil/táctil, memoria. ?q=low|high fuerza y se recuerda.
// En runtime, ResolutionGovernor ajusta la resolución de render para sostener la tasa de fotogramas.

export const TIERS = {
  low: { prCap: 1.0, prMin: 0.55, px: 0.55e6, msaa: false, shadow: 1024, shadowRange: 90, fogFar: 260, particles: false, decor: 'low' },
  medium: { prCap: 1.5, prMin: 0.6, px: 1.2e6, msaa: true, shadow: 1024, shadowRange: 100, fogFar: 320, particles: true, decor: 'high' },
  high: { prCap: 2.0, prMin: 0.75, px: 2.4e6, msaa: true, shadow: 2048, shadowRange: 110, fogFar: 420, particles: true, decor: 'high' },
};

export const Q = { tier: 'high', gpu: '', ...TIERS.high };

export function setTier(name) {
  Object.assign(Q, TIERS[name] || TIERS.high, { tier: TIERS[name] ? name : 'high' });
  return Q;
}

// Máxima razón de píxeles a renderizar en esta pantalla: en monitores manda prCap (un píxel CSS es real);
// en móviles con pocos píxeles CSS la cap sube hasta gastar el presupuesto px del nivel, nunca pasado
// del devicePixelRatio del propio dispositivo (pantalla nítida sin pagar de más).
export function pixelRatioCap(w = innerWidth, h = innerHeight, dpr = devicePixelRatio) {
  return Math.min(dpr || 1, Math.max(Q.prCap, Math.sqrt((Q.px || 0) / Math.max(1, w * h))));
}

function gpuInfo() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { name, maxTex };
  } catch { return null; }
}

// Mejor suposición con lo que expone el navegador. ?q=low|high fuerza (y se recuerda en localStorage);
// ?q=auto olvida. SwiftShader/software → low siempre.
const STORE = 'karts-quality';
export function detectTier(params) {
  let forced = params && params.get('q');
  try {
    if (forced === 'auto') { localStorage.removeItem(STORE); forced = null; }
    else if ((forced === 'low' || forced === 'medium' || forced === 'high')) { localStorage.setItem(STORE, forced); }
    else forced = localStorage.getItem(STORE);
  } catch { /* almacenamiento bloqueado: solo cuenta la URL */ }
  const info = gpuInfo();
  Q.gpu = info ? info.name : '';
  if (forced && TIERS[forced]) return forced;
  if (!info) return 'low';
  const g = info.name.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|basic render/.test(g)) return 'low';
  const ua = navigator.userAgent;
  const mobile = /android|iphone|ipad|ipod|mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /macintosh/i.test(ua));
  const mem = navigator.deviceMemory || 8;
  if (mobile) {
    if (mem <= 3) return 'low';
    if (/apple/.test(g)) return 'high';                    // iPhones recientes aguantan el nivel de referencia
    if (/adreno[^0-9]*(7[3-9]\d|8\d\d)|immortalis|xclipse/.test(g)) return 'high';
    if (/adreno|mali-g(7[1-9]|[89]\d)|powervr/.test(g)) return mem >= 6 ? 'high' : 'low';
    return info.maxTex >= 16384 ? 'high' : 'low';
  }
  if (/rtx|radeon rx|gtx 1(0[6-9]|6)|gtx 9[78]|arc|apple m\d/.test(g)) return 'high';
  if (/iris|uhd|intel|geforce mx|quadro/.test(g)) return mem >= 8 ? 'high' : 'low';
  return mem <= 4 ? 'low' : 'high';
}

// Resolución dinámica (versión simplificada del ResolutionGovernor de gavacircuit): cada ~1,5 s se
// compara el tiempo medio de fotograma con el objetivo y se escala la razón de píxeles por pasos
// probados. Un paso hacia abajo que no recorta ≥7 % el tiempo se deshace (el fotograma va por CPU,
// no por píxeles). Los pasos deshechos enfían su dirección 30 s (hasta 4 min) para no re-sondear
// siempre lo mismo. Off con ?pr=.
export class ResolutionGovernor {
  constructor(renderer, { cap, min, targetFps = 55 }) {
    this.r = renderer; this.cap = cap; this.min = min;
    this.slowMs = 1000 / targetFps;
    this.pr = renderer.getPixelRatio();
    this.acc = 0; this.n = 0;
    this.trial = null;
    this.noStepUntil = 0; this.wait = 30000;
    this.pixelFree = false; this.freeMs = 0;
  }
  restart() { this.acc = 0; this.n = 0; this.trial = null; this.noStepUntil = 0; this.wait = 30000; this.pixelFree = false; }
  set(pr) { this.pr = pr; this.r.setPixelRatio(pr); this.r.setSize(innerWidth, innerHeight); }
  setCap(cap) {
    this.cap = cap; this.min = Math.min(this.min, cap);
    if (this.pr > cap + 0.01) { this.trial = null; this.set(cap); }
  }
  update(dtMs, nowMs) {
    if (dtMs > 100) return;                               // cambio de pestaña / hitch de carga
    this.acc += dtMs; this.n++;
    if (this.acc < 1500) return;
    const avg = this.acc / this.n; this.acc = 0; this.n = 0;
    const t = this.trial;
    if (t) {
      this.trial = null;
      if (t.down) {
        if (avg > t.base * 0.93) {                       // bajar no ajudó: va por CPU
          this.set(t.from); this.pixelFree = true; this.freeMs = t.base;
          this.noStepUntil = nowMs + this.wait; this.wait = Math.min(240000, this.wait * 2);
        } else { this.pixelFree = false; this.wait = 30000; }
      } else if (avg > t.base * 1.06) {                  // subir costó de más: se deshace
        this.set(t.from); this.pixelFree = false;
        this.noStepUntil = nowMs + this.wait; this.wait = Math.min(240000, this.wait * 2);
      } else this.wait = 30000;
      return;
    }
    if (this.pixelFree && avg > this.freeMs * 1.15) { this.pixelFree = false; this.noStepUntil = 0; this.wait = 30000; }
    if (nowMs < this.noStepUntil) return;
    if (avg > this.slowMs && this.pr > this.min + 0.01) {
      this.trial = { from: this.pr, base: avg, down: true };
      this.set(Math.max(this.min, this.pr * 0.85));
    } else if (this.pr < this.cap - 0.01 && avg < this.slowMs * 0.8) {
      this.trial = { from: this.pr, base: avg, down: false };
      this.set(Math.min(this.cap, this.pr * 1.15));
    }
  }
}