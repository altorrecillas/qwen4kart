import * as THREE from 'three';
import { mergeGeometries } from '../assets/utils/BufferGeometryUtils.js';
import { TRACKS } from './tracks-data.js';

const HALF = 8;         // semiancho del asfalto

// Fusiona las mallas de un grupo en una por material (reduce draw calls).
// Devuelve un grupo con las mallas fusionadas; null si algo falla (fallback).
function mergeStatic(container) {
  try {
    container.updateMatrixWorld(true);
    const buckets = new Map();
    container.traverse((o) => {
      if (!o.isMesh) return;
      // toNonIndexed: mergeGeometries exige indexación homogénea (mezcla
      // indexed/no-indexed fallaba con el warning "index attribute")
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      // clave completa: mismo tipo+color pero map/transparent/side distintos
      // NO deben fundirse (perderían textura o orden de dibujo)
      const key = o.material.type + ':' + o.material.color.getHex() + ':' +
        (o.material.map ? o.material.map.uuid : '-') + ':' +
        (o.material.transparent ? 1 : 0) + ':' + o.material.side + ':' +
        o.material.opacity + ':' + o.material.blending + ':' +
        (o.material.depthWrite ? 1 : 0) + ':' + (o.material.toneMapped ? 1 : 0);
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
      buckets.get(key).geos.push(g);
    });
    const out = new THREE.Group();
    for (const { mat, geos } of buckets.values()) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!merged) return null;
      const m = new THREE.Mesh(merged, mat);
      // transparentes/aditivos (haces de luz, decals) NO proyectan sombra:
      // una cuña sólida del cono sobre la pista quedaba dibujada al revés
      const solid = !mat.transparent && mat.blending !== THREE.AdditiveBlending;
      m.castShadow = solid;
      m.receiveShadow = solid;
      out.add(m);
    }
    return out;
  } catch { return null; }
}

// Fusiona in situ si se puede; si no, deja el grupo tal cual
function bakeStatic(container) {
  const baked = mergeStatic(container);
  if (!baked) return false;
  container.clear();
  // COPIA: container.add() retira el hijo de baked.children durante la
  // iteración y se saltaría un bucket entero (árboles sin copa, bulbos fuera)
  for (const m of [...baked.children]) container.add(m);
  return true;
}


function headingOf(t) { return Math.atan2(t.x, t.z); }

function trackTexture(L) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  // Asfalto procedural: grano por píxel + vetas + manchas + banda de goma
  // (caucho oscuro de dos marcas de neumáticos sobre la trazada), estilo juego
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const grain = (Math.random() - 0.5) * 26;
      const streak = Math.sin(x * 1.77) * 3 + Math.cos(x * 0.49) * 2;
      const patch = Math.sin(x * Math.PI / 64) * Math.cos(y * Math.PI / 128) * 5;
      const d1 = Math.abs(x - 96), d2 = Math.abs(x - 160);
      const rubber = Math.max(Math.pow(Math.max(0, 1 - d1 / 26), 2), Math.pow(Math.max(0, 1 - d2 / 26), 2)) * 15;
      const v = 62 + grain + streak + patch - rubber;
      img.data[i] = v; img.data[i + 1] = v + 2; img.data[i + 2] = v + 5; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // Líneas blancas de borde y central discontinua amarilla
  g.fillStyle = 'rgba(232,232,232,.92)';
  g.fillRect(7, 0, 6, 256);
  g.fillRect(243, 0, 6, 256);
  g.fillStyle = '#f6c945';
  for (let y = 0; y < 256; y += 64) g.fillRect(124, y, 8, 34);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, Math.max(1, Math.round(L / 14)));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = (x + y) % 2 ? '#111' : '#eee';
    g.fillRect(x * 16, y * 16, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bannerTexture(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#101828'; g.fillRect(0, 0, 512, 96);
  g.fillStyle = '#f59e0b'; g.fillRect(0, 0, 512, 8); g.fillRect(0, 88, 512, 8);
  g.fillStyle = '#fff';
  g.font = 'bold 56px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Decorados procedurales (respaldo si faltan los GLB de Blender) ----

// Sacude los vértices con un offset determinista por posición (los vértices
// duplicados de geometrías no indexadas se mueven igual → sin grietas)
function roughen(geo, amt) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    const f = h - Math.floor(h);
    p.setXYZ(i, x + (f - .5) * amt, y + ((f * 17) % 1 - .5) * amt, z + ((f * 31) % 1 - .5) * amt);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makeTree(s = 1, crown = 0x2e7d32, variant = 0) {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5230 });
  const leafMat = new THREE.MeshLambertMaterial({ color: crown, flatShading: true });
  leafMat.color.offsetHSL(0, (Math.random() - .5) * .06, (Math.random() - .5) * .07);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * s, 0.52 * s, 2 * s, 7), trunkMat);
  trunk.position.y = s;
  trunk.castShadow = true;
  g.add(trunk);
  if (variant === 0) {
    // Pino de 3 pisos: conos sacudidos (silueta orgánica, no embudo perfecto)
    for (const [y, r, h] of [[2.4, 2.3, 2.7], [4.2, 1.75, 2.3], [5.8, 1.15, 1.9]]) {
      const cone = new THREE.Mesh(roughen(new THREE.ConeGeometry(r * s, h * s, 9), 0.22 * s), leafMat);
      cone.position.y = y * s;
      cone.castShadow = true;
      g.add(cone);
    }
  } else if (variant === 1) {
    // Redonda: 2 bolas de icosaedro sacudidas
    for (const [y, r] of [[3.1, 2.1], [4.9, 1.45]]) {
      const ball = new THREE.Mesh(roughen(new THREE.IcosahedronGeometry(r * s, 1), 0.3 * s), leafMat);
      ball.position.y = y * s;
      ball.castShadow = true;
      g.add(ball);
    }
  } else if (variant === 2) {
    // Ciprés alto sacudido
    const cone = new THREE.Mesh(roughen(new THREE.ConeGeometry(1.05 * s, 6.4 * s, 8), 0.22 * s), leafMat);
    cone.position.y = 2 * s + 3.2 * s;
    cone.castShadow = true;
    g.add(cone);
  } else {
    // Frondosa: copa de 3 bolas sacudidas descentradas (sombra orgánica).
    // Solo se ve en el fallback procedural: applyModels sustituye el arbolado
    // por clones de tree.glb cuando el GLB carga
    for (const [y, r] of [[3.2, 1.9], [4.5, 1.5], [3.7, 1.2]]) {
      const ball = new THREE.Mesh(roughen(new THREE.IcosahedronGeometry(r * s, 1), 0.28 * s), leafMat);
      ball.position.set((Math.random() - 0.5) * 1.2 * s, y * s, (Math.random() - 0.5) * 1.2 * s);
      ball.castShadow = true;
      g.add(ball);
    }
  }
  return g;
}

function makeRock(s = 1) {
  const m = new THREE.Mesh(
    new THREE.DodecahedronGeometry(1.3 * s, 0),
    new THREE.MeshLambertMaterial({ color: 0x8d959e })
  );
  m.position.y = 0.6 * s;
  m.scale.y = 0.7;
  m.rotation.y = Math.random() * Math.PI;
  m.castShadow = true;
  return m;
}

function personGeo() {
  // Espectador procedural: cuerpo cónico + cabeza + piernas + brazo (origen en los pies)
  const body = new THREE.CylinderGeometry(0.30, 0.36, 0.85, 8);
  body.translate(0, 0.92, 0);
  const head = new THREE.SphereGeometry(0.24, 10, 8);
  head.translate(0, 1.58, 0);
  const legs = new THREE.CylinderGeometry(0.24, 0.24, 0.5, 8);
  legs.translate(0, 0.25, 0);
  // Brazo: caja fina con el origen en el hombro (para agitar rotando)
  const arm = new THREE.BoxGeometry(0.11, 0.52, 0.11);
  arm.translate(0, -0.26, 0);
  return { body, head, legs, arm };
}

const SHIRTS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf1c40f, 0x9b59b6, 0xe67e22, 0xecf0f1, 0x1abc9c];
const SKINS = [0xffdbac, 0xf1c27f, 0xe0ac69, 0xc68642, 0x8d5524];

export function createTrack(scene, quality = 'high', def = TRACKS[0], weather = def.weather) {
  const theme = def.theme || {};
  const N = def.samples || 360;
  const scale = def.scale || 1;
  // Controles opcionales [x, z, y]: cuestas. La altura de la calzada y de todo
  // lo colocado sobre ella sigue la curva; pistas planas (y ausente) = 0
  const curve = new THREE.CatmullRomCurve3(
    def.controls.map(p => new THREE.Vector3(p[0] * scale, (p[2] ?? 0) * scale, p[1] * scale)), true, 'centripetal'
  );
  curve.arcLengthDivisions = 1200;
  const pts = curve.getSpacedPoints(N);
  pts.pop(); // el último coincide con el primero (curva cerrada)
  // CatmullRom puede hacer overshoot bajo 0 entre controles con y: aplanar el
  // lóbulo negativo (la calzada nunca queda bajo el césped)
  for (const p of pts) if (p.y < 0) p.y = 0;
  const L = curve.getLength();

  const tan = [], nrm = [], curv = [], limit = [];
  for (let i = 0; i < N; i++) {
    const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
    const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    tan.push(t);
    nrm.push(new THREE.Vector3(t.z, 0, -t.x));
  }
  const spacing = L / N;
  for (let i = 0; i < N; i++) {
    const t1 = tan[(i - 1 + N) % N], t2 = tan[i];
    const cross = t1.x * t2.z - t1.z * t2.x;
    const dot = t1.x * t2.x + t1.z * t2.z;
    const ang = Math.atan2(Math.abs(cross), dot);
    // Con signo: + si la curva gira hacia -nrm (para colocar muros en el exterior)
    curv.push(Math.sign(cross) * ang);
    // Límite de velocidad por metro de arco (independiente del nº de muestras)
    limit.push(THREE.MathUtils.clamp(34 / (1 + (ang / spacing) * 7), 10, 30));
  }

  // Radio y lado del centro de curvatura por muestra. Un offset lineal a lo
  // largo de la normal se PLIEGA cuando supera el radio de curvatura (curvas
  // muy cerradas: el borde interior se solapa y "se corta"). edgeOff limita el
  // offset hacia el centro para que asfalto y bordillos sigan el borde real.
  const curvR = [], curvSide = [];
  for (let i = 0; i < N; i++) {
    curvR.push(Infinity); curvSide.push(0);
    const t1 = tan[(i - 1 + N) % N], t2 = tan[i];
    const cross = t1.x * t2.z - t1.z * t2.x;
    if (Math.abs(cross) < 1e-7) continue;
    // Centro: intersección de las perpendiculares (normales) de ambos tangentes
    const p1 = pts[(i - 1 + N) % N], p2 = pts[i];
    const n1x = t1.z, n1z = -t1.x, n2x = t2.z, n2z = -t2.x;
    const det = n1x * -n2z + n2x * n1z;
    if (Math.abs(det) < 1e-9) continue;
    const a = ((p2.x - p1.x) * -n2z + n2x * (p2.z - p1.z)) / det;
    if (Number.isFinite(a)) { curvR[i] = Math.abs(a); curvSide[i] = Math.sign(a); }
  }
  // Offset efectivo: hacia el lado del centro se limita a (R - 0.35); en el
  // lado exterior no hay plegamiento y se mantiene el offset nominal
  const edgeOff = (i, side, d) => {
    if (side !== curvSide[i]) return d;
    const r = curvR[i] - 0.35;
    return r < d ? Math.max(0, r) : d;
  };

  const group = new THREE.Group();
  scene.add(group);
  const obstacles = []; // colisiones de objetos estáticos (círculos XZ)
  const swayers = [];   // árboles que se mecen con el viento
  let neonMat = null;   // cinta neón nocturna (pulso en updateDecor)
  const flags = [];     // banderas que ondean
  const rotors = [];    // hélices de aerogeneradores (giran en updateDecor)
  const fireflyData = { base: [], attr: null };  // luciérnagas nocturnas
  const crowds = [];    // públicos animados
  let crowdEx = 0;      // emoción 0..1 (jugador cerca de la grada)
  let startLights = []; // luces de salida del arco

  // ---- Suelo (césped procedural: manchado + ruido, nada de color plano) ----
  function groundTexture(baseHex) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#' + new THREE.Color(baseHex).getHexString();
    g.fillRect(0, 0, 256, 256);
    // franjas de corte tipo F1: bandas alternadas de tono (con repeat 90
    // sobre el circulo de 1040 m, cada banda mide ~2.9 m)
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? 'rgba(255,255,235,.055)' : 'rgba(0,35,0,.075)';
      g.fillRect(i * 64, 0, 64, 256);
    }
    for (let i = 0; i < 26; i++) {                 // manchas (cesped recortado a distinto tono)
      g.fillStyle = Math.random() < 0.5 ? 'rgba(0,40,0,.10)' : 'rgba(255,255,220,.07)';
      const r = 18 + Math.random() * 42;
      g.beginPath();
      g.ellipse(Math.random() * 256, Math.random() * 256, r, r * 0.7, Math.random() * 3.14, 0, 6.29);
      g.fill();
    }
    for (let i = 0; i < 2600; i++) {               // ruido de briznas
      g.fillStyle = Math.random() < 0.5 ? 'rgba(0,30,0,.14)' : 'rgba(255,255,255,.05)';
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(90, 90);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(520, 48),
    new THREE.MeshLambertMaterial({ map: groundTexture(theme.ground ?? 0x5fb56a) })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.06;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- Asfalto (cinta) ----
  const pos = new Float32Array((N + 1) * 2 * 3);
  const uv = new Float32Array((N + 1) * 2 * 2);
  const nrmAttr = new Float32Array((N + 1) * 2 * 3);
  const idx = [];
  for (let i = 0; i <= N; i++) {
    const j = i % N, p = pts[j], n = nrm[j], v = i / N;
    const oA = edgeOff(j, 1, HALF), oB = edgeOff(j, -1, HALF);
    pos.set([p.x + n.x * oA, p.y + 0.02, p.z + n.z * oA,
             p.x - n.x * oB, p.y + 0.02, p.z - n.z * oB], i * 6);
    uv.set([0, v, 1, v], i * 4);
    nrmAttr.set([0, 1, 0, 0, 1, 0], i * 6);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tg.setAttribute('normal', new THREE.BufferAttribute(nrmAttr, 3));
  tg.setIndex(idx);
  const roadTex = trackTexture(L);
  // Rugosidad ruidosa: el asfalto deja de ser plano bajo la luz (seco y mojado)
  const roadRoughTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 150 + Math.random() * 105;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.copy(roadTex.repeat);
    t.anisotropy = 8;   // igual que el albedo: sin shimmer a ángulos rasantes
    return t;
  })();
  // Seco: estándar con rugosidad alta modulada (sombreado real, no Lambert plano)
  const roadDryMat = new THREE.MeshStandardMaterial({
    map: roadTex, roughnessMap: roadRoughTex, roughness: 1.0, metalness: 0.02,
    envMapIntensity: 0.35,
  });
  // Mojado: estandar con roughness baja → reflejos del cielo (PMREM) en el asfalto
  const roadWetMat = new THREE.MeshStandardMaterial({
    map: roadTex, roughnessMap: roadRoughTex, roughness: 0.28, metalness: 0.06,
    envMapIntensity: 1.5,
    color: 0x868d97,
  });
  const trackMesh = new THREE.Mesh(tg, roadDryMat);
  trackMesh.receiveShadow = true;
  group.add(trackMesh);

  // ---- Charcos de lluvia (solo con pista mojada): discos casi espejo que
  // reflejan el environment PMREM del domo ----
  const puddles = new THREE.Group();
  const puddleSpots = [];   // centros para el salpicazón al pasar por ellos
  {
    const geos = [];
    for (let i = 0; i < 16; i++) {
      const j = Math.floor(((i + 0.37) * N) / 16) % N;
      const p = pts[j], n = nrm[j], t = tan[j];
      const rr = 1.3 + ((i * 0.754) % 1) * 2.3;
      // eje largo a lo largo de la pista y centro clampado para no salir de la calzada
      const off = ((i * 0.618) % 1 * 2 - 1) * Math.max(0, HALF - rr - 0.4);
      const g = new THREE.CircleGeometry(rr, 18);
      g.rotateX(-Math.PI / 2);
      g.scale(1.6, 1, 1);
      g.rotateY(Math.atan2(-t.z, t.x));
      g.translate(p.x + n.x * off, p.y + 0.028, p.z + n.z * off);
      geos.push(g);
      puddleSpots.push({ x: p.x + n.x * off, z: p.z + n.z * off, y: p.y, rx: rr * 1.6, rz: rr, tx: t.x, tz: t.z });
    }
    const merged = mergeGeometries(geos, false);
    if (merged) {
      puddles.add(new THREE.Mesh(merged, new THREE.MeshStandardMaterial({
        color: 0x10141b, roughness: 0.06, metalness: 0.9, envMapIntensity: 2.4,
        transparent: true, opacity: 0.92
      })));
      puddles.visible = false;
      group.add(puddles);
    }
  }

  // ---- Bordillos rojiblancos en los bordes ----
  function curbTexture() {
    const c = document.createElement('canvas');
    c.width = 8; c.height = 64;
    const g = c.getContext('2d');
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#e23b3b' : '#f3f3f3';
      g.fillRect(0, i * 16, 8, 16);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, Math.max(1, Math.round(L / 2.4)));
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  {
    const cw = 1.35;
    const cpos = new Float32Array((N + 1) * 2 * 2 * 3);
    const cuv = new Float32Array((N + 1) * 2 * 2 * 2);
    const cidx = [];
    let vp = 0, vu = 0;
    for (const side of [1, -1]) {
      const base = vp / 3;
      for (let i = 0; i <= N; i++) {
        const j = i % N, p = pts[j], n = nrm[j], v = i / N;
        // Mismos samples que el asfalto; el offset se limita por curvatura para
        // que la cinta siga el borde sin plegarse en curvas cerradas
        const i0 = edgeOff(j, side, HALF), i1 = Math.max(edgeOff(j, side, HALF + cw), i0 + 0.15);
        cpos.set([p.x + n.x * side * i0, p.y + 0.045, p.z + n.z * side * i0,
                  p.x + n.x * side * i1, p.y + 0.045, p.z + n.z * side * i1], vp);
        cuv.set([0, v, 1, v], vu);
        vp += 6; vu += 4;
        if (i < N) {
          const a = base + i * 2;
          if (side > 0) cidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else cidx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
    cg.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
    cg.setIndex(cidx);
    cg.computeVertexNormals();
    const curbs = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ map: curbTexture(), side: THREE.DoubleSide }));
    curbs.receiveShadow = true;
    group.add(curbs);
  }

  // ---- Hombro de tierra/grava fuera de los bordillos: el circuito parece
  // "construido" (asfalto → bordillo → grava → cesped) en vez de cesped pegado
  // al asfalto; same ribbon que bordillos siguiendo el borde real ----
  {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#b7a077';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(90,70,45,.25)' : 'rgba(240,228,200,.22)';
      g.fillRect(Math.random() * 64, Math.random() * 64, 1.5, 1.5);
    }
    const gt = new THREE.CanvasTexture(c);
    gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
    gt.repeat.set(2, Math.max(1, Math.round(L / 6)));
    gt.colorSpace = THREE.SRGBColorSpace;
    const i0 = HALF + 1.35, i1 = HALF + 2.95;
    const dpos = new Float32Array((N + 1) * 2 * 2 * 3);
    const duv = new Float32Array((N + 1) * 2 * 2 * 2);
    const didx = [];
    let vp = 0, vu = 0;
    for (const side of [1, -1]) {
      const base = vp / 3;
      for (let i = 0; i <= N; i++) {
        const j = i % N, p = pts[j], n = nrm[j], v = i / N;
        const o0 = edgeOff(j, side, i0), o1 = Math.max(edgeOff(j, side, i1), o0 + 0.15);
        dpos.set([p.x + n.x * side * o0, p.y + 0.032, p.z + n.z * side * o0,
                  p.x + n.x * side * o1, p.y + 0.032, p.z + n.z * side * o1], vp);
        duv.set([0, v, 1, v], vu);
        vp += 6; vu += 4;
        if (i < N) {
          const a = base + i * 2;
          if (side > 0) didx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dg.setAttribute('uv', new THREE.BufferAttribute(duv, 2));
    dg.setIndex(didx);
    dg.computeVertexNormals();
    const dirt = new THREE.Mesh(dg, new THREE.MeshLambertMaterial({ map: gt, side: THREE.DoubleSide }));
    dirt.receiveShadow = true;
    group.add(dirt);
  }

  // ---- Faldén de tierra bajo la calzada elevada (cuestas): pared vertical
  // desde el borde del hombro hasta el suelo; sin él la pista parecería una
  // cinta flotante sobre las cuestas. En pistas planas no genera quads ----
  {
    const o = HALF + 2.95;   // borde exterior del hombro de grava
    const sPos = new Float32Array((N + 1) * 2 * 2 * 3);
    const sIdx = [];
    let vp = 0;
    for (const side of [1, -1]) {
      const base = vp / 3;
      for (let i = 0; i <= N; i++) {
        const j = i % N, p = pts[j], n = nrm[j];
        const off = edgeOff(j, side, o);
        const x = p.x + n.x * side * off, z = p.z + n.z * side * off;
        sPos.set([x, p.y + 0.03, z, x, -0.06, z], vp);
        vp += 6;
        if (i < N && (p.y > 0.04 || pts[(i + 1) % N].y > 0.04)) {
          const a = base + i * 2;
          if (side > 0) sIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else sIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
    }
    if (sIdx.length) {
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
      sg.setIndex(sIdx);
      sg.computeVertexNormals();
      const skirt = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0x8a7355, side: THREE.DoubleSide }));
      skirt.receiveShadow = true;
      group.add(skirt);
    }
  }

  // ---- Línea blanca de borde sobre el asfalto: el circuito lee como
  // trazado real (asfalto → línea → bordillo → grava → cesped) ----
  {
    const epos = new Float32Array((N + 1) * 2 * 2 * 3);
    const eidx = [];
    let vp = 0;
    for (const side of [1, -1]) {
      const base = vp / 3;
      for (let i = 0; i <= N; i++) {
        const j = i % N, p = pts[j], n = nrm[j];
        const o0 = edgeOff(j, side, HALF - 0.62), o1 = edgeOff(j, side, HALF - 0.26);
        epos.set([p.x + n.x * side * o0, p.y + 0.026, p.z + n.z * side * o0,
                  p.x + n.x * side * o1, p.y + 0.026, p.z + n.z * side * o1], vp);
        vp += 6;
        if (i < N) {
          const a = base + i * 2;
          if (side > 0) eidx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else eidx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      }
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(epos, 3));
    eg.setIndex(eidx);
    eg.computeVertexNormals();
    // Basic (sin luz): el Lambert se teñía de cyan con el ambient azul
    // nocturno y el bloom lo encendía como neón; gris constante neutro
    const edgeLines = new THREE.Mesh(eg, new THREE.MeshBasicMaterial({
      color: 0x98a4b0, side: THREE.DoubleSide, name: 'edge-line',
    }));
    group.add(edgeLines);
  }

  // ---- Línea de meta ----
  const startTex = checkerTexture();
  startTex.wrapS = startTex.wrapT = THREE.RepeatWrapping;
  startTex.repeat.set(2, 1); // cuadros de ~1 m
  const start = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, 4),
    new THREE.MeshLambertMaterial({ map: startTex })
  );
  start.rotation.x = -Math.PI / 2;
  start.rotation.z = headingOf(tan[0]); // ancho de la franja cruzado con la pista
  start.position.set(pts[0].x, pts[0].y + 0.04, pts[0].z);
  group.add(start);

  // ---- Arco de meta con luces de salida ----
  const arch = new THREE.Group();
  const archStruct = new THREE.Group(); // estructura sustituible por el GLB de Blender
  arch.add(archStruct);
  // Pilares con acabado ligeramente especular (Standard + PMREM): el Lambert
  // plano los quemaba con el bloom nocturno (look "pro")
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.5, metalness: 0.05 });
  const px = HALF + 1.6;
  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.3, 7.5, 1.3), pillarMat);
    pillar.position.set(sx * px, 3.75, 0);
    pillar.castShadow = true;
    archStruct.add(pillar);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(px * 2 + 1.3, 1.7, 1.4),
    new THREE.MeshLambertMaterial({ color: 0x101828 }));
  top.position.y = 7.6;
  top.castShadow = true;
  archStruct.add(top);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(px * 2 + 1.2, 1.6),
    new THREE.MeshBasicMaterial({ map: bannerTexture('KARTS DE BARRIO') }));
  banner.position.set(0, 7.6, 0.75);
  arch.add(banner);
  const banner2 = banner.clone();
  banner2.position.z = -0.75;
  banner2.rotation.y = Math.PI;
  arch.add(banner2);
  // 5 luces de salida (rojas → verde)
  for (let i = 0; i < 5; i++) {
    const lm = new THREE.MeshLambertMaterial({ color: 0x20242c, emissive: 0x000000 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), lm);
    lamp.position.set((i - 2) * 2.1, 6.3, 0.72);
    arch.add(lamp);
    startLights.push(lm);
  }
  arch.position.copy(pts[0]);
  arch.rotation.y = headingOf(tan[0]);
  group.add(arch);
  // Columnas del arco como obstáculos
  for (const sx of [-1, 1]) {
    obstacles.push({
      x: pts[0].x + nrm[0].x * sx * (HALF + 1.6),
      z: pts[0].z + nrm[0].z * sx * (HALF + 1.6),
      r: 1.4
    });
  }

  // ---- Decorado nocturno: postes con bulbo cálido y charco de luz en pista,
  // luciérnagas y bordes neón. Se construye SIEMPRE y su visibilidad la
  // conmuta el clima (v1.100: clima aleatorio/elegible en cualquier circuito)
  const nightG = new THREE.Group();
  {
    const lampStatic = new THREE.Group();
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3a4150 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2ae, toneMapped: false });
    // textura del haz: degradado vertical (CanvasGradient sobre canvas 8×64)
    const sc = document.createElement('canvas');
    sc.width = 8; sc.height = 64;
    const sg = sc.getContext('2d');
    const lg2 = sg.createLinearGradient(0, 0, 0, 64);
    lg2.addColorStop(0, 'rgba(255,226,174,0.20)');
    lg2.addColorStop(0.6, 'rgba(255,214,150,0.06)');
    lg2.addColorStop(1, 'rgba(255,214,150,0)');
    sg.fillStyle = lg2;
    sg.fillRect(0, 0, 8, 64);
    const shaftTex = new THREE.CanvasTexture(sc);
    shaftTex.colorSpace = THREE.SRGBColorSpace;
    const shaftMat = new THREE.MeshBasicMaterial({
      map: shaftTex, transparent: true, depthWrite: false, toneMapped: false,
      // DoubleSide: con FrontSide el haz desaparecía al entrar la cámara en
      // el cono; alfa rebajado para compensar la doble pared aditiva
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const UP = new THREE.Vector3(0, 1, 0);
    const pools = [];
    const poolGeo = new THREE.CircleGeometry(5.4, 20);
    poolGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < N; i += 32) {
      const side = (i / 32) % 2 ? 1 : -1;
      const p = pts[i], n = nrm[i];
      const bx = p.x + n.x * side * (HALF + 5.0), bz = p.z + n.z * side * (HALF + 5.0);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 7, 6), poleMat);
      pole.position.set(bx, 3.5, bz);
      lampStatic.add(pole);
      // brazo hacia la pista: orientado del tope del poste hacia el interior
      const dir = new THREE.Vector3(-n.x * side, 0, -n.z * side);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 6), poleMat);
      arm.quaternion.setFromUnitVectors(UP, dir);
      arm.position.set(bx + dir.x * 1.8, 6.9, bz + dir.z * 1.8);
      lampStatic.add(arm);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 6), bulbMat);
      bulb.position.set(bx + dir.x * 3.6, 6.8, bz + dir.z * 3.6);
      lampStatic.add(bulb);
      // Hacer de luz volumétrico: cono aditivo del bulbo al charco, con
      // degradado vertical (fuerte arriba, fundido abajo)
      {
        const bulbP = new THREE.Vector3(bx + dir.x * 3.6, 6.8, bz + dir.z * 3.6);
        const poolP = new THREE.Vector3(p.x + n.x * side * (HALF - 2.2), p.y + 0.04, p.z + n.z * side * (HALF - 2.2));
        const axisV = poolP.clone().sub(bulbP);
        const len = axisV.length();
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.7, len, 12, 1, true), shaftMat);
        cone.position.copy(bulbP).add(poolP).multiplyScalar(0.5);
        // ápex (+Y local) hacia el bulbo
        cone.quaternion.setFromUnitVectors(UP, axisV.clone().negate().normalize());
        lampStatic.add(cone);
      }
      // charco de luz sobre el borde de la pista (decal aditivo suave)
      const g = poolGeo.clone();
      g.translate(p.x + n.x * side * (HALF - 2.2), p.y + 0.035, p.z + n.z * side * (HALF - 2.2));
      pools.push(g);
    }
    bakeStatic(lampStatic);
    nightG.add(lampStatic);
    const pc = document.createElement('canvas');
    pc.width = pc.height = 128;
    const pg = pc.getContext('2d');
    const rg = pg.createRadialGradient(64, 64, 6, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,226,174,.8)');
    rg.addColorStop(0.5, 'rgba(255,214,150,.3)');
    rg.addColorStop(1, 'rgba(255,214,150,0)');
    pg.fillStyle = rg;
    pg.fillRect(0, 0, 128, 128);
    const poolTex = new THREE.CanvasTexture(pc);
    poolTex.colorSpace = THREE.SRGBColorSpace;
    const poolMerged = mergeGeometries(pools, false);
    if (poolMerged) {
      const pool = new THREE.Mesh(poolMerged, new THREE.MeshBasicMaterial({
        map: poolTex, transparent: true, depthWrite: false, toneMapped: false
      }));
      pool.renderOrder = 3;
      nightG.add(pool);
    }
    // Luciérnagas: puntos cálidos aditivos que flotan junto a la pista
    {
      const fpos = new Float32Array(16 * 3);
      const flyMinD = [];  // clearance final por luciérnaga (auditoría)
      for (let i = 0; i < 16; i++) {
        const p = pts[(i * 37) % N], n = nrm[(i * 37) % N];
        const base = i % 2 ? 1 : -1;
        // Revisor v1.91 MEDIO: empujar por la normal propia no escapaba de la
        // sección vecina (en catalunya caía justo en su dirección). Búsqueda
        // de candidatos por ambos lados y offsets; si ninguno despeja, empuje
        // radial desde la muestra más cercana reverificando cada paso. El
        // bamboleo ±0.8 de updateDecor no devuelve al asfalto (margen ≥1.2)
        let x = 0, z = 0, found = false;
        for (let s = 0; s < 2 && !found; s++) {
          const side = s ? -base : base;
          for (let off = HALF + 4; off <= HALF + 14; off += 2) {
            const cx = p.x + n.x * side * off, cz = p.z + n.z * side * off;
            let near = Infinity;
            for (let j = 0; j < N; j++) {
              const dx = cx - pts[j].x, dz = cz - pts[j].z;
              const d2 = dx * dx + dz * dz;
              if (d2 < near) near = d2;
            }
            if (Math.sqrt(near) >= HALF + 2) { x = cx; z = cz; found = true; break; }
          }
        }
        if (!found) {
          x = p.x + n.x * base * (HALF + 4);
          z = p.z + n.z * base * (HALF + 4);
          for (let t = 0; t < 12; t++) {
            let nj = -1, nd = Infinity;
            for (let j = 0; j < N; j++) {
              const dx = x - pts[j].x, dz = z - pts[j].z;
              const d2 = dx * dx + dz * dz;
              if (d2 < nd) { nd = d2; nj = j; }
            }
            nd = Math.sqrt(nd);
            if (nd >= HALF + 2) break;
            const ux = nd > 0.5 ? (x - pts[nj].x) / nd : n.x * base;
            const uz = nd > 0.5 ? (z - pts[nj].z) / nd : n.z * base;
            x += ux * (HALF + 2 - nd + 0.5);
            z += uz * (HALF + 2 - nd + 0.5);
          }
        }
        let near = Infinity;
        for (let j = 0; j < N; j++) {
          const dx = x - pts[j].x, dz = z - pts[j].z;
          const d2 = dx * dx + dz * dz;
          if (d2 < near) near = d2;
        }
        flyMinD.push(Math.sqrt(near));
        const y = p.y + 0.7 + ((i * 29) % 100) / 62;
        fireflyData.base.push({ x, z, y, ph: (i * 1.7) % 6.28, sp: 0.5 + ((i * 13) % 10) / 14 });
        fpos.set([x, y, z], i * 3);
      }
      const fgeo = new THREE.BufferGeometry();
      fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
      const fc = document.createElement('canvas');
      fc.width = fc.height = 32;
      const fg = fc.getContext('2d');
      const frg = fg.createRadialGradient(16, 16, 1, 16, 16, 16);
      frg.addColorStop(0, 'rgba(255,236,170,1)');
      frg.addColorStop(0.4, 'rgba(255,213,77,.5)');
      frg.addColorStop(1, 'rgba(255,213,77,0)');
      fg.fillStyle = frg;
      fg.fillRect(0, 0, 32, 32);
      const ftex = new THREE.CanvasTexture(fc);
      ftex.colorSpace = THREE.SRGBColorSpace;
      const flies = new THREE.Points(fgeo, new THREE.PointsMaterial({
        map: ftex, color: 0xffe9a8, size: 0.55, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
        name: 'fireflies',
      }));
      flies.renderOrder = 4;
      fireflyData.attr = fgeo.getAttribute('position');
      window.__flyMinD = flyMinD;  // hook de auditoría: clearance por luciérnaga
      nightG.add(flies);
    }
    // Bordes neón: cintas aditivas a ambos lados de la calzada (look Tron
    // nocturno); el pulso lo da updateDecor
    {
      const off = HALF + 0.35, wid = 0.55;
      const posArr = [], idx = [];
      let vi = 0;
      const step = quality === 'low' ? 4 : 2;   // low: cinta más barata (N=800 par en todos los tracks)
      for (let i = 0; i < N; i += step) {
        const j = (i + step) % N;
        const p = pts[i], n = nrm[i], q = pts[j], m = nrm[j];
        for (const s of [1, -1]) {
          // edgeOff: en tramos estrechos el asfalto se encoge hacia el centro
          // de curvatura; la cinta debe seguir el bordillo, no flotar sobre
          // el césped (revisor v1.45). Ancho mínimo 0.15: en horquillas el
          // clamp interior igualaba o1/o2 y dejaba quads de ancho cero (revisor v1.46)
          const o1 = edgeOff(i, s, off);
          const o2 = Math.max(edgeOff(i, s, off + wid), o1 + 0.15);
          const o3 = Math.max(edgeOff(j, s, off + wid), edgeOff(j, s, off) + 0.15);
          const o4 = edgeOff(j, s, off);
          posArr.push(
            p.x + n.x * o1 * s, p.y + 0.055, p.z + n.z * o1 * s,
            p.x + n.x * o2 * s, p.y + 0.055, p.z + n.z * o2 * s,
            q.x + m.x * o3 * s, q.y + 0.055, q.z + m.z * o3 * s,
            q.x + m.x * o4 * s, q.y + 0.055, q.z + m.z * o4 * s
          );
          idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
          vi += 4;
        }
      }
      const rg2 = new THREE.BufferGeometry();
      rg2.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      rg2.setIndex(idx);
      neonMat = new THREE.MeshBasicMaterial({
        color: 0x35d0ff, transparent: true, opacity: 0.4, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      });
      nightG.add(new THREE.Mesh(rg2, neonMat));
    }
  }
  nightG.visible = weather === 'night';
  group.add(nightG);

  // ---- Banderas ----
  function makeFlag(color) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.11, 6.5, 6),
      new THREE.MeshLambertMaterial({ color: 0xdfe6ee })
    );
    pole.position.y = 3.25;
    g.add(pole);
    const fg = new THREE.PlaneGeometry(2.8, 1.7, 12, 4);
    fg.translate(1.4, 0, 0); // borde izquierdo pegado al mástil
    const flag = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
    flag.position.y = 5.5;
    g.add(flag);
    flags.push({ geo: fg, base: fg.attributes.position.array.slice(), phase: Math.random() * 6.28 });
    return g;
  }

  // ---- Gradas con público animado ----
  const stepMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8 });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xef4444 });
  const postMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
  const defGeo = personGeo();

  function buildCrowd(parent, rows, perRow) {
    const members = [];
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const headMat = new THREE.MeshLambertMaterial({ color: 0xffffff }); // color por instancia (tonos de piel)
    const legsMat = new THREE.MeshLambertMaterial({ color: 0x3a3f4c });
    const bodyIM = new THREE.InstancedMesh(defGeo.body, bodyMat, rows * perRow);
    const headIM = new THREE.InstancedMesh(defGeo.head, headMat, rows * perRow);
    const legsIM = new THREE.InstancedMesh(defGeo.legs, legsMat, rows * perRow);
    const armMat = new THREE.MeshLambertMaterial({ color: 0xffffff }); // color = camiseta (brazo levantado)
    const armsIM = new THREE.InstancedMesh(defGeo.arm, armMat, rows * perRow);
    const col = new THREE.Color();
    let n = 0;
    for (let r = 0; r < rows; r++) {
      const topY = 0.55 * (r + 1);
      for (let i = 0; i < perRow; i++) {
        const x = -11.5 + (23 / (perRow - 1)) * i + (Math.random() - 0.5) * 0.7;
        const z = r * 1.05 + 0.55 + (Math.random() - 0.5) * 0.4;
        members.push({
          x, y: topY, z,
          phase: Math.random() * 6.28,
          speed: 2.6 + Math.random() * 1.6,
          s: 0.82 + Math.random() * 0.22          // tallas variadas
        });
        col.setHex(SHIRTS[(Math.random() * SHIRTS.length) | 0]);
        bodyIM.setColorAt(n, col);
        armsIM.setColorAt(n, col);
        col.setHex(SKINS[(Math.random() * SKINS.length) | 0]);
        headIM.setColorAt(n, col);
        n++;
      }
    }
    bodyIM.instanceColor.needsUpdate = true;
    headIM.instanceColor.needsUpdate = true;
    armsIM.instanceColor.needsUpdate = true;
    parent.add(bodyIM, headIM, legsIM, armsIM);
    const crowd = { members, bodyIM, headIM, legsIM, armsIM, dummy: new THREE.Object3D() };
    crowds.push(crowd);
    updateCrowd(crowd, 0);
    return crowd;
  }

  const standSpots = [];
  const standStructs = []; // estructuras sustituibles por el GLB de Blender
  // Distancia minima a la linea central (para no poner gradas sobre otro tramo)
  const minTrackDist = (x, z) => {
    let m = Infinity;
    for (let i = 0; i < N; i++) {
      const dx = pts[i].x - x, dz = pts[i].z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < m) m = d2;
    }
    return Math.sqrt(m);
  };
  // Busca hueco libre: lado deseado, lado opuesto y desplazos a lo largo del circuito
  const placeStand = (si0, side0) => {
    const tries = [[si0, side0], [si0, -side0]];
    for (let k = 1; k <= 40; k++) {
      tries.push([(si0 + k * 7) % N, side0], [(si0 - k * 7 + N) % N, side0]);
    }
    for (const [si, side] of tries) {
      const p = pts[si], n = nrm[si], t = tan[si];
      const x = p.x + n.x * side * (HALF + 11);
      const z = p.z + n.z * side * (HALF + 11);
      // Toda la huella (ancho 26 a lo largo de la pista + fondo 10 hacia
      // fuera) debe quedar fuera del asfalto de cualquier tramo
      const ox = n.x * side * 10, oz = n.z * side * 10;
      const corners = [
        [x, z],
        [x + t.x * 13, z + t.z * 13], [x - t.x * 13, z - t.z * 13],
        [x + ox, z + oz],
        [x + t.x * 13 + ox, z + t.z * 13 + oz], [x - t.x * 13 + ox, z - t.z * 13 + oz],
      ];
      if (corners.every(([px, pz]) => minTrackDist(px, pz) >= HALF + 3)) return { si, side, x, z };
    }
    return null;
  };
  const balloonGeo = new THREE.SphereGeometry(0.42, 10, 8);
  const balloonCols = [0xef4444, 0xffd54d, 0x3b82f6, 0x22c55e];
  for (const [si0, side0] of [[Math.floor(N * 0.03), 1], [Math.floor(N * 0.55), -1]]) {
    const spot = placeStand(si0, side0);
    if (!spot) continue;
    const { si, side, x: sx, z: sz } = spot;
    const stand = new THREE.Group();
    const struct = new THREE.Group();
    stand.add(struct);
    standStructs.push(struct);
    standSpots.push(new THREE.Vector3(pts[si].x, pts[si].y, pts[si].z));
    // fallback procedural (mismo diseño que stand.glb: 8 filas de 0.55×1.05)
    for (let r = 0; r < 8; r++) {
      const h = 0.55 * (r + 1);
      const step = new THREE.Mesh(new THREE.BoxGeometry(26, h, 1.05), stepMat);
      step.position.set(0, h / 2, r * 1.05 + 0.525);
      step.castShadow = true;
      struct.add(step);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(27.6, 0.25, 11.8), roofMat);
    roof.position.set(0, 7.15, 4.3);
    roof.castShadow = true;
    struct.add(roof);
    // Tira de focos bajo el borde del techo: de noche brilla (la pilla el
    // bloom) y de día lee como luminaria montada. Va en `stand` (no en
    // `struct`, que useStand sustituye por el GLB)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(26, 0.14, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false }));
    strip.position.set(0, 6.9, -0.4);
    stand.add(strip);
    for (const [cx, cz] of [[-9.5, 9.8], [9.5, 9.8]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 7.4, 8), postMat);
      post.position.set(cx, 3.7, cz);
      struct.add(post);
    }
    // Banderas en las esquinas traseras
    const f1 = makeFlag(0xef4444); f1.position.set(-13.8, 0, 9.6);
    const f2 = makeFlag(0xffd54d); f2.position.set(13.8, 0, 9.6); f2.rotation.y = Math.PI;
    stand.add(f1, f2);
    // Ramo de globos en las esquinas traseras: toque de feria arcade.
    // Emisivos tenues para que se lean de noche sin quemar el bloom
    for (const bx of [-12.6, 12.6]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.4, 6), postMat);
      pole.position.set(bx, 2.2, 10.8);
      stand.add(pole);
      for (let bi = 0; bi < 3; bi++) {
        const col = balloonCols[(bi + (bx > 0 ? 1 : 0)) % 4];
        const bl = new THREE.Mesh(balloonGeo, new THREE.MeshLambertMaterial({
          color: col, emissive: col, emissiveIntensity: 0.35, name: 'balloon',
        }));
        bl.position.set(bx + (bi - 1) * 0.5, 4.9 + bi * 0.5, 10.8 + (bi % 2) * 0.4);
        stand.add(bl);
      }
    }
    buildCrowd(stand, 8, quality === 'low' ? 12 : 18);

    // Orientacion: el frente mira a la pista; el ancho (26 m) queda a lo
    // largo del circuito y la profundidad (~10 m) hacia fuera (paralela)
    const n = nrm[si];
    stand.position.set(sx, 0, sz);
    stand.rotation.y = headingOf({ x: n.x * side, z: n.z * side });
    group.add(stand);
    // 3 círculos a lo largo de la grada
    const hx = tan[si].x, hz = tan[si].z;
    for (const off of [-8, 0, 8]) obstacles.push({ x: sx + hx * off, z: sz + hz * off, r: 5.5 });
  }

  // ---- Vida del circuito: vallas, neumáticos, comisarios, pylones y parrilla ----
  const SPONSORS = ['KARTS BARRIO', 'GARRAF', 'MONTMELÓ', 'TURBO MAX', 'GP ESPAÑA', 'ALTORRECILLAS'];
  const boardMats = SPONSORS.map((s) => new THREE.MeshLambertMaterial({ map: bannerTexture(s), side: THREE.DoubleSide }));
  const boardGeo = new THREE.PlaneGeometry(6, 1.15);
  const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.8, 5);
  const boardPostMat = new THREE.MeshLambertMaterial({ color: 0x3a4150 });
  for (let k = 0; k < 14; k++) {
    const i = Math.floor(((k + 0.5) / 14) * N);
    const side = k % 2 ? 1 : -1;
    const p = pts[i], n = nrm[i];
    const bx = p.x + n.x * side * (HALF + 2.5), bz = p.z + n.z * side * (HALF + 2.5);
    const board = new THREE.Mesh(boardGeo, boardMats[k % boardMats.length]);
    board.position.set(bx, p.y + 0.85, bz);
    board.rotation.y = headingOf({ x: -side * n.x, z: -side * n.z });
    group.add(board);
    for (const off of [-2.6, 2.6]) {
      const post = new THREE.Mesh(postGeo, boardPostMat);
      post.position.set(bx + tan[i].x * off, p.y + 0.4, bz + tan[i].z * off);
      group.add(post);
    }
  }
  // Tablones de distancia (faltan 300/200/100 m para la meta): mismo formato
  // que las vallas pero con textura numérica blanca
  {
    const distTex = (label) => {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d');
      g.fillStyle = '#f2f4f6'; g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#c8102e'; g.fillRect(0, 0, 256, 8); g.fillRect(0, 56, 256, 8);
      g.fillStyle = '#14171d';
      g.font = 'bold 40px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(label, 128, 34);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide });
    };
    const distGeo = new THREE.PlaneGeometry(1.7, 0.55);
    // muestras a paso uniforme: la meta (muestra 0) está a L metros; una
    // muestra a D metros de meta es i = N * (1 - D/L)
    for (const D of [300, 200, 100]) {
      const i = Math.max(0, Math.round(N * (1 - D / L))) % N;
      const side = 1;
      const p = pts[i], n = nrm[i];
      // desplazamiento tangencial para no solaparse con la valla de ese tramo
      const bx = p.x + n.x * side * (HALF + 2.5) + tan[i].x * 4.2;
      const bz = p.z + n.z * side * (HALF + 2.5) + tan[i].z * 4.2;
      const board = new THREE.Mesh(distGeo, distTex(D + ' m'));
      board.position.set(bx, p.y + 1.85, bz);
      board.rotation.y = headingOf({ x: -side * n.x, z: -side * n.z });
      group.add(board);
      const post = new THREE.Mesh(postGeo, boardPostMat);
      post.position.set(bx, p.y + 0.9, bz);
      post.scale.y = 2.2;
      group.add(post);
    }
  }
  // Tablón LED con la clasificación en vivo (junto a la meta, emite: bloom
  // nocturno lo pilla). draw(entries) lo repinta main.js ~1 vez/segundo.
  let leaderDraw = null;
  {
    const i = Math.max(0, Math.round(N * (1 - 45 / L))) % N;
    const p = pts[i], n = nrm[i];
    const bx = p.x - n.x * (HALF + 3.4) + tan[i].x * 5.0;
    const bz = p.z - n.z * (HALF + 3.4) + tan[i].z * 5.0;
    const lc = document.createElement('canvas');
    lc.width = 512; lc.height = 256;
    const lt = new THREE.CanvasTexture(lc);
    lt.colorSpace = THREE.SRGBColorSpace;
    lt.anisotropy = 4;   // legibilidad en ángulos rasantes
    const led = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.3),
      new THREE.MeshBasicMaterial({ map: lt, side: THREE.DoubleSide }));
    led.position.set(bx, 3.4, bz);
    led.rotation.y = headingOf({ x: n.x, z: n.z });
    group.add(led);
    const ledPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.4, 6),
      new THREE.MeshLambertMaterial({ color: 0x2b3140 }));
    ledPost.position.set(bx, 1.2, bz);
    group.add(ledPost);
    leaderDraw = (entries) => {
      const g2 = lc.getContext('2d');
      g2.fillStyle = '#070a10'; g2.fillRect(0, 0, 512, 256);
      // rejilla LED sutil
      g2.fillStyle = 'rgba(255,255,255,0.045)';
      for (let y = 0; y < 256; y += 8) g2.fillRect(0, y, 512, 2);
      g2.font = 'bold 27px system-ui, sans-serif';
      g2.textBaseline = 'middle';
      (entries ?? []).slice(0, 8).forEach((e, idx) => {
        const y = 24 + idx * 29;
        g2.fillStyle = '#39d98a';
        g2.fillText('P' + (idx + 1), 20, y);
        g2.fillStyle = e.color;
        g2.fillText(e.name.slice(0, 12), 88, y);
      });
      lt.needsUpdate = true;
    };
    leaderDraw([]);
  }
  // Muro de neumáticos en el exterior de las curvas más cerradas
  // (en contenedor propio para hornear: 1-2 draw calls en vez de ~100)
  const wallG = new THREE.Group();
  group.add(wallG);
  const tireGeo = new THREE.TorusGeometry(0.52, 0.24, 7, 12);
  const tireMat = new THREE.MeshLambertMaterial({ color: 0x23262c });
  const tireMatW = new THREE.MeshLambertMaterial({ color: 0xd8d8d2 });
  let lastCorner = -1e9;
  const cornerIdx = [];
  for (let i = 0; i < N; i++) {
    if (Math.abs(curv[i]) < 0.02) continue;
    if (i - lastCorner < N / 9) continue;
    cornerIdx.push(i); lastCorner = i;
    if (cornerIdx.length >= 7) break;
  }
  for (const i of cornerIdx) {
    // curv con signo: >0 = gira hacia -nrm → el exterior queda en +nrm
    const side = Math.sign(curv[i]) || 1;
    const p = pts[i], n = nrm[i];
    const cx = p.x + n.x * side * (HALF + 2.2), cz = p.z + n.z * side * (HALF + 2.2);
    for (let layer = 0; layer < 2; layer++) {
      for (let t = 0; t < 4; t++) {
        const tire = new THREE.Mesh(tireGeo, (i + t) % 5 === 0 ? tireMatW : tireMat);
        tire.rotation.x = Math.PI / 2;
        tire.position.set(cx + tan[i].x * (t - 1.5) * 1.05, p.y + 0.26 + layer * 0.46, cz + tan[i].z * (t - 1.5) * 1.05);
        wallG.add(tire);
      }
    }
    // pila piramidal (2x2 + 1) tras el muro: más vida visual en las curvas
    let px = 0, pz = 0;
    for (let layer = 0; layer < 2; layer++) {
      const cnt = layer ? 1 : 4;
      for (let t = 0; t < cnt; t++) {
        const tx = cx + n.x * 2.1 + tan[i].x * (layer ? 0 : ((t % 2) - 0.5) * 1.08);
        const tz = cz + n.z * 2.1 + tan[i].z * (layer ? 0 : ((Math.floor(t / 2) - 0.5) * 1.08));
        const tire = new THREE.Mesh(tireGeo, tireMat);
        tire.rotation.x = Math.PI / 2;
        tire.position.set(tx, p.y + 0.26 + layer * 0.46, tz);
        wallG.add(tire);
        px = tx; pz = tz;
      }
    }
    obstacles.push({ x: cx, z: cz, r: 2.4 });
    // la pila también necesita su propio círculo de colisión (llega a ~2.9 m del muro)
    obstacles.push({ x: px, z: pz, r: 1.2 });
  }
  bakeStatic(wallG);   // neumáticos fusionados (todos Lambert, dos colores)
  // Comisarios con bandera amarilla en tres puntos
  for (const f of [0.2, 0.55, 0.88]) {
    const i = Math.floor(f * N);
    const side = f > 0.5 ? -1 : 1;
    const p = pts[i], n = nrm[i];
    const m = makeFlag(0xffd54d);
    m.scale.setScalar(0.55);
    m.position.set(p.x + n.x * side * (HALF + 3.4), 0, p.z + n.z * side * (HALF + 3.4));
    group.add(m);
  }
  // Pylones de iluminación en las esquinas del mapa (lámparas emisivas: las pilla el bloom)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff6d8 });
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x4a5261 });
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x2b3140 });
  const pylonG = new THREE.Group();
  group.add(pylonG);
  for (const [lx, lz] of [[285, 150], [-285, 150], [285, -150], [-285, -150]]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 26, 8), poleMat);
    pole.position.set(lx, 13, lz);
    pylonG.add(pole);
    const head = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(7, 2, 0.6), frameMat);
    head.add(frame);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.8), lampMat);
      lamp.position.set(-2.6 + c * 1.75, 0.5 - r * 1.0, 0.35);
      head.add(lamp);
    }
    head.position.set(lx, 26, lz);
    head.rotation.y = headingOf({ x: -lx, z: -lz });
    pylonG.add(head);
  }
  bakeStatic(pylonG);
  // Parrilla de salida pintada en el asfalto. placeGrid usa indices de muestra
  // (N-6-k*3, ~3 muestras = ~4.8 m, de ~9.5 a ~45.5 m detras de la meta):
  // el decal cubre ese tramo en metros reales, filas near->far con el 1..8
  {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 1024;
    const g = c.getContext('2d');
    g.strokeStyle = 'rgba(240,240,240,.9)';
    g.lineWidth = 5;
    for (let s = 0; s < 8; s++) {
      // fila s=0 (pole) abajo = near; pitch 118 px ~ 4.8 m a 24 px/m
      // paridad espejada: el k par (lat +3.5) cae en la columna de la derecha
      const x = s % 2 ? 48 : 178, y = 1024 - 60 - s * 118 - 44;
      g.strokeRect(x, y, 70, 44);
      // cifra girada 180° en el canvas: la lectura es correcta desde el kart
      // mirando hacia la meta (sin esto los números salen al revés)
      g.save();
      g.translate(x + 35, y + 22);
      g.rotate(Math.PI);
      g.fillStyle = 'rgba(240,240,240,.85)';
      g.font = 'bold 26px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(s + 1), 0, 0);
      g.restore();
    }
    const gt = new THREE.CanvasTexture(c);
    gt.colorSpace = THREE.SRGBColorSpace;
    const grid = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 42),
      new THREE.MeshBasicMaterial({ map: gt, transparent: true, depthWrite: false })
    );
    grid.rotation.x = -Math.PI / 2;
    grid.rotation.z = headingOf(tan[0]);
    grid.position.set(pts[0].x - tan[0].x * 27, pts[0].y + 0.035, pts[0].z - tan[0].z * 27);
    group.add(grid);
  }

  // ---- Decoración: árboles y rocas (con hueco alrededor de la pista) ----
  const clearOfTrack = (x, z, margin) => {
    for (let i = 0; i < N; i++) {
      const dx = x - pts[i].x, dz = z - pts[i].z;
      if (dx * dx + dz * dz < (HALF + margin) * (HALF + margin)) return false;
    }
    return true;
  };

  const treeSpots = [], rockSpots = [];
  const trees = new THREE.Group(), rocks = new THREE.Group();
  const nTrees = quality === 'low' ? 46 : 80;
  const nRocks = quality === 'low' ? 16 : 28;
  let placed = 0, guard = 0;
  const addTree = (x, z, s) => {
    treeSpots.push({ x, z, s });
    const t = makeTree(s, theme.tree ?? 0x2e7d32, treeSpots.length % 4);
    t.position.set(x, 0, z);
    t.rotation.y = Math.random() * Math.PI * 2;
    trees.add(t);
    swayers.push({ obj: t, phase: Math.random() * 6.28 });
  };
  // 60% del arbolado EN CORREDOR (pegado a la pista, estilo ground-cover de
  // Forza): nunca se conduce tramos vacíos; el resto se dispersa en la caja
  const nCorrTrees = Math.floor(nTrees * 0.6);
  let corrTrees = 0, heroTrees = 0, houseN = 0;
  placed = 0; guard = 0;
  while (placed < nCorrTrees && guard++ < nCorrTrees * 30) {
    const i = (Math.random() * N) | 0;
    const side = Math.random() < 0.5 ? 1 : -1;
    const off = HALF + 6 + Math.random() * 49;
    const x = pts[i].x + nrm[i].x * side * off + (Math.random() - 0.5) * 6;
    const z = pts[i].z + nrm[i].z * side * off + (Math.random() - 0.5) * 6;
    if (!clearOfTrack(x, z, 8)) continue;
    addTree(x, z, 0.8 + Math.random() * 0.9);
    placed++; corrTrees++;
  }
  placed = 0; guard = 0;
  while (placed < nTrees - nCorrTrees && guard++ < nTrees * 40) {
    const x = (Math.random() * 2 - 1) * 210, z = (Math.random() * 2 - 1) * 210;
    if (!clearOfTrack(x, z, 8)) continue;
    addTree(x, z, 0.8 + Math.random() * 0.9);
    placed++;
  }
  // Hero trees en el exterior de las curvas más cerradas (Forza FH3 / MK:
  // hitos que marcan la línea de visión y guían la mirada antes de la curva)
  {
    const cand = [];
    for (let i = 0; i < N; i++) if (Math.abs(curv[i]) > 0.05) cand.push({ i, c: Math.abs(curv[i]) });
    cand.sort((a, b) => b.c - a.c);
    const hero = [];
    let n = 0;
    for (const { i } of cand) {
      if (n >= 5) break;
      let tooClose = false;
      for (const h of hero) if (Math.min(Math.abs(h - i), N - Math.abs(h - i)) < N / 10) { tooClose = true; break; }
      if (tooClose) continue;
      hero.push(i);
      const side = Math.sign(curv[i]);   // exterior de la curva
      const off = HALF + 9 + Math.random() * 3;
      const x = pts[i].x + nrm[i].x * side * off;
      const z = pts[i].z + nrm[i].z * side * off;
      if (!clearOfTrack(x, z, 8)) continue;
      let blocked = false;
      for (const o of obstacles) {
        const dx = x - o.x, dz = z - o.z;
        if (dx * dx + dz * dz < (o.r + 2.5) * (o.r + 2.5)) { blocked = true; break; }
      }
      if (blocked) continue;
      addTree(x, z, 1.9 + Math.random() * 0.7);
      n++; heroTrees++;
    }
  }
  // Rocas: 50% en corredor (HALF+5..40), 50% en la caja
  const nCorrRocks = Math.floor(nRocks * 0.5);
  const addRock = (x, z) => {
    const s = 0.7 + Math.random() * 1.6;
    rockSpots.push({ x, z, s });
    const r = makeRock(s);
    r.position.set(x, 0, z);
    rocks.add(r);
  };
  placed = 0; guard = 0;
  while (placed < nCorrRocks && guard++ < nCorrRocks * 30) {
    const i = (Math.random() * N) | 0;
    const side = Math.random() < 0.5 ? 1 : -1;
    const off = HALF + 5 + Math.random() * 35;
    const x = pts[i].x + nrm[i].x * side * off + (Math.random() - 0.5) * 5;
    const z = pts[i].z + nrm[i].z * side * off + (Math.random() - 0.5) * 5;
    if (!clearOfTrack(x, z, 7)) continue;
    addRock(x, z);
    placed++;
  }
  placed = 0; guard = 0;
  while (placed < nRocks - nCorrRocks && guard++ < nRocks * 40) {
    const x = (Math.random() * 2 - 1) * 200, z = (Math.random() * 2 - 1) * 200;
    if (!clearOfTrack(x, z, 7)) continue;
    addRock(x, z);
    placed++;
  }
  group.add(trees, rocks);
  // Vegetación fusionada por material: ~4 draw calls en vez de ~200
  bakeStatic(trees);
  bakeStatic(rocks);
  swayers.length = 0; // los árboles fusionados ya no se mecen

  // ---- Arbustos y flores ----
  // Matorral orgánico: icosaedro de detalle 1 sacudido y con la base aplastada
  const bushGeo = new THREE.IcosahedronGeometry(0.55, 1);
  bushGeo.scale(1, 0.72, 1);
  roughen(bushGeo, 0.16);
  {
    const p = bushGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < -0.14) p.setY(i, -0.14 + (y + 0.14) * 0.3); // se sienta en el suelo
    }
    p.needsUpdate = true;
    bushGeo.computeVertexNormals();
  }
  const bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 56);
  {
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    let n = 0;
    guard = 0;
    // Arbustos en corredor (banda pegada a la pista: HALF+4..28)
    while (n < 56 && guard++ < 700) {
      const i = (Math.random() * N) | 0;
      const side = Math.random() < 0.5 ? 1 : -1;
      const off = HALF + 4 + Math.random() * 24;
      const x = pts[i].x + nrm[i].x * side * off + (Math.random() - 0.5) * 4;
      const z = pts[i].z + nrm[i].z * side * off + (Math.random() - 0.5) * 4;
      if (!clearOfTrack(x, z, 4)) continue;
      d.position.set(x, 0.3, z);
      d.rotation.y = Math.random() * 6.28;
      d.scale.setScalar(0.7 + Math.random() * 0.9);
      d.updateMatrix();
      bushes.setMatrixAt(n, d.matrix);
      if (Math.random() < 0.75) col.setHSL(0.3 + Math.random() * 0.07, 0.52, 0.3 + Math.random() * 0.14);
      else col.setHex(0xd9a3c4);
      bushes.setColorAt(n, col);
      n++;
    }
    bushes.count = n;
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
  }
  group.add(bushes);

  // Alfombras de flores junto a la pista (instanciadas, un draw call)
  {
    const n = quality === 'low' ? 60 : 140;
    const flGeo = new THREE.IcosahedronGeometry(0.09, 0);
    flGeo.translate(0, 0.16, 0);
    const flowers = new THREE.InstancedMesh(flGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    const PAL = [0xffffff, 0xffd23e, 0xe86aa6, 0x9db8ff];
    let put = 0, gd = 0;
    while (put < n && gd++ < n * 30) {
      const i = (Math.random() * N) | 0;
      const side = Math.random() < 0.5 ? 1 : -1;
      // mínimo 3.0: fuera del canto de las vallas (2.5) y sin pisar muros/pilas
      const off = HALF + 3.0 + Math.random() * 4.5;
      const x = pts[i].x + nrm[i].x * side * off;
      const z = pts[i].z + nrm[i].z * side * off;
      if (!clearOfTrack(x, z, 1.5)) continue;
      let blocked = false;
      for (const o of obstacles) {
        const dx = x - o.x, dz = z - o.z;
        if (dx * dx + dz * dz < (o.r + 0.5) * (o.r + 0.5)) { blocked = true; break; }
      }
      if (blocked) continue;
      d.position.set(x, 0, z);
      d.rotation.y = Math.random() * 6.28;
      d.scale.setScalar(0.8 + Math.random() * 0.7);
      d.updateMatrix();
      flowers.setMatrixAt(put, d.matrix);
      col.setHex(PAL[(Math.random() * PAL.length) | 0]);
      flowers.setColorAt(put, col);
      put++;
    }
    flowers.count = put;
    flowers.instanceMatrix.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    group.add(flowers);
  }

  // ---- Matas de césped pegadas a la pista (una sola llamada de dibujo) ----
  {
    const n = quality === 'low' ? 260 : 720;
    const tuftGeo = new THREE.ConeGeometry(0.16, 0.62, 5);
    tuftGeo.translate(0, 0.31, 0);
    const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    const d = new THREE.Object3D();
    const col = new THREE.Color();
    let put = 0, gd = 0;
    while (put < n && gd++ < n * 30) {
      const i = (Math.random() * N) | 0;
      const side = Math.random() < 0.5 ? 1 : -1;
      const off = HALF + 1.9 + Math.random() * 26;
      const p = pts[i], nn = nrm[i];
      const x = p.x + nn.x * side * off + (Math.random() - 0.5) * 3;
      const z = p.z + nn.z * side * off + (Math.random() - 0.5) * 3;
      // En circuitos plegados el offset puede caer sobre OTRO tramo: validar
      if (!clearOfTrack(x, z, 1.8)) continue;
      d.position.set(x, 0, z);
      d.rotation.y = Math.random() * 6.28;
      d.scale.set(0.8 + Math.random() * 0.8, 0.7 + Math.random() * 0.9, 0.8 + Math.random() * 0.8);
      d.updateMatrix();
      tufts.setMatrixAt(put, d.matrix);
      col.setHex(Math.random() < 0.7 ? 0x4a9a52 : 0x6fbf62);
      tufts.setColorAt(put, col);
      put++;
    }
    tufts.count = put;
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    group.add(tufts);
  }

  // ---- Lagunas reflectantes fuera de pista: agua Standard con el environment
  // PMREM (look pro: espejo suave del cielo); fusionadas en una malla ----
  {
    const geos = [];
    let placed = 0, gd = 0;
    while (placed < 3 && gd++ < 300) {
      const a = Math.random() * Math.PI * 2;
      const r = 90 + Math.random() * 120;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const rr = 10 + Math.random() * 10;
      // el borde escalado (1.4×) queda ≥6 m fuera del asfalto de cualquier tramo
      if (!clearOfTrack(x, z, rr * 1.4 + 6)) continue;
      const g = new THREE.CircleGeometry(rr, 24);
      g.rotateX(-Math.PI / 2);
      g.scale(1.4, 1, 1);
      g.rotateY(Math.random() * 3.14);
      g.translate(x, 0.015, z);
      geos.push(g);
      placed++;
    }
    if (geos.length) {
      const water = new THREE.Mesh(mergeGeometries(geos, false), new THREE.MeshStandardMaterial({
        color: 0x2e6f8f, roughness: 0.08, metalness: 0.55, envMapIntensity: 1.6, name: 'water',
      }));
      group.add(water);
    }
  }

  // ---- Pacas de heno en los campos (granja): instanced, un draw call ----
  {
    const baleGeo = new THREE.CylinderGeometry(0.95, 0.95, 1.5, 10);
    baleGeo.rotateZ(Math.PI / 2);   // eje horizontal
    const n = quality === 'low' ? 8 : 14;
    const bales = new THREE.InstancedMesh(baleGeo, new THREE.MeshLambertMaterial({ color: 0xd9c07a }), n);
    bales.castShadow = true;
    const d = new THREE.Object3D();
    let put = 0, gd = 0;
    // 50% en corredor (campos junto a la pista), 50% dispersos
    const nCorrBales = Math.floor(n * 0.5);
    while (put < nCorrBales && gd++ < nCorrBales * 40) {
      const i = (Math.random() * N) | 0;
      const side = Math.random() < 0.5 ? 1 : -1;
      const off = HALF + 4 + Math.random() * 20;
      const x = pts[i].x + nrm[i].x * side * off;
      const z = pts[i].z + nrm[i].z * side * off;
      if (!clearOfTrack(x, z, 5)) continue;
      d.position.set(x, 0.95, z);
      d.rotation.y = Math.random() * 3.14;
      d.updateMatrix();
      bales.setMatrixAt(put, d.matrix);
      put++;
    }
    while (put < n && gd++ < n * 40) {
      const x = (Math.random() * 2 - 1) * 190, z = (Math.random() * 2 - 1) * 190;
      if (!clearOfTrack(x, z, 5)) continue;
      d.position.set(x, 0.95, z);
      d.rotation.y = Math.random() * 3.14;
      d.updateMatrix();
      bales.setMatrixAt(put, d.matrix);
      put++;
    }
    bales.count = put;
    bales.instanceMatrix.needsUpdate = true;
    group.add(bales);
  }

  // ---- Casetas de granja cerca de los campos ----
  {
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x9a7b52 });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x704a30 });
    for (let k = 0; k < 2; k++) {
      let x = 0, z = 0, ok = false;
      for (let tries = 0; tries < 80 && !ok; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 120 + Math.random() * 90;
        x = Math.cos(a) * r; z = Math.sin(a) * r;
        ok = clearOfTrack(x, z, 8);
      }
      if (!ok) continue;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(5, 2.6, 3.4), wallMat);
      body.position.y = 1.3;
      body.castShadow = true;
      g.add(body);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.3, 4.0), roofMat);
      roof.position.y = 2.75;
      roof.castShadow = true;
      g.add(roof);
      g.position.set(x, 0, z);
      g.rotation.y = Math.random() * 3.14;
      group.add(g);
    }
  }

  // ---- Casas del pueblo (def.houses): circuito del Barrio — casitas con
  // tejado a dos aguas en el corredor, fachada mirando a la pista (Forza:
  // densidad de pueblo, entorno que integra el circuito) ----
  const houseSpots = [];
  if (def.houses) {
    const hg = new THREE.Group();
    const WALLS = [0xe8dcc0, 0xd9b38c, 0xcfd8dc, 0xe0c8a8];
    const ROOFS = [0xa8552e, 0x8a4a3a, 0x9c6a3c, 0x7a4a34];
    let n = 0, gd = 0;
    while (n < def.houses && gd++ < def.houses * 30) {
      const i = (Math.random() * N) | 0;
      if (pts[i].y > 1.5) continue;   // casas solo en tramos planos (junto a cuestas flotan)
      const side = Math.random() < 0.5 ? 1 : -1;
      const off = HALF + 10 + Math.random() * 16;
      const x = pts[i].x + nrm[i].x * side * off;
      const z = pts[i].z + nrm[i].z * side * off;
      if (!clearOfTrack(x, z, 6)) continue;
      let blocked = false;
      for (const o of obstacles) {
        const dx = x - o.x, dz = z - o.z;
        if (dx * dx + dz * dz < (o.r + 3) * (o.r + 3)) { blocked = true; break; }
      }
      if (blocked) continue;
      houseSpots.push({ x, z });
      const h = new THREE.Group();
      const wallMat = new THREE.MeshLambertMaterial({ color: WALLS[(Math.random() * WALLS.length) | 0] });
      const roofMat = new THREE.MeshLambertMaterial({ color: ROOFS[(Math.random() * ROOFS.length) | 0] });
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.4, 3.2), wallMat);
      body.position.y = 1.2;
      body.castShadow = true;
      h.add(body);
      // Tejado a dos aguas: dos losas inclinadas que se juntan en la cumbrera
      for (const s of [1, -1]) {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.14, 2.1), roofMat);
        slab.position.set(0, 2.95, s * 0.85);
        slab.rotation.x = s * 0.62;
        slab.castShadow = true;
        h.add(slab);
      }
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.1), new THREE.MeshLambertMaterial({ color: 0x5a4632 }));
      door.position.set(0, 0.75, 1.65);
      h.add(door);
      for (const wx of [-1.3, 1.3]) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.7, 0.08), new THREE.MeshLambertMaterial({ color: 0x9fc4dd }));
        win.position.set(wx, 1.5, 1.65);
        h.add(win);
      }
      h.position.set(x, 0, z);
      h.rotation.y = headingOf({ x: pts[i].x - x, z: pts[i].z - z }); // fachada a la pista
      hg.add(h);
      n++;
    }
    houseN = n;
    group.add(hg);
    bakeStatic(hg);
  }

  // ---- Aerogeneradores como hitos lejanos: las hélices giran en updateDecor ----
  {
    const turbineMat = new THREE.MeshLambertMaterial({ color: 0xe8edf2 });
    const bladeMat = new THREE.MeshLambertMaterial({ color: 0xf4f7fa, side: THREE.DoubleSide });
    const bladeGeo = new THREE.BoxGeometry(0.55, 8.5, 0.1);
    bladeGeo.translate(0, 4.6, 0);   // origen en el buje: la paleta abarca hacia fuera
    for (let k = 0; k < 3; k++) {
      let tx = 0, tz = 0, ok = false;
      for (let tries = 0; tries < 80 && !ok; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 250 + Math.random() * 60;
        tx = Math.cos(a) * r; tz = Math.sin(a) * r;
        ok = clearOfTrack(tx, tz, 30);
      }
      if (!ok) continue;
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.2, 26, 8), turbineMat);
      pole.position.y = 13;
      g.add(pole);
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), turbineMat);
      hub.position.set(0, 26, 1.0);
      g.add(hub);
      const rotor = new THREE.Group();
      rotor.position.set(0, 26, 1.5);
      for (let b = 0; b < 3; b++) {
        const bl = new THREE.Mesh(bladeGeo, bladeMat);
        bl.rotation.z = (b * Math.PI * 2) / 3;
        rotor.add(bl);
      }
      g.add(rotor);
      g.position.set(tx, 0, tz);
      g.rotation.y = headingOf({ x: -tx, z: -tz });   // el plano de la hélice mira al circuito
      group.add(g);
      rotors.push({ rotor, speed: 0.45 + Math.random() * 0.25, phase: Math.random() * 6.28 });
    }
  }

  // ---- Molinos y agua: hitos cercanos con silueta (Forza: prop de campo que
  // se ve desde muchos puntos del circuito). Las hélices giran en updateDecor ----
  {
    const towerMat = new THREE.MeshLambertMaterial({ color: 0xcbb89a });
    const millRoofMat = new THREE.MeshLambertMaterial({ color: 0x8a4a3a });
    const millBladeMat = new THREE.MeshLambertMaterial({ color: 0xf0e6d2, side: THREE.DoubleSide });
    const millBladeGeo = new THREE.BoxGeometry(0.5, 6.5, 0.12);
    millBladeGeo.translate(0, 3.5, 0);   // origen en el buje
    for (let k = 0; k < 2; k++) {
      let mx = 0, mz = 0, ok = false;
      for (let tries = 0; tries < 80 && !ok; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 130 + Math.random() * 70;
        mx = Math.cos(a) * r; mz = Math.sin(a) * r;
        ok = clearOfTrack(mx, mz, 14);
      }
      if (!ok) continue;
      const g = new THREE.Group();
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.6, 9, 8), towerMat);
      tower.position.y = 4.5;
      tower.castShadow = true;
      g.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.0, 2.2, 8), millRoofMat);
      cap.position.y = 10.1;
      cap.castShadow = true;
      g.add(cap);
      const rotor = new THREE.Group();
      rotor.position.set(0, 9.2, 2.4);
      for (let b = 0; b < 4; b++) {
        const bl = new THREE.Mesh(millBladeGeo, millBladeMat);
        bl.rotation.z = (b * Math.PI) / 2;
        rotor.add(bl);
      }
      g.add(rotor);
      g.position.set(mx, 0, mz);
      g.rotation.y = headingOf({ x: -mx, z: -mz });   // el plano de las hélices mira al circuito
      group.add(g);
      rotors.push({ rotor, speed: 0.5 + Math.random() * 0.2, phase: Math.random() * 6.28 });
    }
    // Agua: depósito sobre 4 patas + casquete (hito del paisaje rural)
    let wx = 0, wz = 0, wok = false;
    for (let tries = 0; tries < 80 && !wok; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = 150 + Math.random() * 70;
      wx = Math.cos(a) * r; wz = Math.sin(a) * r;
      wok = clearOfTrack(wx, wz, 10);
    }
    if (wok) {
      const g = new THREE.Group();
      const legMat = new THREE.MeshLambertMaterial({ color: 0x9aa2ab });
      for (const [lx, lz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 7, 6), legMat);
        leg.position.set(lx, 3.5, lz);
        g.add(leg);
      }
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3.4, 10), new THREE.MeshLambertMaterial({ color: 0xb9c4cc }));
      tank.position.y = 8.4;
      tank.castShadow = true;
      g.add(tank);
      const capT = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.4, 10), new THREE.MeshLambertMaterial({ color: 0x7d8a94 }));
      capT.position.y = 10.8;
      g.add(capT);
      g.position.set(wx, 0, wz);
      group.add(g);
    }
  }

  // ---- Anillo montañoso lejano (perspectiva aérea): la niebla los disuelve
  // y da profundidad al horizonte tras la cordillera media ----
  const ringSpots = [];
  const coneBlocked = (cx, cz, rad) => {   // ¿el cono pisa el corredor?
    const m = rad + HALF + 20;
    for (let j = 0; j < N; j++) {
      const dx = cx - pts[j].x, dz = cz - pts[j].z;
      if (dx * dx + dz * dz < m * m) return true;
    }
    return false;
  };
  {
    const geos = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.5;
      let r = 330 + Math.random() * 70;
      const hr = 60 + Math.random() * 50, hh = 45 + Math.random() * 50;
      // v1.126: el cono NUNCA pisa la calzada (en Monza el anillo caía sobre
      // las rectas largas). Si toca el corredor se empuja hacia fuera —el
      // anillo es horizonte, no muro— y si aun así toca, se salta.
      let ok = false;
      for (let t = 0; t < 4 && !ok; t++) {
        ok = !coneBlocked(Math.cos(a) * r, Math.sin(a) * r, hr * 1.2);
        if (!ok) r += 85;
      }
      if (!ok) continue;
      const g = new THREE.ConeGeometry(hr, hh, 7, 1);
      g.translate(Math.cos(a) * r, hh / 2 - 5, Math.sin(a) * r);
      geos.push(g);
      ringSpots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, r: hr });
    }
    if (geos.length) {
      const farCol = new THREE.Color(theme.hill ?? 0x3f7a46).lerp(new THREE.Color(0xa8c0d8), 0.45);
      const far = new THREE.Mesh(mergeGeometries(geos, false),
        new THREE.MeshLambertMaterial({ color: farCol, flatShading: true, name: 'far-ring' }));
      far.name = 'far-ring';
      group.add(far);
    }
  }

  // ---- Colinas lejanas y nubes ----
  // Montañas low-poly con relieve: conos con jitter + pico nevado + secundario,
  // fusionados en 2 mallas (roca y nieve) para no gastar draw calls
  const hillSpots = [];
  {
    const rockGeos = [], snowGeos = [];
    const rnd = (seed) => { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
    for (let i = 0; i < 26; i++) {
      // Hueco real: el cono (radio 35-75) nunca pisa la calzada
      let hx = 0, hz = 0, hr = 0, hh = 0, ok = false;
      for (let tries = 0; tries < 60 && !ok; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 175 + Math.random() * 75;
        hr = 35 + Math.random() * 40;
        hh = 40 + Math.random() * 60;
        hx = Math.cos(a) * r; hz = Math.sin(a) * r;
        ok = true;
        const minD = hr + HALF + 14;
        for (let j = 0; j < N; j++) {
          const dx = hx - pts[j].x, dz = hz - pts[j].z;
          if (dx * dx + dz * dz < minD * minD) { ok = false; break; }
        }
      }
      if (!ok) continue;
      const rand = rnd(i * 7919 + 13);
      const peak = (cx, cz, radius, height, baseY) => {
        const g = new THREE.ConeGeometry(radius, height, 9, 3);
        const pos = g.attributes.position;
        for (let v = 0; v < pos.count; v++) {
          const y = pos.getY(v);
          const f = (y + height / 2) / height; // 0 base, 1 pico
          if (f > 0.02 && f < 0.98) {
            pos.setX(v, pos.getX(v) + (rand() - 0.5) * radius * 0.3 * (1 - f * 0.5));
            pos.setZ(v, pos.getZ(v) + (rand() - 0.5) * radius * 0.3 * (1 - f * 0.5));
            pos.setY(v, y + (rand() - 0.5) * height * 0.06);
          }
        }
        g.computeVertexNormals();
        g.translate(cx, baseY + height / 2, cz);
        return g;
      };
      rockGeos.push(peak(hx, hz, hr, hh, -2));
      if (hh > 46) snowGeos.push(peak(hx, hz, hr * 0.34, hh * 0.34, -2 + hh * 0.66));
      hillSpots.push({ x: hx, z: hz, r: hr });
      // v1.126: el pico secundario TAMBIÉN se verifica contra la calzada —
      // heredaba el hueco del principal y con hr≈75 su borde caía sobre la
      // pista. Se prueba hasta 6 direcciones; si ninguna libera, se omite.
      const hr2 = hr * 0.55, need2 = hr2 * 1.2 + HALF + 10;
      let sa = -1, sx2 = 0, sz2 = 0;
      for (let t = 0; t < 6; t++) {
        const ca = rand() * Math.PI * 2;
        const sx = hx + Math.cos(ca) * hr * 0.8, sz = hz + Math.sin(ca) * hr * 0.8;
        let ok2 = true;
        for (let j = 0; j < N; j++) {
          const dx = sx - pts[j].x, dz = sz - pts[j].z;
          if (dx * dx + dz * dz < need2 * need2) { ok2 = false; break; }
        }
        if (ok2) { sa = ca; sx2 = sx; sz2 = sz; break; }
      }
      if (sa >= 0) {
        rockGeos.push(peak(sx2, sz2, hr2, hh * 0.55, -2));
        hillSpots.push({ x: sx2, z: sz2, r: hr2 });
      }
    }
    if (rockGeos.length) {
      const rockMat = new THREE.MeshLambertMaterial({ color: theme.hill ?? 0x3f7a46, flatShading: true });
      const rockM = new THREE.Mesh(mergeGeometries(rockGeos, false), rockMat);
      rockM.name = 'hills-rock';
      group.add(rockM);
      if (snowGeos.length) {
        const snowMat = new THREE.MeshLambertMaterial({ color: 0xf4f8ff, flatShading: true });
        const snowM = new THREE.Mesh(mergeGeometries(snowGeos, false), snowMat);
        snowM.name = 'hills-snow';
        group.add(snowM);
      }
    }
  }
  // (Las nubes volumétricas las pinta el shader del domo: fbm a la deriva,
  // con cobertura y tinte por clima — no hay esferas blancas sueltas)

  // ---- Puntos de objetos ----
  const itemSpots = [];
  for (const f of [0.12, 0.3, 0.48, 0.66, 0.84]) {
    const i = Math.floor(f * N);
    for (const lat of [-4.4, 0, 4.4]) {
      const p = pts[i], n = nrm[i];
      itemSpots.push({ x: p.x + n.x * lat, z: p.z + n.z * lat, y: p.y });
    }
  }

  // ---- Animación de decorados (llamada por frame desde main) ----
  function updateCrowd(crowd, t) {
    const d = crowd.dummy;
    const ex = crowdEx; // emoción: el público se suelta cuando el jugador pasa cerca
    for (let i = 0; i < crowd.members.length; i++) {
      const m = crowd.members[i];
      const bob = Math.abs(Math.sin(t * m.speed * (1 + ex * 0.5) + m.phase)) * (0.16 + ex * 0.16)
        + ex * Math.max(0, Math.sin(t * m.speed * 0.45 + m.phase * 2)) * 0.22;
      d.position.set(m.x, m.y + bob, m.z);
      d.rotation.set(0, 0, 0);
      d.scale.setScalar(m.s);
      d.updateMatrix();
      crowd.bodyIM.setMatrixAt(i, d.matrix);
      crowd.headIM.setMatrixAt(i, d.matrix);
      crowd.legsIM.setMatrixAt(i, d.matrix);
      // Brazo derecho levantado, agita con un vaivén rápido
      d.position.set(m.x + 0.34 * m.s, m.y + bob + 1.25 * m.s, m.z);
      d.rotation.z = 2.4 + Math.sin(t * m.speed * (2.2 + ex * 2) + m.phase) * (0.55 + ex * 0.35);
      d.updateMatrix();
      crowd.armsIM.setMatrixAt(i, d.matrix);
    }
    crowd.bodyIM.instanceMatrix.needsUpdate = true;
    crowd.headIM.instanceMatrix.needsUpdate = true;
    crowd.legsIM.instanceMatrix.needsUpdate = true;
    crowd.armsIM.instanceMatrix.needsUpdate = true;
  }

  function updateDecor(t) {
    // pulso del neón: congelado en pausa (elapsed no avanza) — aceptable,
    // la escena está estática en pausa (revisor v1.45)
    if (neonMat) neonMat.opacity = 0.32 + 0.14 * Math.sin(t * 2.2);
    for (const s of swayers) {
      s.obj.rotation.z = Math.sin(t * 0.9 + s.phase) * 0.035;
      s.obj.rotation.x = Math.cos(t * 0.7 + s.phase) * 0.025;
    }
    for (const r of rotors) r.rotor.rotation.z = t * r.speed + r.phase;
    if (fireflyData.base.length) {
      for (let i = 0; i < fireflyData.base.length; i++) {
        const f = fireflyData.base[i];
        fireflyData.attr.setXYZ(i,
          f.x + Math.sin(t * f.sp + f.ph) * 0.8,
          f.y + Math.sin(t * 1.3 + f.ph * 2) * 0.35,
          f.z + Math.cos(t * f.sp * 0.8 + f.ph) * 0.8);
      }
      fireflyData.attr.needsUpdate = true;
    }
    for (const c of crowds) updateCrowd(c, t);
    for (const f of flags) {
      const attr = f.geo.attributes.position;
      const arr = attr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = f.base[i];
        arr[i + 2] = Math.sin(x * 2.1 - t * 7 + f.phase) * 0.16 * (x / 2.8);
      }
      attr.needsUpdate = true;
    }
  }

  function setStartLights(n, green = false) {
    startLights.forEach((lm, i) => {
      if (green) lm.emissive.setHex(i < n ? 0x22cc44 : 0x000000);
      else lm.emissive.setHex(i < n ? 0xff2222 : 0x000000);
    });
  }

  // Reemplaza decorados procedurales por modelos GLB (Blender) si están disponibles
  function applyModels(modelTree, modelRock, modelPerson) {
    if (modelTree) {
      trees.clear();
      swayers.length = 0;
      for (const sp of treeSpots) {
        const c = modelTree.clone(true);
        c.position.set(sp.x, 0, sp.z);
        c.scale.setScalar(sp.s);
        c.rotation.y = Math.random() * Math.PI * 2;
        trees.add(c);
      }
      bakeStatic(trees); // GLB: también fusionado (fallback: sin fusionar)
    }
    if (modelRock) {
      rocks.clear();
      for (const sp of rockSpots) {
        const c = modelRock.clone(true);
        c.position.set(sp.x, 0, sp.z);
        c.scale.setScalar(sp.s);
        rocks.add(c);
      }
      bakeStatic(rocks);
    }
    if (modelPerson) {
      modelPerson.updateMatrixWorld(true);
      const geoOf = (name) => {
        const m = modelPerson.getObjectByName(name);
        if (!m) return null;
        const g = m.geometry.clone();
        g.applyMatrix4(m.matrixWorld);
        return g;
      };
      const body = geoOf('Body'), head = geoOf('Head'), legs = geoOf('Legs');
      if (body && head && legs) {
        for (const c of crowds) {
          c.bodyIM.geometry = body;
          c.headIM.geometry = head;
          c.legsIM.geometry = legs;
        }
      }
    }
  }

  // Sustituye la estructura del arco por el modelo GLB de Blender
  // (conserva banner y luces procedurales; el GLB trae pilares y vigas)
  function useArch(model) {
    if (!model) return;
    archStruct.clear();
    const c = model.clone(true);
    archStruct.add(c);
  }

  // Sustituye las gradas procedurales por el GLB de Blender (público y
  // banderas se quedan; el GLB trae banquinas, roof y estructura)
  function useStand(model) {
    if (!model) return;
    for (const struct of standStructs) {
      struct.clear();
      struct.add(model.clone(true));
    }
  }

  let wet = false;   // asfalto mojado (closure: setWet no depende de `this`)
  // Altura del asfalto en (x, z): búsqueda completa + interpolación en el
  // segmento (cuestas). La usan karts, fantasma y objetos fuera del hint de
  // nearest(). Closure: usa pts/N del factory
  const heightAt = (x, z) => {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      const dx = x - p.x, dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    const p = pts[bi], q = pts[(bi + 1) % N];
    const sx = q.x - p.x, sz = q.z - p.z;
    const len2 = sx * sx + sz * sz;
    let t = len2 > 0 ? ((x - p.x) * sx + (z - p.z) * sz) / len2 : 0;
    t = THREE.MathUtils.clamp(t, 0, 1);
    return p.y + (q.y - p.y) * t;
  };
  return {
    curve, N, L, HALF, pts, tan, nrm, curv, limit, group, itemSpots, obstacles,
    night: nightG,
    env: { houses: houseN, corrTrees, heroTrees },
    // v1.126: huella de decorados para auditoría anti-intrusión (test p131)
    auditSpots: { treeSpots, rockSpots, hills: hillSpots, ring: ringSpots, houses: houseSpots },
    applyModels, useArch, useStand, updateDecor, setStartLights, headingOf,
    heightAt,
    get wet() { return wet; },
    puddleSpots,
    leaderboard: { draw: (entries) => leaderDraw && leaderDraw(entries) },
    setCrowdExcite(v) { crowdEx = THREE.MathUtils.clamp(v, 0, 1); },
    // Asfalto mojado (lluvia): material especular con reflejos + cesped apagado
    setWet(on) {
      wet = on;
      trackMesh.material = on ? roadWetMat : roadDryMat;
      ground.material.color.setHex(on ? 0x7f8a76 : 0xffffff);
      puddles.visible = on;
    },
    // 0..1 según cercanía a una grada (para el murmullo del público)
    crowdNear(pos) {
      let m = 0;
      for (const s of standSpots) {
        const d = Math.hypot(pos.x - s.x, pos.z - s.z);
        m = Math.max(m, THREE.MathUtils.clamp(1 - (d - 18) / 42, 0, 1));
      }
      return m;
    }
  };
}

// Punto más cercano de la pista (búsqueda local con ventana)
export function nearest(track, pos, hint = 0) {
  const { pts, nrm, N } = track;
  let bi = hint, bd = Infinity;
  for (let k = -34; k <= 34; k++) {
    const i = (hint + k + N) % N;
    const p = pts[i];
    const dx = pos.x - p.x, dz = pos.z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; bi = i; }
  }
  if (bd > 3600) { // respaldo: búsqueda completa
    bd = Infinity;
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      const dx = pos.x - p.x, dz = pos.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
  }
  const p = pts[bi], n = nrm[bi];
  // Altura interpolada a lo largo del segmento bi→bi+1 (cuestas suaves)
  const q = pts[(bi + 1) % N];
  const sx = q.x - p.x, sz = q.z - p.z;
  const len2 = sx * sx + sz * sz;
  let t = len2 > 0 ? ((pos.x - p.x) * sx + (pos.z - p.z) * sz) / len2 : 0;
  t = THREE.MathUtils.clamp(t, 0, 1);
  return {
    i: bi,
    lat: (pos.x - p.x) * n.x + (pos.z - p.z) * n.z,
    dist: Math.sqrt(bd),
    y: p.y + (q.y - p.y) * t
  };
}

// Altura del asfalto en cualquier punto: ver closure heightAt del factory