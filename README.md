# 🏁 Karts de barrio

Juego de karts arcade 3D estilo Mario Kart, hecho con **Three.js** y jugable directamente en el navegador (escritorio y móvil). Instalable como **PWA** con pantalla completa, controles táctiles y modo offline.

## Características

- **4 modos de juego**: Carrera, **Copa** (3 pruebas que rotan de circuito con clasificación por puntos), **Eliminación** (cae el último de cada vuelta) y **Puntos de derrape** (combo por ángulo)
- **8 pilotos** con nombre, colores y stats propios (Camilo, Rafa, Alba, Ivan — con placa "L" —, Olsi, Noemi, Aleix y Lidia), avatar y especialidad en su ficha; selector de vueltas (2/3/5) y **dificultad** (IA + goma elástica) en ajustes
- **4 circuitos**: Valle Verde, Cañón Rojo y dos trazados reales del juego antiguo (**Gava Grand Circuit** y **Circuit de Catalunya**, escalados a longitud arcade)
- **Circuit de Catalunya**: trazado fiel del **Montmeló (F1)**, geometría OSM proyectada a metros (~1250 m arcade) con tema mediterráneo
- **Rebufo (slipstream)**, **derrape con mini-turbo** (barra de turbo + velocímetro de aguja), **objetos** 🚀/🍌 con cajas en el minimapa
- **Récords y medallas** por circuito (oro/plata/bronce), **tiempos por sector con delta** y **fantasma** de tu mejor vuelta (kart semitransparente)
- **Cámara** en 3 modos (cerca/lejos/**cabina**, tecla V o botón táctil) que sigue la dirección de movimiento; FOV y sensibilidad configurables
- **Mundo vivo**: gradas con público animado que agita el brazo, banderas, luces de salida, **flechas de curva** verde→rojo, arbustos, confeti y sacudida de cámara
- **Gráficos**: ACES + cielo atmosférico PMREM, sombras dinámicas, niebla, GLB de Blender, vegetación fusionada (pocos draw calls), **3 tiers de calidad** (auto/medio/alto/bajo) + governor de resolución
- **Sonido**: samples FLAC de gavacircuit (motor/derrape/golpes) + capas WebAudio (viento, turbo, música), audio de entorno (bordillos, público), buses de volumen y vibración
- **Gamepad** (eje, gatillos, A objeto, RB derrape, Start pausa) y **PWA** instalable offline
- **Móvil**: dirección **deslizando el dedo** (con pistas ◀▶ luminosas), pedales grandes GAS/FRENO con degradado, DERRAPE y 🎁, safe-areas, pantalla completa

## Jugar en local

Cualquier servidor estático sirve (la PWA necesita `http://`, no `file://`):

```bash
python3 -m http.server 8080
# → http://localhost:8080
```

Modo demo (la IA conduce al jugador): `http://localhost:8080/?auto=1&laps=1`

## Controles

| Acción | Teclado | Móvil |
|---|---|---|
| Acelerar | ↑ / W | GAS |
| Frenar / atrás | ↓ / S | — |
| Girar | ← → / A D | deslizar el dedo izq/der |
| Derrape (mini-turbo) | ESPACIO | D |
| Objeto | SHIFT / C | 🎁 |
| Cámara (cerca/lejos/cabina) | V | 📷 |
| Pausa | ESC | ⏸ |

También hay **gamepad**: eje izquierdo dirección, gatillos gas/freno, A objeto, RB derrape, Start pausa.

## Publicar en GitHub (Pages)

```bash
git init
git add -A
git commit -m "Karts de barrio"
gh repo create karts-de-barrio --public --source=. --push
gh api -X POST repos/{owner}/karts-de-barrio/pages -f source[branch]=main -f source[path]=/
```

O desde la web de GitHub: **Settings → Pages → Branch: main → /(root)**.
En unos minutos el juego estará en `https://tu-usuario.github.io/karts-de-barrio/`.

## Instalar como PWA

- **Android/Chrome**: menú ⋮ → "Instalar app" (o el icono de instalación en la barra de dirección).
- **iOS/Safari**: Compartir → "Añadir a pantalla de inicio".
- **Escritorio**: icono de instalación en la barra de dirección.

Al instalarse abre en pantalla completa sin barra del navegador. La primera carga deja todo en caché: después funciona sin conexión.

## Assets de Blender

Los modelos GLB se generan con el script (requiere Blender en PATH):

```bash
blender -b -P scripts/blender_assets.py
blender -b -P scripts/blender_kart.py   # kart 3D (preview en /tmp/opencode/kart_preview.png)
blender -b -P scripts/blender_arch.py   # arco de meta (arch.glb)
blender -b -P scripts/blender_stand.py  # grada F1 (stand.glb)
```

Exporta `tree.glb`, `rock.glb`, `person.glb` (el público de las gradas) y `kart.glb`
(chasis con bises, piloto con casco, ruedas con radios; nodos `Body/SteerFL/Wheel*/Head/Flame`
animados en runtime y materiales `Paint/Accent` teñidos por piloto). Si faltan, el juego usa
geometría procedural de respaldo.

## Estructura

```
index.html            shell + HUD + menús
css/                  estilo + controles táctiles/orientación
js/main.js            bucle, estados de carrera, objetos, colisiones, modos
js/track.js           spline del circuito, mallas, decoración, público
js/kart.js            física del kart y malla procedural
js/ai.js              pilotos IA        js/input.js  teclado/táctil/gamepad
js/modos.js           lógica de Copa/Eliminación/Derrape (pura, testeada)
js/ghost.js           grabación y reproducción del fantasma
js/records.js         récords, medallas, sectores  js/gauge.js velocímetro
js/flechas.js         balizas de curva     js/fx.js partículas
js/audio.js           WebAudio + samples FLAC     js/quality.js tiers
js/ui.js              menús, HUD, minimapa rotatorio
sw.js / manifest      PWA
assets/lib            three.js (local, sin CDN)
assets/models         GLB de Blender
icons/                iconos PWA generados por scripts/make-icons.mjs
```
