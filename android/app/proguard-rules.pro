# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
-renamesourcefileattribute SourceFile

# Capacitor's own rules keep every @CapacitorPlugin class and its @PluginMethod methods, which
# covers the app's plugins. Annotations are read at run time.
-keepattributes *Annotation*

# R8 full mode treats unkept @interface types as uninstantiated and constant-folds fields of those
# types (such as PluginHandle.pluginAnnotation) to null. That strips Bridge.getPermissionStates()
# and Plugin.getPermissionStringsForAliases(), breaking LocalNotifications permission checks and
# requests in release builds. Keep Capacitor's annotation types, PermissionState, and the
# PluginHandle fields that hold them.
-keep class com.getcapacitor.annotation.** { *; }
-keep class com.getcapacitor.PluginMethod { *; }
-keep class com.getcapacitor.NativePlugin { *; }
-keep enum com.getcapacitor.PermissionState { *; }
-keepclassmembers class com.getcapacitor.PluginHandle {
    private com.getcapacitor.annotation.CapacitorPlugin pluginAnnotation;
    private com.getcapacitor.NativePlugin legacyPluginAnnotation;
}
