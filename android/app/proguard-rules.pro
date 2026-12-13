# Rules are intentionally empty: the wrapper ships a prebuilt web app.
-keepclassmembers class io.github.blockbenchandroid.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
