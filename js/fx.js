// Partículas simples con un solo THREE.Points (una llamada de dibujo): humo de derrape,
// polvo off-road y chispas de golpe. Se apagan en calidad baja (Q.particles).
import * as THREE from 'three';

export class Particles {
  constructor(scene, max = 260) {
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
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.5, vertexColors: true, transparent: true, opacity: 0.85,
      depthWrite: false, sizeAttenuation: true
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    this._c = new THREE.Color();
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