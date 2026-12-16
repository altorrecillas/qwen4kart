# 🏁 Karts GP

Juego de karts arcade 3D estilo Mario Kart, hecho con **Three.js** y jugable directamente en el navegador (escritorio y móvil). Instalable como **PWA** con pantalla completa, controles táctiles y modo offline.

## Características

- **4 pilotos** con nombre y colors propios (Camilo, Rafa, Alba e Ivan — con placa "L"): selección en el menú
- **4 circuitos**: Valle Verde, Cañón Rojo y dos trazados reales del juego antiguo (**Gava Grand Circuit** y **Circuit de Catalunya**, escalados a longitud arcade)
- **Rebufo (slipstream)**: pegarte al kart de delante te da empuje extra
- **Derrape con mini-turbo** (ESPACIO / botón D): carga mientras derrapas y suelta el turbo (barra de turbo en HUD)
- **Objetos**: 🚀 turbo y 🍌 banana (cajas `?` por la pista)
- **Cronómetro de vueltas**: aviso de mejor vuelta y clasificación en vivo con nombres
- **Mundo vivo**: gradas con **público animado**, banderas ondeantes, **luces de salida** rojas→verde, árboles que se mecen, arbustos, **confeti** al terminar y sacudida de cámara en los golpes
- **Gráficos**: tone mapping ACES (imagen de película), **cielo atmosférico con degradado y sol** (shader), **environment PMREM** para reflejos en pinturas/cromo, sombras del sol que siguen al jugador + sombra de contacto bajo cada kart, **bordillos rojiblancos**, niebla atmosférica + assets GLB de Blender (pino, roca, espectador)
- **Sonido de calidad**: samples reales de motor (carga/retención), derrape y golpes procedentes de **gavacircuit** (`assets/audio/`, FLAC), con pitch dinámico según velocidad; sobre ellos, capas sintetizadas WebAudio (viento, turbo, música y reverb) — sin tocar el proyecto gavacircuit
- **PWA**: manifest + service worker → funciona offline y se instala como app
- **Móvil**: joystick virtual + botones GAS / D / 🎁, safe-areas y pantalla completa
- Calidad gráfica configurable (Alto/Bajo) y sonido activable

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
| Girar | ← → / A D | joystick izquierdo |
| Derrape (mini-turbo) | ESPACIO | D |
| Objeto | SHIFT / C | 🎁 |
| Pausa | ESC | ⏸ |

## Publicar en GitHub (Pages)

```bash
git init
git add -A
git commit -m "Karts GP"
gh repo create karts-gp --public --source=. --push
gh api -X POST repos/{owner}/karts-gp/pages -f source[branch]=main -f source[path]=/
```

O desde la web de GitHub: **Settings → Pages → Branch: main → /(root)**.
En unos minutos el juego estará en `https://tu-usuario.github.io/karts-gp/`.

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
```

Exporta `tree.glb`, `rock.glb`, `person.glb` (el público de las gradas) y `kart.glb`
(chasis con bises, piloto con casco, ruedas con radios; nodos `Body/SteerFL/Wheel*/Head/Flame`
animados en runtime y materiales `Paint/Accent` teñidos por piloto). Si faltan, el juego usa
geometría procedural de respaldo.

## Estructura

```
index.html            shell + HUD + menús
css/style.css         interfaz, HUD, controles táctiles
js/main.js            bucle, estados de carrera, objetos, colisiones
js/track.js           spline del circuito, mallas, decoración, obstáculos
js/kart.js            física del kart y malla procedural
js/ai.js              pilotos IA
js/input.js           teclado + táctil
js/audio.js           WebAudio sintetizado
js/ui.js              menús, HUD, minimapa
sw.js / manifest      PWA
assets/lib            three.js (local, sin CDN)
assets/models         GLB de Blender
icons/                iconos PWA generados por scripts/make-icons.mjs
```
