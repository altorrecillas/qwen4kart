import * as THREE from 'three';

// Clima y hora por circuito. Cada preset ajusta cielo, luces, niebla, exposición,
// agarre y sonido; la lluvia añade partículas de gotas alrededor del jugador.
export const WEATHER = {
  clear: {
    label: 'Despejado', sunDir: [70, 110, 40], sunInt: 2.4, hemiInt: 0.5,
    fogNear: 150, exposure: 1.15, grip: 1, rain: false, lights: false, night: 0,
    cloud: 0.52,
  },
  rain: {
    label: 'Lluvia', sky: 0x66738a, sunColor: 0xb9c4d2,
    sunDir: [40, 90, 30], sunInt: 1.05, hemiInt: 1.0,
    fogNear: 55, fogColor: 0x77828f, exposure: 1.02, grip: 0.72,
    rain: true, lights: true, night: 0, storm: true,
    cloud: 0.92, cloudTint: 0x8d97a3,
  },
  dusk: {
    label: 'Atardecer', sky: 0x4c4f8e, sunColor: 0xff9550, hemiGround: 0x4a3a52,
    sunDir: [110, 20, 35], sunInt: 2.5, hemiInt: 0.55, wideShadow: 1.6,
    fogNear: 110, fogColor: 0x8183b0, exposure: 1.15, grip: 0.94,
    rain: false, lights: true, night: 0.2,
    cloud: 0.72, cloudTint: 0xffd2a8,
  },
  night: {
    label: 'Noche', sky: 0x0a102c, ground: 0x22301f, hemiGround: 0x0c1626,
    sunColor: 0x9fc0ff, sunDir: [-60, 80, -30], sunInt: 0.8, hemiInt: 0.45,
    fogNear: 70, fogColor: 0x0a1024, exposure: 1.08, grip: 0.9,
    rain: false, lights: true, night: 1,
    cloud: 0.42, cloudTint: 0x2a3350,
  },
  // v1.122: nevada — cielo plomizo, niebla densa y copos que danzan; el
  // asfalto frío quita agarre (menos que en lluvia)
  snow: {
    label: 'Nevada', sky: 0xa9b8cc, hemiGround: 0x8b95a5,
    sunColor: 0xe8f0fa, sunDir: [40, 95, 30], sunInt: 1.5, hemiInt: 0.85,
    fogNear: 55, fogColor: 0xc7d3e2, exposure: 1.12, grip: 0.85,
    rain: false, snow: true, lights: false, night: 0,
    cloud: 0.88, cloudTint: 0xe2eaf4,
  },
};

// Gotas de lluvia: puntos con textura de raya que caen y reposicionan alrededor
// del jugador (volumen de 90 x 34 x 90 m, sin acumulacion)
function dropTexture() {
  const c = document.createElement('canvas');
  c.width = 8; c.height = 32;
  const g = c.getContext('2d');
  const lg = g.createLinearGradient(0, 0, 0, 32);
  lg.addColorStop(0, 'rgba(255,255,255,0)');
  lg.addColorStop(0.55, 'rgba(220,232,244,.75)');
  lg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = lg;
  g.fillRect(3, 0, 2, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createRain(scene, count) {
  const H = 34, R = 45;
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * R * 2;
    pos[i * 3 + 1] = Math.random() * H;
    pos[i * 3 + 2] = (Math.random() - 0.5) * R * 2;
    vel[i] = 26 + Math.random() * 10;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    map: dropTexture(), size: 0.55, transparent: true, opacity: 0.5,
    depthWrite: false, color: 0xcfe0ee, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  scene.add(points);
  return {
    points,
    update(dt, center) {
      for (let i = 0; i < count; i++) {
        const j = i * 3;
        pos[j + 1] -= vel[i] * dt;
        pos[j] += 2.5 * dt;                       // viento lateral suave
        if (pos[j + 1] < 0) pos[j + 1] += H;
        // Envolver el volumen alrededor del jugador sin visible salto
        let dx = pos[j] - center.x;
        if (dx > R) pos[j] -= R * 2; else if (dx < -R) pos[j] += R * 2;
        let dz = pos[j + 2] - center.z;
        if (dz > R) pos[j + 2] -= R * 2; else if (dz < -R) pos[j + 2] += R * 2;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
// Copos de nieve (v1.122): puntos con textura redonda que caen despacio y
// ondean al hacerlo; mismo volumen envolvente que la lluvia alrededor del jugador
function flakeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rg.addColorStop(0, 'rgba(255,255,255,.95)');
  rg.addColorStop(0.5, 'rgba(240,248,255,.55)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createSnow(scene, count) {
  const H = 34, R = 45;
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count);
  const ph = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * R * 2;
    pos[i * 3 + 1] = Math.random() * H;
    pos[i * 3 + 2] = (Math.random() - 0.5) * R * 2;
    vel[i] = 2.2 + Math.random() * 1.8;          // caída lenta y suave
    ph[i] = Math.random() * 6.283;               // fase del vaivén
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({
    map: flakeTexture(), size: 0.5, transparent: true, opacity: 0.9,
    depthWrite: false, color: 0xffffff, sizeAttenuation: true,
  }));
  points.frustumCulled = false;
  scene.add(points);
  let t = 0;
  return {
    points,
    update(dt, center) {
      t += dt;
      for (let i = 0; i < count; i++) {
        const j = i * 3;
        pos[j + 1] -= vel[i] * dt;
        pos[j] += Math.sin(t * 1.4 + ph[i]) * dt * 1.1;   // ondeo lateral
        if (pos[j + 1] < 0) pos[j + 1] += H;
        let dx = pos[j] - center.x;
        if (dx > R) pos[j] -= R * 2; else if (dx < -R) pos[j] += R * 2;
        let dz = pos[j + 2] - center.z;
        if (dz > R) pos[j] -= R * 2; else if (dz < -R) pos[j] += R * 2;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}
