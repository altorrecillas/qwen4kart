import * as THREE from 'three';

// Cielo atmosférico (idea de gavacircuit): domo con degradado + disco de sol
// con halo, y environment PMREM generado del mismo domo para los materiales PBR.
export function createSky(scene, renderer, theme, sunDir) {
  const zenith = new THREE.Color(theme.sky);
  const horizon = zenith.clone().lerp(new THREE.Color(0xffffff), 0.3);
  const sunColor = new THREE.Color(theme.sun ?? 0xfff2d6);
  const ground = zenith.clone().lerp(new THREE.Color(theme.hemiGround ?? 0x3e7a46), 0.55);

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: zenith },
      uHorizon: { value: horizon },
      uGround: { value: ground },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: sunColor },
      uNight: { value: 0 }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHorizon, uGround, uSunColor;
      uniform vec3 uSunDir;
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uTop, pow(max(h, 0.0), 0.55));
        // tierra bajo el horizonte (mezcla suave)
        col = mix(col, uGround, smoothstep(0.0, -0.12, h));
        // disco de sol + halo
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (pow(s, 900.0) * 4.0 + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.08);
        // estrellas (solo de noche/atardecer): hash de celdas sobre la direccion
        vec3 cell = floor(d * 230.0);
        float hs = fract(sin(dot(cell, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
        float star = smoothstep(0.9975, 1.0, hs) * max(h, 0.02) * uNight;
        col += vec3(0.9, 0.95, 1.0) * star * 1.25;
        gl_FragColor = vec4(col, 1.0);
      }`
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(560, 24, 16), mat);
  dome.renderOrder = -10;
  scene.add(dome);

  // Environment PMREM desde el propio domo → reflejos en pinturas y cromos
  try {
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), mat.clone()));
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
  } catch { /* si falla, los materiales siguen funcionando con las luces */ }

  return {
    horizon,
    setNight(v) { mat.uniforms.uNight.value = v; },
    update(camPos) { dome.position.copy(camPos); }
  };
}
