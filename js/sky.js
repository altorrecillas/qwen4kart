import * as THREE from 'three';

// Cielo atmosférico (idea de gavacircuit): domo con degradado, disco de sol
// con halo, nubes fbm a la deriva, luna de noche y environment PMREM generado
// del mismo domo para los materiales PBR.
export function createSky(scene, renderer, theme, sunDir, opts = {}) {
  const zenith = new THREE.Color(theme.sky);
  const horizon = zenith.clone().lerp(new THREE.Color(0xffffff), 0.3);
  const sunColor = new THREE.Color(theme.sun ?? 0xfff2d6);
  const ground = zenith.clone().lerp(new THREE.Color(theme.hemiGround ?? 0x3e7a46), 0.55);

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    defines: { OCTAVES: opts.octaves ?? 4 },
    uniforms: {
      uTop: { value: zenith },
      uHorizon: { value: horizon },
      uGround: { value: ground },
      uSunDir: { value: sunDir.clone().normalize() },
      // Luna: azimut opuesto al "sol" nocturno, altura positiva (si no, queda
      // bajo el horizonte porque el sol nocturno ya está arriba)
      uMoonDir: { value: new THREE.Vector3(-sunDir.x, Math.max(sunDir.y, 25), -sunDir.z).normalize() },
      uSunColor: { value: sunColor },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uCover: { value: 0.5 },     // cobertura de nubes (lluvia: ~0.9, despejado: ~0.35)
      uCloudTint: { value: new THREE.Color(0xffffff) }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uGround, uSunColor, uCloudTint;
      uniform vec3 uSunDir, uMoonDir;
      uniform float uNight, uTime, uCover;
      varying vec3 vDir;
      float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
                   mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < OCTAVES; i++) { v += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
        // tierra bajo el horizonte (mezcla suave)
        col = mix(col, uGround, smoothstep(0.0, -0.12, h));
        // nubes fbm proyectadas sobre el domo, a la deriva con el tiempo
        float cov = 0.0;
        if (h > 0.015) {
          vec2 cp = d.xz / (d.y + 0.22) * 2.3 + vec2(uTime * 0.010, uTime * 0.004);
          float f = fbm(cp);
          float th = 1.0 - uCover;
          cov = smoothstep(th, th + 0.34, f) * smoothstep(0.015, 0.14, h);
          // sombreado del cumulus: el flanco hacia el sol brilla
          float lit = clamp(f * 1.6 - 0.35 + dot(d, uSunDir) * 0.25, 0.0, 1.0);
          vec3 cc = uCloudTint * mix(0.62, 1.0, lit);
          col = mix(col, cc, cov * 0.88);
        }
        // disco de sol + halo (las nubes lo tapan; de noche se apaga)
        float s = max(dot(d, uSunDir), 0.0);
        float sunK = 1.0 - smoothstep(0.55, 0.95, uNight);
        col += uSunColor * (pow(s, 900.0) * 4.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.08) * (1.0 - cov * 0.85) * sunK;
        // luna fria de noche
        float m = max(dot(d, uMoonDir), 0.0);
        col += vec3(0.85, 0.9, 1.0) * (pow(m, 1600.0) * 3.2 + pow(m, 60.0) * 0.22) * uNight * (1.0 - cov * 0.9);
        // estrellas (solo de noche/atardecer): hash de celdas sobre la direccion
        vec3 cell = floor(d * 230.0);
        float hs = fract(sin(dot(cell, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
        float star = smoothstep(0.9975, 1.0, hs) * max(h, 0.02) * uNight * (1.0 - cov);
        // parpadeo lento por estrella (fase derivada del hash).
        // rate alineado con el wrap de uTime (2π·162/600): sin salto al módulo
        float tw = 0.7 + 0.3 * sin(uTime * 1.6964600 + hs * 61.0);
        col += vec3(0.9, 0.95, 1.0) * star * 1.25 * tw;
        // aurora boreal: cortinas verde/violeta ondulantes cerca del horizonte
        // (gate suave por si el día-noche se anima algún día; rates alineados
        // con el wrap de uTime, sin salto)
        float aurK = smoothstep(0.25, 0.45, uNight);
        if (h > 0.04 && h < 0.62 && aurK > 0.0) {
          float az = atan(d.z, d.x);
          float wob = sin(h * 9.0 + uTime * 0.1047198) * 1.4
                    + sin(az * 3.0 - uTime * 0.0733038) * 0.9;
          float curtain = smoothstep(0.55, 0.95, sin(az * 5.0 + wob));
          curtain *= smoothstep(0.04, 0.16, h) * (1.0 - smoothstep(0.28, 0.62, h));
          vec3 ac = mix(vec3(0.10, 0.85, 0.45), vec3(0.45, 0.20, 0.85),
                        0.5 + 0.5 * sin(uTime * 0.0523599 + az * 2.0));
          col += ac * curtain * aurK * 0.30 * (1.0 - cov * 0.85);
        }
        gl_FragColor = vec4(col, 1.0);
      }`
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(560, 24, 16), mat);
  dome.renderOrder = -10;
  scene.add(dome);

  // Environment PMREM desde el propio domo → reflejos en pinturas y cromos.
  // Se puede regenerar (refreshEnv) tras aplicar clima: los clones heredan
  // los uniforms vigentes (night, cobertura, tinte)
  let envTex = null;
  const buildEnv = () => {
    try {
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), mat.clone()));
      const pmrem = new THREE.PMREMGenerator(renderer);
      const tex = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
      if (envTex) envTex.dispose();
      envTex = tex;
      scene.environment = tex;
    } catch { /* si falla, los materiales siguen funcionando con las luces */ }
  };
  buildEnv();

  return {
    horizon,
    // Cambio de clima en caliente (v1.100): recolorea domo y actualiza el
    // horizonte compartido con la niebla; el PMREM se regenera luego
    setColors(zenithHex, sunHex, groundHex) {
      const top = mat.uniforms.uTop.value;
      top.set(zenithHex);
      const hz = horizon.copy(top).lerp(new THREE.Color(0xffffff), 0.3);
      mat.uniforms.uHorizon.value.copy(hz);
      mat.uniforms.uGround.value.copy(top).lerp(new THREE.Color(groundHex), 0.55);
      mat.uniforms.uSunColor.value.set(sunHex);
    },
    setSunDir(dir) {
      mat.uniforms.uSunDir.value.copy(dir).normalize();
      mat.uniforms.uMoonDir.value.set(-dir.x, Math.max(dir.y, 25), -dir.z).normalize();
    },
    setNight(v) { mat.uniforms.uNight.value = v; },
    setCloud(cover, tint) {
      mat.uniforms.uCover.value = cover;
      if (tint !== undefined) mat.uniforms.uCloudTint.value.set(tint);
    },
    refreshEnv: buildEnv,
    update(camPos, dt) {
      dome.position.copy(camPos);
      // módulo para no perder precisión de float en sesiones largas
      mat.uniforms.uTime.value = (mat.uniforms.uTime.value + (dt || 0.016)) % 600;
    }
  };
}
