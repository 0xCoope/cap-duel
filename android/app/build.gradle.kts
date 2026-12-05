import java.net.URI

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.compose.compiler)
}

val apiBaseUrl = providers.gradleProperty("apiBaseUrl").getOrElse("https://192.168.1.126:9443").trimEnd('/')
val authOrigin = providers.gradleProperty("authOrigin").getOrElse(apiBaseUrl).trimEnd('/')
val apiHost = URI(apiBaseUrl).host ?: error("Invalid apiBaseUrl")
val localGateway = apiHost == "localhost" || apiHost.endsWith(".local") ||
    apiHost.startsWith("192.168.") || apiHost.startsWith("10.") ||
    Regex("172\\.(1[6-9]|2[0-9]|3[01])\\..+").matches(apiHost)
fun javaString(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

android {
    namespace = "com.cooper.seekermarketcap"
    compileSdk = 37
    androidResources.localeFilters += "en"

    defaultConfig {
        applicationId = "com.cooper.seekermarketcap"
        minSdk = 26
        targetSdk = 37
        versionCode = 3
        versionName = "0.3.0"
        buildConfigField("String", "API_BASE_URL", javaString(apiBaseUrl))
        buildConfigField("String", "AUTH_ORIGIN", javaString(authOrigin))
        buildConfigField("boolean", "LOCAL_GATEWAY", localGateway.toString())
        manifestPlaceholders["localPermissionMaxSdk"] = if (localGateway) 10000 else 36

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
}

dependencies {
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation("androidx.compose.foundation:foundation")
    implementation(libs.seeker.connect)
    implementation(libs.seeker.connect.compose)
    implementation(libs.coil.compose)
    testImplementation(libs.junit)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    androidTestImplementation(libs.androidx.espresso.core)
    androidTestImplementation(libs.androidx.junit)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
    debugImplementation(libs.androidx.compose.ui.tooling)
}
