# Blockbench para Android (wrapper no oficial)

APK Android que empaqueta la aplicación web de **Blockbench 5.2.4** extraída del
AppImage oficial y la ejecuta en un WebView con almacenamiento local persistente.

No es una app oficial de Blockbench. El código de Blockbench es
GPL-3.0-or-later y su autor es JannisX11 (https://blockbench.net,
https://github.com/JannisX11/blockbench). Este proyecto solo añade un contenedor
Android mínimo y se distribuye bajo la misma licencia GPL-3.0.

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

## Compilar el APK

El APK se compila en GitHub Actions (`.github/workflows/android.yml`) y queda
como artifact del workflow:

1. Sube el repositorio a GitHub.
2. Abre **Actions → Build Android APK → Run workflow**.
3. Descarga el artifact `blockbench-android-debug`.

Para compilar en local necesitas JDK 17 y el Android SDK 34:

```sh
cd android
gradle assembleDebug
```

El APK queda en `android/app/build/outputs/apk/debug/app-debug.apk`.

## Limitaciones conocidas

- Es un WebView: no tiene integración nativa de escritorio (menús, ventanas,
  actualizaciones de Electron ni acceso directo al sistema de archivos).
- Las descargas de Android 10+ se guardan en `Descargas`; en versiones
  anteriores se abre el selector de documentos.
- El rendimiento depende del WebView y del soporte WebGL del dispositivo.

## Licencia y créditos

- Blockbench: © JannisX11, GPL-3.0-or-later. Ver `LICENSE`.
- Contenedor Android: GPL-3.0, por la misma licencia del material empaquetado.
