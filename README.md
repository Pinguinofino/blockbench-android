# Blockbench para Android (wrapper no oficial)

APK Android que empaqueta la aplicación web de **Blockbench 5.2.4** oficial y la
ejecuta en un WebView con almacenamiento local persistente, traducción al
español latinoamericano y un puente de archivos compatible con plugins de
escritorio.

No es una app oficial de Blockbench. El código de Blockbench es
GPL-3.0-or-later y su autor es JannisX11 (https://blockbench.net,
https://github.com/JannisX11/blockbench). Este proyecto solo añade un contenedor
Android mínimo y se distribuye bajo la misma licencia GPL-3.0.

Se generan dos variantes instalables a la vez:

- **Blockbench** (`io.github.blockbenchandroid`): el wrapper normal, con la
  tienda de plugins online.
- **Blockbench Plugins** (`io.github.blockbenchandroid.plugins`): el mismo
  Blockbench con los plugins de `tools/preinstalled_plugins.txt` ya integrados y
  disponibles al primer arranque.

## Cómo funciona

- Los archivos web originales (`index.html`, `dist/bundle.js`, `css`, `assets`,
  `font`, `lib`) están en `android/app/src/main/assets/web/`.
- `MainActivity` sirve esos archivos con `WebViewAssetLoader` sobre
  `https://appassets.androidplatform.net`, un origen seguro, de modo que
  `localStorage`, módulos ES, `fetch` y WebGL funcionan sin servidor externo.
- Se inyecta un pequeño puente (`bb_android_shim.js`) para que las descargas que
  Blockbench genera como `Blob` se guarden en la carpeta **Descargas** del
  teléfono (Android 10+) o mediante el selector de documentos (Android 8-9).
- El selector de archivos de Android se conecta a los diálogos de apertura de
  Blockbench.
- `bb_node_shim.js` implementa un subconjunto de Node (`fs`, `path`, `buffer`,
  `crypto`, `zlib`, `process`, etc.) sobre la carpeta privada
  `Blockbench` de la app (`Android/data/<paquete>/files/Blockbench`). Esto
  permite cargar plugins que usan `require("fs")`, `PathModule` o `isApp`.
- La interfaz usa español latinoamericano por defecto.
- El botón **Convertir** de la cabecera abre un conversor local de modelos
  (`assets/web/converter/`) que no depende de servicios externos.

## Variante con plugins

La variante **Plugins** copia las fuentes, iconos y metadatos de los plugins a
`android/app/src/plugins/assets/web/`. El shim `bb_plugins_shim.js` define
`window.BBPluginPath` como URL local absoluta de `plugins/`, carga
`plugins.json` local y registra los plugins en `localStorage` la primera vez que
se abre la app. La variante normal usa el shim vacío de `src/main` y mantiene la
tienda online.

Para regenerar los plugins desde el repositorio oficial:

```sh
python3 tools/fetch_plugins.py
```

El script descarga el árbol de `JannisX11/blockbench-plugins`, guarda las fuentes
en el flavor `plugins`, genera `plugins.json`, `updates.json`,
`preinstalled.json` y deja versiones y commit en `tools/plugins.lock.json`.
Requiere conexión a internet. La lista actual tiene 43 plugins.

`player_statue_generator` aparece en la lista como `2.0.2`, pero el repositorio
público solo publica `1.0.0`; la variante usa `1.0.0` y el script lo registra
como advertencia.

## Conversor de modelos

El conversor se abre desde el botón **Convertir** de la barra superior. Trabaja
solo con archivos locales y guarda el resultado en **Descargas** con el mismo
puente Android que usa Blockbench.

Formatos de entrada:

- GLB y glTF 2.0 (geometría, normales, UV, colores de vértice y color base).
- OBJ (geometría, UV y normales; no lee MTL).
- STL binario y ASCII.
- PLY ASCII y binario little/big endian, con normales, UV y colores.
- Collada DAE básico (triángulos, polilíneas y polígonos).

Formatos de salida:

- GLB y glTF 2.0 con el buffer incrustado.
- OBJ, STL binario o ASCII, PLY ASCII y Collada DAE.

Para glTF con recursos externos, añade también el `.bin` y las texturas al
conversor. Las texturas no se reempaquetan: se conserva la geometría y el color
base, no los mapas de imagen. Las animaciones y los esqueletos tampoco se
convierten. Los glTF comprimidos con Draco o Meshopt no se pueden leer.

## Compilar el APK

El APK se compila en GitHub Actions (`.github/workflows/android.yml`) y queda
como artifact del workflow:

1. Sube el repositorio a GitHub.
2. Abre **Actions → Build Android APK → Run workflow**.
3. Descarga los artifacts `blockbench-android-normal` y
   `blockbench-android-plugins`.

Para compilar en local necesitas JDK 17 y el Android SDK 34:

```sh
cd android
gradle assembleNormalDebug assemblePluginsDebug
```

Los APK quedan en:

- `android/app/build/outputs/apk/normal/debug/app-normal-debug.apk`
- `android/app/build/outputs/apk/plugins/debug/app-plugins-debug.apk`

## Regenerar parches y shim

Los cambios del bundle y la traducción se reaplican de forma idempotente con:

```sh
python3 tools/patch_web.py
```

El conversor y su botón son archivos estáticos en `assets/web/converter/` y
`assets/web/bb_converter_shim.js`; no necesitan compilación aparte.

El shim Node se regenera desde `tools/nodeshim`:

```sh
cd tools/nodeshim
npm ci
npx esbuild entry.js --bundle --format=iife --platform=browser --target=es2018 \
  --outfile=../../android/app/src/main/assets/web/bb_node_shim.js
```

## Limitaciones conocidas

- Es un WebView: no tiene integración nativa de escritorio (menús, ventanas,
  actualizaciones de Electron ni acceso directo a todo el sistema de archivos).
- Los plugins con `fs`, `path`, `zlib` y `crypto` básicos funcionan gracias al
  shim; los que dependen de `child_process`, `net`/`tls`, Electron nativo o
  rutas fuera de la carpeta de la app no funcionan.
- Las descargas de Android 10+ se guardan en `Descargas`; en versiones
  anteriores se abre el selector de documentos.
- El rendimiento depende del WebView y del soporte WebGL del dispositivo.
- El conversor no lee MTL ni reempaqueta texturas; tampoco convierte animaciones,
  esqueletos ni glTF comprimidos con Draco o Meshopt.
- El bundle minificado se parchea con `tools/patch_web.py`; si se actualiza
  Blockbench hay que revisar los anclajes del parche y la traducción
  `tools/es_latam.json`.
- La variante con plugins usa metadatos locales; `player_statue_generator` queda
  en `1.0.0` porque `2.0.2` no está publicada en el repositorio oficial.
- Los plugins precargados siguen dependiendo del WebView y del shim Node; los
  que necesiten `child_process`, `net`/`tls` o Electron nativo no funcionarán.

## Licencia y créditos

- Blockbench: © JannisX11, GPL-3.0-or-later. Ver `LICENSE`.
- Contenedor Android: GPL-3.0, por la misma licencia del material empaquetado.
