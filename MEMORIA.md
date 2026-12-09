# Memoria del proyecto

- 2026-12-09: Se crea un wrapper Android (WebView + WebViewAssetLoader) de Blockbench 5.2.4 a partir del AppImage adjunto; assets en `android/app/src/main/assets/web`. El APK se compila con GitHub Actions (`.github/workflows/android.yml`, JDK 17, Gradle 8.7, AGP 8.5.2, compileSdk 34). Las descargas Blob se interceptan con `bb_android_shim.js`.
