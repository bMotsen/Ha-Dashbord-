# Elpris – Android

Native Android-app med danske elpriser (spotpris) for **DK1** (Vest) og **DK2** (Øst). Ingen reklamer, ingen konto, ingen sporing.

Den er skrevet fra bunden i Java med Android-SDK'et alene, uden eksterne UI-biblioteker. Priserne hentes fra Energi Data Service (Energinet), samme kilde som webversionen i `elpris/`.

## Funktioner

- **Nu**: prisen for det 15-minutters interval, der er i gang, med niveau (billig / normal / dyr) i forhold til dagens priser.
- **Billigst / Gennemsnit / Dyrest** for dagen.
- **Søjlediagram** for i dag, og for i morgen når priserne er offentliggjort. Tryk eller træk fingeren hen over diagrammet for at se en enkelt søjle.
- **Billigste 3 timer fra nu**, fx til opladning af bilen.
- **DK1 / DK2** og **inkl. / ekskl. moms** (25 %). Valgene huskes.
- Henter nye priser hvert 10. minut og viser de sidste hentede priser, hvis netværket er nede.

Priserne er kun spotprisen. Nettarif, elafgift og elselskabets tillæg er ikke med.

## Bygning

### Med Android Studio (anbefalet)

1. Åbn mappen `elpris-android` i Android Studio.
2. Tryk på **Run** med en telefon eller emulator (Android 8.0 / API 26 eller nyere).

### Fra kommandolinjen

Kræver JDK 17 og Android SDK med platform 34 og build-tools 34.0.0. Peg `local.properties` på SDK'et, fx `sdk.dir=/sti/til/Android/Sdk`.

```bash
./gradlew testDebugUnitTest   # kører tests
./gradlew assembleDebug        # bygger app/build/outputs/apk/debug/app-debug.apk
```

APK'en er signeret med debug-nøglen. Den kan installeres på en telefon, hvor du har slået **Installér ukendte apps** til for din browser eller filhåndtering. Til Google Play skal APK'en signeres med en egen nøgle.

## Struktur

| Fil | Indhold |
| --- | --- |
| `app/src/main/java/dk/elpris/app/MainActivity.java` | Skærm, knapper og opdatering |
| `app/src/main/java/dk/elpris/app/PriceChartView.java` | Søjlediagrammet |
| `app/src/main/java/dk/elpris/app/EnergiDataClient.java` | Hentning og omregning af priser |
| `app/src/main/java/dk/elpris/app/PriceMath.java` | Dagsfilter, niveauer, billigste 3 timer |
| `app/src/test/…` | Unit-tests på JVM (ingen emulator nødvendig) |

## Kendte begrænsninger

- UI'et er ikke testet på en rigtig enhed eller emulator. Det er kompileret og pakket, og logikken er dækket af unit-tests.
- Ingen widget og ingen notifikationer endnu.
