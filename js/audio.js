// Audio WebAudio: samples reales de motor (FLAC de gavacircuit, en assets/audio),
// derrape y golpes + capas sintetizadas de refuerzo, música y reverb generado.
// Si faltan los FLAC, todo suena igual con la síntesis (modo respaldo).
const SAMPLES = {
  garraf_carga: './assets/audio/garraf_carga.flac',
  garraf_retencion: './assets/audio/garraf_retencion.flac',
  derrape_arrastra: './assets/audio/derrape_arrastra.flac',
  golpe_fuerte_1: './assets/audio/golpe_fuerte_1.flac',
  golpe_fuerte_2: './assets/audio/golpe_fuerte_2.flac',
  golpe_medio_1: './assets/audio/golpe_medio_1.flac',
  golpe_medio_2: './assets/audio/golpe_medio_2.flac'
};
const BPM = 128;
const STEP = 60 / BPM / 2; // corcheas
// Progresión alegre de 4 compases (Am – F – C – G), raíces y acordes
const PROG = [
  { bass: 110.00, chord: [220.0, 261.6, 329.6] },  // Am
  { bass: 87.31, chord: [174.6, 220.0, 261.6] },   // F
  { bass: 130.8, chord: [261.6, 329.6, 392.0] },   // C
  { bass: 98.00, chord: [196.0, 246.9, 293.7] }    // G
];

export class AudioFX {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this._step = 0;
    this._nextNote = 0;
    this._timer = null;
    this._envEnabled = true; // bus de entorno activable aparte (setEnvEnabled)
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();

    // Cadena maestra: ganancia → compresor → altavoz
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this._applyMaster();
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16;
    this.comp.knee.value = 20;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.24;
    this.master.connect(this.comp);
    this.comp.connect(ctx.destination);

    // Reverb con impulso generado (ruido con decaimiento)
    this.rev = ctx.createConvolver();
    this.rev.buffer = this._impulse(1.4, 3.2);
    this.revGain = ctx.createGain();
    this.revGain.gain.value = 0.2;
    this.rev.connect(this.revGain);
    this.revGain.connect(this.master);

    // Bus de música (volumen bajo, con reverb)
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.55 * (this._music ?? 0.55);
    this.musicGain.connect(this.master);

    // Buffer de ruido blanco reutilizable
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // ---- Motor: 2 sierras desafinadas + sub + ruido → distorsión → lowpass ----
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engShape = ctx.createWaveShaper();
    this.engShape.curve = this._softClip(2.6);
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 400;
    this.engFilter.Q.value = 4;
    this.engOsc = ctx.createOscillator();
    this.engOsc.type = 'sawtooth';
    this.engOsc2 = ctx.createOscillator();
    this.engOsc2.type = 'sawtooth';
    this.engSub = ctx.createOscillator();
    this.engSub.type = 'square';
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    // ruido de "grava" del motor
    this.engNoise = ctx.createBufferSource();
    this.engNoise.buffer = buf;
    this.engNoise.loop = true;
    this.engNoiseFilter = ctx.createBiquadFilter();
    this.engNoiseFilter.type = 'bandpass';
    this.engNoiseFilter.frequency.value = 500;
    this.engNoiseFilter.Q.value = 0.7;
    this.engNoiseGain = ctx.createGain();
    this.engNoiseGain.gain.value = 0;
    // vibrato (LFO sobre el detune) para que respire
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = 5.3;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 6;
    this.lfo.connect(this.lfoGain);
    this.lfoGain.connect(this.engOsc.detune);
    this.lfoGain.connect(this.engOsc2.detune);
    this.lfo.start();
    this.engOsc.connect(this.engShape);
    this.engOsc2.connect(this.engShape);
    this.engSub.connect(subGain);
    subGain.connect(this.engShape);
    this.engNoise.connect(this.engNoiseFilter);
    this.engNoiseFilter.connect(this.engNoiseGain);
    this.engNoiseGain.connect(this.engGain);
    this.engShape.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.engOsc.start();
    this.engOsc2.start();
    this.engSub.start();
    this.engNoise.start();

    // ---- Derrape: ruido bandpass ----
    this.skidSrc = ctx.createBufferSource();
    this.skidSrc.buffer = buf;
    this.skidSrc.loop = true;
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 850;
    this.skidFilter.Q.value = 1.4;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skidSrc.connect(this.skidFilter);
    this.skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master);
    this.skidSrc.start();

    // ---- Viento ambiental según velocidad ----
    this.windSrc = ctx.createBufferSource();
    this.windSrc.buffer = buf;
    this.windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 400;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSrc.start();

    // ---- Lluvia: chispeo agudo que sube con la velocidad (setEngine) ----
    this.rainSrc = ctx.createBufferSource();
    this.rainSrc.buffer = buf;
    this.rainSrc.loop = true;
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'highpass';
    this.rainFilter.frequency.value = 1400;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = this._rainPending ? 0.14 : 0;
    this.rainSrc.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.master);
    this.rainSrc.start();

    // ---- Silbido de turbo ----
    this.whine = ctx.createOscillator();
    this.whine.type = 'sine';
    this.whine.frequency.value = 900;
    this.whineGain = ctx.createGain();
    this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain);
    this.whineGain.connect(this.master);
    this.whine.start();

    // ---- Note de carga del mini-turbo (sube mientras derrapas) ----
    this.chargeOsc = ctx.createOscillator();
    this.chargeOsc.type = 'triangle';
    this.chargeOsc.frequency.value = 240;
    this.chargeGain = ctx.createGain();
    this.chargeGain.gain.value = 0;
    this.chargeOsc.connect(this.chargeGain);
    this.chargeGain.connect(this.master);
    this.chargeOsc.start();

    // ---- Bus de samples reales (motor/derrape/golpes) ----
    this.sampGain = ctx.createGain();
    this.sampGain.gain.value = 0.9;
    this.sampGain.connect(this.master);
    this._samples = {};   // nombre → AudioBuffer
    this._loadSamples();

    this._startMusic();
  }

  async _loadSamples() {
    const ctx = this.ctx;
    await Promise.all(Object.entries(SAMPLES).map(async ([name, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        this._samples[name] = buf;
        if (name === 'garraf_carga' || name === 'garraf_retencion') this._startEngineSample(name, buf);
        if (name === 'derrape_arrastra') this._startSkidSample(buf);
      } catch { /* sin red/archivo → respaldo sintetizado */ }
    }));
  }

  _startEngineSample(name, buf) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = 0;
    src.loopEnd = buf.duration;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(this.sampGain);
    // OJO: sin parámetro duration (en Chromium cortaría la fuente al acabarlo)
    src.start(0);
    this[name] = { src, gain };
  }

  _startSkidSample(buf) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(this.sampGain);
    src.start();
    this._skid = { src, gain };
  }

  _impulse(dur, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  _softClip(k) {
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(k * x);
    }
    return curve;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(v) {
    this.enabled = v;
    this._applyMaster();
  }

  // Buses de volumen: general (master) y música; se aplican ya si el audio está iniciado
  setMaster(v) { this._vol = v; this._applyMaster(); }
  setMusic(v) {
    this._music = v;
    if (this.musicGain) this.musicGain.gain.setTargetAtTime(0.55 * v, this.ctx.currentTime, 0.05);
  }
  _applyMaster() {
    if (this.master) this.master.gain.value = this.enabled ? 0.62 * (this._vol ?? 0.8) : 0;
  }

  setEngine(on, speed01, drifting, boosting, charge = 0, throttle = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (param, v) => param.setTargetAtTime(v, t, 0.07);
    // Lluvia: el chispeo sube con la velocidad y se corta en pausa/menu
    if (this.rainGain) this.rainGain.gain.setTargetAtTime(this._rainPending && on ? 0.06 + 0.12 * Math.min(1, speed01) : 0, t, 0.25);
    const real = this._samples.garraf_carga && this._samples.garraf_retencion;

    // ---- RPM suavizada: el motor tiene inercia (no salta con el jitter de la
    // física). A tope sube en ~1 s hasta zona roja y baja más lento al soltar.
    const w = Math.max(0, Math.min(1, throttle));
    const target = on ? Math.min(1, Math.max(speed01, 0.16 + w * (0.34 + speed01 * 0.5))) : 0;
    this._rpm = (this._rpm ?? 0) + (target - (this._rpm ?? 0)) * (target > (this._rpm ?? 0) ? 0.085 : 0.12);
    const rpm = this._rpm;

    // Motor real: samples a ritmo CONSTANTE (el bucle no se nota); la carga y la
    // retención se cruzan solo por throttle, sin modular el pitch
    if (real) {
      const bed = 0.34;
      if (this.garraf_carga) {
        set(this.garraf_carga.gain.gain, on ? bed * (0.2 + 0.8 * w) * (0.35 + rpm * 0.65) : 0);
        this.garraf_carga.src.playbackRate.setTargetAtTime(1, t, 0.25);
      }
      if (this.garraf_retencion) {
        set(this.garraf_retencion.gain.gain, on ? bed * (0.2 + 0.8 * (1 - w)) * (0.35 + rpm * 0.65) : 0);
        this.garraf_retencion.src.playbackRate.setTargetAtTime(1, t, 0.25);
      }
    }
    // Síntesis: reves continuas guiadas por el RPM suavizado
    set(this.engGain.gain, on ? (real ? 0.05 : 0.06) + rpm * (real ? 0.05 : 0.10) : 0);
    const f = 46 + rpm * 195 + (boosting ? 30 : 0);
    set(this.engOsc.frequency, f);
    set(this.engOsc2.frequency, f * 1.007);
    set(this.engSub.frequency, f * 0.5 + 2);
    set(this.engFilter.frequency, 300 + rpm * 2600);
    set(this.engNoiseGain.gain, on ? 0.008 + rpm * 0.03 : 0);
    set(this.engNoiseFilter.frequency, 350 + rpm * 700);
    set(this.lfoGain.gain, 3 + rpm * 8);
    set(this.windGain.gain, on ? speed01 * 0.05 : 0);
    set(this.windFilter.frequency, 300 + speed01 * 900);
    // Derrape real si hay FLAC
    if (this._skid) set(this._skid.gain.gain, on && drifting ? 0.4 : 0);
    else set(this.skidGain.gain, on && drifting ? 0.13 : 0);
    set(this.whineGain.gain, boosting ? 0.05 : 0);
    set(this.whine.frequency, 800 + speed01 * 700);
    set(this.chargeGain.gain, on && drifting && charge > 0.15 ? 0.05 : 0);
    set(this.chargeOsc.frequency, 240 + charge * 720);
  }

  // ---- Entorno del circuito: bordillos, off-road y público ----
  // Todo pasa por un bus propio (envGain → master, ganancia por defecto 0.6).
  // Las capas se crean UNA sola vez (lazy en el primer setEnv tras init()) y
  // por frame solo se mueven gains y frecuencias de filtro con setTargetAtTime
  // (sin clicks y sin crear nodos). Único buffer fuente: el ruido blanco del
  // constructor, repartido por varias cadenas de filtro/gain.
  setEnvEnabled(v) {
    this._envEnabled = !!v;
    if (this.envGain) this.envGain.gain.setTargetAtTime(v ? 0.6 : 0, this.ctx.currentTime, 0.05);
  }

  // Llamado por main.js cada frame: onTrack (bool), latAbs = desvío lateral en
  // metros, half = semiancho de pista (8), speed en m/s, nearCrowd 0..1.
  setEnv({ onTrack = true, latAbs = 0, half = 8, speed = 0, nearCrowd = 0 } = {}) {
    if (!this.ctx) return;
    if (!this.envGain) this._initEnv();
    const t = this.ctx.currentTime;
    const set = (p, v, k) => p.setTargetAtTime(v, t, k);
    const clamp01 = (x) => Math.max(0, Math.min(1, x));
    const v = Math.max(0, speed);
    const v01 = clamp01(v / 30); // misma normalización que setEngine (30 m/s ≈ tope)

    // BORDILLES: rozón al ir pegado al borde (ventana latAbs ∈ [half−1.6,
    // half+0.4]) con velocidad > 6; rampa suave en los cantos de la ventana
    const edge = Math.min(latAbs - (half - 1.6), (half + 0.4) - latAbs);
    const win = onTrack ? clamp01(edge / 0.3) : 0;
    set(this.curbGain.gain, 0.16 * win * clamp01((v - 6) / 5), 0.05);
    set(this.curbFilter.frequency, 700 + v01 * 500, 0.1); // banda ~700–1200 Hz

    // OFF-ROAD: rumor grave de grava/hierba fuera de pista con velocidad
    set(this.offGain.gain, onTrack ? 0 : 0.12 * clamp01((v - 5) / 6), 0.12);
    set(this.offFilter.frequency, 240 + v01 * 120, 0.15); // ≈300 Hz

    // PÚBLICO: murmullo según cercanía a gradas y velocidad (0..0.14)
    set(this.crowdGain.gain, 0.14 * clamp01(nearCrowd) * v01, 0.25);

    // VIENTO: ya lo gestiona setEngine (windGain ligado a speed01, máx 0.05);
    // aquí no se duplica.
  }

  _initEnv() {
    const ctx = this.ctx;
    // Bus de entorno: todas las capas del circuito pasan por aquí
    this.envGain = ctx.createGain();
    this.envGain.gain.value = this._envEnabled ? 0.6 : 0;
    this.envGain.connect(this.master);

    // Fuente única de ruido: el buffer blanco del constructor, en loop y con
    // offset aleatorio para que las capas no marchen en fase
    const src = () => {
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      s.loop = true;
      s.start(0, Math.random() * 1.5);
      return s;
    };

    // BORDILLES: ruido en banda (700–1200 Hz) que sube al rozar el borde
    this.curbSrc = src();
    this.curbFilter = ctx.createBiquadFilter();
    this.curbFilter.type = 'bandpass';
    this.curbFilter.frequency.value = 950;
    this.curbFilter.Q.value = 1.1;
    this.curbGain = ctx.createGain();
    this.curbGain.gain.value = 0;
    this.curbSrc.connect(this.curbFilter);
    this.curbFilter.connect(this.curbGain);
    this.curbGain.connect(this.envGain);

    // OFF-ROAD: rumor grave (lowpass ~300 Hz) de grava/hierba
    this.offSrc = src();
    this.offFilter = ctx.createBiquadFilter();
    this.offFilter.type = 'lowpass';
    this.offFilter.frequency.value = 300;
    this.offFilter.Q.value = 0.8;
    this.offGain = ctx.createGain();
    this.offGain.gain.value = 0;
    this.offSrc.connect(this.offFilter);
    this.offFilter.connect(this.offGain);
    this.offGain.connect(this.envGain);

    // PÚBLICO: murmullo = blanco pasado por un lowpass muy grave (pendiente
    // ≈ browniano) + bandpass ~400 Hz, con vaivén lento e irregular (LFO de
    // amplitud ±25%) para que el "gentío" respire sin sonar mecánico
    this.crowdSrc = src();
    this.crowdLp = ctx.createBiquadFilter();
    this.crowdLp.type = 'lowpass';
    this.crowdLp.frequency.value = 70;
    this.crowdBp = ctx.createBiquadFilter();
    this.crowdBp.type = 'bandpass';
    this.crowdBp.frequency.value = 400;
    this.crowdBp.Q.value = 1;
    this.crowdWob = ctx.createGain(); // base 1; el LFO le suma el vaivén
    this.crowdWob.gain.value = 1;
    this.crowdGain = ctx.createGain();
    this.crowdGain.gain.value = 0;
    this.crowdLfo = ctx.createOscillator();
    this.crowdLfo.type = 'sine';
    this.crowdLfo.frequency.value = 0.15 + Math.random() * 0.2; // 0.15–0.35 Hz
    this.crowdLfoGain = ctx.createGain();
    this.crowdLfoGain.gain.value = 0.25;
    this.crowdLfo.connect(this.crowdLfoGain);
    this.crowdLfoGain.connect(this.crowdWob.gain);
    this.crowdLfo.start();
    this.crowdSrc.connect(this.crowdLp);
    this.crowdLp.connect(this.crowdBp);
    this.crowdBp.connect(this.crowdWob);
    this.crowdWob.connect(this.crowdGain);
    this.crowdGain.connect(this.envGain);
  }

  // ---- Música: scheduler con anticipación (lookahead) ----
  _startMusic() {
    this._step = 0;
    this._nextNote = this.ctx.currentTime + 0.1;
    this._timer = setInterval(() => {
      if (!this.ctx) return;
      while (this._nextNote < this.ctx.currentTime + 0.3) {
        this._scheduleStep(this._step, this._nextNote);
        this._step = (this._step + 1) % 32;
        this._nextNote += STEP;
      }
    }, 100);
  }

  _scheduleStep(step, t) {
    const bar = (step / 8) | 0;          // 4 compases
    const beat = step % 8;
    const { bass, chord } = PROG[bar];
    // Bajo en negras y contratiempo
    if (beat % 2 === 0) this._note(bass, t, 0.2, 'triangle', 0.16, this.musicGain);
    // Arpegio de acorde en corcheas
    const note = chord[(step * 2) % 3] * (beat % 4 === 3 ? 2 : 1);
    this._note(note, t, 0.11, 'square', 0.045, this.musicGain);
    // Hi-hat: ruido corto, acento en contratiempos
    if (beat % 2 === 1) this._hat(t, beat === 3 || beat === 7 ? 0.05 : 0.028);
  }

  _note(freq, t, dur, type, vol, dest) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  _hat(t, vol) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    s.connect(f); f.connect(g); g.connect(this.musicGain);
    s.start(t, Math.random());
    s.stop(t + 0.06);
  }

  // ---- Helpers de efectos ----
  blip(freq, dur = 0.1, type = 'square', vol = 0.25, when = 0) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    g.connect(this.rev);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  sweep(f0, f1, dur, type = 'sawtooth', vol = 0.2) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    g.connect(this.rev);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur, type, f0, f1, vol = 0.3) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    f.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g);
    g.connect(this.master);
    g.connect(this.rev);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  // ---- Efectos ----
  rain(on) {
    this._rainPending = on;
    if (!this.ctx) return;   // sin ctx: init() aplicara el estado pendiente
    this.rainGain.gain.setTargetAtTime(on ? 0.14 : 0, this.ctx.currentTime, 0.6);
  }

  pickup() {
    this.blip(659, 0.07, 'triangle', 0.3);
    this.blip(988, 0.1, 'triangle', 0.28, 0.06);
    this.blip(1319, 0.16, 'sine', 0.22, 0.12);
  }

  coin() {
    this.blip(1568, 0.05, 'triangle', 0.2);
    this.blip(2093, 0.08, 'sine', 0.16, 0.04);
  }

  boost() {
    this.noise(0.5, 'bandpass', 350, 3200, 0.35);
    this.sweep(180, 850, 0.4, 'sawtooth', 0.16);
  }

  beep() { this.blip(523, 0.12, 'square', 0.3); }

  go() {
    this.blip(784, 0.12, 'square', 0.3);
    this.blip(1047, 0.3, 'square', 0.3, 0.1);
  }

  lap() {
    this.blip(784, 0.09, 'triangle', 0.3);
    this.blip(988, 0.09, 'triangle', 0.3, 0.08);
    this.blip(1319, 0.2, 'triangle', 0.3, 0.16);
  }

  fanfare() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.blip(f, 0.28, 'triangle', 0.3, i * 0.13));
    this.noise(0.6, 'highpass', 2000, 6000, 0.12);
  }

  horn() {
    // Bocina: doble nota cuadrada corta (rival al pasarse)
    this.blip(415, 0.16, 'square', 0.2);
    this.blip(523, 0.2, 'square', 0.18, 0.03);
  }

  thunder(vol = 1) {
    // Trueno: retumbado grave de ruido + barrido sísmico (bajo la luz del rayo)
    this.noise(1.6, 'lowpass', 320, 55, 0.5 * vol);
    this.noise(0.5, 'lowpass', 900, 120, 0.25 * vol);
    this.sweep(70, 32, 1.2, 'sine', 0.4 * vol);
  }

  thud(vol = 1) {
    // Golpe real (FLAC) si está cargado; si no, síntesis
    const names = ['golpe_fuerte_1', 'golpe_fuerte_2', 'golpe_medio_1', 'golpe_medio_2'];
    const buf = this._samples?.[names[(Math.random() * names.length) | 0]];
    if (buf) {
      const t = this.ctx.currentTime;
      const s = this.ctx.createBufferSource();
      s.buffer = buf;
      s.playbackRate.value = 0.85 + Math.random() * 0.3;
      const g = this.ctx.createGain();
      g.gain.value = 0.75 * vol;
      s.connect(g);
      g.connect(this.sampGain || this.master);
      g.connect(this.rev);
      s.start(t);
      s.stop(t + buf.duration);
      return;
    }
    this.noise(0.16, 'lowpass', 500, 90, 0.5 * vol);
    this.sweep(110, 42, 0.24, 'sine', 0.45 * vol);
  }

  banana() {
    this.sweep(950, 240, 0.45, 'sine', 0.3);
    this.blip(320, 0.14, 'square', 0.2, 0.1);
  }
}