plugins {
    id("com.android.application")
}

android {
    namespace = "dk.elpris.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "dk.elpris.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }
}

dependencies {
    // Kun til lokale tests på JVM (Android-udgaven af org.json er en stub der)
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
