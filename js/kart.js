import * as THREE from 'three';
import { mergeGeometries } from '../assets/utils/BufferGeometryUtils.js';
import { nearest } from './track.js';

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

// Resplandor radial blanco (se tiñe por material): pilotos traseros
const KART_GLOW = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.4, 'rgba(255,255,255,.45)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

// Degradado del cono del faro (alphaMap): brillante en la punta (junto al
// kart) y desvanecido hacia la boca lejana — evita el borde duro que hacía
// que el haz pareciera un triángulo plano. v=1 (punta) = arriba del canvas.
const BEAM_FADE = (() => {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 64;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 64);
  lg.addColorStop(0, 'rgba(255,255,255,.95)');
  lg.addColorStop(0.45, 'rgba(255,255,255,.32)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.fillRect(0, 0, 2, 64);
  return new THREE.CanvasTexture(c);
})();

// Sombra de contacto ( Mancha de suelo que ancla el kart al piso )
let blobTex = null;
function getBlobTex() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,.42)');
  grad.addColorStop(0.7, 'rgba(0,0,0,.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

// Caja con esquinas redondeadas (esferificación): da aspecto de carrocería
// moldeada en vez de caja de cartón. r = radio de chaflán.
// Caché por dimensiones: los 8 karts comparten geometrías (8x menos CPU/GPU).
// OJO: las geometrías cacheadas son compartidas — nunca mutarlas ni disposearlas.
const _rboxCache = new Map();
function roundedBox(w, h, d, r = 0.1, seg = 2) {
  const key = `${w}|${h}|${d}|${r}|${seg}`;
  const hit = _rboxCache.get(key);
  if (hit) return hit;
  const iw = Math.max(0.01, w - 2 * r), ih = Math.max(0.01, h - 2 * r), id = Math.max(0.01, d - 2 * r);
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const pos = g.attributes.position;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    c.set(
      THREE.MathUtils.clamp(v.x, -iw / 2, iw / 2),
      THREE.MathUtils.clamp(v.y, -ih / 2, ih / 2),
      THREE.MathUtils.clamp(v.z, -id / 2, id / 2)
    );
    const dx = v.x - c.x, dy = v.y - c.y, dz = v.z - c.z;
    const l = Math.hypot(dx, dy, dz);
    if (l > 1e-6) pos.setXYZ(i, c.x + (dx / l) * r, c.y + (dy / l) * r, c.z + (dz / l) * r);
  }
  g.computeVertexNormals();
  _rboxCache.set(key, g);
  return g;
}

// Geometrías de rueda compartidas entre karts (una sola vez por sesión)
let _wheelG = null;
function _wheelGeo() {
  if (!_wheelG) {
    const g = new THREE.CylinderGeometry(0.36, 0.36, 0.36, 16);
    g.rotateZ(Math.PI / 2);
    _wheelG = g;
  }
  return _wheelG;
}
let _treadG = null;
function _treadGeo() {
  if (!_treadG) {
    const g = new THREE.TorusGeometry(0.30, 0.085, 8, 18);
    g.rotateY(Math.PI / 2);
    _treadG = g;
  }
  return _treadG;
}
let _hubG = null;
function _hubGeo() {
  if (!_hubG) {
    const g = new THREE.CylinderGeometry(0.17, 0.17, 0.38, 8);
    g.rotateZ(Math.PI / 2);
    _hubG = g;
  }
  return _hubG;
}

// Pintura con laca (clearcoat) en tier alto: reflejos de barniz encima del
// color. main.js activa el flag antes de construir los karts.
let _clearcoat = false;
export const setPaintClearcoat = (v) => { _clearcoat = v; };
function paintMat(color) {
  if (_clearcoat) {
    return new THREE.MeshPhysicalMaterial({
      color, roughness: 0.28, metalness: 0.35, envMapIntensity: 1.2,
      clearcoat: 1.0, clearcoatRoughness: 0.12
    });
  }
  return new THREE.MeshStandardMaterial({ color, roughness: 0.28, metalness: 0.35, envMapIntensity: 1.2 });
}

// Fusiona las mallas estáticas del kart GLB bajo `body` en una malla por
// material (~69 → ~10 draw calls por kart). Excluye nodos animados:
// ruedas (giro), dirección (steer), cabeza (balanceo) y llama (boost).
function bakeKartStatic(root, body) {
  if (root.userData.baked) return;   // plantilla ya horneada: los clones heredan
  root.userData.baked = true;
  root.updateMatrixWorld(true);
  body.updateMatrixWorld(true);
  // horneado en espacio de `body`: robusto aunque Body traiga transform
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const KEEP = /^(Wheel|Steer|Head|Flame)/;
  const buckets = new Map();
  const victims = [];
  body.traverse((o) => {
    if (!o.isMesh || !o.material || !o.geometry) return;
    for (let p = o; p && p !== root; p = p.parent) if (KEEP.test(p.name || '')) return;
    victims.push(o);
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [] });
    buckets.get(key).geos.push(g);
  });
  if (!victims.length) return;
  // validar TODAS las fusiones antes de eliminar nada: si un bucket falla,
  // se conserva el kart original completo (nada de piezas perdidas en silencio)
  const mergedList = [];
  for (const { mat, geos } of buckets.values()) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) return;
    mergedList.push([merged, mat]);
  }
  for (const v of victims) v.parent.remove(v);
  for (const [merged, mat] of mergedList) {
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = true;
    body.add(m);
  }
}

// Hornea la plantilla GLB una sola vez: los clones heredan userData.baked
// y las geometrías fusionadas compartidas (8 karts, un solo bake)
export function bakeKartTemplate(root) {
  // aserto una sola vez: los nodos animados deben existir (si el GLB los
  // renombra, el bake los congelaría en silencio y no hay diagnóstico)
  for (const n of ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR', 'SteerFL', 'SteerFR', 'Head']) {
    if (!root.getObjectByName(n)) console.warn('[kart] GLB sin el nodo animado', n);
  }
  bakeKartStatic(root, root.getObjectByName('Body') || root);
}

// Libera los recursos del kart procedural descartado al migrar a GLB.
// NUNCA tocar: geometrías cacheadas (compartidas por los 8 karts) y blobTex
// (textura de módulo que reutilizan los blobs nuevos).
export function disposeProceduralKart(root) {
  const shared = new Set(_rboxCache.values());
  for (const g of [_wheelG, _treadG, _hubG]) if (g) shared.add(g);
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.map && m.map !== blobTex) m.map.dispose();
      m.dispose();
    }
  });
}

export function buildKartMesh(color, accent = null, lPlate = false) {
  const g = new THREE.Group();        // raíz: posición + giro (yaw)
  const body = new THREE.Group();     // cuerpo animado: balanceo (roll/pitch)
  g.add(body);

  const paint = paintMat(color);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1f2430, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.8 });
  const acc = new THREE.MeshStandardMaterial({ color: accent ?? 0x2a3242, roughness: 0.3, metalness: 0.4, envMapIntensity: 1.0 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb9c3cd, roughness: 0.15, metalness: 0.95, envMapIntensity: 1.6 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.9, metalness: 0.05 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xf1c27f, roughness: 0.8 });

  const add = (mesh, parent = body) => { mesh.castShadow = true; parent.add(mesh); return mesh; };

  // Chasis y morro (cajas redondeadas: carrocería moldeada)
  add(new THREE.Mesh(roundedBox(1.5, 0.42, 2.6, 0.12), paint)).position.y = 0.55;
  add(new THREE.Mesh(roundedBox(0.9, 0.3, 1.1, 0.09), paint)).position.set(0, 0.5, 1.75);
  const wing = add(new THREE.Mesh(roundedBox(1.75, 0.09, 0.55, 0.04), acc));
  wing.position.set(0, 0.34, 2.15);
  // Podios laterales
  for (const sx of [-1, 1]) {
    add(new THREE.Mesh(roundedBox(0.34, 0.34, 1.5, 0.1), acc)).position.set(sx * 0.88, 0.52, -0.1);
  }
  // Suelo y motor
  add(new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.09, 2.9), dark)).position.y = 0.3;
  add(new THREE.Mesh(roundedBox(0.72, 0.5, 0.55, 0.08), dark)).position.set(0, 0.82, -1.05);
  // tubos de escape
  for (const sx of [-1, 1]) {
    const pipe = add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.55, 8), chrome));
    pipe.rotation.x = Math.PI / 2;
    pipe.position.set(sx * 0.26, 0.78, -1.42);
  }
  // Asiento + respaldo
  add(new THREE.Mesh(roundedBox(0.85, 0.5, 0.45, 0.1), dark)).position.set(0, 0.95, -0.6);
  add(new THREE.Mesh(roundedBox(0.85, 0.75, 0.16, 0.06), dark)).position.set(0, 1.25, -0.88);
  // Alerón trasero con soportes
  const spoiler = add(new THREE.Mesh(roundedBox(1.45, 0.13, 0.42, 0.05), acc));
  spoiler.position.set(0, 1.42, -1.32);
  for (const sx of [-1, 1]) {
    add(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.45, 0.09), dark)).position.set(sx * 0.55, 1.18, -1.32);
  }
  // Volante + columna
  const column = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 6), dark));
  column.rotation.x = Math.PI / 2.6;
  column.position.set(0, 0.95, 0.1);
  const wheelRim = add(new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 14), dark));
  wheelRim.rotation.x = -Math.PI / 2.6;
  wheelRim.position.set(0, 1.12, 0.28);

  // Piloto: torso, cabeza, casco con visera y brazos
  const torso = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.34, 4, 10), acc));
  torso.position.set(0, 1.22, -0.42);
  const head = add(new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), skin));
  head.position.set(0, 1.62, -0.42);
  const helmet = add(new THREE.Mesh(
    new THREE.SphereGeometry(0.31, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), paint));
  helmet.position.set(0, 1.66, -0.42);
  const visor = add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.13, 0.12), dark));
  visor.position.set(0, 1.6, -0.2);
  for (const sx of [-1, 1]) {
    const arm = add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.62, 6), acc));
    arm.rotation.x = Math.PI / 2.4;
    arm.rotation.z = sx * 0.25;
    arm.position.set(sx * 0.3, 1.22, -0.1);
  }

  // Ruedas con cubre-discos y banda de rodadura (toro) para perfil real
  // (geometrías compartidas entre los 8 karts)
  const wheelGeo = _wheelGeo();
  const treadGeo = _treadGeo();
  const hubGeo = _hubGeo();
  const wheels = [];
  const frontPivots = [];
  for (const [sx, sz, front] of [[-1, 0.95, true], [1, 0.95, true], [-1, -0.85, false], [1, -0.85, false]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * 0.78, 0.36, sz);
    // contenedor único para que rueda + toro + cubre-discos giren juntos
    const wg = new THREE.Group();
    const w = new THREE.Mesh(wheelGeo, tire);
    w.castShadow = true;
    const tread = new THREE.Mesh(treadGeo, tire);
    tread.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, acc);
    wg.add(w, tread, hub);
    pivot.add(wg);
    g.add(pivot);
    wheels.push(wg);
    if (front) frontPivots.push(pivot);
  }

  if (lPlate) body.add(makeLPlate());

  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.9, 8),
    // chorro aditivo: púa hacia atrás (−z), titila en update (opacidad+escala)
    new THREE.MeshBasicMaterial({
      color: 0xffa63d, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  flame.name = 'Flame';
  flame.rotation.x = -Math.PI / 2;
  flame.position.set(0, 0.78, -1.8);
  flame.visible = false;
  body.add(flame);

  // Sombra de contacto (el kart real proyecta sombra si hay sombras activas;
  // esta mancha garantiza el anclaje al suelo también en calidad baja)
  const blob = makeBlob();
  g.add(blob);

  return { group: g, body, wheels, frontPivots, flame, head, blob, paintMat: paint };
}

// Sombra de contacto bajo el kart
function makeBlob() {
  const blob = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 3.6),
    new THREE.MeshBasicMaterial({ map: getBlobTex(), transparent: true, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.025;
  blob.renderOrder = 2;
  return blob;
}

// Placa "L" amarilla (conductor novel)
function makeLPlate() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 40;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffe000';
  ctx.fillRect(0, 0, 64, 40);
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 60, 36);
  ctx.fillStyle = '#111';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('L', 32, 22);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.56),
    new THREE.MeshBasicMaterial({ map: t })
  );
  plate.position.set(0, 0.85, -1.55);
  plate.rotation.y = Math.PI;
  return plate;
}

export class Kart {
  constructor(color, isPlayer = false, accent = null, lPlate = false, name = '', stats = null) {
    this.isPlayer = isPlayer;
    this.name = name;
    // Stats del piloto: velocidad punta / aceleracion / agarre en giro y freno
    const st = stats ?? {};
    this.stats = {
      speed: Number.isFinite(st.speed) ? st.speed : 1,
      acc: Number.isFinite(st.acc) ? st.acc : 1,
      grip: Number.isFinite(st.grip) ? st.grip : 1,
    };
    this.parts = buildKartMesh(color, accent, lPlate);
    // Anillo de escudo (visible al usar el objeto, se apaga al bloquear un golpe)
    this.shieldMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.07, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.65 }));
    this.shieldMesh.rotation.x = Math.PI / 2;
    this.shieldMesh.visible = false;
    this.parts.body.add(this.shieldMesh);
    this.shieldT = 0; this.slowT = 0; this.tripleLeft = 0; this.starT = 0;
    // Pilotos traseros: resplandor rojo que sube al frenar o derrapar (el bloom lo recoge)
    this.tailGlow = [];
    for (const sx of [-0.55, 0.55]) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: KART_GLOW, color: 0xff3030, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, opacity: 0.22,
      }));
      s.scale.setScalar(0.8);
      s.position.set(sx, 0.66, -1.42);
      this.parts.body.add(s);
      this.tailGlow.push(s);
    }
    // Faros (noche/atardecer/lluvia): cono aditivo que se ABRE hacia delante
    // (punta estrecha junto al kart) + bombilla redonda en el faro
    this.lightsOn = false;
    this.grip = 1;
    this.beams = [];
    const beamGeo = new THREE.ConeGeometry(0.5, 3.2, 12, 1, true);
    for (const sx of [-0.5, 0.5]) {
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
        color: 0xffeec2, transparent: true, opacity: 0.07, alphaMap: BEAM_FADE,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      beam.rotation.x = -Math.PI / 2;      // punta hacia el kart; la boca se abre hacia delante
      beam.position.set(sx, 0.5, 2.9);
      this.parts.body.add(beam);
      this.beams.push(beam);
      const bulb = new THREE.Sprite(new THREE.SpriteMaterial({
        map: KART_GLOW, color: 0xffe9b0, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, opacity: 0.85,
      }));
      bulb.scale.setScalar(0.6);
      bulb.position.set(sx * 1.1, 0.6, 1.62);   // v1.124: junto a los faros del kart GLB
      this.parts.body.add(bulb);
      this.beams.push(bulb);
    }
    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.speed = 0;
    this.steer = 0;
    this.latV = 0;
    this.drifting = false;
    this.charge = 0;
    this.boostTimer = 0;
    this.spinTimer = 0;
    this.spinAngle = 0;
    this.item = null;
    this.coins = 0;      // monedas recogidas (+1% tope c/u, máx. 10)
    this.shieldT = 0; this.slowT = 0; this.tripleLeft = 0; this.starT = 0;
    this.laps = 0;       // líneas de meta cruzadas
    this.prevS = 0;
    this._half = false;      // ha pasado por el punto medio (evita vueltas fantasma)
    this.s = 0;
    this.hint = 0;
    this.offTrack = false;
    this.finished = false;
    this.finishTime = 0;
    this.stuckTimer = 0;
    this.rescueCd = 0;      // cooldown entre re-centrados (evita spam)
    this.respawnT = 0;      // animación de pop-in del re-centrado
    this._obTouch = false;  // contacto con obstáculo estático en este frame
    this.hitCooldown = 0;
    this.inDraft = false;   // rebufo activo (lo calcula main.js)
    this._wasDraft = false;
    this._pitch = 0;
    this._slopePitch = 0;
    this._prevSpeed = 0;
    this.onEvent = () => {};
    this.wheelSpin = 0;
    this._headBaseY = 1.62;
    this._skin = { color, accent, lPlate };
  }

  // Sustituye la malla procedural por el kart GLB de Blender (nodos nombrados)
  useModel(template) {
    template.updateMatrixWorld(true);
    const root = template.clone(true);
    const find = (n) => root.getObjectByName(n) || null;
    const body = find('Body') || root;
    const wheels = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map(find).filter(Boolean);
    const frontPivots = ['SteerFL', 'SteerFR'].map(find).filter(Boolean);
    const head = find('Head');
    const flame = find('Flame');
    if (!wheels.length) return null;
    if (flame) {
      flame.visible = false;
      // material por instancia: clone() del GLB comparte referencia entre los
      // 8 karts (titileo idéntico) y el material exportado es opaco/no aditivo
      flame.material = flame.material.clone();
      flame.material.transparent = true;
      flame.material.blending = THREE.AdditiveBlending;
      flame.material.depthWrite = false;
      flame.material.toneMapped = false;
    }

    const { color, accent, lPlate } = this._skin;
    const paintGLB = paintMat(color);   // misma laca que el procedural
    const accMat = new THREE.MeshStandardMaterial({ color: accent ?? 0x2a3242, roughness: 0.3, metalness: 0.4, envMapIntensity: 1.0 });
    root.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      // también con materiales en array (monomaterial hoy, robustez futura)
      const swap = (m) => (m.name === 'Paint' ? paintGLB : m.name === 'Accent' ? accMat : m);
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      // la llama aditivo no proyecta sombra opaca (revisor v1.47)
      o.castShadow = o !== flame;
    });
    // fusionar estáticas antes de reparentar escudo/faros/llama (dinámicos)
    bakeKartStatic(root, body);
    if (lPlate) body.add(makeLPlate());
    const blob = makeBlob();
    root.add(blob);
    // Reparentar extras al clon GLB: escudo, pilotos y faros seguirian
    // apuntando a mallas del grupo procedural descartado (quedan muertos)
    body.add(this.shieldMesh);
    for (const s of this.tailGlow) body.add(s);
    for (const bm of this.beams) body.add(bm);

    this.parts = {
      group: root, body, wheels, frontPivots,
      flame: flame || { visible: false, scale: { set() {} } },
      head: head || { position: { y: 1.62 } },
      blob, paintMat: paintGLB,
    };
    this._headBaseY = head ? head.position.y : 1.62;
    return root;
  }

  reset(pos, heading, hint = 0) {
    this.pos.copy(pos);
    this.heading = heading;
    this.speed = 0;
    this.steer = 0;
    this.latV = 0;
    this.drifting = false;
    this.charge = 0;
    this.boostTimer = 0;
    this.spinTimer = 0;
    this.spinAngle = 0;
    this.item = null;
    this.coins = 0;
    this.shieldT = 0; this.slowT = 0; this.tripleLeft = 0; this.starT = 0;
    this.laps = 0;
    this.hint = hint;
    this.offTrack = false;
    this.finished = false;
    this.stuckTimer = 0;
    this.rescueCd = 0;
    this._pudCd = 0;
    this.respawnT = 0;
    this._obTouch = false;
    this.inDraft = false;
    this._pitch = 0;
    this._slopePitch = 0;
    this._prevSpeed = 0;
    const n = nearest(this._track, this.pos, hint);
    this.prevS = n.i / this._track.N * this._track.L;
    this._progress = this.laps * this._track.L + this.prevS;
    this._half = false;
  }

  bindTrack(track) { this._track = track; }

  update(dt, inp, locked = false) {
    const track = this._track;
    if (this.hitCooldown > 0) this.hitCooldown -= dt;

    if (this.spinTimer > 0) {
      this.spinTimer -= dt;
      this.speed *= Math.max(0, 1 - 2.6 * dt);
      this.spinAngle += dt * 11;
      this.heading += dt * 2.5;
      this.drifting = false;
      this.charge = 0;
    } else if (!locked) {
      const st = THREE.MathUtils.clamp(inp.steer, -1, 1);
      this.steer += THREE.MathUtils.clamp(st - this.steer, -5 * dt, 5 * dt);

      const boosting = this.boostTimer > 0;
      if (boosting) this.boostTimer -= dt;
      if (this.slowT > 0) this.slowT -= dt;
      if (this.starT > 0) this.starT -= dt;
      // Triple turbo: encadena boosts al agotarse el actual
      if (this.boostTimer <= 0 && this.tripleLeft > 0) {
        this.tripleLeft--; this.boostTimer = 1.2; this.onEvent('miniTurbo', this);
      }

      // Rebufo: menos resistencia y más empuje si vas pegado al kart de delante
      const draftB = this.inDraft ? 1.25 : 1;
      const slowF = this.slowT > 0 ? 0.62 : 1;   // rayo: motor y tope reducidos
      // Bonus de monedas estilo MK8: +1% de velocidad tope por moneda (máx. 10)
      const coinB = 1 + Math.min(this.coins, 10) * 0.01;
      // Estrella imbatible: empuje extra de velocidad mientras dura
      const starB = this.starT > 0 ? 1.15 : 1;
      const maxS = (this.offTrack ? 12 : 30) * this.stats.speed * (boosting ? 1.4 : 1) * (this.inDraft ? 1.06 : 1) * slowF * coinB * starB;
      // Física de pendientes: subida frena, bajada empuja (arcade, suave).
      // Pendiente = dy/dx a lo largo del rumbo (muestra a 3 m delante)
      const sf = Math.sin(this.heading), scf = Math.cos(this.heading);
      const slope = THREE.MathUtils.clamp((track.heightAt(this.pos.x + sf * 3, this.pos.z + scf * 3) - this.pos.y) / 3, -0.25, 0.25);
      this.speed -= slope * 10 * dt;
      if (inp.throttle > 0) this.speed += 20 * this.stats.acc * (boosting ? 1.7 : 1) * draftB * dt * inp.throttle * slowF;
      // Marcha atrás: aceleración suave (8) y tope -8 m/s; nada de "correr hacia
      // atrás" al mantener el freno pulsado de más
      else if (inp.throttle < 0) this.speed -= (this.speed > 0.5 ? 26 : 8) * this.grip * this.stats.grip * dt * -inp.throttle;
      this.speed -= this.speed * (this.offTrack ? 0.9 : 0.25) * dt;
      this.speed = THREE.MathUtils.clamp(this.speed, -8, maxS);

      // Derrape y carga de mini-turbo: umbral bajo (7 m/s) para que sea fácil
      // de enganchar con DERRAPE + dirección; el deslizamiento escala con la
      // velocidad (6→12 m/s laterales) para que el kart corra hacia el giro
      const wantDrift = inp.drift && Math.abs(this.steer) > 0.25 && this.speed > 7 && !this.offTrack;
      if (wantDrift) {
        this.drifting = true;
        this.charge += dt;
      } else if (this.drifting) {
        this.drifting = false;
        if (this.charge > 0.45 && this.boostTimer <= 0) {
          this.boostTimer = 0.5 + Math.min(this.charge, 1.3);
          this.onEvent('miniTurbo', this);
        }
        this.charge = 0;
      }

      const turn = this.steer * 2.15 * this.grip * this.stats.grip *
        THREE.MathUtils.clamp(Math.abs(this.speed) / 9, 0, 1) *
        (this.drifting ? 1.5 : 1);
      // El giro NO se invierte en marcha atrás: la cámara sigue el vector de
      // movimiento (el kart se ve de frente al retroceder), así que girar a la
      // izquierda debe curvar a la izquierda EN PANTALLA en ambas marchas
      this.heading += turn * dt;
    } else {
      this.speed = 0;
    }

    // Desplazamiento
    _fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    _right.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const latTarget = this.drifting
      ? -this.steer * (6 + 6 * THREE.MathUtils.clamp(Math.abs(this.speed) / 30, 0, 1)) * (0.55 + 0.45 * this.grip)
      : 0;
    this.latV += (latTarget - this.latV) * Math.min(1, 6 * dt);
    this.pos.addScaledVector(_fwd, this.speed * dt);
    this.pos.addScaledVector(_right, this.latV * dt);
    // Cuestas: el kart sigue la altura del asfalto (pistas planas: y = 0)
    this.pos.y = track.heightAt(this.pos.x, this.pos.z);

    // Vueltas / progreso
    if (!locked && !this.finished) {
      const n = nearest(track, this.pos, this.hint);
      this.hint = n.i;
      this.lat = n.lat;
      this.offTrack = Math.abs(n.lat) > track.HALF + 1.2;
      const s = n.i / track.N * track.L;
      if (s > track.L * 0.4 && s < track.L * 0.6) this._half = true;
      if (this.prevS > track.L * 0.7 && s < track.L * 0.3) {
        // Solo cuenta si se ha recorrido la vuelta entera (desde medio circuito)
        if (this._half) {
          this._half = false;
          this.laps++;
          if (this.laps > this._totalLaps) {
            this.finished = true;
            this.finishTime = this._raceTime;
            this.onEvent('finish', this);
          } else {
            this.onEvent('lap', this);
          }
        }
      } else if (this.prevS < track.L * 0.3 && s > track.L * 0.7) {
        this.laps--; // vuelta en atrás (anti-trampa)
      }
      this.prevS = s;
      this.s = s;
      this._progress = this.laps * track.L + s;
    }

    // ---- Animación ----
    const p = this.parts;
    p.group.position.copy(this.pos);
    p.group.rotation.y = this.heading + this.spinAngle + (this.drifting ? this.steer * 0.35 : 0);
    // Pop-in del re-centrado: escala 0.35 → 1 en ~0.55 s (nada de salto brusco)
    if (this.respawnT > 0) {
      this.respawnT -= dt;
      const k = 1 - Math.max(0, this.respawnT) / 0.55;
      p.group.scale.setScalar(0.35 + 0.65 * k * (2 - k));
    } else if (p.group.scale.x !== 1) p.group.scale.setScalar(1);

    this.wheelSpin += this.speed / 0.36 * dt;
    for (const w of p.wheels) w.rotation.x = this.wheelSpin;
    for (const fp of p.frontPivots) fp.rotation.y = this.steer * 0.45;

    // Balanceo del chasis: roll en curva, pitch al acelerar/frenar, temblor de turbo
    const spd01 = THREE.MathUtils.clamp(Math.abs(this.speed) / 30, 0, 1);
    const rollTarget = -this.steer * 0.09 * spd01 * (this.drifting ? 1.5 : 1);
    p.body.rotation.z += (rollTarget - p.body.rotation.z) * Math.min(1, 8 * dt);
    const dAcc = (this.speed - this._prevSpeed) / Math.max(dt, 0.001);
    this._prevSpeed = this.speed;
    const pitchTarget = THREE.MathUtils.clamp(-dAcc * 0.004, -0.06, 0.08);
    this._pitch += (pitchTarget - this._pitch) * Math.min(1, 6 * dt);
    // Pendiente (cuestas): el chasis sigue la rampa — sube = morro arriba
    const hy = track.heightAt(this.pos.x + _fwd.x * 2, this.pos.z + _fwd.z * 2);
    const slopeTarget = THREE.MathUtils.clamp((this.pos.y - hy) * 0.25, -0.22, 0.22);
    this._slopePitch += (slopeTarget - this._slopePitch) * Math.min(1, 6 * dt);
    p.body.rotation.x = this._pitch + this._slopePitch;
    p.body.position.y = this.boostTimer > 0 ? (Math.random() - 0.5) * 0.05 : 0;
    p.body.scale.setScalar(this.slowT > 0 ? 0.8 : 1); // rayo: kart encogido
    // Cabeza: rebote suave al rodar
    p.head.position.y = this._headBaseY + Math.sin(this.wheelSpin * 0.7) * 0.02 * spd01;

    p.flame.visible = this.boostTimer > 0;
    if (p.flame.visible) {
      const k = 0.8 + Math.random() * 0.5;
      p.flame.scale.set(k, k, k);
      if (p.flame.material) p.flame.material.opacity = 0.55 + Math.random() * 0.45;
    }
    // Pilotos traseros: encendidos al frenar o derrapar, pulso suave en derrape
    const tailOn = inp.throttle < -0.1 || this.drifting;
    const tailBase = this.lightsOn ? 0.55 : 0.22;
    for (const s of this.tailGlow) {
      const target = tailOn ? (this.drifting ? 0.95 : 0.8) : tailBase;
      s.material.opacity += (target - s.material.opacity) * Math.min(1, 10 * dt);
      s.scale.setScalar(0.8 + (tailOn && this.drifting ? Math.sin(this.wheelSpin * 2) * 0.12 : 0));
    }
    // Faros: solo con clima que los exige
    for (const b of this.beams) b.visible = this.lightsOn;
  }

  spinOut() {
    if (this.shieldT > 0) { this.shieldT = 0; this.shieldMesh.visible = false; return false; }
    if (this.spinTimer > 0) return false;
    this.spinTimer = 1.15;
    this.speed *= 0.35;
    return true;
  }

  // Re-centrado suave: reaparece en el punto más cercano de la pista (lat 0),
  // rumbo hacia adelante y con pop-in breve. Lo usa el rescate automático
  // (atorado en obstáculos) y el manual (tecla R / botón táctil ↺)
  respawn() {
    const track = this._track;
    if (!track) return;
    const n = nearest(track, this.pos, this.hint);
    const i = n.i, p = track.pts[i], t = track.tan[i];
    this.pos.set(p.x, n.y, p.z);
    this.heading = Math.atan2(t.x, t.z);
    this.speed = 0; this.latV = 0; this.steer = 0;
    this.drifting = false; this.charge = 0; this.boostTimer = 0;
    this.spinTimer = 0; this.spinAngle = 0;
    this.hint = i;
    this.prevS = i / track.N * track.L; // evita vueltas fantasma al reaparecer
    this.respawnT = 0.55;
  }
}