// Partículas simples con un solo THREE.Points (una llamada de dibujo): humo de derrape,
// polvo off-road y chispas de golpe. Se apagan en calidad baja (Q.particles).
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 360) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);     // segundos restantes (0 = libre)
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.55, map: Particles.dotTex(), vertexColors: true, transparent: true, opacity: 0.85,
      depthWrite: false, sizeAttenuation: true
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
  }

  // Sprite circular suave (canvas radial): antes los puntos eran cuadraditos
  static _tex = null;
  static dotTex() {
    if (this._tex) return this._tex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 3, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.55, 'rgba(255,255,255,.85)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this._tex = new THREE.CanvasTexture(c);
    return this._tex;
  }

  // x,y,z origen; n cuántas; color base; opciones: spread (velocidad), up, life, grav, jitter
  emit(x, y, z, n, colorHex, { spread = 1.5, up = 1.2, life = 0.7, grav = 3, jitter = 0.3 } = {}) {
    this._c.setHex(colorHex);
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      this.pos[i3] = x + (Math.random() - 0.5) * jitter;
      this.pos[i3 + 1] = y + (Math.random() - 0.5) * jitter * 0.5;
      this.pos[i3 + 2] = z + (Math.random() - 0.5) * jitter;
      this.vel[i3] = (Math.random() - 0.5) * spread;
      this.vel[i3 + 1] = Math.random() * up;
      this.vel[i3 + 2] = (Math.random() - 0.5) * spread;
      const l = life * (0.7 + Math.random() * 0.6);
      this.life[i] = l; this.maxLife[i] = l;
      this.grav[i] = grav;
      // pequeña variación de brillo por partícula
      const b = 0.8 + Math.random() * 0.2;
      this.col[i3] = this._c.r * b;
      this.col[i3 + 1] = this._c.g * b;
      this.col[i3 + 2] = this._c.b * b;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }

  update(dt) {
    const { pos, vel, life, maxLife, grav, col } = this;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      any = true;
      life[i] -= dt;
      const i3 = i * 3;
      if (life[i] <= 0) { pos[i3 + 1] = -999; continue; }
      vel[i3 + 1] -= grav[i] * dt;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      if (pos[i3 + 1] < 0.05) { pos[i3 + 1] = 0.05; vel[i3 + 1] = 0; }
      // desvanecer hacia el fondo oscureciendo (PointsMaterial no tiene alfa por partícula)
      const f = Math.max(0, life[i] / maxLife[i]);
      col[i3] *= 1; col[i3 + 1] *= 1; // color base; el fundido lo da el opacity global
      if (f < 0.35) { col[i3] *= 0.9; col[i3 + 1] *= 0.9; col[i3 + 2] *= 0.9; }
    }
    if (any) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }
  }
}
// Marcas de neumático: tiritas oscuras instanciadas que se depositan al
// derrapar y se desvanecen; reciclado round-robin por antigüedad
export class SkidMarks {
  constructor(scene, max = 480) {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 64;
    const g = c.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 32, 0);
    lg.addColorStop(0, 'rgba(14,16,20,0)');
    lg.addColorStop(0.22, 'rgba(14,16,20,.9)');
    lg.addColorStop(0.78, 'rgba(14,16,20,.9)');
    lg.addColorStop(1, 'rgba(14,16,20,0)');
    g.fillStyle = lg;
    g.fillRect(0, 0, 32, 64);
    // fundido en los extremos del tramo
    g.globalCompositeOperation = 'destination-in';
    const lg2 = g.createLinearGradient(0, 0, 0, 64);
    lg2.addColorStop(0, 'rgba(0,0,0,0)');
    lg2.addColorStop(0.18, 'rgba(0,0,0,1)');
    lg2.addColorStop(0.82, 'rgba(0,0,0,1)');
    lg2.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = lg2;
    g.fillRect(0, 0, 32, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(1.5, 1.25);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false
    }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.max = max;
    this.life = new Float32Array(max);
    this.px = new Float32Array(max);
    this.pz = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.next = 0;
    this.d = new THREE.Object3D();
    this.reset();
  }
  add(x, z, heading) {
    const s = this.next;
    this.next = (this.next + 1) % this.max;
    this.life[s] = 7;
    this.px[s] = x; this.pz[s] = z; this.rot[s] = heading;
  }
  update(dt) {
    const d = this.d;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const f = this.life[i] <= 0 ? 0 : Math.min(1, this.life[i] / 1.6);
      d.position.set(this.px[i], 0.03, this.pz[i]);
      d.rotation.set(0, this.rot[i], 0);
      d.scale.set(f, 1, f);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      if (this.life[i] <= 0) { d.scale.set(0, 0, 0); d.updateMatrix(); this.mesh.setMatrixAt(i, d.matrix); }
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
  reset() {
    this.life.fill(0);
    this.next = 0;
    const d = this.d;
    d.scale.set(0, 0, 0);
    d.updateMatrix();
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, d.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Bandada de aves lejanas: siluetas "V" que circulan alto y baten.
// Una sola geometría instanciada (10 aves) — coste casi nulo, mucha vida.
export class Birds {
  constructor(scene, n = 10, color = 0x2a2f3a) {
    const g = new THREE.BufferGeometry();
    // ala izquierda + derecha como dos triángulos en V
    const v = new Float32Array([
      0, 0, 0,  -1.1, 0.25, -0.35,  -0.9, 0, 0.25,
      0, 0, 0,   1.1, 0.25, -0.35,   0.9, 0, 0.25,
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(v, 3));
    g.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false });
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.n = n;
    this.d = new THREE.Object3D();
    // parámetros por ave: radio, altura, fase, velocidad angular
    this.p = [];
    for (let i = 0; i < n; i++) {
      this.p.push({
        r: 50 + Math.random() * 45,
        h: 26 + Math.random() * 16,
        ph: (i / n) * Math.PI * 2 + Math.random() * 0.5,
        w: 0.05 + Math.random() * 0.03,
        flap: Math.random() * Math.PI * 2
      });
    }
    this.t = 0;
    scene.add(this.mesh);
  }
  update(dt) {
    this.t += dt;
    for (let i = 0; i < this.n; i++) {
      const b = this.p[i];
      const a = b.ph + this.t * b.w;
      const x = Math.cos(a) * b.r, z = Math.sin(a) * b.r;
      this.d.position.set(x, b.h + Math.sin(this.t * 0.7 + b.ph) * 2, z);
      this.d.rotation.y = -a - Math.PI / 2;   // hacia la tangente de la órbita
      // batido: inclinar las alas oscilando la escala vertical (aves grandes,
      // si no son invisibles a 40 m de altura)
      const f = Math.sin(this.t * 9 + b.flap);
      this.d.scale.set(3.2, 1.3 + f * 1.9, 3.2);
      this.d.updateMatrix();
      this.mesh.setMatrixAt(i, this.d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Luciérnagas nocturnas: puntos aditivos que flotan y parpadean sobre la
// hierba (solo circuitos de noche). 40 puntos, coste trivial.
export class Fireflies {
  constructor(scene, n = 40) {
    const pos = new Float32Array(n * 3);
    this.n = n;
    this.base = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      // banda exterior (25-60 del eje): fuera de la línea de carrera y de
      // los troncos; los infield quedan para la hierba alta
      const r = 25 + Math.random() * 35;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = 0.6 + Math.random() * 2.2;
      pos.set([x, y, z], i * 3);
      this.base.push({ x, y, z, ph: Math.random() * 6.28, w: 0.5 + Math.random() });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.PointsMaterial({
      color: 0xffe08a, size: 0.55, map: Particles.dotTex(), sizeAttenuation: true, transparent: true,
      opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.t = 0;
    scene.add(this.points);
  }
  update(dt) {
    this.t += dt;
    const arr = this.points.geometry.attributes.position.array;
    for (let i = 0; i < this.n; i++) {
      const b = this.base[i];
      // deriva lenta + parpadeo (el parpadeo se hace moviendo el punto lejos
      // cuando "apaga": truco barato sin shader)
      const tw = Math.sin(this.t * b.w * 2.2 + b.ph);
      arr[i * 3] = b.x + Math.sin(this.t * 0.35 + b.ph) * 1.6;
      arr[i * 3 + 1] = b.y + Math.sin(this.t * 0.8 + b.ph * 2) * 0.5;
      arr[i * 3 + 2] = b.z + Math.cos(this.t * 0.3 + b.ph) * 1.6;
    }
    // pulso global lento: el enjambre "respira" en vez de opacity fija
    this.mat.opacity = 0.75 + 0.2 * Math.sin(this.t * 0.7);
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// Estela de boost: cinta aditiva que sigue al kart mientras turbo.
// Un punto por frame (longitud depende de fps/velocidad) y desvanecido
// hacia la cola; se vacía por completo al soltar el turbo.
export class BoostTrail {
  constructor(scene, colorHex) {
    this.SEG = 16;
    this.hist = [];
    const g = new THREE.BufferGeometry();
    this.posArr = new Float32Array(this.SEG * 2 * 3);
    this.colArr = new Float32Array(this.SEG * 2 * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.colArr, 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < this.SEG - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.55,
      blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, fog: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    // accent mezclado con blanco: legible sobre asfalto claro y de noche
    this.c = new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.45);
    scene.add(this.mesh);
  }
  reset() { this.hist.length = 0; this._on = false; this.mesh.visible = false; }
  update(kart, dt) {
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    const rx = kart.pos.x - fx * 1.55, rz = kart.pos.z - fz * 1.55;
    if (kart.boostTimer > 0) {
      // flanco de subida: limpiar historia previa para no unir el punto
      // nuevo con la cola antigua (tira de conexión de metros)
      if (!this._on) { this.hist.length = 0; this._on = true; }
      // muestreo por DISTANCIA (no por frame): cinta uniforme sin cuadraditos
      const h0 = this.hist[0];
      if (!h0 || Math.hypot(rx - h0.x, rz - h0.z) >= 0.45) {
        this.hist.unshift({ x: rx, z: rz });
        if (this.hist.length > this.SEG) this.hist.pop();
      }
    } else {
      this._on = false;
      this.hist.pop();   // se retira rápido al acabar el turbo (hasta vaciar)
    }
    // teleporte/respawn: si salta decenas de metros, limpiar la cinta
    const h0 = this.hist[0];
    if (h0 && Math.hypot(rx - h0.x, rz - h0.z) > 30) { this.hist.length = 0; }
    const n = this.hist.length;
    if (n < 2) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    for (let i = 0; i < this.SEG; i++) {
      const p = this.hist[Math.min(i, n - 1)];
      const q = this.hist[Math.min(i + 1, n - 1)];
      let tx = p.x - q.x, tz = p.z - q.z;
      const L = Math.hypot(tx, tz) || 1;
      tx /= L; tz /= L;
      const sx = -tz, sz = tx;   // perpendicular a la marcha
      const w = 0.34 * (1 - i / this.SEG) + 0.05;
      const f = Math.pow(1 - i / this.SEG, 1.6);
      const o = i * 6;
      this.posArr[o] = p.x + sx * w; this.posArr[o + 1] = 0.5; this.posArr[o + 2] = p.z + sz * w;
      this.posArr[o + 3] = p.x - sx * w; this.posArr[o + 4] = 0.5; this.posArr[o + 5] = p.z - sz * w;
      const r = this.c.r * f, g2 = this.c.g * f, b = this.c.b * f;
      this.colArr[o] = r; this.colArr[o + 1] = g2; this.colArr[o + 2] = b;
      this.colArr[o + 3] = r; this.colArr[o + 4] = g2; this.colArr[o + 5] = b;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}

// Fuegos artificiales de resultados (circuito nocturno): pool propio con
// puntos aditivos grandes y desvanecido por partícula (base × vida).
export class Fireworks {
  constructor(scene, max = 260) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.cursor = 0;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -999;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 1.5, map: Particles.dotTex(), vertexColors: true, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false,
      sizeAttenuation: true, fog: false,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
  }
  burst(x, y, z, colorHex, n = 40) {
    this._c.setHex(colorHex);
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
      // velocidad esférica (estallido) con sesgo hacia arriba
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const sp = 4.5 + Math.random() * 4.5;
      this.vel[i3] = Math.sin(ph) * Math.cos(th) * sp;
      this.vel[i3 + 1] = Math.cos(ph) * sp * 0.8 + 1.5;
      this.vel[i3 + 2] = Math.sin(ph) * Math.sin(th) * sp;
      const l = 1.3 + Math.random() * 0.7;
      this.life[i] = l; this.maxLife[i] = l;
      // ligera variación de tinte por partícula
      const v = 0.85 + Math.random() * 0.3;
      this.base[i3] = this._c.r * v;
      this.base[i3 + 1] = this._c.g * v;
      this.base[i3 + 2] = this._c.b * v;
      // color inicial inmediato (visible aunque update no corra este frame)
      this.col[i3] = this.base[i3];
      this.col[i3 + 1] = this.base[i3 + 1];
      this.col[i3 + 2] = this.base[i3 + 2];
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
  }
  update(dt) {
    const P = this.pos, V = this.vel, L = this.life, M = this.maxLife, B = this.base, C = this.col;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (L[i] <= 0) continue;
      any = true;
      L[i] -= dt;
      const i3 = i * 3;
      if (L[i] <= 0) { P[i3 + 1] = -999; C[i3] = C[i3 + 1] = C[i3 + 2] = 0; continue; }
      V[i3 + 1] -= 3.2 * dt;
      P[i3] += V[i3] * dt;
      P[i3 + 1] += V[i3 + 1] * dt;
      P[i3 + 2] += V[i3 + 2] * dt;
      const f = Math.pow(L[i] / M[i], 1.3);
      C[i3] = B[i3] * f; C[i3 + 1] = B[i3 + 1] * f; C[i3 + 2] = B[i3 + 2] * f;
    }
    if (any) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }
  }
}

// Ondas de lluvia en suelo mojado: anillos instanciados que se expanden y
// se apagan (aditivo, sin escritura de profundidad). Pool de 64.
export class Ripples {
  constructor(scene, max = 64) {
    this.max = max;
    this.items = Array.from({ length: max }, () => ({ x: 0, z: 0, t: 1e9, dur: 1 }));
    this.cursor = 0;
    const geo = new THREE.RingGeometry(0.3, 0.55, 20);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._m = new THREE.Matrix4();
    this._c = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this._c.setRGB(0, 0, 0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  spawn(x, z, dur = 0.85) {
    const it = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    it.x = x; it.z = z; it.t = 0; it.dur = dur;
  }
  update(dt) {
    const M = this._m, C = this._c;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (it.t >= it.dur) continue;
      any = true;
      it.t += dt;
      const f = Math.min(1, it.t / it.dur);
      if (it.t >= it.dur) { this.mesh.setMatrixAt(i, M.makeScale(0, 0, 0)); continue; }
      const s = 0.35 + f * 2.1;
      M.makeScale(s, 1, s);
      M.setPosition(it.x, 0.045, it.z);
      this.mesh.setMatrixAt(i, M);
      const b = 1.0 * (1 - f) * (1 - f);   // fundido suave
      this.mesh.setColorAt(i, C.setRGB(b * 0.45, b * 0.68, b));
    }
    if (any) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }
}
