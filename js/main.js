import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createTrack } from './track.js';
import { createSky } from './sky.js';
import { ROSTER, TRACKS } from './tracks-data.js';
import { Kart, setPaintClearcoat, disposeProceduralKart, bakeKartTemplate } from './kart.js';
import { AIDriver } from './ai.js';
import { Input } from './input.js';
import { AudioFX } from './audio.js';
import { UI, formatTime } from './ui.js';
import { Particles, SkidMarks, Birds, Fireflies, Fireworks, Ripples } from './fx.js';
import { Gauge } from './gauge.js';
import { saveBest, medalFor, addRace, getBest, getSectors, saveSectors, stats, medal } from './records.js';
import { Copa, Eliminacion, PuntosDerrape } from './modos.js';
import { todayKey, dailySpec, loadDaily, recordDaily } from './daily.js';
import { ACH, loadAch, saveAch, evalAch } from './ach.js';
import { GhostRecorder, GhostPlayer, makeGhostMesh, loadGhost, saveBestGhost } from './ghost.js';
import { createMenuFX } from './menufx.js';
import { createChevrons } from './flechas.js';
import { WEATHER, createRain, createSnow } from './weather.js';
import { TIERS, Q, setTier, detectTier, pixelRatioCap, ResolutionGovernor } from './quality.js';

const params = new URLSearchParams(location.search);
const AUTO = params.has('auto');
const TRACK_INDEX = THREE.MathUtils.clamp(parseInt(params.get('track'), 10) || 0, 0, TRACKS.length - 1);
const TRACK = TRACKS[TRACK_INDEX];
const THEME = TRACK.theme;
// ---------- Ajustes persistidos ----------
const settings = (() => {
  try { return { quality: 'auto', sound: true, track: 0, ...JSON.parse(localStorage.getItem('karts-settings') || '{}') }; }
  catch { return { quality: 'auto', sound: true, track: 0 }; }
})();
const saveSettings = () => {
  try { localStorage.setItem('karts-settings', JSON.stringify(settings)); } catch { }
};
// Clima (v1.100): los circuitos ya NO llevan clima fijo. Por defecto ALEATORIO
// (se re-tira en cada carrera) o el elegido en ajustes; 'auto' heredado = random.
settings.weather ??= 'random';
if (!WEATHER[settings.weather]) settings.weather = 'random';   // 'auto' heredado → random
const pickWeather = () => ['clear', 'rain', 'dusk', 'night', 'snow'][(Math.random() * 5) | 0];
// v1.118: ?weather= fija el clima de la sesión (reto diario) y evita el re-tirado
const WFORCE = params.get('weather');
// v1.118: ?daily=1 → carrera del reto diario (circuito/clima/vueltas fijados)
const DAILY = params.get('daily') === '1';
let WKEY = (WFORCE && WEATHER[WFORCE]) ? WFORCE : (WEATHER[settings.weather] ? settings.weather : pickWeather());
let W = WEATHER[WKEY] ?? WEATHER.clear;   // clima y hora vigentes (muta al aplicar)
// Vueltas: URL (debug) > ajuste del menú > valor del circuito
const LAPS = THREE.MathUtils.clamp(parseInt(params.get('laps'), 10) || settings.laps || TRACK.laps || 3, 1, 5);
// Nivel: automático detecta el dispositivo; 'high'/'low' fuerzan (calidad.js)
const tier = settings.quality === 'auto' ? detectTier(params)
  : (settings.quality === 'low' ? 'low' : 'high');
setTier(tier);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// ---------- Renderer / escena ----------
const ui = new UI();
const gauge = new Gauge(document.getElementById('gauge-canvas'));
const speedFx = document.getElementById('speedfx');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: document.getElementById('game'),
    antialias: Q.msaa,
    powerPreference: 'high-performance'
  });
} catch {
  ui.show('fatal', true);
  throw new Error('WebGL no disponible');
}
renderer.setPixelRatio(pixelRatioCap());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = Q.shadow > 0;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;   // imagen de película (gavacircuit)
renderer.toneMappingExposure = W.exposure ?? 1.15;
const governor = new ResolutionGovernor(renderer, { cap: pixelRatioCap(), min: Q.prMin });

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 700);

const sunDir = new THREE.Vector3(...(W.sunDir ?? [70, 110, 40])).normalize();
// El domo del cielo consume un theme ajustado por el clima
const skyTheme = {
  ...THEME,
  sky: W.sky ?? THEME.sky,
  sun: W.sunColor ?? THEME.sun,
  hemiGround: W.hemiGround ?? THEME.hemiGround,
};
const sky = createSky(scene, renderer, skyTheme, sunDir, { octaves: Q.tier === 'low' ? 2 : 4 });
scene.background = new THREE.Color(skyTheme.sky);
sky.setNight(W.night ?? 0);
sky.setCloud(W.cloud ?? 0.4, W.cloudTint ?? 0xffffff);
sky.refreshEnv();   // environment PMREM con el clima ya aplicado
scene.fog = new THREE.Fog(
  W.fogColor ?? sky.horizon.getHex(),
  W.fogNear ?? 150,
  W.fogFar ?? Q.fogFar
);

const hemi = new THREE.HemisphereLight(skyTheme.sky, skyTheme.hemiGround ?? 0x3e7a46, W.hemiInt ?? 0.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight(W.sunColor ?? THEME.sun ?? 0xfff2d6, W.sunInt ?? 2.4);
sun.position.copy(sunDir).multiplyScalar(160);
sun.castShadow = Q.shadow > 0;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
sun.shadow.camera.left = -Q.shadowRange;
sun.shadow.camera.right = Q.shadowRange;
sun.shadow.camera.top = Q.shadowRange;
sun.shadow.camera.bottom = -Q.shadowRange;
// Sol bajo (atardecer): sombras muy alargadas, frustum mas ancho para no cortarlas
if (W.wideShadow) {
  const r = Q.shadowRange * W.wideShadow;
  sun.shadow.camera.left = -r;
  sun.shadow.camera.right = r;
  sun.shadow.camera.top = r;
  sun.shadow.camera.bottom = -r;
  sun.shadow.camera.updateProjectionMatrix();
}

// ---------- Post-proceso (tier alto/medio): bloom + gradación ----------
// Bloom sutil para sol, llamas de turbo y pilotos; gradación con viñeta y saturación.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.30 }, uSat: { value: 1.12 }, uSpeed: { value: 0 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uVig;
    uniform float uSat;
    uniform float uSpeed;
    varying vec2 vUv;
    void main() {
      // Aberración cromática radial: crece con la velocidad (sensación de empuje)
      vec2 dv = vUv - 0.5;
      float ca = uSpeed * 0.0045;
      vec3 c;
      c.r = texture2D(tDiffuse, vUv + dv * ca).r;
      c.g = texture2D(tDiffuse, vUv).g;
      c.b = texture2D(tDiffuse, vUv - dv * ca).b;
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - smoothstep(0.42, 0.86, d) * uVig;
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      gl_FragColor = vec4(c, 1.0);
    }`,
};
let composer = null, bloomPass = null, gradePass = null;
const BLOOM_BASE = 0.34;
// Bloom según clima: la noche/atardecer lucen luces y bloom; la lluvia apaga.
// Función pura: lista para clima dinámico si algún día se cambia en runtime
function computeBloomBase(w) {
  if ((w.night ?? 0) >= 0.6) return 0.5;
  if ((w.night ?? 0) >= 0.15) return 0.42;
  if (w.rain) return 0.3;
  return BLOOM_BASE;
}
const bloomBase = computeBloomBase(W);
if (Q.tier !== 'low') {
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    if (Q.tier === 'high') {
      // Bloom solo en tier de referencia: los tier medio (Intel/iGPU) no pagan mips extra
      bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), bloomBase, 0.5, 0.85);
      composer.addPass(bloomPass);
    }
    gradePass = new ShaderPass(GradeShader);
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());
    // MSAA dentro del composer (el antialias del contexto no cubre los targets
    // de post-proceso): 4x en tier alto, WebGL2
    if (Q.tier === 'high' && renderer.capabilities.isWebGL2) {
      composer.renderTarget1.samples = 4;
      composer.renderTarget2.samples = 4;
    }
  } catch { composer = null; bloomPass = null; gradePass = null; }
}
const renderFrame = () => { if (composer) composer.render(); else renderer.render(scene, camera); };
sun.shadow.camera.far = 420;
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

// ---------- Mundo ----------
const track = createTrack(scene, Q.tier, TRACK, WKEY);
track.setWet(W.rain);
ui.setTrack(track);
// Volumen de lluvia alrededor del jugador (count segun tier); se crea SIEMPRE
// y se conmuta con el clima (v1.100: clima aleatorio/elegible sin recargar)
const rainFX = createRain(scene, Q.tier === 'high' ? 900 : Q.tier === 'medium' ? 450 : 200);
rainFX.points.visible = !!W.rain;
// v1.122: copos de nieve (se conmutan como la lluvia; menos partículas)
const snowFX = createSnow(scene, Q.tier === 'high' ? 700 : Q.tier === 'medium' ? 380 : 160);
snowFX.points.visible = !!W.snow;
// Laca clearcoat en las pinturas solo en tier alto (GPU de referencia)
setPaintClearcoat(Q.tier === 'high');
// Bandada de aves lejanas (se oculta con lluvia); de noche, silueta más clara
const birds = new Birds(scene, 10, (W.night ?? 0) >= 0.5 ? 0x6b7686 : 0x2a2f3a);
birds.mesh.visible = !W.rain && !W.snow;
// Tormenta: destellos de relámpago (luz direccional breve, doble pulso)
let storm = !!W.storm;
const boltLight = new THREE.DirectionalLight(0xdfe9ff, 0);
scene.add(boltLight, boltLight.target);
let boltT = 2.5 + Math.random() * 4, bolt = 0;
// Luciérnagas y fuegos de resultados: siempre creados, se conmutan de noche
const fireflies = new Fireflies(scene, 40);
fireflies.points.visible = (W.night ?? 0) >= 0.6;
const fireworks = new Fireworks(scene);
// Ondas de lluvia en el asfalto mojado (mismo gate que las gotas)
const ripples = new Ripples(scene);
ripples.mesh.visible = !!W.rain;
// Gotas en la "lente" (overlay 2D) bajo la lluvia: salpicaduras fijas y
// chorreones que resbalan; barato (canvas DOM) y muy arcade
let lensFX = null;
{
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:4;opacity:.8';
  if (!W.rain) cv.style.display = 'none';   // se conmuta con el clima (v1.100)
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 1.5);   // clamp: lente 2D barata
  const size = () => {
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);   // coords en CSS px
  };
  size();
  addEventListener('resize', size);
  lensFX = {
    cv, g, dirty: false,
    splat: Array.from({ length: 30 }, () => ({
      x: Math.random(), y: Math.random(), r: 0.8 + Math.random() * 2.4,
    })),
    slides: [],
    spawnT: 0.4,
  };
}

// Líneas de velocidad radiales (overlay 2D) al ir al límite o con turbo:
// intensifican la sensación de velocidad; cualquier circuito, muy barato
let speedFX = null;
{
  const cv = document.createElement('canvas');
  cv.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:3;opacity:.9';
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  const size = () => {
    cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size();
  addEventListener('resize', size);
  // Rayos persistentes (semilla fija): sin parpadeo ruido por frame (revisor v1.40)
  speedFX = {
    cv, g, dirty: false, t: 0, vigOn: false,
    vig: document.getElementById('vig'),
    rays: Array.from({ length: 26 }, () => ({
      a: Math.random() * Math.PI * 2, ph: Math.random() * 6.28, sp: 2 + Math.random() * 3,
      r: 0.42 + Math.random() * 0.08, len: 0.14 + Math.random() * 0.26,
      al: 0.14 + Math.random() * 0.22, w: 1.2 + Math.random() * 1.6,
    })),
  };
}

// T = intensidad (0 oculto): turbo → 1; velocidad alta → rampa 24..33 m/s
function updateSpeedFX(dt, active) {
  if (!speedFX) return;
  const { cv, g } = speedFX;
  const target = !active ? 0 : (player.boostTimer > 0 ? 1
    : player.inDraft ? 0.55   // rebufo: rayos de viento medios sin turbo
    : Math.max(0, Math.min(1, (player.speed - 24) / 9)));
  speedFX.t += (target - speedFX.t) * Math.min(1, 8 * dt);   // fundido suave
  const t = speedFX.t;
  const vigOn = t > (speedFX.vigOn ? 0.22 : 0.3);   // histéresis: sin conmutación en el umbral
  if (vigOn !== speedFX.vigOn) {
    speedFX.vigOn = vigOn;
    speedFX.vig.classList.toggle('on', vigOn);
  }
  if (t <= 0.04) {
    if (speedFX.dirty) { g.clearRect(0, 0, innerWidth, innerHeight); speedFX.dirty = false; }
    speedFX.t = 0;
    return;
  }
  g.clearRect(0, 0, innerWidth, innerHeight);
  const cx = innerWidth / 2, cy = innerHeight / 2;
  const base = Math.min(innerWidth, innerHeight);
  g.lineCap = 'round';
  for (const s of speedFX.rays) {
    // r0 ≥ 0.42·min(w,h): nunca sobre el kart central (revisor v1.40)
    const r0 = base * s.r;
    const len = base * s.len * (0.5 + 0.5 * t);
    const tw = 0.55 + 0.45 * Math.sin(s.ph + elapsed * s.sp);  // titilar continuo
    g.strokeStyle = 'rgba(245,248,255,' + (s.al * tw * t) + ')';
    g.lineWidth = s.w;
    const ca = Math.cos(s.a), sa = Math.sin(s.a);
    g.beginPath();
    g.moveTo(cx + ca * r0, cy + sa * r0);
    g.lineTo(cx + ca * (r0 + len), cy + sa * (r0 + len));
    g.stroke();
  }
  speedFX.dirty = true;
}

// Gotas de la lente: salpicaduras fijas + chorreones que resbalan dejando estela
function updateLens(dt, active) {
  if (!lensFX) return;
  const { cv, g } = lensFX;
  if (!active) {
    // limpiar solo en la transición activo→inactivo (canvas ya vacío: no-op)
    if (lensFX.dirty) { g.clearRect(0, 0, innerWidth, innerHeight); lensFX.dirty = false; }
    return;
  }
  g.clearRect(0, 0, innerWidth, innerHeight);
  g.fillStyle = 'rgba(205,222,240,0.30)';
  for (const s of lensFX.splat) {
    g.beginPath();
    g.arc(s.x * innerWidth, s.y * innerHeight, s.r, 0, Math.PI * 2);
    g.fill();
  }
  lensFX.spawnT -= dt;
  if (lensFX.spawnT <= 0 && lensFX.slides.length < 10) {
    lensFX.spawnT = 0.5 + Math.random() * 0.9;
    lensFX.slides.push({
      x: Math.random(), y: Math.random() * 0.4, v: 0.05,
      r: 2.2 + Math.random() * 2.6, wob: Math.random() * 6,
    });
  }
  for (let i = lensFX.slides.length - 1; i >= 0; i--) {
    const s = lensFX.slides[i];
    s.v = Math.min(0.5, s.v + dt * 0.5);
    s.y += s.v * dt;
    s.x += Math.sin(elapsed * 3 + s.wob) * dt * 0.008;
    if (s.y > 1.05) { lensFX.slides.splice(i, 1); continue; }
    const px = s.x * innerWidth, py = s.y * innerHeight;
    g.strokeStyle = 'rgba(205,222,240,0.16)';
    g.lineWidth = s.r * 0.9;
    g.beginPath();
    g.moveTo(px, py - s.v * innerHeight * 0.12);
    g.lineTo(px, py);
    g.stroke();
    g.fillStyle = 'rgba(215,230,245,0.5)';
    g.beginPath();
    g.ellipse(px, py, s.r * 0.8, s.r * 1.15, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.arc(px - s.r * 0.25, py - s.r * 0.3, s.r * 0.28, 0, Math.PI * 2);
    g.fill();
  }
  lensFX.dirty = true;
}
// Faros delanteros (noche): spotlight real que ilumina el asfalto por delante
// del jugador (los conos aditivos de los karts solo son visuales)
let headlight = null;
{
  headlight = new THREE.SpotLight(0xffe9c0, 20, 42, 0.46, 0.55, 0.9);
  headlight.visible = (W.night ?? 0) >= 0.6;   // se conmuta con el clima (v1.100)
  scene.add(headlight, headlight.target);
}

// Aplica un clima en caliente (v1.100): luces, cielo, niebla, exposición,
// asfalto mojado, fauna/FX y agarre de los karts. Sin recargar la página.
function applyWeather(ws) {
  WKEY = ws;
  W = WEATHER[ws] ?? WEATHER.clear;
  const night = W.night ?? 0;
  renderer.toneMappingExposure = W.exposure ?? 1.15;
  sunDir.set(...(W.sunDir ?? [70, 110, 40])).normalize();
  sun.color.set(W.sunColor ?? THEME.sun ?? 0xfff2d6);
  sun.intensity = W.sunInt ?? 2.4;
  const sr = Q.shadowRange * (W.wideShadow ?? 1);
  sun.shadow.camera.left = -sr; sun.shadow.camera.right = sr;
  sun.shadow.camera.top = sr; sun.shadow.camera.bottom = sr;
  sun.shadow.camera.updateProjectionMatrix();
  hemi.color.set(W.sky ?? THEME.sky);
  hemi.groundColor.set(W.hemiGround ?? THEME.hemiGround ?? 0x3e7a46);
  hemi.intensity = W.hemiInt ?? 0.5;
  scene.background.set(W.sky ?? THEME.sky);
  sky.setColors(W.sky ?? THEME.sky, W.sunColor ?? THEME.sun, W.hemiGround ?? THEME.hemiGround);
  sky.setSunDir(sunDir);
  sky.setNight(night);
  sky.setCloud(W.cloud ?? 0.4, W.cloudTint ?? 0xffffff);
  sky.refreshEnv();   // PMREM con el clima ya aplicado
  scene.fog.color.set(W.fogColor ?? sky.horizon.getHex());
  scene.fog.near = W.fogNear ?? 150;
  track.setWet(!!W.rain);
  rainFX.points.visible = !!W.rain;
  snowFX.points.visible = !!W.snow;
  ripples.mesh.visible = !!W.rain;
  birds.mesh.visible = !W.rain && !W.snow;
  birds.mesh.material.color.set(night >= 0.5 ? 0x6b7686 : 0x2a2f3a);
  fireflies.points.visible = night >= 0.6;
  if (track.night) track.night.visible = night >= 0.6;   // postes, neón, luciérnagas de pista
  if (lensFX) lensFX.cv.style.display = W.rain ? '' : 'none';
  headlight.visible = night >= 0.6;
  storm = !!W.storm;
  for (const k of karts) { k.grip = W.grip ?? 1; k.lightsOn = !!W.lights; }
}

const karts = ROSTER.map((r, i) => {
  const kart = new Kart(r.body, i === 0, r.accent, r.lPlate, r.name, r.stats);
  kart.colorCss = '#' + r.body.toString(16).padStart(6, '0');
  kart.bindTrack(track);
  scene.add(kart.parts.group);
  return kart;
});
// Estelas de boost ELIMINADAS (v1.80, petición del usuario): invaden entre
// coches al arrancar. El boost se sigue leyendo con la llama del kart.
// __dbg.trails se conserva (vacío) para no romper tests.
const trails = [];
const driverMap = new Map();
// Dificultad: skill de la IA, goma elástica asimétrica (catch-up/catch-down),
// precisión de línea, agresividad de frenada y frecuencia de objetos
const DIFF = {
  facil:   { skill: 0.80, up: 0.08, dn: 0.18, wander: 3.4, brake: -0.35, itemCd: [2.5, 5.5] },
  normal:  { skill: 0.97, up: 0.15, dn: 0.10, wander: 2.2, brake: -0.55, itemCd: [1.5, 4.0] },
  dificil: { skill: 1.10, up: 0.28, dn: 0.04, wander: 0.9, brake: -0.85, itemCd: [0.8, 2.2] }
};
const diff = DIFF[settings.difficulty] || DIFF.normal;
let playerIdx = THREE.MathUtils.clamp(settings.driver ?? 0, 0, karts.length - 1);
let player = karts[playerIdx];
karts.forEach((k, i) => {
  const drv = new AIDriver(k, undefined, ROSTER[i].skill * diff.skill, diff);
  driverMap.set(k, drv);
});
// El piloto automático de pruebas (auto=1) usa un skill base FIJO: así las
// pruebas miden la dificultad real de la IA, no una escala que se cancela
driverMap.get(player).skill = ROSTER[playerIdx].skill;

// Halo del kart del jugador: anillo aditivo en el suelo (color del piloto)
// para identificar tu coche de un vistazo entre los 8
const playerHalo = new THREE.Mesh(
  new THREE.RingGeometry(1.35, 1.72, 32),
  new THREE.MeshBasicMaterial({
    // mezclado con blanco: pilotos oscuros (Ivan #7a5230) apenas se leían
    color: new THREE.Color(player.colorCss).lerp(new THREE.Color(0xffffff), 0.35),
    transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  })
);
playerHalo.rotation.x = -Math.PI / 2;
scene.add(playerHalo);
const haloBase = playerHalo.material.color.clone();
const haloDraft = new THREE.Color(0x7fd8ff);

// ---------- Showroom del menú (v1.102): carrusel 3D de pilotos ----------
// Los 8 karts se alinean en un anillo sobre un disco-escenario asentado en
// el infield; el del frente (cámara) se agranda y el aro tiñe con su color.
// Deslizar gira el anillo (vista previa al vivo); tocar un kart lo elige.
const SHOW_R = 6.4;
const SHOW_STEP = (Math.PI * 2) / karts.length;
const STAGE_Y = (() => { const h = track.heightAt?.(0, 0); return Number.isFinite(h) ? h : 0; })();
const stage = new THREE.Group();
const stageDisc = new THREE.Mesh(
  new THREE.CylinderGeometry(9.6, 10.3, 0.6, 64),
  new THREE.MeshStandardMaterial({ color: 0x151b2b, roughness: 0.5, metalness: 0.45 })
);
stageDisc.position.y = STAGE_Y + 0.02;
stageDisc.receiveShadow = true;
const stageRim = new THREE.Mesh(
  new THREE.TorusGeometry(9.55, 0.1, 10, 80),
  new THREE.MeshBasicMaterial({ color: 0xffd54d, toneMapped: false })
);
stageRim.rotation.x = -Math.PI / 2;
stageRim.position.y = STAGE_Y + 0.34;
stage.add(stageDisc, stageRim);
scene.add(stage);
// arranca con el piloto guardado al frente (no lo pisa el primer frame)
let showAngle = -playerIdx * SHOW_STEP, showTarget = showAngle, showDrag = null, showT = 0;
const showIdx = () => {
  const n = karts.length;
  return ((Math.round(-showAngle / SHOW_STEP) % n) + n) % n;
};
// Girar el anillo hasta llevar `idx` al frente por el camino más corto
const showSnapTo = (idx) => {
  let d = (-idx * SHOW_STEP - showAngle) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  showTarget = showAngle + d;
};
const _rimCol = new THREE.Color();
const _rimMix = new THREE.Color(0xffffff);
let _showSel = -1;
function showLayout(dt) {
  if (!showDrag) showAngle += (showTarget - showAngle) * (1 - Math.exp(-9 * dt));
  const sel = showIdx();
  for (let i = 0; i < karts.length; i++) {
    const g = karts[i].parts.group;
    const th = showAngle + i * SHOW_STEP;
    g.position.set(Math.sin(th) * SHOW_R, STAGE_Y + 0.32, Math.cos(th) * SHOW_R);
    g.rotation.y = th;
    g.visible = i === sel;   // v1.103: solo el kart grande del carrusel
    if (i === sel) {
      if (sel !== _showSel) g.scale.setScalar(0.6);   // pop de entrada
      g.scale.setScalar(g.scale.x + (1.5 - g.scale.x) * (1 - Math.exp(-8 * dt)));
    }
  }
  _showSel = sel;
  _rimCol.set(karts[sel].colorCss).lerp(_rimMix, 0.25);
  stageRim.material.color.copy(_rimCol);
  return sel;
}

// Etiquetas de nombre: identifican a los rivales en carrera (fundido por
// distancia, ocultas en TT y fuera de race/count)
const nameTags = karts.map((k) => {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, opacity: 0, toneMapped: false,
  }));
  sp.scale.set(2.3, 0.58, 1);
  sp.visible = false;
  scene.add(sp);
  // Emote (💫 al girar, 💨 en rebufo): se repinta el canvas solo al cambiar
  sp.userData.emote = null;
  sp.userData.redraw = (emote) => {
    g.clearRect(0, 0, 256, 64);
    g.font = '800 36px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 7; g.strokeStyle = 'rgba(8,10,18,.9)';
    g.strokeText(k.name, emote ? 112 : 128, 34);
    g.fillStyle = k.colorCss;
    g.fillText(k.name, emote ? 112 : 128, 34);
    if (emote) {
      g.font = '34px system-ui, sans-serif';
      g.textAlign = 'left';
      g.lineWidth = 6;
      g.strokeText(emote, 196, 34);
      g.fillText(emote, 196, 34);
    }
    tex.needsUpdate = true;
  };
  sp.userData.redraw(null);
  return sp;
});

// Emote del jugador: sprite propio sobre su kart (🎉😡👋… al pulsar E / 💬)
const EMOTES = ['🎉', '😡', '👋', '🔥', '😱', '🏁', '💖'];
let emoteIdx = -1, emoteUntil = 0;
const playerEmote = (() => {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const g = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false, toneMapped: false,
  }));
  sp.scale.set(1.15, 1.15, 1);
  sp.visible = false;
  scene.add(sp);
  return {
    sp,
    show(emoji, until) {
      g.clearRect(0, 0, 128, 128);
      g.font = '96px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(emoji, 64, 70);
      tex.needsUpdate = true;
      sp.visible = true;
      emoteUntil = until;
    },
  };
})();
function playerEmoteNow() {
  emoteIdx = (emoteIdx + 1) % EMOTES.length;
  playerEmote.show(EMOTES[emoteIdx], elapsed + 1.6);
  audio.blip(740, 0.09, 'triangle', 0.3);
  audio.blip(988, 0.12, 'triangle', 0.3, 0.1);
}
const setEmote = (i, emote) => {
  const sp = nameTags[i];
  if (sp.userData.emote === emote) return;
  sp.userData.emote = emote;
  sp.userData.redraw(emote);
};

// Rampas de turbo: chevrones aditivos sobre la calzada; cruzarlas da empuje
// al jugador (recompensa arcade al estilo Mario Kart)
const padTex = (() => {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(130,225,255,.95)';
  g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
  g.shadowColor = 'rgba(80,190,255,.8)'; g.shadowBlur = 10;
  for (let i = 0; i < 3; i++) {
    const y = 52 + i * 68;
    g.beginPath();
    g.moveTo(26, y + 36); g.lineTo(64, y); g.lineTo(102, y + 36);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const pads = [];
{
  const n = 6;
  for (let i = 0; i < n; i++) {
    const si = Math.floor(track.N * (i + 0.5) / n);
    const h = track.headingOf(track.tan[si]);
    // chevrones apuntando al sentido de marcha: tras rotX(-90°) la púa de la
    // textura va a −z; rotY(h+π) alinea −z con el forward (sin h, cos h)
    const geo = new THREE.PlaneGeometry(3.4, 5.6);
    geo.rotateX(-Math.PI / 2);
    geo.rotateY(h + Math.PI);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      map: padTex, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.6,
    }));
    mesh.position.set(track.pts[si].x, track.pts[si].y + 0.05, track.pts[si].z);
    scene.add(mesh);
    pads.push({ x: track.pts[si].x, z: track.pts[si].z, mesh, cd: 0, flash: 0 });
  }
}

// ---------- Objetos (cajas) y bananas ----------
// Cajas estilo arcade: cubo translúcido con "?", núcleo brillante, halo aditivo,
// flotación y pop-in al reaparecer
function questionTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,166,32,.5)';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,236,170,.95)';
  g.lineWidth = 7;
  g.strokeRect(5, 5, 118, 118);
  g.fillStyle = '#fff8e6';
  g.font = '900 84px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(120,60,0,.65)';
  g.shadowBlur = 9;
  g.fillText('?', 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,214,96,.8)');
  rg.addColorStop(0.5, 'rgba(255,170,40,.25)');
  rg.addColorStop(1, 'rgba(255,170,40,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const boxMat = new THREE.MeshLambertMaterial({
  map: questionTexture(), transparent: true, opacity: 0.95,
  emissive: 0x7a4a00, emissiveIntensity: 0.6, depthWrite: false,
});
const boxGeo = new THREE.BoxGeometry(1.75, 1.75, 1.75);
const coreGeo = new THREE.OctahedronGeometry(0.52, 0);
const coreMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
const glowMat = new THREE.SpriteMaterial({
  map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const itemBoxes = track.itemSpots.map((s, i) => {
  const grp = new THREE.Group();
  const mesh = new THREE.Mesh(boxGeo, boxMat);
  const core = new THREE.Mesh(coreGeo, coreMat);
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(4.8);
  grp.add(mesh, core, glow);
  grp.position.set(s.x, s.y + 1.15, s.z);
  scene.add(grp);
  return { grp, mesh, core, x: s.x, z: s.z, y: s.y, taken: false, respawnAt: 0, popAt: -10, phase: i * 1.7 };
});

// ---------- Monedas estilo MK8: +1% de velocidad tope cada una (máx. 10) ----------
// Filas transversales repartidas por la pista; reaparecen a los 8 s
const coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 14);
coinGeo.rotateX(Math.PI / 2);   // disco de pie, gira sobre su eje vertical
const coinMat = new THREE.MeshLambertMaterial({ color: 0xffd24a, emissive: 0x7a5c00 });
const coins = (() => {
  const spots = [];
  const pats = [[0], [-2.6, 2.6], [0, -3.4, 3.4]];
  const step = Math.max(8, Math.floor(track.N / 18));
  let row = 0;
  for (let si = 10; si < track.N; si += step) {
    const p = track.pts[si], n = track.nrm[si];
    for (const o of pats[row % pats.length]) spots.push({ x: p.x + n.x * o, z: p.z + n.z * o, y: p.y });
    row++;
  }
  return spots.map((s, i) => {
    const mesh = new THREE.Mesh(coinGeo, coinMat);
    const grp = new THREE.Group();
    grp.add(mesh);
    grp.position.set(s.x, s.y + 0.72, s.z);
    scene.add(grp);
    return { grp, mesh, x: s.x, z: s.z, y: s.y, taken: false, respawnAt: 0, active: true, phase: i * 0.9 };
  });
})();

const bananaGeo = new THREE.SphereGeometry(0.55, 8, 6);
const bananaMat = new THREE.MeshLambertMaterial({ color: 0xf7d117 });
const bananas = [];
// Colores del rastro arcoíris de la estrella (fuera del bucle caliente)
const STAR_COLS = [0xff5252, 0xffd54d, 0x4ade80, 0x60a5fa, 0xf472b6];

function spawnBanana(kart) {
  const x = kart.pos.x - Math.sin(kart.heading) * 2.6;
  const z = kart.pos.z - Math.cos(kart.heading) * 2.6;
  const mesh = new THREE.Mesh(bananaGeo, bananaMat);
  mesh.scale.y = 0.5;
  mesh.position.set(x, track.heightAt(x, z) + 0.3, z);
  scene.add(mesh);
  bananas.push({ mesh, x, z, owner: kart, born: raceTime });
}

function removeBanana(b) {
  scene.remove(b.mesh);
  bananas.splice(bananas.indexOf(b), 1);
}

// ---------- Concha: misil que persigue al kart más cercano de delante ----------
const shellGeo = new THREE.SphereGeometry(0.45, 10, 8);
const shellMat = new THREE.MeshLambertMaterial({ color: 0x2f6bff, emissive: 0x16346e });
const shells = [];

function fireShell(kart) {
  const mesh = new THREE.Mesh(shellGeo, shellMat);
  const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
  mesh.position.set(kart.pos.x + fx * 2.2, track.heightAt(kart.pos.x + fx * 2.2, kart.pos.z + fz * 2.2) + 0.6, kart.pos.z + fz * 2.2);
  scene.add(mesh);
  shells.push({ mesh, x: mesh.position.x, z: mesh.position.z, owner: kart, target: null, born: raceTime, life: 4.5 });
}

function useItem(kart) {
  if (!kart.item) return;
  const it = kart.item;
  if (it === 'turbo') {
    kart.boostTimer = Math.max(kart.boostTimer, 1.7);
    if (kart.isPlayer) { audio.boost(); ui.toast('🚀 ¡TURBO!'); }
  } else if (it === 'turbo3') {
    kart.tripleLeft = 3;
    kart.boostTimer = Math.max(kart.boostTimer, 1.2);
    if (kart.isPlayer) { audio.boost(); ui.toast('🚀×3 ¡TRIPLE!'); }
  } else if (it === 'rayo') {
    for (const o of karts) {
      if (o === kart || o.finished) continue;
      if (o.shieldT > 0) { o.shieldT = 0; o.shieldMesh.visible = false; continue; }
      if (o.starT > 0) continue;   // la estrella no se frena con rayo
      o.slowT = 3.2;
    }
    audio.boost();
    if (kart.isPlayer) ui.toast('⚡ ¡RAYO!');
  } else if (it === 'escudo') {
    kart.shieldT = 1; // se guarda hasta bloquear un golpe
    kart.shieldMesh.visible = true;
    if (kart.isPlayer) ui.toast('🛡️ ESCUDO');
  } else if (it === 'estrella') {
    kart.starT = 3.5;
    if (kart.isPlayer) { audio.fanfare(); ui.toast('⭐ ¡IMBATIBLE!'); }
  } else if (it === 'concha') {
    fireShell(kart);
    if (kart.isPlayer) { audio.sweep(280, 820, 0.22, 'square', 0.22); ui.toast('🔵 ¡CONCHA!'); }
  } else {
    spawnBanana(kart);
  }
  kart.item = null;
  if (kart.isPlayer) ui.item(null);
}

// ---------- Partículas (humo, polvo, chispas) — solo calidad alta ----------
const particles = Q.particles ? new Particles(scene) : null;
// Marcas de derrape en asfalto (baratas en todos los tiers: una sola malla instanciada)
const skids = new SkidMarks(scene, 720);
// Flechas de curva (balizas): solo en decoraciones altas
const chevrons = Q.decor === 'high' ? createChevrons(track) : null;
if (chevrons) scene.add(chevrons.mesh);

function kartFx(kart, dt) {
  // reset ANTES del gate: un re-derrape dentro de la ventana de 55 ms
  // no debe perder la ráfaga de humo
  if (!kart.drifting) kart._wasDrift = false;
  kart._fxAcc = (kart._fxAcc || 0) + dt;
  if (kart._fxAcc < 0.055) return;
  kart._fxAcc = 0;
  const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
  const rx = Math.cos(kart.heading), rz = -Math.sin(kart.heading);
  if (kart.drifting && Math.abs(kart.speed) > 4) {
    // ráfaga de humo al INICIAR el derrape (chirridera de neumático)
    if (!kart._wasDrift && particles) {
      for (const side of [-0.8, 0.8]) {
        particles.emit(kart.pos.x - fx * 1.05 + rx * side, 0.25, kart.pos.z - fz * 1.05 + rz * side,
          5, 0xe8e4dc, { spread: 2.4, up: 2.0, life: 1.0, grav: 1.6 });
      }
    }
    kart._wasDrift = true;
    if (particles) {
      const x = kart.pos.x - fx * 1.05 + rx * 0.8;
      const z = kart.pos.z - fz * 1.05 + rz * 0.8;
      particles.emit(x, 0.25, z, 2, 0xd8d4cc, { spread: 1.6, up: 1.4, life: 0.75, grav: 2.5 });
    }
    // marca de neumático cada ~1.2 m recorridos (sin spam por frame)
    const lm = kart._skidAt;
    if (!lm || Math.hypot(kart.pos.x - lm.x, kart.pos.z - lm.z) > 1.2) {
      skids.add(kart.pos.x - fx * 1.05, kart.pos.z - fz * 1.05, kart.heading, kart.pos.y);
      kart._skidAt = { x: kart.pos.x, z: kart.pos.z };
    }
    // Chispas de carga del turbo: naranjas desde el umbral mini, azules en
    // el tramo "supers" (charge/1.3 del HUD), escupe desde los tubos de escape
    if (kart.charge > 0.45 && particles && Math.random() < 0.55) {
      const superT = kart.charge > 1.05;
      for (const side of superT ? [-0.28, 0.28] : [0]) {
        particles.emit(kart.pos.x - fx * 1.1 + rx * side, 0.72,
          kart.pos.z - fz * 1.1 + rz * side, 1,
          superT ? 0x6fc9ff : 0xffa63e, { spread: 1.4, up: 1.6, life: 0.3, grav: 5 });
      }
    }
  } else if (kart.offTrack && Math.abs(kart.speed) > 6 && particles) {
    for (const side of [-0.8, 0.8]) {
      const x = kart.pos.x - fx * 1.05 + rx * side;
      const z = kart.pos.z - fz * 1.05 + rz * side;
      particles.emit(x, 0.2, z, 2, THEME.dust ?? 0x9c8a6a, { spread: 1.8, up: 1.6, life: 0.6, grav: 4 });
    }
  }
  // Rebufo: aire succión tras el kart (hilos cian cortos, sin gravedad casi)
  if (kart.inDraft && Math.abs(kart.speed) > 8 && particles) {
    for (const side of [-0.45, 0.45]) {
      particles.emit(kart.pos.x - fx * 1.35 + rx * side, 0.55,
        kart.pos.z - fz * 1.35 + rz * side, 1, 0xbfe8ff,
        { spread: 1.1, up: 0.5, life: 0.38, grav: 0.4 });
    }
  }
  // Salpicadura de ruedas sobre asfalto mojado (independiente del derrape:
  // en mojado también salpica mientras derrapas)
  if (track.wet && !kart.offTrack && Math.abs(kart.speed) > 8 && particles && Math.random() < 0.45) {
    for (const side of [-0.75, 0.75]) {
      const x = kart.pos.x - fx * 0.9 + rx * side;
      const z = kart.pos.z - fz * 0.9 + rz * side;
      particles.emit(x, 0.12, z, 2, 0xb8cfe0, { spread: 1.2, up: 2.0, life: 0.45, grav: 7 });
    }
  }
}

// ---------- Audio / input ----------
const audio = new AudioFX();
audio.enabled = settings.sound;
audio.setMaster(settings.vol ?? 0.8);
audio.setMusic(settings.music ?? 0.55);
const input = new Input();
if (isTouch) input.bindTouch(ui);
addEventListener('pointerdown', () => { audio.init(); audio.resume(); }, { once: true });

// ---------- Estado de la carrera ----------
let state = 'menu';      // menu | count | race | results
let paused = false;
let raceTime = 0;
let leaderT = 0;         // throttling del tablón LED
let fwT = 0;             // throttling de fuegos artificiales de resultados
let rippleT = 0;         // spawn de ondas de lluvia
let revT = 0;            // reves de motor en la parrilla (cuenta atrás)
let countdown = 0;
let lastCountText = '';
let finishDelay = -1;
let finishPending = false;   // hay un final en curso que debe mostrar resultados
const FIN_SCALE = 0.35;      // escala de cámara lenta del cinematic de meta
let finA = 0;   // ángulo de la órbita cinematográfica de meta
// Dispara el cinematic: finishDelay en SEGUNDOS REALES (el dt de updateRace
// viene escalado, por eso el flag y el descuento en animate con dt crudo)
const armFinish = (s) => { finishDelay = s; finishPending = true; };
let menuAngle = 0.6;
let countAngle = 0;   // órbita cinematográfica de la cuenta atrás
let prevPos = 0;
let elapsed = 0;       // tiempo global para animar decorados
let shakeT = 0;        // sacudida de cámara tras golpes
let camRoll = 0;       // v1.117: inclinación de cámara al girar/derrapar
let bloomPulse = 0;    // v1.117: pulso de bloom al soltar el mini-turbo
let driftT = 0;        // segundos de derrape continuo (combo de monedas)
let hornCd = 0;        // cooldown global de bocinas de rival
let lapStart = 0;      // inicio de la vuelta actual (cronómetro)
let confetti = null;   // confeti del finish
let camMode = settings.cam ?? 0;   // 0 cerca, 1 lejos, 2 cabina (V / botón táctil 📷); persistido

// Modos de juego (lógica pura en js/modos.js)
let mode = 'carrera';        // carrera | copa | elim | derrape
let copa = null;             // instance de Copa (persistida en localStorage)
let elim = null;             // instance de Eliminacion
let driftPts = null;         // instance de PuntosDerrape
let driftBest = 1;           // mejor multiplicador alcanzado (para resultados)
let elimWarned = false;      // aviso de "último" ya mostrado esta carrera

// Tiempos por sector: thirds de la vuelta, delta vs. mejores guardados
let sectorIdx = 0;           // 0..2 sector en curso
let sectorStart = 0;         // raceTime al empezar el sector
let sectorSplits = [0, 0, 0];
let bestSectors = null;      // mejores sectores del circuito (array 3 | null)
let chipTimer = null;

function showSectorChip(delta, label) {
  const el = document.getElementById('sector-chip');
  if (!el) return;
  el.textContent = delta == null ? `${label} ${sectorLast.toFixed(2)}` :
    `${label} ${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)}`;
  el.className = delta == null ? '' : (delta <= 0 ? 'good' : 'bad');
  el.classList.remove('hidden');
  clearTimeout(chipTimer);
  chipTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}
let sectorLast = 0;

// Fantasma de la mejor vuelta (grabación + reproducción)
let ghostRec = null;    // GhostRecorder de la vuelta en curso
let ghost = null;       // GhostPlayer de la mejor vuelta (null si no hay)
let ghostMesh = null;   // mesh semitransparente (se crea una vez)
let ghostT = 0;         // reloj de la vuelta para grabar/reproducir
let ghostAhead = 0;     // 1: fantasma delante, -1: jugador delante, 0: lejos
let ghostToastCd = 0;   // cooldown de los avisos de pase

function placeGrid() {
  for (let k = 0; k < karts.length; k++) {
    const idx = (track.N - 6 - k * 3 + track.N) % track.N;
    const lat = (k % 2 ? -3.5 : 3.5);
    const p = track.pts[idx], n = track.nrm[idx];
    const kart = karts[k];
    kart._totalLaps = LAPS;
    kart._raceTime = 0;
    kart.reset(new THREE.Vector3(p.x + n.x * lat, p.y, p.z + n.z * lat), track.headingOf(track.tan[idx]), idx);
    kart.parts.group.scale.setScalar(1);   // el showroom agranda al elegido
    kart.parts.group.visible = true;       // el menú oculta los no elegidos
    // Clima: agarre (lluvia resbala) y faros encendidos
    kart.grip = W.grip ?? 1;
    kart.lightsOn = !!W.lights;
  }
}

function startRace() {
  // Clima aleatorio: se re-tira en CADA carrera (distinto del anterior),
  // salvo clima forzado por URL (reto diario)
  if (settings.weather === 'random' && !WFORCE) {
    let ws = WKEY;
    while (ws === WKEY) ws = pickWeather();
    applyWeather(ws);
    ui.toast('🎲 Clima: ' + W.label);
  }
  menuFX.setVisible(false);
  stage.visible = false;          // el escenario 3D es solo del menú
  playerHalo.visible = true;
  playerIdx = THREE.MathUtils.clamp(settings.driver ?? 0, 0, karts.length - 1);
  player = karts[playerIdx];
  karts.forEach((k, i) => { k.isPlayer = i === playerIdx; });
  prevPos = 0;   // 0 = primer frame de carrera: no dispara tostones de "adelantado"
  lapStart = 0;
  shakeT = 0;
  driftT = 0;
  raceTurbo = 0;   // v1.119: contador de mini-turbos para el logro de derrape
  newRecord = false;   // v1.121: el chip de récord es por carrera
  hornCd = 0;
  input.emoteQueued = false;   // pulsación encolada en el menú no salta al arrancar
  audio.rain(W.rain);   // lluvia sonora en circuitos mojados
  // Modo de juego: instancia fresca (la copa se continúa si hay partida guardada)
  mode = settings.mode ?? 'carrera';
  elimWarned = false;
  driftBest = 1;
  if (mode === 'copa') {
    const names = karts.map((k) => k.name);
    try {
      const saved = localStorage.getItem('karts-copa');
      copa = saved ? Copa.load(saved) : new Copa(names, { laps: LAPS, pruebas: 3 });
      // Copa guardada de otra versión (p. ej. 4 pilotos): descartar si no cuadra el roster
      if (copa.isOver() || copa.pilots.length !== karts.length) {
        try { localStorage.removeItem('karts-copa'); } catch { /* sin almacenamiento */ }
        copa = new Copa(names, { laps: LAPS, pruebas: 3 });
      }
    } catch { copa = new Copa(names, { laps: LAPS, pruebas: 3 }); }
  } else copa = null;
  elim = mode === 'elim' ? new Eliminacion(karts.map((k) => k.name)) : null;
  driftPts = mode === 'derrape' ? new PuntosDerrape() : null;
  skids.reset();
  for (const k of karts) { k._wasDrift = false; k._skidAt = null; k._fxAcc = 0; k._draftCd = 0; }

  // Contrarreloj: solo el jugador; el resto de la parrilla se esconde
  for (const k of karts) {
    k.ttOut = mode === 'tt' && k !== player;
    k.parts.group.visible = !k.ttOut;
  }
  // Sectores: estado fresco y mejores guardadas del circuito
  sectorIdx = 0;
  sectorStart = 0;
  sectorSplits = [0, 0, 0];
  bestSectors = getSectors(TRACK_INDEX);
  // Fantasma: grabación fresca + reproducción de la mejor vuelta guardada
  ghostT = 0;
  ghostAhead = 0;
  ghostToastCd = 0;
  ghostRec = new GhostRecorder();
  ghostRec.reset();
  const gData = settings.ghost !== false ? loadGhost(TRACK_INDEX) : null;  // toggle 👻 en ajustes
  ghost = gData ? new GhostPlayer(gData) : null;
  if (!ghostMesh) { ghostMesh = makeGhostMesh(); scene.add(ghostMesh.group); }
  ghostMesh.group.visible = !!ghost;
  if (confetti) { scene.remove(confetti.points); confetti = null; }
  track.setStartLights(0);
  for (const b of [...bananas]) removeBanana(b);
  for (const s of [...shells]) { scene.remove(s.mesh); shells.splice(shells.indexOf(s), 1); }
  for (const box of itemBoxes) { box.taken = false; box.respawnAt = 0; box.grp.visible = mode !== 'tt'; box.popAt = -10; }
  for (const c of coins) { c.taken = false; c.respawnAt = 0; c.active = mode !== 'tt'; c.grp.visible = mode !== 'tt'; }
  ui.coin(mode === 'tt' ? null : 0);
  placeGrid();
  raceTime = 0;
  leaderT = 0;
  fwT = 0;
  if (lensFX) {
    lensFX.slides.length = 0;
    lensFX.spawnT = 0.4;
    lensFX.g.clearRect(0, 0, innerWidth, innerHeight);
    lensFX.dirty = false;
  }
  if (speedFX) {
    speedFX.g.clearRect(0, 0, innerWidth, innerHeight);
    speedFX.dirty = false;
    speedFX.t = 0;
    speedFX.vigOn = false;
    speedFX.vig.classList.remove('on');
  }
  revT = 0.1;   // timing determinista del primer rev (sin humo en el frame 1)
  track.leaderboard.draw(standings().map((k) => ({ name: k.name, color: k.colorCss })));
  countdown = 3.9;
  lastCountText = '';
  finishDelay = -1;
  finishPending = false;
  finA = 0;
  paused = false;
  countAngle = 3.06 - player.heading;   // vista lateral (bearing −85°); la órbita
                                       // termina alineada con el bearing de la cámara
                                       // de persecución al GO: sin whip pan (revisor v1.41)
  state = 'count';
  governor.restart();
  ui.toRace();
  if (isTouch) ui.show('touch', true);
  ui.item(null);
  ui.resetToasts();   // el toast de modo va primero (sin cola heredada del menú)
  // El aviso del fantasma va fusionado en el toast de modo (revisor v1.93 M2:
  // como toast suyo se sobreescrivía en el mismo tick); TT ya lo menciona
  const modeTxt = { carrera: '🏁 ¡Carrera!', copa: '🏆 Copa · prueba en curso', elim: '💀 ¡Eliminación! El último cae cada vuelta', derrape: '💨 ¡Encadena derrapes para puntos!', tt: '⏱ Contrarreloj · bate a tu fantasma' }[mode];
  // v1.118: en el reto diario, el toast de modo lleva circuito/clima/vueltas
  if (DAILY) ui.toast(`📅 Reto diario · ${TRACK.name} · ${W.label} · ${LAPS} vueltas`);
  else if (modeTxt) ui.toast(ghost && mode !== 'tt' ? `${modeTxt} · 👻 fantasma activo` : modeTxt);
  // v1.122: el clima se anuncia ENCOLADO tras el toast de modo (antes lo
  // tragaba resetToasts: lluvia/noche/nieve nunca se veían)
  if (W.rain) ui.toast('🌧️ Asfalto mojado: agarre reducido');
  else if (W.snow) ui.toast('❄️ Nevando: el asfalto frío resbala');
  else if ((W.night ?? 0) > 0.5) ui.toast('🌙 Noche: faros encendidos');
  audio.init();
  audio.resume();
}

function toMenu() {
  state = 'menu';
  paused = false;
  playerEmote.sp.visible = false;   // sin sprite huérfano al salir al menú
  ui.toMenu();
  menuFX.setVisible(true);
  setPane(0);           // el asistente vuelve a la primera pantalla
  buildTrackCards();   // refresca badges de medalla conseguidos
  ui.refreshBank(coinBank);   // el banco pudo cambiar en la carrera recién acabada
  // Si veníamos de una contrarreloj, la parrilla debe volver a verse en la órbita
  for (const k of karts) { k.ttOut = false; k.parts.group.visible = true; }
  placeGrid();
  // Escenario del carrusel 3D: visible y con el elegido al frente
  stage.visible = true;
  playerHalo.visible = false;
  showAngle = showTarget = -(ui.driverActive ?? playerIdx) * SHOW_STEP;
}

function togglePause(force) {
  if (state !== 'race' && state !== 'count') return;
  paused = force !== undefined ? force : !paused;
  ui.pauseMenu(paused);
  if (paused) { audio.setEngine(false, 0, false, false); input.emoteQueued = false; }
  else input.emoteQueued = false;   // pulsaciones encoladas durante la pausa no saltan al reanudar
}

// Eliminación: cada vuelta del jugador marca al último de la clasificación y
// cae quien más veces ha sido último (empate: menor índice). Fin con 1 vivo.
function eliminationRound() {
  if (!elim) return;
  const alive = karts.filter((k) => !k.finished);
  if (alive.length > 1) {
    const last = alive.reduce((a, b) => (a._progress < b._progress ? a : b));
    elim.markLast(karts.indexOf(last));
  }
  const out = elim.eliminate();
  if (out === null) return;
  if (out === playerIdx) {
    player.finished = true;
    player.finishTime = raceTime;
    armFinish(1.6);
    audio.fanfare();
    ui.toast('💀 ¡Eliminado!');
  } else {
    ui.toast(`💀 ${karts[out].name} queda fuera`);
    if (elim.isOver()) {
      const w = elim.winner();
      if (w !== null && w !== playerIdx) {
        player.finished = true;
        player.finishTime = raceTime;
        armFinish(1.6);
        ui.toast(`🏆 ${karts[w].name} gana la eliminatoria`);
      }
    }
  }
}

// Eventos de los karts
for (const kart of karts) {
  kart.onEvent = (type) => {
    if (type === 'miniTurbo' && kart.isPlayer) {
      audio.boost();
      raceTurbo++;   // v1.119: cuenta para el logro «Rey del derrape»
      // v1.117: estallido de chispas doradas + pulso de bloom al soltar el turbo
      if (particles) particles.emit(kart.pos.x, 0.9, kart.pos.z, 24, 0xffd54d, { spread: 4.6, up: 2.4, life: 0.5, grav: 6 });
      bloomPulse = 0.45;
      // Combo: derrape largo (>=0.9 s) suma 1 moneda al banco
      const combo = driftT >= 0.9;
      if (combo) { coinBank += 1; saveBank(); ui.refreshBank(coinBank); }
      ui.toast(combo ? '⚡ ¡MINI-TURBO +1🪙!' : '⚡ ¡MINI-TURBO!');
      if (settings.vibe !== false) navigator.vibrate?.(35);
    }
    if (type === 'lap' && kart.isPlayer) {
      audio.lap();
      const lt = raceTime - lapStart;
      lapStart = raceTime;
      const { record, best } = saveBest(TRACK_INDEX, lt);
      if (record) newRecord = true;   // v1.121: chip «NUEVO RÉCORD» en el podio
      const med = medalFor(TRACK_INDEX, lt);
      const medalTxt = med ? { oro: ' 🥇', plata: ' 🥈', bronce: ' 🥉' }[med] : '';
      // Cierre del sector 3 y comparación de sectores con la mejor vuelta
      sectorSplits[2] = raceTime - sectorStart;
      sectorLast = sectorSplits[2];
      const ref3 = bestSectors ? bestSectors[2] : null;
      showSectorChip(ref3 == null ? null : sectorSplits[2] - ref3, 'S3');
      if (saveSectors(TRACK_INDEX, sectorSplits).record) bestSectors = getSectors(TRACK_INDEX);
      sectorIdx = 0;
      sectorStart = raceTime;
      // Fantasma: si la vuelta mejora la marca, se graba como nueva referencia
      if (record) {
        const rec = ghostRec.export(track.L);
        if (rec) saveBestGhost(TRACK_INDEX, lt, rec);
      }
      ghostRec.reset();
      ghostT = 0;
      if (mode === 'elim') eliminationRound();
      // El récord se celebra SIEMPRE (aunque sea la última vuelta); si no, el
      // aviso de vuelta normal
      if (record) {
        ui.toast(`🏆 ¡RÉCORD! ${formatTime(lt)}${medalTxt}`);
        if (settings.vibe !== false) navigator.vibrate?.([60, 40, 90]);
        // Chispas doradas en el kart para celebrar sin tapar la pista
        if (particles) particles.emit(kart.pos.x, 2.2, kart.pos.z, 26, 0xffd54d,
          { spread: 3.5, up: 5, life: 0.8, grav: 9, jitter: 0.7 });
      }
      else if (kart.laps === LAPS) ui.toast('🔥 ¡ÚLTIMA VUELTA!');
      else ui.toast(`Vuelta ${kart.laps} · ${formatTime(lt)} · mejor ${formatTime(best)}`);
    }
    if (type === 'finish' && kart.isPlayer) {
      armFinish(2.0); audio.fanfare(); spawnConfetti();
      // v1.118: racha diaria — jugar hoy mantiene el fuego; mejor marca del día
      try {
        const daily = recordDaily(Math.round(kart.finishTime * 1000));
        if (daily.streak > 1) ui.toast('🔥 Racha diaria: ' + daily.streak + ' días seguidos');
      } catch { /* sin almacenamiento */ }
      // Victoria en 1ª: triple flor de partículas sobre la meta (todos los tiers)
      if (standings()[0] === kart) victoryBursts();
      // Foto de meta: un rival cruzó la línea a menos de 0.3 s de tú
      if (karts.some((k) => k !== kart && k.finished && Math.abs(k.finishTime - kart.finishTime) < 0.3))
        ui.toast('📸 ¡Foto de meta!');
    }
  };
}

// ---------- UI callbacks ----------
ui.bind({
  play: () => {
    startRace();
    settings.fsMin = false; saveSettings();   // Jugar = quiero jugar a pantalla completa
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().then(syncFsBtn).catch(() => { });
  },
  again: () => {
    // Copa: la revancha continúa la copa en el SIGUIENTE circuito
    // (el estado va en localStorage, así que sobrevive a la recarga)
    if (mode === 'copa' && copa && !copa.isOver()) {
      const next = (TRACK_INDEX + 1) % TRACKS.length;
      // auto (debug) se conserva para pruebas E2E
      location.search = '?track=' + next + (params.has('auto') ? '&auto=1' : '');
      return;
    }
    startRace();
  },
  menu: toMenu,
  resume: () => togglePause(false),
  pause: () => togglePause(),
  fullscreen: toggleFullscreen,
  track: (i) => { settings.track = i; saveSettings(); location.search = '?track=' + i; },
  driver: (i) => { settings.driver = i; saveSettings(); ui.setDriverActive(i); applyPaint(i); },
  quality: (v) => { settings.quality = v; saveSettings(); location.reload(); },
  sound: (v) => { settings.sound = v; saveSettings(); audio.setEnabled(v); }
});
// Chips de calidad en Ajustes (pintado; el click lo cablea ui.js -> cb.quality)
const qBtns = [...document.querySelectorAll('#set-quality-chips button')];
const qPaint = () => qBtns.forEach((x) => x.classList.toggle('active', x.dataset.q === settings.quality));
qPaint();
document.getElementById('set-sound').checked = settings.sound;
// Selector de modo y vueltas (chips del menú): se guardan y leen al pulsar Jugar
settings.mode ??= 'carrera';
settings.laps ??= 3;
// Tarjetas de piloto/circuito PRIMERO (antes que cualquier cableado de ajustes).
// Reutilizable: toMenu() las repinta para refrescar los badges de medalla
let pickTapped = -1;
const buildTrackCards = () => {
  pickTapped = -1;
  ui.buildTracks(TRACKS, TRACK_INDEX, (i) => {
    if (pickTapped === i) {
      // Segundo toque: confirmar la eleccion y saltar directos al panel de Carrera
      settings.track = i; saveSettings();
      try { sessionStorage.setItem('karts-pane', '3'); } catch { }
      if (i !== TRACK_INDEX) location.search = '?track=' + i;
      else location.reload();   // mismo circuito: forzar recarga
      return;
    }
    pickTapped = i;
    ui.setTrackActive(i);       // 1er toque: solo marca, sin recargar
  });
};
buildTrackCards();
// 🎲: circuito aleatorio (siempre distinto del actual)
document.getElementById('btn-dice').addEventListener('click', () => {
  let i = TRACK_INDEX;
  if (TRACKS.length > 1) while (i === TRACK_INDEX) i = (Math.random() * TRACKS.length) | 0;
  settings.track = i; saveSettings();
  location.search = '?track=' + i;
});
// Previsualización de piloto (v1.101): tocar/carrusel/teclado = preview vivo
// del hero; "Siguiente" confirma el paso. Blip breve al cambiar.
const previewDriver = (i) => {
  const n = ROSTER.length;
  const idx = ((i % n) + n) % n;
  settings.driver = idx; saveSettings();
  ui.setDriverActive(idx); applyPaint(idx);
  showSnapTo(idx);   // el anillo 3D lleva ese piloto al frente
  audio.blip(620 + idx * 36, 0.07, 'triangle', 0.22);
};
ui.buildDrivers(ROSTER, playerIdx, previewDriver);
// ← → en el paso de piloto: el carrusel también se maneja por teclado
addEventListener('keydown', (e) => {
  if (state !== 'menu') return;
  if (paneIdx === 0) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); previewDriver((ui.driverActive ?? 0) - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); previewDriver((ui.driverActive ?? 0) + 1); }
  } else if (paneIdx === 1) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); ui.stepPaint(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); ui.stepPaint(1); }
  } else if (paneIdx === 2) {
    // v1.107: ← → también giran el carrusel de circuitos (y su ficha)
    if (e.key === 'ArrowLeft') { e.preventDefault(); ui.stepTrack(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); ui.stepTrack(1); }
  }
});

// Deslizar (dedo o ratón) gira el carrusel 3D del menú; un toque sin
// desplazamiento elige el kart tocado (raycast sobre el anillo)
const pickRay = new THREE.Raycaster();
const pickNdc = new THREE.Vector2();
const kartIndexOf = (o) => {
  while (o) {
    const i = karts.findIndex((k) => k.parts.group === o);
    if (i >= 0) return i;
    o = o.parent;
  }
  return -1;
};
addEventListener('pointerdown', (e) => {
  if (state !== 'menu' || showDrag) return;
  if (e.target.closest?.('button, .car-track, .car-nav, .track-card, input, select, a, .sw, .chips')) return;
  showDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, a0: showAngle, moved: 0 };
}, { passive: true });
addEventListener('pointermove', (e) => {
  if (!showDrag || e.pointerId !== showDrag.id) return;
  const dx = e.clientX - showDrag.x, dy = e.clientY - showDrag.y;
  showDrag.moved = Math.max(showDrag.moved, Math.abs(dx), Math.abs(dy));
  showAngle = showDrag.a0 + dx * 0.0085;
  showTarget = showAngle;
}, { passive: true });
const endShowDrag = (e) => {
  if (!showDrag || e.pointerId !== showDrag.id) return;
  const d = showDrag;
  showDrag = null;
  if (e.type === 'pointerup' && d.moved < 10) {
    // Toque: ¿un kart del anillo? → al frente + elegido + fanfarria
    pickNdc.set((d.x / innerWidth) * 2 - 1, -(d.y / innerHeight) * 2 + 1);
    pickRay.setFromCamera(pickNdc, camera);
    const hit = pickRay.intersectObjects(karts.map((k) => k.parts.group), true)[0];
    const i = hit ? kartIndexOf(hit.object) : -1;
    if (i >= 0) {
      previewDriver(i);
      audio.fanfare();
      ui.toast(`🏎️ ¡${ROSTER[i].name} al volante!`);
      return;
    }
  }
  const idx = showIdx();
  showSnapTo(idx);
  if (idx !== (ui.driverActive ?? -1)) previewDriver(idx);
};
addEventListener('pointerup', endShowDrag, { passive: true });
addEventListener('pointercancel', endShowDrag, { passive: true });

// v1.109: desplazamiento con el dedo en los carruseles de pintura y circuito:
// si el carrusel cabe (sin scroll), el arrastre horizontal gira la selección
// con snap; si desborda, el scroll nativo táctil ya lo mueve.
let carDrag = null;
addEventListener('pointerdown', (e) => {
  if (state !== 'menu') return;
  const row = e.target.closest?.('.car-row');
  if (!row) return;
  const track = row.querySelector('.car-track');
  if (!track) return;
  carDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, track, pane: paneIdx, moved: 0 };
}, { passive: true });
addEventListener('pointermove', (e) => {
  if (!carDrag || e.pointerId !== carDrag.id) return;
  carDrag.moved = Math.max(carDrag.moved, Math.abs(e.clientX - carDrag.x), Math.abs(e.clientY - carDrag.y));
}, { passive: true });
const endCarDrag = (e) => {
  if (!carDrag || e.pointerId !== carDrag.id) return;
  const d = carDrag;
  carDrag = null;
  if (e.type !== 'pointerup') return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  const fits = d.track.scrollWidth <= d.track.clientWidth + 2;
  if (fits && Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (d.pane === 1) ui.stepPaint(dx < 0 ? 1 : -1);
    else if (d.pane === 2) ui.stepTrack(dx < 0 ? 1 : -1);
  }
};
addEventListener('pointerup', endCarDrag, { passive: true });
addEventListener('pointercancel', endCarDrag, { passive: true });

// ---------- Asistente del menú: una pantalla cada vez (piloto → pintura → circuito → carrera) ----------
const PANES = [...document.querySelectorAll('#menu .mpane')];
const menuCard = document.querySelector('.menu-card');
const menuEl = document.getElementById('menu');
const dotsBox = document.getElementById('menu-dots');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
PANES.forEach(() => dotsBox.appendChild(document.createElement('i')));
let paneIdx = 0;
function setPane(i) {
  const back = i < paneIdx;
  paneIdx = THREE.MathUtils.clamp(i, 0, PANES.length - 1);
  PANES.forEach((p, j) => {
    p.classList.toggle('active', j === paneIdx);
    p.classList.toggle('back', j === paneIdx && back);
  });
  [...dotsBox.children].forEach((d, j) => d.classList.toggle('on', j === paneIdx));
  // Paso de piloto = modo escenario: tarjeta cristal + fondo claro (v1.102)
  menuCard.classList.toggle('stage', paneIdx === 0);
  menuEl.classList.toggle('stage', paneIdx === 0);
  btnPrev.disabled = paneIdx === 0;
  // la primera pantalla no tiene hacia dónde volver: el botón se oculta
  // (visibility, no display) para no descuadrar el space-between del pie
  btnPrev.classList.toggle('ghost', paneIdx === 0);
  btnNext.classList.toggle('hidden', paneIdx === PANES.length - 1);
  // el elegir circuito recarga la página: conservar el paso del asistente
  try { sessionStorage.setItem('karts-pane', paneIdx); } catch { }
}
btnPrev.addEventListener('click', () => setPane(paneIdx - 1));
btnNext.addEventListener('click', () => setPane(paneIdx + 1));
// restaurar el paso tras la recarga del selector de circuito
{
  let sp = 0;
  try { sp = Number(sessionStorage.getItem('karts-pane')) || 0; } catch { }
  setPane(sp);
}

// Destellos del menú (capa 2D sobre la tarjeta; se apaga en carrera)
const menuFX = createMenuFX(document.getElementById('menu-fx'));

// Fullscreen lo antes posible: al cargar en horizontal, al girar y en cualquier
// toque/tecla/click hasta conseguirlo. El API exige gesto en móvil → aviso una vez.
// Reglas de la auditoría v1.115:
//  - Si el usuario minimiza a propósito (botón, Escape, sistema), NO se vuelve a
//    maximizar solo; se re-arma únicamente al girar el dispositivo de nuevo.
//  - Nunca se maximiza dos veces: todo camino comprueba fullscreenElement y, al
//    conseguirse, se retiran los listeners de reintento.
//  - Sin API de elemento (iPhone), el botón se oculta y no se intenta nada.
let fsHinted = false;
let fsManualOff = !!settings.fsMin;   // persists the user's decision across reloads
const fsSupported = !!document.documentElement.requestFullscreen;
const fsLandscape = () => matchMedia('(orientation: landscape)').matches;
const lockLandscape = () => {   // Android: stay landscape while fullscreen (iOS ignores)
  try { screen.orientation?.lock?.('landscape')?.catch(() => { }); } catch { }
};
const fsDone = () => { syncFsBtn(); lockLandscape();
  removeEventListener('pointerdown', fsTry);
  removeEventListener('touchstart', fsTry);
  removeEventListener('click', fsTry);
  removeEventListener('keydown', fsTry);
};
const fsTry = (e) => {
  if (e?.target?.closest?.('#btn-fs')) return;   // el botón ya gestiona su propia petición
  if (document.fullscreenElement) return fsDone();
  if (fsManualOff || !fsSupported || !fsLandscape()) return;
  document.documentElement.requestFullscreen?.().then(fsDone).catch(() => {
    if (!fsHinted) { fsHinted = true; ui.toast('📱 Toca la pantalla para jugar a pantalla completa'); }
  });
};
const tryAutoFS = () => {
  if (document.fullscreenElement || fsManualOff || !fsSupported) return;
  if (!fsLandscape()) return;
  addEventListener('pointerdown', fsTry, { passive: true });   // reintenta en cada interacción hasta conseguirlo
  addEventListener('touchstart', fsTry, { passive: true });
  addEventListener('click', fsTry);
  addEventListener('keydown', fsTry);
  document.documentElement.requestFullscreen?.().then(fsDone).catch(fsTry);
};
tryAutoFS();
window.addEventListener('orientationchange', () => { fsManualOff = false; settings.fsMin = false; saveSettings(); tryAutoFS(); }, { passive: true });
window.addEventListener('resize', tryAutoFS, { passive: true });   // refuerzo: gira sin orientationchange
document.addEventListener('visibilitychange', () => { if (!document.hidden) tryAutoFS(); });
if (!fsSupported) document.getElementById('btn-fs')?.style.setProperty('display', 'none');

// ---------- Pintura del kart (pantalla 2): laca que se aplica al instante ----------
const PAINTS = [0xe63946, 0xf77f00, 0xffd54d, 0x2fbf71, 0x35d0ff, 0x4361ee, 0x8b5cf6, 0xe8e8e8, 0xffd24a, 0xffffff];   // v1.120: 9 = oro cromado, 10 = arcoíris (base blanca, tinte cíclico)
const PAINT_PRICES = [0, 0, 0, 20, 40, 60, 80, 100, 150, 250];   // las 3 primeras son gratis
// v1.120: acabados especiales — material y animación propios
const SPECIAL_PAINTS = { 8: { metal: 0.95, rough: 0.12 }, 9: { rainbow: true } };
const RAINBOW_PAINT = 9;
settings.paint ??= 0;
settings.fsMin ??= false;   // v1.116: si el usuario minimizó a propósito, se respeta entre sesiones
// Banco de monedas: se llena con las recogidas en cada carrera y gasta en lacas
let coinBank = 0;
let unlockedPaints = [0, 1, 2];
// v1.119: logros desbloqueados (ids; la definición vive en ach.js)
let unlockedAch = loadAch();
let raceTurbo = 0;      // mini-turbos soltados en la carrera en curso
let newRecord = false;  // v1.121: ¿se batió el récord en la carrera en curso?
try {
  coinBank = Math.max(0, parseInt(localStorage.getItem('karts-coins') || '0', 10) || 0);
  const u = JSON.parse(localStorage.getItem('karts-paints') || 'null');
  if (Array.isArray(u)) {
    const f = u.filter((i) => Number.isInteger(i) && i >= 0 && i < PAINTS.length);
    if (f.length) unlockedPaints = f;
  }
} catch { }
const saveBank = () => {
  try { localStorage.setItem('karts-coins', String(coinBank)); localStorage.setItem('karts-paints', JSON.stringify(unlockedPaints)); } catch { }
};
if (!unlockedPaints.includes(settings.paint)) settings.paint = unlockedPaints[0];
const applyPaint = (idx = settings.driver ?? playerIdx ?? 0) => {
  const m = karts[idx]?.parts.paintMat;
  if (!m) return;
  // v1.120: acabados especiales (oro cromado = metal; arcoíris = tinte vivo)
  const sp = SPECIAL_PAINTS[settings.paint];
  m.color.setHex(PAINTS[settings.paint] ?? PAINTS[0]);
  m.metalness = sp?.metal ?? 0.35;
  m.roughness = sp?.rough ?? 0.28;
  m.emissive.setHex(sp?.rainbow ? 0x333333 : 0x000000);
};
ui.buildPaint(PAINTS, settings.paint, {
  unlocked: unlockedPaints, prices: PAINT_PRICES, bank: coinBank,
  swatchCss: {
    8: 'linear-gradient(135deg, #fff3b0, #ffd24a 45%, #b8860b)',   // oro
    9: 'conic-gradient(#ff595e, #ffca3a, #8ac926, #1982c4, #6a4c93, #ff595e)',   // arcoíris
  },
  onPick: (i) => { settings.paint = i; saveSettings(); ui.setPaintActive(i); applyPaint(); setPane(paneIdx + 1); },
  onBuy: (i) => {
    const price = PAINT_PRICES[i];
    if (coinBank < price) { ui.toast(`🪙 Te faltan ${price - coinBank} monedas`); return; }
    coinBank -= price; unlockedPaints.push(i); saveBank();
    ui.refreshBank(coinBank); ui.unlockPaint(i);
    settings.paint = i; saveSettings(); ui.setPaintActive(i); applyPaint();
    ui.toast('🎨 ¡Laca desbloqueada!');
  },
});
applyPaint();
const wireChips = (wrapId, attr, key, conv = (v) => v, cb = () => { }) => {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return; // tolerante: un HTML viejo no debe vaciar el menú
  const btns = [...wrap.querySelectorAll('button')];
  const paint = () => btns.forEach((b) => b.classList.toggle('active', conv(b.dataset[attr]) === settings[key]));
  paint();
  btns.forEach((b) => b.addEventListener('click', () => {
    settings[key] = conv(b.dataset[attr]); saveSettings(); paint(); cb(settings[key]);
    if (navigator.vibrate) navigator.vibrate(8);
  }));
};
wireChips('mode-chips', 'mode', 'mode');
wireChips('laps-chips', 'laps', 'laps', (v) => +v);

// v1.118: tarjeta del RETO DIARIO — mismo circuito/clima/vueltas para todos
// hoy (semilla por fecha); la racha cuenta días seguidos jugando.
const dailyBtn = document.getElementById('btn-daily');
if (dailyBtn) {
  const refreshDaily = () => {
    const spec = dailySpec(todayKey(), TRACKS.length);
    const d = loadDaily();
    const today = d && d.date === todayKey() ? d : null;
    const bits = [TRACKS[spec.track].name, WEATHER[spec.weather].label, spec.laps + ' vueltas'];
    if (today?.bestMs) bits.push('hoy jugado ✅');
    document.getElementById('daily-info').textContent = bits.join(' · ');
    dailyBtn.classList.toggle('streak', (today?.streak ?? 0) > 1);
  };
  refreshDaily();
  dailyBtn.addEventListener('click', () => {
    const spec = dailySpec(todayKey(), TRACKS.length);
    location.search = `?daily=1&track=${spec.track}&weather=${spec.weather}&laps=${spec.laps}`;
  });
}

// v1.119: logros — contador en el menú + panel con la lista completa
const achBtn = document.getElementById('btn-ach');
function refreshAchUI() {
  const el = document.getElementById('ach-count');
  if (el) el.textContent = `${unlockedAch.length}/${ACH.length}`;
  const list = document.getElementById('ach-list');
  if (list) list.innerHTML = ACH.map((a) => {
    const got = unlockedAch.includes(a.id);
    return `<div class="ach-row${got ? ' got' : ''}">
      <span class="ach-ico">${got ? a.icon : '🔒'}</span>
      <span class="ach-tx"><b>${a.name}</b><i>${a.desc}</i></span>
      <span class="ach-rw">${got ? '✅' : '+' + a.coins + '🪙'}</span>
    </div>`;
  }).join('');
}
if (achBtn) {
  refreshAchUI();
  achBtn.addEventListener('click', () => { refreshAchUI(); document.getElementById('ach-panel').classList.remove('hidden'); });
  document.getElementById('btn-ach-back').addEventListener('click', () => document.getElementById('ach-panel').classList.add('hidden'));
}
document.getElementById('set-difficulty').value = settings.difficulty ?? 'normal';
document.getElementById('set-difficulty').addEventListener('change', (e) => {
  settings.difficulty = e.target.value;
  saveSettings();
  // Se aplica en caliente a la IA de la parrilla
  const d = DIFF[e.target.value] || DIFF.normal;
  driverMap.forEach((drv, k) => {
    if (k === player) return; // el piloto base de pruebas no cambia
    drv.skill = ROSTER[karts.indexOf(k)].skill * d.skill;
    drv.up = d.up; drv.dn = d.dn; drv.wander = d.wander;
    drv.brake = d.brake; drv.itemCd = d.itemCd;
  });
});
// Clima: el elegido se aplica en la carga del módulo (arriba); cambiarlo recarga
const weatherEl = document.getElementById('set-weather');
weatherEl.value = ['random', 'clear', 'rain', 'dusk', 'night', 'snow'].includes(settings.weather) ? settings.weather : 'random';
weatherEl.addEventListener('change', (e) => {
  settings.weather = e.target.value; saveSettings();
  // Aplicación inmediata (v1.100): 'random' se re-tira al instante para verlo
  applyWeather(settings.weather === 'random' ? pickWeather() : settings.weather);
});
// Instalación PWA: boton en Ajustes. Con beforeinstallprompt dispara el prompt
// nativo; si el navegador no lo ofrece (iOS, ya instalada…), muestra instrucciones
const installEl = document.getElementById('btn-install');
let deferredInstall = null;
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
if (isStandalone) installEl.hidden = true;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  installEl.textContent = '📲 Instalar la app';
});
addEventListener('appinstalled', () => { installEl.hidden = true; deferredInstall = null; });
installEl.addEventListener('click', async () => {
  if (deferredInstall && typeof deferredInstall.prompt === 'function') {
    // El usuario puede cancelar el prompt nativo: solo se oculta si aceptó.
    // Race de 4 s: si el navegador nunca resuelve userChoice (banner
    // suprimido/headless), se trata como cancelado y el botón sigue vivo.
    let outcome = 'dismissed';
    try {
      deferredInstall.prompt();
      outcome = await Promise.race([
        deferredInstall.userChoice.then((c) => c?.outcome ?? 'dismissed'),
        new Promise((res) => setTimeout(() => res('dismissed'), 4000)),
      ]);
    } catch { }
    if (outcome === 'accepted') {
      deferredInstall = null;
      installEl.hidden = true;
      ui.toast('📲 ¡App instalada!');
    } else {
      ui.toast('📲 Instalación cancelada · el botón sigue disponible');
    }
  } else {
    const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    ui.toast(iOS ? '📲 iPhone: Compartir → «Añadir a pantalla de inicio»'
                 : '📲 Menú del navegador → «Instalar app / Añadir a pantalla de inicio»');
  }
});
// Sliders de volumen y vibración (enlazados aquí; el panel de ajustes vive en index.html)
const volEl = document.getElementById('set-vol');
const musicEl = document.getElementById('set-music');
const vibeEl = document.getElementById('set-vibe');
volEl.value = Math.round((settings.vol ?? 0.8) * 100);
musicEl.value = Math.round((settings.music ?? 0.55) * 100);
vibeEl.checked = settings.vibe !== false;
const fovEl = document.getElementById('set-fov');
const sensEl = document.getElementById('set-sens');
fovEl.value = settings.fov ?? 66;
sensEl.value = settings.sens ?? 11;
volEl.addEventListener('input', (e) => { settings.vol = e.target.value / 100; saveSettings(); audio.setMaster(settings.vol); });
musicEl.addEventListener('input', (e) => { settings.music = e.target.value / 100; saveSettings(); audio.setMusic(settings.music); });
vibeEl.addEventListener('change', (e) => { settings.vibe = e.target.checked; saveSettings(); });
// Fantasma: se aplica en la próxima carrera (la grabación sigue aunque esté
// apagado, así al reactivarlo hay datos de la vuelta guardada)
const ghostEl = document.getElementById('set-ghost');
ghostEl.checked = settings.ghost !== false;
ghostEl.addEventListener('change', (e) => { settings.ghost = e.target.checked; saveSettings(); });
fovEl.addEventListener('input', (e) => { settings.fov = +e.target.value; saveSettings(); });
sensEl.addEventListener('input', (e) => { settings.sens = +e.target.value; saveSettings(); input.steerRate = settings.sens; });
input.steerRate = settings.sens ?? 11;
// Táctil a medida: tamaño y separación de botones (CSS vars en vivo) + mano espejada
const tactEl = document.getElementById('touch');
settings.tbScale ??= 1;
settings.tbSep ??= 0;
settings.hand ??= 'der';
const applyTact = () => {
  // En vertical (no jugable: overlay #rotate) se recorta el ajuste al máximo:
  // a 390 px de ancho, 130% + separación 80 colisionan los pedales juntos
  // GAS×FRENO (revisor v1.86). El clamp se reaplica al rotar el dispositivo.
  const port = matchMedia('(orientation: portrait)').matches;
  const ts = port ? Math.min(settings.tbScale, 1.15) : settings.tbScale;
  const tx = port ? Math.min(settings.tbSep, 36) : settings.tbSep;
  tactEl.style.setProperty('--ts', String(ts));
  tactEl.style.setProperty('--tx', `${Math.round(tx)}px`);
  tactEl.classList.toggle('mirror', settings.hand === 'izq');
};
applyTact();
matchMedia('(orientation: portrait)').addEventListener('change', applyTact);
const tbsEl = document.getElementById('set-tbsize');
const tbeEl = document.getElementById('set-tbsep');
tbsEl.value = Math.round(settings.tbScale * 100);
tbeEl.value = settings.tbSep;
tbsEl.addEventListener('input', (e) => { settings.tbScale = e.target.value / 100; saveSettings(); applyTact(); });
tbeEl.addEventListener('input', (e) => { settings.tbSep = +e.target.value; saveSettings(); applyTact(); });
wireChips('hand-chips', 'hand', 'hand', (v) => v, () => applyTact());
// Sliders con relleno dorado progresivo (visual; los listeners de settings quedan arriba)
const rangeFill = (el) => {
  const p = ((el.value - el.min) / (el.max - el.min)) * 100;
  el.style.background = `linear-gradient(90deg, #ffd54d ${p}%, rgba(255,255,255,.14) ${p}%)`;
};
[volEl, musicEl, fovEl, sensEl, tbsEl, tbeEl].forEach((el) => {
  rangeFill(el);
  el.addEventListener('input', () => rangeFill(el));
});

function toggleFullscreen() {
  if (document.fullscreenElement) {
    fsManualOff = true; settings.fsMin = true; saveSettings();
    document.exitFullscreen?.().then(syncFsBtn).catch(() => { });
  } else {
    settings.fsMin = false; saveSettings();
    document.documentElement.requestFullscreen?.().then(syncFsBtn).catch(() => { });
  }
}

// v1.114/1.115: el botón refleja el estado real — maximizado ⇒ "Minimizar" (sale),
// minimizado ⇒ "Maximizar". Se sincroniza en cualquier cambio (auto-fullscreen,
// Jugar, tecla, sistema) vía fullscreenchange; si el usuario sale, se marca
// fsManualOff para no volver a maximizar por su cuenta hasta el próximo giro.
function syncFsBtn() {
  const on = !!document.fullscreenElement;
  const b = document.getElementById('btn-fs');
  if (!b) return;
  b.querySelector('[data-fs="max"]').classList.toggle('hidden', on);
  b.querySelector('[data-fs="min"]').classList.toggle('hidden', !on);
  b.querySelector('span').textContent = on ? 'Minimizar' : 'Maximizar';
  b.setAttribute('aria-label', on ? 'Minimizar' : 'Pantalla completa');
  b.title = on ? 'Minimizar' : 'Pantalla completa';
}
let fsWasOn = false;
const fsChanged = () => {
  const on = !!document.fullscreenElement;
  if (on) { fsManualOff = false; settings.fsMin = false; }   // entró en fullscreen a petición → re-arma el auto
  else if (fsWasOn) { fsManualOff = true; settings.fsMin = true; }   // el usuario salió a propósito
  saveSettings();
  fsWasOn = on;
  syncFsBtn();
};
document.addEventListener('fullscreenchange', fsChanged);
document.addEventListener('webkitfullscreenchange', fsChanged);
document.addEventListener('fullscreenerror', () => {
  if (!fsHinted) { fsHinted = true; ui.toast('⚠️ Tu navegador no permitió la pantalla completa'); }
});
syncFsBtn();

addEventListener('keydown', (e) => {
  if (e.code === 'Escape') togglePause();
  if (e.code === 'KeyF' && !e.repeat) toggleFullscreen();   // v1.116: F = pantalla completa
});
addEventListener('visibilitychange', () => { if (document.hidden) togglePause(true); });

// ---------- Modelos Blender (GLB) opcionales ----------
const gltf = new GLTFLoader();
const glb = { tree: null, rock: null, person: null };
const swapModels = () => track.applyModels(glb.tree, glb.rock, glb.person);
gltf.load('./assets/models/tree.glb', (g) => { glb.tree = g.scene; swapModels(); }, undefined, () => { });
gltf.load('./assets/models/rock.glb', (g) => { glb.rock = g.scene; swapModels(); }, undefined, () => { });
gltf.load('./assets/models/person.glb', (g) => { glb.person = g.scene; swapModels(); }, undefined, () => { });
// Arco de meta de Blender: sustituye la estructura procedural (banner/luces se quedan)
gltf.load('./assets/models/arch.glb', (g) => track.useArch(g.scene), undefined, () => { });
// Grada F1 de Blender: sustituye las banquinas procedurales (público se queda)
gltf.load('./assets/models/stand.glb', (g) => track.useStand(g.scene), undefined, () => { });
// Karts de Blender: sustituyen la malla procedural cuando cargan
gltf.load('./assets/models/kart.glb', (g) => {
  // un solo bake en la plantilla: los 8 clones comparten geometrías fusionadas
  bakeKartTemplate(g.scene);
  for (const k of karts) {
    const old = k.parts.group;
    const root = k.useModel(g.scene);
    if (!root) continue;
    scene.remove(old);
    // liberar materiales/geometrías/texturas del procedural descartado
    // (el helper respeta las geometrías y blobTex compartidos)
    disposeProceduralKart(old);
    scene.add(root);
  }
  applyPaint();   // el swap reinicia paintMat con el color del roster: reaplicar la laca guardada
}, undefined, () => { });

// ---------- Confeti del finish ----------
// Celebración de victoria (1ª plaza): tres florures de partículas alrededor
// del kart en la meta — funciona en todos los tiers (no depende de Fireworks)
function victoryBursts() {
  if (!particles) return;
  const cols = [0xffd24a, 0xff5a5a, 0x6ae2ff];
  for (let j = 0; j < 3; j++) {
    const a = (j / 3) * Math.PI * 2;
    particles.emit(player.pos.x + Math.cos(a) * 2.2, 2.6 + j * 0.5, player.pos.z + Math.sin(a) * 2.2,
      26, cols[j], { spread: 5.2, up: 4.2, life: 1.15, grav: 5.5 });
  }
}
function spawnConfetti() {
  const n = 140;
  const posArr = new Float32Array(n * 3);
  const colArr = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const col = new THREE.Color();
  const palette = [0xff5252, 0xffd54d, 0x4ade80, 0x60a5fa, 0xf472b6];
  const p0 = track.pts[0];
  for (let i = 0; i < n; i++) {
    posArr.set([p0.x + (Math.random() - 0.5) * 12, 8 + Math.random() * 4, p0.z + (Math.random() - 0.5) * 12], i * 3);
    vel.set([(Math.random() - 0.5) * 7, 4 + Math.random() * 7, (Math.random() - 0.5) * 7], i * 3);
    col.setHex(palette[(Math.random() * palette.length) | 0]);
    colArr.set([col.r, col.g, col.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.4, vertexColors: true, transparent: true
  }));
  scene.add(points);
  confetti = { points, vel, t: 0 };
}

function updateConfetti(dt) {
  if (!confetti) return;
  confetti.t += dt;
  const arr = confetti.points.geometry.attributes.position.array;
  for (let i = 0; i < arr.length; i += 3) {
    confetti.vel[i + 1] -= 9.8 * dt * 0.55;
    arr[i] += confetti.vel[i] * dt;
    arr[i + 1] += confetti.vel[i + 1] * dt;
    arr[i + 2] += confetti.vel[i + 2] * dt;
  }
  confetti.points.geometry.attributes.position.needsUpdate = true;
  confetti.points.material.opacity = Math.max(0, 1 - confetti.t / 2.6);
  if (confetti.t > 2.6) {
    scene.remove(confetti.points);
    confetti.points.geometry.dispose();
    confetti.points.material.dispose();
    confetti = null;
  }
}

// ---------- Bucle principal ----------
const clock = new THREE.Clock();
const _camPos = new THREE.Vector3();
const _look = new THREE.Vector3();
let fovTarget = 68;

placeGrid();

function standings() {
  return [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b._progress - a._progress;
  });
}

function updateRace(dt) {
  raceTime += dt;

  if (input.takeCamera()) {
    camMode = (camMode + 1) % 3;
    settings.cam = camMode; saveSettings();
    ui.toast(['📷 Cámara cerca', '📷 Cámara lejos', '📷 Cabina'][camMode]);
  }
  // Emote del jugador (tecla E / botón 💬): flota sobre su kart 1.6 s
  if (input.takeEmote() && state === 'race') playerEmoteNow();
  if (playerEmote.sp.visible) {
    if (state !== 'race' || elapsed > emoteUntil) playerEmote.sp.visible = false;
    else playerEmote.sp.position.set(player.pos.x, 3.25, player.pos.z);
  }
  // Re-centrado manual (tecla R / botón táctil ↺): solo en carrera (no se
  // encola desde pausa/countdown/resultados), con cooldown
  if (input.takeRespawn()) {
    if (state === 'race' && !player.finished && player.rescueCd <= 0 && player.respawnT <= 0) {
      player.respawn();
      player.rescueCd = 2.5;
      ui.toast('↺ Re-centrado en pista');
    }
  }

  // Jugador (manual o IA en modo auto)
  let pinp;
  if (AUTO) {
    pinp = driverMap.get(player).update(dt, track, player._progress, raceTime);
    if (pinp.usedItem) useItem(player);
  } else {
    pinp = input.frame(dt);
    if (input.takeItem() && player.item) useItem(player);
  }
  player.update(dt, pinp, false);

  // Derrape del jugador: combo de monedas (driftT) y chispas cuando la carga brilla
  if (player.drifting) driftT += dt;
  else if (driftT > 0) driftT = 0;
  if (particles && player.drifting && player.charge > 0.45 && !player.offTrack &&
      Math.random() < dt * 26) {
    particles.emit(player.pos.x - Math.sin(player.heading) * 1.15, 0.15,
      player.pos.z - Math.cos(player.heading) * 1.15, 2, 0xffa62b,
      { spread: 0.8, up: 2.4, life: 0.35, grav: 9 });
  }

  // Resto de la parrilla (IA): en contrarreloj nadie más corre
  if (mode !== 'tt') {
    for (const [kart, drv] of driverMap) {
      if (kart === player) continue;
      const out = drv.update(dt, track, player._progress, raceTime);
      kart.update(dt, out, false);
      if (out.usedItem) useItem(kart);
    }
  }
  for (const kart of karts) kart._raceTime = raceTime;
  // Bocina de rival al pasarse cerca (cooldown global; solo en parrillas)
  hornCd = Math.max(0, hornCd - dt);
  if (mode !== 'tt' && hornCd === 0) {
    for (const k of karts) {
      if (k === player || k.finished || k.ttOut) continue;
      const dx = k.pos.x - player.pos.x, dz = k.pos.z - player.pos.z;
      if (dx * dx + dz * dz < 17 && Math.abs(k.speed - player.speed) > 5) {
        audio.horn(); hornCd = 2.2; break;
      }
    }
  }
  for (const kart of karts) kartFx(kart, dt);
  // Pasar por charcos (pista mojada): ondas grandes + salpicadura de agua
  if (track.wet) {
    for (const k of karts) {
      k._pudCd = (k._pudCd || 0) - dt;
      if (k._pudCd > 0 || k.speed < 6) continue;
      for (const s of track.puddleSpots) {
        const dx = k.pos.x - s.x, dz = k.pos.z - s.z;
        const al = dx * s.tx + dz * s.tz;          // eje a lo largo de la pista
        const pe = dx * s.tz - dz * s.tx;          // perpendicular
        if ((al * al) / (s.rx * s.rx) + (pe * pe) / (s.rz * s.rz) < 1) {
          k._pudCd = 0.45;
          for (let w = 0; w < 3; w++) {
            if (ripples) {
              // jitter dentro de la elipse del charco (ejes a lo largo/ancho)
              const jx = (Math.random() - 0.5) * s.rx * 0.9;
              const jz = (Math.random() - 0.5) * s.rz * 0.9;
              ripples.spawn(k.pos.x + jx * s.tx + jz * s.tz, k.pos.z + jx * s.tz - jz * s.tx, 1.15, s.y);
            }
          }
          if (particles) particles.emit(k.pos.x, 0.2, k.pos.z, 7, 0xb8cfe0, { spread: 2.6, up: 3.4, life: 0.55, grav: 9 });
          break;
        }
      }
    }
  }
  // Tablón LED: clasificación en vivo ~1 vez/segundo
  leaderT += dt;
  if (leaderT > 1) {
    leaderT = 0;
    track.leaderboard.draw(standings().filter((k) => !k.ttOut)
      .map((k) => ({ name: k.name, color: k.colorCss })));
  }

  // Fantasma: grabar la vuelta en curso y reproducir la mejor guardada
  if (ghostRec && !player.finished) {
    ghostT += dt;
    ghostToastCd = Math.max(0, ghostToastCd - dt);
    ghostRec.sample(player.pos, player.heading, player.drifting, ghostT);
    if (ghost) {
      const gp = ghost.at(ghostT);
      if (gp) {
        ghostMesh.setPose(gp.x, track.heightAt(gp.x, gp.z), gp.z, gp.h);
        // Aviso de pase cuando el fantasma y el jugador se cruzan de posición
        const dx = gp.x - player.pos.x, dz = gp.z - player.pos.z;
        if (dx * dx + dz * dz < 100) {
          const st = dx * Math.sin(player.heading) + dz * Math.cos(player.heading) > 0 ? 1 : -1;
          if (ghostAhead !== 0 && st !== ghostAhead && ghostToastCd === 0) {
            ui.toast(st === 1 ? '👻 ¡El fantasma te pasa!' : '👻 ¡Retomaste al fantasma!');
            ghostToastCd = 6;
          }
          ghostAhead = st;
        } else ghostAhead = 0;
      }
    }
  }
  if (chevrons) chevrons.update(player.hint);

  // Cruce de sectores (1/3 y 2/3 de la vuelta): delta vs. mejores guardadas
  if (!player.finished && sectorIdx < 2) {
    const third = track.N / 3;
    const bound = sectorIdx === 0 ? third : 2 * third;
    const h = player.hint;
    if (h >= bound && h < bound + 30) {
      const st = raceTime - sectorStart;
      sectorSplits[sectorIdx] = st;
      sectorLast = st;
      const ref = bestSectors ? bestSectors[sectorIdx] : null;
      showSectorChip(ref == null ? null : st - ref, `S${sectorIdx + 1}`);
      sectorIdx++;
      sectorStart = raceTime;
    }
  }

  // Cajas de objetos
  for (const box of itemBoxes) {
    box.mesh.rotation.y += dt * 1.5;
    box.mesh.rotation.x = Math.sin(raceTime * 1.1 + box.phase) * 0.22;
    box.core.rotation.y -= dt * 2.6;
    if (box.taken) {
      if (raceTime > box.respawnAt) {
        box.taken = false; box.grp.visible = true; box.popAt = raceTime;
      }
      continue;
    }
    // Pop-in con desbordo al reaparecer + flotación suave
    const pop = Math.min(1, (raceTime - box.popAt) / 0.35);
    const sc = pop >= 1 ? 1 : 0.35 + 0.65 * (1 - Math.pow(1 - pop, 3)) + Math.sin(pop * Math.PI) * 0.16;
    box.grp.scale.setScalar(sc);
    box.grp.position.y = box.y + 1.15 + Math.sin(raceTime * 2.2 + box.phase) * 0.16;
    if (!box.grp.visible) continue;   // TT: cajas ocultas, nadie recoge
    for (const kart of karts) {
      if (kart.item || kart.finished) continue;
      const dx = kart.pos.x - box.x, dz = kart.pos.z - box.z;
      if (dx * dx + dz * dz < 3.4) {
        // Reparto por posición: los de delante defienden, los de detrás atacan
        const ord = standings();
        const f = karts.length > 1 ? ord.indexOf(kart) / (karts.length - 1) : 0;
        const pool = f < 0.34 ? ['banana', 'escudo', 'turbo']
          : f < 0.7 ? ['turbo3', 'concha', 'banana']
            : ['turbo3', 'rayo', 'estrella'];
        kart.item = pool[(Math.random() * pool.length) | 0];
        box.taken = true;
        box.respawnAt = raceTime + 5;
        box.grp.visible = false;
        if (particles) particles.emit(box.x, 1.2, box.z, 10, 0xffd54d, { spread: 2.2, up: 2.4, life: 0.6, grav: 4 });
        if (kart.isPlayer) { audio.pickup(); ui.item(kart.item); }
        break;
      }
    }
  }

  // Estrella imbatible: rastro arcoíris detrás de quien la lleva
  if (particles) {
    for (const kart of karts) {
      if (kart.starT <= 0 || kart.finished) continue;
      if (Math.random() < 0.6) particles.emit(kart.pos.x, 0.8, kart.pos.z, 1,
        STAR_COLS[((raceTime * 9) | 0) % STAR_COLS.length], { spread: 1.6, up: 1.8, life: 0.45, grav: 3 });
    }
  }

  // Monedas: giro + flotación; cualquiera las recoge; reaparecen a los 8 s
  for (const c of coins) {
    if (!c.active) continue;
    c.mesh.rotation.y += dt * 3.4;
    if (c.taken) {
      if (raceTime > c.respawnAt) { c.taken = false; c.grp.visible = true; }
      continue;
    }
    c.grp.position.y = c.y + 0.72 + Math.sin(raceTime * 2.3 + c.phase) * 0.12;
    for (const kart of karts) {
      if (kart.finished) continue;
      const dx = kart.pos.x - c.x, dz = kart.pos.z - c.z;
      if (dx * dx + dz * dz < 2.0) {
        c.taken = true; c.grp.visible = false; c.respawnAt = raceTime + 8;
        kart.coins++;
        if (kart.isPlayer) {
          audio.coin();
          ui.coin(kart.coins);
          if (kart.coins === 10) ui.toast('🪙 ¡Bonus máximo de velocidad!');
          if (particles) particles.emit(c.x, 1.1, c.z, 8, 0xffd24a, { spread: 2.0, up: 2.4, life: 0.5, grav: 4 });
        }
      }
    }
  }

  // Polvo off-track: tostas parduscas tras cada kart que se sale (baja frecuencia)
  if (particles) {
    for (const kart of karts) {
      if (!kart.offTrack || kart.speed < 8 || kart.finished) continue;
      if (Math.random() < dt * 6) particles.emit(kart.pos.x, 0.25, kart.pos.z, 2, 0x9a8b6a, { spread: 1.4, up: 1.6, life: 0.5, grav: 2.5 });
    }
  }

  // Bananas
  for (const b of [...bananas]) {
    if (raceTime - b.born < 0.7) continue;
    for (const kart of karts) {
      if (kart === b.owner || kart.finished || kart.spinTimer > 0) continue;
      const dx = kart.pos.x - b.x, dz = kart.pos.z - b.z;
      const near = dx * dx + dz * dz < 2.6;
      if (kart.starT > 0) { if (near) { removeBanana(b); break; } continue; }   // la estrella arrolla la banana SOLA AL TOCARLA
      if (near) {
        const spun = kart.spinOut();
        removeBanana(b);
        if (kart.isPlayer) {
          if (spun) { audio.banana(); ui.toast('🍌 ¡Oh, no!'); }
          else ui.toast('🛡️ ¡Bloqueado!');
        } else audio.thud();
        break;
      }
    }
  }

  // Conchas: persiguen al rival más cercano de delante y explotan al tocarlo
  for (const s of [...shells]) {
    s.life -= dt;
    // objetivo: kart no dueño más cercano dentro del cono frontal del disparador
    if (!s.target || s.target.finished) {
      let best = null, bd = 1e9;
      const ofx = Math.sin(s.owner.heading), ofz = Math.cos(s.owner.heading);
      for (const k of karts) {
        if (k === s.owner || k.finished) continue;
        const dx = k.pos.x - s.x, dz = k.pos.z - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 60) continue;
        if ((dx * ofx + dz * ofz) / (d || 1) > 0.35 && d < bd) { bd = d; best = k; }
      }
      s.target = best;
    }
    const tx = s.target ? s.target.pos.x : s.x + Math.sin(s.owner.heading) * 10;
    const tz = s.target ? s.target.pos.z : s.z + Math.cos(s.owner.heading) * 10;
    const dx = tx - s.x, dz = tz - s.z;
    const d = Math.hypot(dx, dz) || 1;
    s.x += (dx / d) * 42 * dt;
    s.z += (dz / d) * 42 * dt;
    s.mesh.position.set(s.x, track.heightAt(s.x, s.z) + 0.6 + Math.sin(raceTime * 14) * 0.08, s.z);
    if (particles && Math.random() < 0.7) particles.emit(s.x, 0.6, s.z, 1, 0x6fa8ff, { spread: 0.8, up: 0.6, life: 0.3, grav: 2 });
    // impacto: cualquier kart (no dueño) a <1.6 m, con 0.4 s de gracia tras el disparo
    let hit = null;
    if (raceTime - s.born > 0.4) {
      for (const k of karts) {
        if (k === s.owner || k.finished || k.spinTimer > 0) continue;
        const ddx = k.pos.x - s.x, ddz = k.pos.z - s.z;
        if (ddx * ddx + ddz * ddz < 2.6) { hit = k; break; }
      }
    }
    if (hit || s.life <= 0) {
      if (hit) {
        const spun = hit.spinOut();
        if (particles) particles.emit(s.x, 0.7, s.z, 14, 0x2f6bff, { spread: 5, up: 3.4, life: 0.5, grav: 8 });
        audio.thud();
        if (hit.isPlayer) {
          if (spun) { shakeT = 0.4; ui.toast('🔵 ¡Concha!'); if (settings.vibe !== false) navigator.vibrate?.(80); }
          else ui.toast('🛡️ ¡Bloqueado!');
        }
      }
      scene.remove(s.mesh);
      shells.splice(shells.indexOf(s), 1);
    }
  }

  // Rebufo: pegado al kart de delante → bonus de velocidad
  for (const a of karts) a.inDraft = false;
  for (const a of karts) {
    if (a.finished || a.spinTimer > 0) continue;
    const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    for (const b of karts) {
      if (b === a || b.finished) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 3 && d < 24 && (dx * fx + dz * fz) / d > 0.92) { a.inDraft = true; break; }
    }
  }
  player._draftCd = Math.max(0, (player._draftCd || 0) - dt);
  if (player.inDraft && !player._wasDraft && player._draftCd <= 0) {
    ui.toast('💨 ¡REBUFO!');
    player._draftCd = 4;   // sin esto, cruzar el umbral en pelotón spamea el toast
  }
  player._wasDraft = player.inDraft;

  // Colisiones entre karts (en TT el resto no corre: no colisiona)
  for (let i = 0; i < karts.length; i++) {
    if (karts[i].ttOut) continue;
    for (let j = i + 1; j < karts.length; j++) {
      if (karts[j].ttOut) continue;
      const a = karts[i], b = karts[j];
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 5.3 && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const push = (2.3 - d) / 2;
        const nx = dx / d, nz = dz / d;
        a.pos.x -= nx * push; a.pos.z -= nz * push;
        b.pos.x += nx * push; b.pos.z += nz * push;
        a.speed *= 0.985; b.speed *= 0.985;
        // Estrella ofensiva: arrollar a un rival sin estrella lo hace girar (MK)
        let starHit = false;
        for (const [x, y] of [[a, b], [b, a]]) {
          if (x.starT > 0 && y.starT <= 0 && y.hitCooldown <= 0 && y.spinOut()) {
            y.hitCooldown = 1.3;   // sin re-golpe inmediato al acabar el giro
            starHit = true;
            if (particles) particles.emit(y.pos.x, 0.7, y.pos.z, 10, 0xffd54d, { spread: 4, up: 3, life: 0.45, grav: 8 });
            if (y.isPlayer) { audio.thud(); shakeT = 0.4; ui.toast('⭐ ¡Arrollado por una estrella!'); if (settings.vibe !== false) navigator.vibrate?.(80); }
            else audio.thud();
          }
        }
        if (!starHit && (a.isPlayer || b.isPlayer) && (a.hitCooldown <= 0 || b.hitCooldown <= 0)) {
          audio.thud();
          shakeT = 0.35;
          a.hitCooldown = 0.4; b.hitCooldown = 0.4;
          if (settings.vibe !== false) navigator.vibrate?.(60);
          if (particles) particles.emit((a.pos.x + b.pos.x) / 2, 0.6, (a.pos.z + b.pos.z) / 2,
            8, 0xffa63d, { spread: 4.5, up: 3.5, life: 0.4, grav: 9, jitter: 0.6 });
        }
      }
    }
  }

  // Colisiones con objetos estáticos (gradas, columnas del arco)
  for (const kart of karts) {
    for (const ob of track.obstacles) {
      const dx = kart.pos.x - ob.x, dz = kart.pos.z - ob.z;
      const rr = ob.r + 1.1;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        kart.pos.x = ob.x + (dx / d) * rr;
        kart.pos.z = ob.z + (dz / d) * rr;
        kart.speed *= 0.45;
        kart._obTouch = true; // para el rescate por atasco (re-centrado)
        if (kart.isPlayer && kart.hitCooldown <= 0) { audio.thud(); shakeT = 0.4; kart.hitCooldown = 0.4; }
      }
    }
  }

  // Re-centrado automático: ~1.6 s lento y atrapado (pegado a un obstáculo
  // estático o fuera de pista) → reaparece suave en el punto más cercano de la
  // pista con pop-in. Cooldown de 2.5 s entre recuperaciones
  for (const kart of karts) {
    const ob = kart._obTouch;
    kart._obTouch = false;
    if (kart.finished) continue;
    kart.rescueCd = Math.max(0, kart.rescueCd - dt);
    const trapped = kart.offTrack || ob;
    if (trapped && Math.abs(kart.speed) < 1.5 && kart.spinTimer <= 0 && kart.respawnT <= 0) kart.stuckTimer += dt;
    else kart.stuckTimer = 0;
    if (kart.stuckTimer > 1.6 && kart.rescueCd <= 0) {
      kart.respawn();
      kart.stuckTimer = 0;
      kart.rescueCd = 2.5;
      if (kart.isPlayer) ui.toast('↺ Re-centrado en pista');
    }
  }

  // HUD (en contrarreloj solo el jugador cuenta)
  const order = standings().filter((k) => !k.ttOut);
  const pos = order.indexOf(player) + 1;
  if (prevPos > 0 && pos < prevPos) {
    const over = order.slice(pos - 1, prevPos - 1).map((k) => k.name);
    const names = over.length > 1 ? `${over.slice(0, -1).join(', ')} y ${over[over.length - 1]}` : over[0];
    if (names) ui.toast(`⚡ ¡Adelantado a ${names}!`);
  }
  prevPos = pos;
  ui.pos(mode === 'tt' ? '' : `${pos}º/${order.length}`);
  const lapTxt = `Vuelta ${Math.max(1, Math.min(player.laps, LAPS))}/${LAPS}`;
  ui.lap(state === 'race' && !player.finished && raceTime > 1 ? `${lapTxt} · ${formatTime(raceTime - lapStart)}` : lapTxt);
  // Eliminación: avisar cuando el jugador es el último de la clasificación
  if (mode === 'elim' && pos === karts.length && !elimWarned && !player.finished) {
    elimWarned = true;
    ui.toast('⚠️ ¡ÚLTIMO! Cada vuelta cae el último');
  }
  // Puntos de derrape: ángulo entre el morro y la dirección de movimiento
  if (driftPts && !player.finished) {
    const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    const rx = Math.cos(player.heading), rz = -Math.sin(player.heading);
    const vx = fx * player.speed + rx * player.latV, vz = fz * player.speed + rz * player.latV;
    let ang = player.heading;
    if (Math.hypot(vx, vz) > 1) ang -= Math.atan2(vx, vz);
    ang = Math.atan2(Math.sin(ang), Math.cos(ang));
    driftPts.feed(Math.abs(ang), Math.abs(player.speed), dt);
    const st = driftPts.state();
    if (st.multiplier > driftBest) {
      driftBest = st.multiplier;
      if (st.multiplier >= 1.5) ui.toast(`🔥 ¡Combo x${st.multiplier}!`);
    }
  }
  ui.speed(Math.abs(player.speed) * 3.6);
  if (gradePass) gradePass.uniforms.uSpeed.value = THREE.MathUtils.clamp((Math.abs(player.speed) - 15) / 15, 0, 1);
  ui.turbo(player.drifting ? Math.min(player.charge / 1.3, 1) : (player.boostTimer > 0 ? 1 : 0));
  gauge.set(Math.abs(player.speed) * 3.6, 160,
    player.drifting ? Math.min(player.charge / 1.3, 1) : (player.boostTimer > 0 ? 1 : 0),
    player.boostTimer > 0);
  ui.standings(mode === 'tt' ? [] : order);
  ui.drawMinimap(order, mode === 'tt' ? [] : itemBoxes);
  audio.setEngine(true, Math.min(1, Math.abs(player.speed) / 30), player.drifting,
    player.boostTimer > 0, player.drifting ? Math.min(player.charge / 1.3, 1) : 0,
    player.spinTimer > 0 ? 0 : pinp.throttle);
  audio.setEnv({
    onTrack: !player.offTrack, latAbs: Math.abs(player.lat), half: track.HALF,
    speed: Math.abs(player.speed), nearCrowd: track.crowdNear ? track.crowdNear(player.pos) : 0
  });
  // Líneas de velocidad (solo tier con partículas): aparecen a partir de ~20 km/h de más
  speedFx.style.opacity = Q.particles
    ? Math.min(0.75, Math.max(0, (Math.abs(player.speed) - 20) / 16) * 0.6 + (player.boostTimer > 0 ? 0.3 : 0))
    : 0;

  // Fin de la carrera del jugador (el descuento de finishDelay es en animate,
  // con dt crudo: aquí solo se comprueba si el cinematic terminó)
  if (finishPending && finishDelay <= 0) {
    finishPending = false;
    state = 'results';
    playerEmote.sp.visible = false;   // el emote no sobrevive al cambio a resultados
    audio.setEngine(false, 0, false, false);
    if (ghostMesh) ghostMesh.group.visible = false;
    if (isTouch) ui.show('touch', false);
    // TT sí cuenta como carrera jugada (pos 0 no suma victoria)
    addRace({ pos: mode === 'tt' ? 0 : pos, laps: LAPS });
    const st = stats();   // historial tras sumar la carrera
    const best = getBest(TRACK_INDEX);
    // Extras del modo: clasificación de copa o puntuación de derrape
    let extraHtml = '';
    if (mode === 'copa' && copa) {
      try { for (const k of order) copa.record(karts.indexOf(k) + 1); } catch { copa = null; }
    }
    if (mode === 'copa' && copa) {
      try {
        if (copa.isOver()) localStorage.removeItem('karts-copa');
        else localStorage.setItem('karts-copa', copa.serial());
      } catch { /* sin almacenamiento */ }
      const rows = copa.standings().map((s, i) =>
        `<tr class="${s.name === player.name ? 'me' : ''}"><td class="rk">${i + 1}</td><td class="nm">${s.name}</td><td class="tm">${s.points} pts</td></tr>`).join('');
      extraHtml = `<div class="copa-head">🏆 Copa${copa.isOver() ? ' · ¡Copa completa!' : ` · prueba ${copa.pruebasJugadas + 1}/${copa.pruebas}: ${TRACKS[(TRACK_INDEX + 1) % TRACKS.length].name}`}</div><table class="podio-tab"><tbody>${rows}</tbody></table>`;
    }
    if (mode === 'elim' && elim && !elim.isOver()) {
      // Con 8 pilotos y max 5 vueltas puede que quede mas de un vivo al
      // terminar el jugador: gana el que mas ha progresado
      const vivos = karts.filter((k) => !k.finished);
      if (vivos.length) {
        const w = vivos.reduce((a, b) => (a._progress > b._progress ? a : b));
        extraHtml = `<div class="copa-head">🏆 ${w.name} gana la eliminatoria</div>`;
      }
    }
    if (mode === 'derrape' && driftPts) {
      const st = driftPts.state();
      extraHtml = `<div class="copa-head">💨 Puntuación de derrape</div><table class="podio-tab"><tbody><tr><td class="nm">Puntos</td><td class="tm">${st.score}</td></tr><tr><td class="nm">Mejor combo</td><td class="tm">x${driftBest}</td></tr></tbody></table>`;
    }
    if (mode !== 'tt' && player.coins > 0) { coinBank += player.coins; saveBank(); ui.refreshBank(coinBank); }
    // v1.119: logros — evaluar tras sumar la carrera y las monedas recogidas
    let nuevos = [];
    try {
      const daily = loadDaily();
      const golds = TRACKS.reduce((n, _t, i) => n + (medal(i) === 'oro' ? 1 : 0), 0);
      nuevos = evalAch({
        carreras: st.carreras, victorias: st.victorias, vueltas: st.vueltas,
        golds, allGold: golds === TRACKS.length,
        streak: daily && daily.date === todayKey() ? daily.streak : 0,
        turbos: raceTurbo, bank: coinBank,
        elimWin: mode === 'elim' && pos === 1,
        // v1.123: logros de clima — victoria en nieve / al atardecer
        winSnow: mode !== 'tt' && pos === 1 && WKEY === 'snow',
        winDusk: mode !== 'tt' && pos === 1 && WKEY === 'dusk',
      }, unlockedAch);
      if (nuevos.length) {
        for (const a of nuevos) { coinBank += a.coins; ui.toast(`🏅 ¡Logro: ${a.name}! +${a.coins}🪙`); }
        unlockedAch = [...unlockedAch, ...nuevos.map((a) => a.id)];
        saveAch(unlockedAch);
        saveBank(); ui.refreshBank(coinBank);
        refreshAchUI();
        // v1.121: los logros recién caídos también lucen en el podio
        extraHtml += nuevos.map((a) => `<div class="copa-head">🏅 ¡Logro desbloqueado: ${a.icon} ${a.name}! +${a.coins}🪙</div>`).join('');
      }
      // v1.121: en modo reto diario, el podio confirma la racha de días
      if (DAILY) {
        const dly = loadDaily();
        const sk = dly?.streak ?? 1;
        extraHtml += `<div class="copa-head">📅 Reto diario · racha: ${sk} día${sk === 1 ? '' : 's'} 🔥</div>`;
      }
    } catch { /* sin almacenamiento */ }
    ui.showRaceResults({
      posStr: mode === 'tt' ? '⏱' : `${pos}º`,
      timeStr: formatTime(player.finishTime),
      standings: mode === 'tt' ? null : order.map((k) => ({
        name: k.name, colorCss: k.colorCss, isPlayer: k.isPlayer,
        finished: k.finished, timeStr: k.finished ? formatTime(k.finishTime) : null
      })),
      bestLapStr: best ? formatTime(best) : null,
      medal: best ? medalFor(TRACK_INDEX, best) : null,
      coinsStr: mode !== 'tt' && player.coins > 0 ? String(player.coins) : null,
      statsStr: `${st.carreras} carrera${st.carreras === 1 ? '' : 's'} · ${st.victorias} victoria${st.victorias === 1 ? '' : 's'}`,
      record: newRecord,   // v1.121: chip animado si se batió el récord
      extraHtml
    });
  }
}

function updateCamera(dt) {
  if (state === 'menu') {
    // Showroom (v1.102): frontal al anillo con vaivén sutil; showLayout mueve
    // los karts, agranda al del frente, tiñe el aro y devuelve el elegido
    showT += dt;
    const sel = showLayout(dt);
    // Vista previa al vivo SOLO durante el arrastre: en el snap, los pasos
    // intermedios no doivent re-apuntar el anillo (romperían saltos de 2+)
    if (showDrag && sel !== (ui.driverActive ?? -1)) previewDriver(sel);
    playerHalo.visible = false;   // el halo del jugador es solo de carrera/count
    // Paneo a la derecha: el kart grande queda a la IZQUIERDA del encuadre
    // y la derecha queda libre para la ficha (nombre + características)
    camera.position.set(3.0 + Math.sin(showT * 0.4) * 0.5, STAGE_Y + 4.5 + Math.sin(showT * 0.7) * 0.25, 14.8);
    camera.lookAt(3.0, STAGE_Y + 1.4, 0);
    fovTarget = 55;
  } else if (state === 'count') {
    // Órbita cinematográfica: giro lento alrededor del kart en la parrilla;
    // en el GO la lerp de la cámara de persecución retoma sin salto
    countAngle += dt * 0.55;
    camera.position.set(player.pos.x + Math.cos(countAngle) * 10.5, player.pos.y + 5.2, player.pos.z + Math.sin(countAngle) * 10.5);
    camera.lookAt(player.pos.x, player.pos.y + 1.2, player.pos.z);
    fovTarget = 62 + ((settings.fov ?? 66) - 66);   // respeta el ajuste de FOV
  } else if (finishDelay > 0) {
    // Meta: órbita cinematográfica lenta alrededor del kart (cámara lenta)
    finA += dt * 0.7;
    _camPos.set(player.pos.x + Math.cos(finA) * 9, player.pos.y + 3.6, player.pos.z + Math.sin(finA) * 9);
    camera.position.lerp(_camPos, 1 - Math.exp(-4 * dt));
    _look.set(player.pos.x, player.pos.y + 1.3, player.pos.z);
    camera.lookAt(_look);
    fovTarget = 58 + ((settings.fov ?? 66) - 66);
  } else {
    // Modos de cámara (tecla V / botón táctil): cerca, lejos y cabina
    const CAM = [
      { back: 7.2, y: 3.9, look: 6.5, fov: 66 },
      { back: 9.6, y: 5.2, look: 8.0, fov: 70 },
      { back: 0.4, y: 2.3, look: 9.0, fov: 74 }
    ][camMode];
    const fwd = new THREE.Vector3(Math.sin(player.heading), 0, Math.cos(player.heading));
    // Dirección de MOVIMIENTO (vector velocidad): en derrape la cámara enseña el lateral del kart
    const rx = Math.cos(player.heading), rz = -Math.sin(player.heading);
    let mdx = fwd.x * player.speed + rx * player.latV;
    let mdz = fwd.z * player.speed + rz * player.latV;
    const ml = Math.hypot(mdx, mdz);
    if (ml > 1e-3) { mdx /= ml; mdz /= ml; } else { mdx = fwd.x; mdz = fwd.z; }
    // Velocidad baja (p.ej. marcha atrás): fundido hacia el rumbo para que la
    // cámara no dé un giro 180° brusco al cambiar el signo del movimiento
    const cb = Math.min(1, Math.abs(player.speed) / 6);
    mdx = mdx * cb + fwd.x * (1 - cb);
    mdz = mdz * cb + fwd.z * (1 - cb);
    const back = CAM.back + Math.min(1, Math.abs(player.speed) / 30) * 2;
    _camPos.set(player.pos.x - mdx * back, player.pos.y + CAM.y, player.pos.z - mdz * back);
    camera.position.lerp(_camPos, 1 - Math.exp(-6 * dt));
    _look.set(player.pos.x + mdx * CAM.look, player.pos.y + 1.4, player.pos.z + mdz * CAM.look);
    camera.lookAt(_look);
    // v1.117: roll de cámara al girar/derrapar (juice; suave y amortiguado)
    const rollT = -player.steer * 0.055 * (player.drifting ? 1.7 : 1) * Math.min(1, Math.abs(player.speed) / 18);
    camRoll += (rollT - camRoll) * Math.min(1, 7 * dt);
    camera.rotateZ(camRoll);
    fovTarget = CAM.fov + ((settings.fov ?? 66) - 66) + (player.boostTimer > 0 ? 10 : 0) + Math.min(1, Math.abs(player.speed) / 30) * 6;
    if (shakeT > 0) {
      shakeT -= dt;
      const s = shakeT * 0.55;
      camera.position.x += (Math.random() - 0.5) * s;
      camera.position.y += (Math.random() - 0.5) * s;
    }
  }
  camera.fov += (fovTarget - camera.fov) * Math.min(1, 5 * dt);
  camera.updateProjectionMatrix();
}

let hiddenCountdown = false;

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  governor.update(rawDt * 1000, performance.now());

  if (paused) {
    updateSpeedFX(dt, false);   // viñeta/rayos off en pausa (el early-return no los toca)
    renderFrame();
    return;
  }

  elapsed += dt;
  // v1.120: laca arcoíris — el tinte del kart del jugador recorre el ciclo
  // cromático (el emissive lo realza con el bloom)
  if (settings.paint === RAINBOW_PAINT) {
    const rk = (state === 'race' || state === 'count' || state === 'results') ? player : karts[playerIdx];
    const rm = rk?.parts.paintMat;
    if (rm) {
      const h = (elapsed * 0.13) % 1;
      rm.color.setHSL(h, 0.85, 0.6);
      rm.emissive.setHSL(h, 0.95, 0.22);
    }
  }
  if (state === 'race' || state === 'count') {
    playerHalo.position.set(player.pos.x, player.pos.y + 0.06, player.pos.z);
    // Rebufo: el halo se tiñe de cian y late más rápido (aviso periférico)
    playerHalo.material.color.copy(haloBase);
    if (player.inDraft) playerHalo.material.color.lerp(haloDraft, 0.85);
    playerHalo.scale.setScalar(player.inDraft
      ? 1.1 + Math.sin(elapsed * 9) * 0.09
      : 1 + Math.sin(elapsed * 5) * 0.06);
    for (let i = 0; i < karts.length; i++) {
      const k = karts[i], sp = nameTags[i];
      const d = camera.position.distanceTo(k.pos);
      const on = k !== player && !k.ttOut && d < 42;
      sp.visible = on;
      // Emote de rival: 💫 mientras gira (item) y 💨 en rebufo; los que ya
      // terminaron no reaccionan (goma elástica/post-meta sin efecto)
      setEmote(i, on && !k.finished
        ? (k.spinTimer > 0 ? '💫' : (k.inDraft ? '💨' : null)) : null);
      if (on) {
        sp.position.set(k.pos.x, k.pos.y + 2.75, k.pos.z);
        // escala por distancia (cerca = más pequeña) + fundido <5.5 m para
        // que una etiqueta gigante no tape la escena (revisor v1.47)
        const sc = THREE.MathUtils.clamp(d / 12, 0.55, 1);
        sp.scale.set(2.3 * sc, 0.58 * sc, 1);
        sp.material.opacity = Math.min(1, (42 - d) / 14) * 0.92 *
          THREE.MathUtils.clamp((d - 3.5) / 2, 0, 1);
      }
    }
  } else {
    for (const sp of nameTags) sp.visible = false;
  }
  // Rampas de turbo: pulso de los chevrones + cruce del jugador (cd 2 s por
  // rampa; el flash del impacto decae con pd.flash)
  for (const pd of pads) {
    pd.cd = Math.max(0, pd.cd - dt);
    pd.flash = Math.max(0, pd.flash - dt * 2.5);
    pd.mesh.material.opacity = Math.min(1, 0.45 + 0.2 * Math.sin(elapsed * 3 + pd.x * 0.13) + pd.flash);
    if (state === 'race' && pd.cd === 0 &&
        Math.hypot(player.pos.x - pd.x, player.pos.z - pd.z) < 2.6) {
      pd.cd = 2; pd.flash = 0.5;
      player.boostTimer = Math.max(player.boostTimer, 0.9);
      shakeT = Math.max(shakeT, 0.12);   // empujón de cámara al cruzar la rampa
      audio.boost(); ui.toast('💨 ¡RAMPA!');
      if (settings.vibe !== false) navigator.vibrate?.(25);
    }
  }
  track.setCrowdExcite(track.crowdNear(player.pos));
  track.updateDecor(elapsed);
  // Meta: los FX de mundo (confetti, partículas, skids, fauna, lluvia) también
  // van en cámara lenta; el dt de updateRace reutiliza la misma escala
  const wDt = state === 'race' && finishDelay > 0 ? dt * FIN_SCALE : dt;
  updateConfetti(wDt);
  if (particles) particles.update(wDt);
  skids.update(wDt);
  if (birds.mesh.visible) birds.update(wDt);
  if (fireflies.points.visible) fireflies.update(wDt);
  if (storm) {
    // relámpago: cuenta atrás → doble pulso de luz y se apaga
    boltT -= wDt;
    if (boltT <= 0) {
      bolt = 0.14;
      boltT = 3.5 + Math.random() * 6.5;
      const a = Math.random() * Math.PI * 2;
      boltLight.position.set(Math.cos(a) * 80, 120, Math.sin(a) * 80);
      boltLight.target.position.copy(player.pos);
      if (state === 'race') audio.thunder();   // el trueno solo suena en carrera
    }
    boltLight.intensity = bolt > 0 ? (bolt > 0.08 ? 2.6 : 0.5) * (bolt / 0.14 + 0.4) : 0;
    if (bolt > 0) bolt -= wDt;
  }
  // Lluvia: gotas alrededor del jugador y salpicaduras tras los karts rapidos
  if (W.snow) snowFX.update(wDt, player.pos);   // v1.122: copos ondeantes
  if (W.rain) {
    rainFX.update(wDt, player.pos);
    if (particles) {
      for (const k of karts) {
        if (!k.offTrack && k.speed > 8 && Math.random() < wDt * 3) {
          particles.emit(k.pos.x, 0.12, k.pos.z, 1, 0x9fb6c8, { spread: 0.7, up: 0.8, life: 0.3, grav: 6 });
        }
      }
    }
    // Gotas que impactan en el asfalto: anillos de onda alrededor del jugador
    // (radio corto: HALF=8, para que caigan en pista) y de vez en cuando tras
    // los karts rápidos. El spawn solo fuera del menú; el update SIEMPRE
    // (si no, las ondas activas se congelan a medias al volver al menú).
    if (ripples) {
      if (state !== 'menu') {
        rippleT -= wDt;
        if (rippleT <= 0) {
          rippleT = 0.07;
          for (let i = 0; i < 2; i++) {
            const a = Math.random() * Math.PI * 2;
            const r = 3 + Math.random() * 3.5;
            ripples.spawn(player.pos.x + Math.cos(a) * r, player.pos.z + Math.sin(a) * r, 0.85, player.pos.y);
          }
          for (const k of karts) {
            if (!k.offTrack && k.speed > 10 && Math.random() < 0.25) {
              ripples.spawn(k.pos.x + (Math.random() - 0.5) * 3, k.pos.z + (Math.random() - 0.5) * 3, 0.7, k.pos.y);
            }
          }
        }
      }
      ripples.update(dt);
    }
    updateLens(dt, state === 'race' || state === 'count');
  }
  updateSpeedFX(dt, state === 'race' || state === 'count');
  sky.update(camera.position, dt);
  if (headlight) {
    const hfx = Math.sin(player.heading), hfz = Math.cos(player.heading);
    // elevado y 0.6 m delante: evita el hotspot plano sobre el propio kart
    headlight.position.set(player.pos.x + hfx * 0.6, player.pos.y + 1.35, player.pos.z + hfz * 0.6);
    headlight.target.position.set(player.pos.x + hfx * 15, player.pos.y + 0.1, player.pos.z + hfz * 15);
  }
  // El sol (y su sombra) sigue al jugador: sombras nítidas en toda la pista
  sun.position.copy(player.pos).addScaledVector(sunDir, 170);
  sun.target.position.copy(player.pos);

  if (state === 'count') {
    countdown -= dt;
    // Reves de motor en la parrilla: los tubos de escape escupen humo
    // mientras esperan la señal (vida arcade, muy barato)
    revT -= dt;
    if (revT <= 0 && particles) {
      revT = 0.1 + Math.random() * 0.18;
      for (const k of karts) {
        if (k.ttOut) continue;   // contrarreloj: rivales ocultos, sin humo en el aire
        if (Math.random() < 0.45) {
          const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
          const rx = fz, rz = -fx;                    // vector derecho del kart
          const s = Math.random() < 0.5 ? 0.26 : -0.26;
          // punta de los tubos de escape (±0.26, 0.78, −1.7): coincide con kart.js
          particles.emit(k.pos.x + rx * s - fx * 1.7, 0.78,
            k.pos.z + rz * s - fz * 1.7, 2, 0xbcc4cc,
            { spread: 0.9, up: 1.05, life: 0.55, grav: 1.5 });
        }
      }
    }
    const txt = countdown > 2.9 ? '3' : countdown > 1.9 ? '2' : countdown > 0.9 ? '1' : '¡GO!';
    if (txt !== lastCountText) {
      lastCountText = txt;
      ui.countdown(txt);
      if (txt === '¡GO!') audio.go(); else audio.beep();
      if (txt === '3') track.setStartLights(1);
      else if (txt === '2') track.setStartLights(2);
      else if (txt === '1') track.setStartLights(3);
      else if (txt === '¡GO!') { track.setStartLights(5, true); state = 'race'; hiddenCountdown = true; }
    }
    for (const kart of karts) kart.update(dt, {}, true);
    audio.setEngine(true, 0.08, false, false);
  } else if (state === 'race') {
    // finishDelay en segundos reales: se descuenta con dt crudo (el cinematic
    // dura lo que marca armFinish, sin importar la escala de cámara lenta)
    if (finishDelay > 0) finishDelay -= dt;
    updateRace(wDt);   // cámara lenta de meta (mundo + física)
    if (hiddenCountdown) { ui.countdown(null); hiddenCountdown = false; }
  }

  // Fuegos artificiales en los resultados de circuito nocturno
  if (state === 'results' && (W.night ?? 0) >= 0.6) {
    fwT -= dt;
    if (fwT <= 0) {
      fwT = 1.1 + Math.random() * 0.9;
      // hemisferio frontal CEÑIDO y altura baja: con ±1.2 rad y fy hasta 14
      // ~30% de los bursts se escapaban por el borde superior (revisor v1.33.0)
      const a = player.heading + (Math.random() - 0.5) * 1.4;   // ±~40°
      const dist = 14 + Math.random() * 10;
      const fx2 = player.pos.x + Math.sin(a) * dist;
      const fz2 = player.pos.z + Math.cos(a) * dist;
      const fy = 8 + Math.random() * 3.5;
      const FW = [0xffd23e, 0xe86aa6, 0x7fd4ff, 0x9dffb0, 0xff8a5c];
      fireworks.burst(fx2, fy, fz2, FW[(Math.random() * FW.length) | 0]);
    }
  }
  if (fireworks) fireworks.update(dt);

  updateCamera(dt);
  // El bloom respira con el turbo: golpe de luz al acelerar
  if (bloomPass) {
    const target = bloomBase + (player.boostTimer > 0 ? 0.28 : 0) + (player.spinTimer > 0 ? 0.1 : 0) + bloomPulse;
    bloomPass.strength += (target - bloomPass.strength) * Math.min(1, dt * 5);
    bloomPulse *= Math.exp(-5 * dt);
  }
  renderFrame();
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (composer) composer.setSize(innerWidth, innerHeight);
  governor.setCap(pixelRatioCap());
});

// ---------- PWA ----------
// v1.110: si hay actualización PWA pendiente, el botón de la pantalla de piloto
// parpadea; al tocarlo se salta la espera y se recarga con la versión nueva.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const upd = document.getElementById('btn-update');
    if (!upd) return;
    const show = () => { upd.hidden = false; };
    if (reg.waiting) show();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) show();
      });
    });
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'UPDATE_READY') show();
    });
    upd.addEventListener('click', () => {
      const w = reg.waiting ?? reg.installing;
      if (!w) { location.reload(); return; }
      upd.disabled = true;
      w.postMessage({ type: 'SKIP_WAITING' });
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      setTimeout(() => location.reload(), 2500);   // red de seguridad
    });
  }).catch(() => { });
}

// Depuración/automatización
window.__dbg = { karts, player, track, input, useItem, ui, camera, scene, birds, fireflies, trails, particles, fireworks, renderer, ripples, headlight, lensFX, speedFX, playerHalo, nameTags, stage, show: { get idx() { return showIdx(); }, get angle() { return showAngle; }, get dragging() { return !!showDrag; } },
  pickAt: (x, y) => {
    pickNdc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    pickRay.setFromCamera(pickNdc, camera);
    const h = pickRay.intersectObjects(karts.map((k) => k.parts.group), true)[0];
    return h ? kartIndexOf(h.object) : -1;
  },
  coins, pads, audio, get weather() { return WKEY; }, get cam() { return camMode; }, get bank() { return coinBank; }, bankAdd: (n) => { coinBank += n; saveBank(); }, dbgFinish: (v) => { if (state === 'race') { finishDelay = v; finishPending = true; } }, winFx: victoryBursts, get state() { return state; } };

animate();
