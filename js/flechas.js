// Flechas de curva tipo balizas, versión ligera para móvil.
// Una sola hilera de chevrones (dos triángulos en V) en el borde exterior de las curvas:
//   - cada L/count metros; solo donde curv[i] supera el umbral (en rectas, scale 0);
//   - color por gravedad: verde (suave) → ámbar (media) → rojo (cerrada), interpolado;
//   - las de los próximos ~230 m van encendidas (color pleno + escala mayor) y el resto atenuadas;
//   - cada chevrón mira al conductor que llega (normal opuesta a tan[i]) y se inclina
//     ligeramente hacia dentro de la curva; la V apunta hacia el lado del giro.
// Un solo InstancedMesh con MeshBasicMaterial (sin luces) y colors por instancia.
import * as THREE from 'three';

const UMBRAL = 0.02;   // giro mínimo por muestra (rad) para considerar tramo curvo
const LEJOS = 230;     // hasta dónde se encienden las flechas, por delante del kart (m)
const TILT = 0.16;     // inclinación ligera hacia dentro de la curva (rad)
const ALTO = 0.95;     // altura del centro del chevrón (m)
const FUERA = 1.0;     // separación del borde del asfalto hacia el exterior (m)
const VENTANA = 3;     // muestras a cada lado para deducir el lado del giro (curv[] no trae signo)

// Colores por gravedad (0 verde → 0.5 ámbar → 1 rojo)
const C_VERDE = new THREE.Color(0.13, 0.82, 0.36);
const C_AMBAR = new THREE.Color(1.0, 0.66, 0.05);
const C_ROJO = new THREE.Color(0.96, 0.12, 0.07);

// Chevron plano apuntando a +X (la instancia lo espeja si el giro va a la izquierda):
// punta, dos puntas traseras y muesca interior = dos triángulos en forma de V (~1.2×0.9 m).
function chevronGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0.6, 0, 0,  -0.6, 0.45, 0,  -0.15, 0, 0,   // triángulo izquierdo
    0.6, 0, 0,  -0.15, 0, 0,  -0.6, -0.45, 0   // triángulo derecho
  ]), 3));
  return g;
}

export function createChevrons(track, count = 40) {
  const { N, L, pts, tan, nrm, curv } = track;
  const spacing = L / N;
  const HALF = track.HALF ?? 8;

  // Hueco por hueco: lado del giro (signo del cross de las tangentes de la ventana),
  // gravedad por curvatura pico, posición en el borde exterior y orientación mirando al que llega.
  const slots = [];
  const dummy = new THREE.Object3D();
  for (let k = 0; k < count; k++) {
    const i = Math.round(k * N / count) % N;
    if (curv[i] <= UMBRAL) continue;                       // recto: hueco sin flecha
    const t1 = tan[(i - VENTANA + N) % N], t2 = tan[(i + VENTANA) % N];
    const cross = t1.x * t2.z - t1.z * t2.x;               // >0: giro a la derecha
    if (Math.abs(cross) < 1e-6) continue;
    const lado = Math.sign(cross);                         // exterior: +nrm si gira a la derecha
    let kMax = 0;
    for (let q = i - VENTANA; q <= i + VENTANA; q++) kMax = Math.max(kMax, curv[(q + N) % N]);
    const kPico = kMax / spacing;                          // curvatura pico de la ventana (rad/m)
    const sev = THREE.MathUtils.clamp((kPico - 0.018) / (0.070 - 0.018), 0, 1);
    const color = new THREE.Color();
    if (sev < 0.5) color.copy(C_VERDE).lerp(C_AMBAR, sev * 2);
    else color.copy(C_AMBAR).lerp(C_ROJO, (sev - 0.5) * 2);

    const p = pts[i], n = nrm[i], d = HALF + FUERA;
    dummy.position.set(p.x + n.x * lado * d, p.y + ALTO, p.z + n.z * lado * d);
    dummy.lookAt(dummy.position.x - tan[i].x, p.y + ALTO, dummy.position.z - tan[i].z); // +Z hacia el conductor
    dummy.rotateZ(-lado * TILT);                           // asomo hacia dentro de la curva
    slots.push({
      s: k * L / count,
      x: dummy.position.x, y: p.y + ALTO, z: dummy.position.z,
      quat: dummy.quaternion.clone(),
      espejo: lado > 0 ? 1 : -1,                           // la V apunta al lado del giro
      color
    });
  }

  const geo = chevronGeo();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, slots.length));
  mesh.count = slots.length;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;

  const obj = new THREE.Object3D();
  const col = new THREE.Color();
  let ultimoHint = -1;

  function refresh(playerHint) {
    const sKart = playerHint * spacing;
    for (let j = 0; j < slots.length; j++) {
      const sl = slots[j];
      const delante = ((sl.s - sKart) % L + L) % L;        // metros por delante (circuito cerrado)
      const activa = delante < LEJOS;
      obj.position.set(sl.x, sl.y, sl.z);
      obj.quaternion.copy(sl.quat);
      const esc = activa ? 1.3 : 0.8;                      // encendidas más grandes
      obj.scale.set(sl.espejo * esc, esc, esc);
      obj.updateMatrix();
      mesh.setMatrixAt(j, obj.matrix);
      col.copy(sl.color).multiplyScalar(activa ? 1.35 : 0.25);  // atenuadas: color apagado
      mesh.setColorAt(j, col);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // Solo recalcular cuando el kart cambia de muestra (barato: count <= 40 matrices)
  function update(playerHint) {
    if (playerHint === ultimoHint) return;
    ultimoHint = playerHint;
    refresh(playerHint);
  }

  refresh(0);                                              // estado inicial coherente

  return {
    mesh, update,
    dispose() {
      mesh.removeFromParent();
      geo.dispose(); mat.dispose();
    }
  };
}