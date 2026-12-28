# Keep Android WebView bridge classes safe if added later
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Strip verbose Android logs from release APK
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
    public static int i(...);
    public static int w(...);
}

# Keep AppCompat & Activity lifecycle classes
-keep class androidx.appcompat.** { *; }
-keep class androidx.activity.** { *; }
