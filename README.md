# our_christmas.archive 🎄

Un árbol de Navidad interactivo construido enteramente con fotos de ustedes dos,
con una estética de terminal retro. TypeScript + Svelte + Vite + PixiJS.

## Versiones

El proyecto usa **Svelte 5, Vite 8 y sharp 0.35**, y pide Node `>=20.19`
(recomendado Node 22, ver `.nvmrc`; npm 12 ya avisa que no soporta Node 20).
Las versiones están fijadas en `package.json`, no hace falta correr
`npm audit fix --force`: con esas versiones `npm audit` ya da 0
vulnerabilidades.

Si tu npm bloquea scripts de instalación (`allowScripts`), no pasa nada:
los permisos de `ffmpeg`/`ffprobe` los restaura el propio script de manifiesto.

## Cómo probarlo en tu máquina

```bash
npm install
npm run dev
```

Abre `http://localhost:5173`.

## Cómo agregar o cambiar fotos y videos

1. Copiá tus fotos (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`) y/o
   videos (`.mp4`, `.mov`, `.m4v`, `.webm`) a:

   ```
   public/photos/originals/
   ```

2. Corré `npm run dev` o `npm run build`. Un script (`scripts/generate-manifest.mjs`)
   escanea esa carpeta, genera miniaturas livianas (para videos, extrae un
   fotograma con `ffmpeg` y lo usa como miniatura) y un manifiesto
   (`src/generated/photo-manifest.json`) automáticamente. **No hace falta tocar
   ningún archivo de código.**

Los videos ocupan un lugar en el árbol igual que las fotos (misma técnica de
dithering sobre el fotograma extraído), con un pequeño ícono de "play" para
distinguirlos a simple vista. Al hacer click se abren en el visor con
controles de reproducción normales (play/pausa, volumen, pantalla completa).

### Fotos HEIC/HEIF (iPhone) y videos que no reproducen en todos los navegadores

La mayoría de los navegadores (todos menos Safari) no pueden mostrar fotos
`.heic`/`.heif` directamente, y tampoco reproducen de forma confiable
videos `.mov` grabados por un iPhone (suelen venir en HEVC, no H.264). El
script se encarga de esto automáticamente:

- Cada foto HEIC/HEIF se convierte a una copia JPEG de alta calidad en
  `public/photos/converted/`, que es la que se usa en la miniatura y en el
  visor. El archivo `.heic` original queda intacto en `originals/`.
- Cada video que no esté ya en H.264 dentro de un `.mp4` se re-codifica a
  una copia compatible en `public/photos/web/`, usada en el visor. El
  archivo original también queda intacto en `originals/`.
- Al compilar para producción (`npm run build`), un paso de limpieza
  (`scripts/prune-dist-media.mjs`) saca del sitio publicado los archivos
  originales ya reemplazados, para no subir el doble de datos a GitHub
  Pages. Tus archivos fuente en `public/photos/originals/` nunca se tocan —
  solo se recorta lo que efectivamente se sube.

Si no hay fotos todavía, la app arranca igual mostrando la silueta del árbol
con placeholders, para que puedas ver la forma antes de cargar las fotos reales.

## Cómo publicarlo en GitHub Pages

1. Subí este proyecto a un repositorio de GitHub (el workflow ya está incluido
   en `.github/workflows/deploy.yml`).
2. En el repo: **Settings → Pages → Build and deployment → Source** → elegí
   **"GitHub Actions"**.
3. Hacé push a `main`. El workflow instala dependencias, genera el manifiesto
   de fotos, compila el sitio y lo publica solo.
4. Tu sitio queda en `https://<tu-usuario>.github.io/<nombre-del-repo>/`.

Cada vez que agregues fotos nuevas y hagas push, se regenera y despliega solo.

## Arquitectura (resumen)

```
src/lib/engine/        → PixiJS puro (sin Svelte): forma del árbol, dithering,
                          viewport de pan/zoom, construcción de la escena.
src/lib/components/    → Svelte: la "app de escritorio" terminal que envuelve
                          el canvas (boot screen, barra de estado, visor de fotos).
src/lib/stores/        → Estado compartido (foto seleccionada, hover, progreso).
scripts/generate-manifest.mjs → Corre antes de cada build. Único punto que
                          toca el filesystem; genera miniaturas + manifiesto,
                          convierte HEIC y videos incompatibles.
scripts/prune-dist-media.mjs  → Corre después del build. Saca del sitio
                          publicado los originales ya reemplazados por una
                          versión convertida/transcodificada.
```

El motor de render (`lib/engine`) no sabe nada de Svelte — se le puede pedir
que se monte en cualquier `<div>` y emite eventos simples (`onSelect`, `onHover`,
`onProgress`, `onReady`). Esto permite reemplazar o ampliar la interfaz sin
tocar la lógica de renderizado, y viceversa.

### Cómo se arma el árbol

`treeShape.ts` genera una grilla de "slots" (posición + tamaño) que caen
dentro de la silueta de un árbol definida matemáticamente (capas triangulares
+ tronco + estrella), con densidad variable y jitter para que no se vea como
una grilla rígida. `TreeEngine.ts` reparte tus fotos entre esos slots y les
aplica un dithering ordenado (matriz de Bayer, en `ditherProcessor.ts`) que
preserva el color original pero le da la textura "terminal/ASCII". El
resultado se renderiza como sprites de PixiJS dentro de un único contenedor
pan/zoomeable (`Viewport.ts`).

### Por qué el dithering se hace en canvas y no en un shader por frame

Con potencialmente cientos de fotos en pantalla, recalcular el dithering en
un shader en cada frame sería trabajo de GPU desperdiciado — la imagen no
cambia. En cambio, cada foto se procesa **una sola vez** (y se cachea) en un
canvas 2D, y el resultado se sube a la GPU como una textura normal. Esto deja
la puerta abierta para agregar efectos *sí* dependientes del frame (parallax,
iluminación según el cursor) como shaders separados más adelante, sin tener
que rehacer el pipeline de fotos.

## Los videos "viven" en el árbol

Las miniaturas de video no son un fotograma congelado: reproducen en loop,
silenciadas, directo en el árbol. Para que eso no pese:

- Cada video genera un clip aparte (`public/photos/previews/`): chico, sin
  audio, a 12 fps, máximo 6 segundos y baja resolución — separado del video
  completo del visor.
- Un video que aparece en varios lugares del árbol usa **un solo reproductor**
  compartido (el árbol repite fotos para llenar la silueta; antes cada
  repetición creaba su propio `<video>`).
- Solo se animan a la vez los ~10 videos visibles más cercanos al centro de la
  pantalla (`MAX_ACTIVE` en `src/lib/engine/VideoThumbs.ts`); el resto queda
  pausado en su último cuadro. Mientras un video se anima, su ícono de play
  se oculta.
- Los clips se descargan completos y se reproducen desde un `blob:`, para que
  el loop no dependa de que el servidor soporte Range requests.
- Mientras el visor de pantalla completa está abierto, el árbol se suspende
  del todo (render y videos), así el video grande tiene toda la máquina.

## Rendimiento

- El dithering (el recorrido píxel por píxel) corre en un **Web Worker**
  (`dither.worker.ts`), con transferencia de buffers sin copia; si el
  navegador no soporta workers cae a hacerlo en el hilo principal.
- El fondo ASCII solo redibuja cuando el cursor realmente se mueve — nada
  corre con el mouse quieto.
- `CursorGravity` no toca ningún nodo cuando el cursor está lejos/quieto y
  todas las fotos ya están en su lugar.
- El script de manifiesto tiene **caché**: guarda tamaño y fecha de cada
  archivo fuente y solo reprocesa lo que cambió, se agregó o se borró (y
  limpia los derivados huérfanos). Si querés rehacer todo desde cero:
  `npm run manifest:force`. Una corrida sin cambios tarda una fracción de
  segundo.
- Los videos del visor que superan 1920 px de lado largo se re-codifican
  aunque ya sean H.264/.mp4 (un 4K es lo que más suele trabar la
  reproducción).

## El árbol reacciona a tu cursor

Las fotos cercanas al mouse se desplazan sutilmente hacia él, como un grupo
con algo de gravedad — no cada una por separado, sino como un conjunto
cohesivo que después vuelve a su lugar apenas te alejás, para que la forma
del árbol nunca se rompa. Esto vive en `src/lib/engine/CursorGravity.ts`,
separado del resaltado de hover (que sigue sin mover ni agrandar nada, como
pediste). Para ajustar qué tan fuerte "tira":

- `radius` en `CursorGravity` (`TreeEngine.ts`, al construirlo): qué tan
  lejos del cursor empiezan a sentir el tirón.
- `maxDisplacement`: cuánto se pueden mover como máximo.
- `ease`: qué tan rápido reaccionan/vuelven — más bajo = más fluido/con lag.

También agregué un fondo con textura de terminal (`src/lib/engine/AsciiBackdrop.ts`):
un campo de caracteres tenues que se iluminan cerca del cursor, inspirado en
fletcherholt.com. Es su propia pieza, detrás del árbol, así que se puede
apagar o rehacer sin tocar nada del motor de fotos.

## Se siente como una app, no como una página web

A propósito, el sitio bloquea el clic derecho, "guardar imagen como...",
arrastrar una foto fuera de la ventana, y la selección de texto — para que
se sienta como una pieza de software cerrada, no como una web cualquiera.
Esto vive en `src/main.ts` (bloqueo de `contextmenu`/`dragstart`) y en
`src/app.css` (`user-select: none`, `-webkit-user-drag: none`). Si alguna
vez querés permitir seleccionar texto en alguna sección puntual, se puede
reactivar ahí mismo con una regla más específica.

## Si algo falla al generar el manifiesto

- **`spawn .../ffprobe EACCES` o lo mismo con `ffmpeg`**: el script ya
  fuerza los permisos de ejecución de ambos binarios antes de usarlos
  (`chmodSync(..., 0o755)` en `generate-manifest.mjs`), así que esto no
  debería pasar más. Si de todas formas aparece, probablemente el usuario
  del sistema no tiene permiso de escritura sobre `node_modules` — corré
  `npm install` de nuevo sin `sudo` ni usuarios distintos de por medio.
- **Una foto o video se "salta" con un error**: el script sigue con el
  resto y te dice cuál se saltó y por qué en la consola — no hace falta que
  falle todo el build por un archivo corrupto.

## Personalización rápida

- **Tamaño/densidad del árbol**: `TreeEngine.build(manifest, { cellSize })` en
  `TreeCanvas.svelte` — números más chicos = más fotos, más densas.
- **Forma del árbol**: los "tiers" (capas) en `treeShape.ts` → `treeMaskValue`.
- **Intensidad del dithering**: `getDitheredTexture(src, { levels, strength })`
  en `TreeEngine.ts` (`levels` más bajo = look más retro/posterizado).
- **Colores de la interfaz**: variables CSS en `src/app.css` (`--bg`, `--accent`, etc).
- **Texto del boot**: `lines` en `BootSequence.svelte`.

## Próximos pasos posibles (no implementados a propósito)

La consigna original pedía no sobrecargar la primera versión. Quedan
preparados para el futuro, sin requerir reescribir nada:

- Parallax sutil / iluminación reactiva al cursor (shader adicional sobre
  `photosLayer` en `TreeEngine.ts`).
- Dithering más sofisticado (Floyd–Steinberg con difusión de error en vez de
  Bayer ordenado) en `ditherProcessor.ts`.
- Más elementos decorativos tipo terminal (comandos falsos, parpadeo de
  cursor en la barra de estado, etc).
