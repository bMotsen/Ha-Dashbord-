# Solar Dashboard i Home Assistant

Glas-dashboard med solceller, batteri, elpris, VW ID.3, Tuya-enheder og vejr.
Det vises som **Energi** i Home Assistants sidepanel og kan også åbnes direkte på en tablet.

## Konfiguration

Udfyld felterne under fanen **Konfiguration** og tryk **Gem** → **Genstart**.
Felter du lader stå tomme, vises med demo-data.

| Felt | Hvad skal stå der |
|---|---|
| Solplanet dongle IP | Lad feltet stå tomt, så findes donglen automatisk. Ellers donglens IP, fx `192.168.1.50` |
| Batteriets størrelse | fx `10` (kWh) |
| Prisområde | `DK1` (Jylland/Fyn) eller `DK2` (Sjælland/øerne) |
| Netselskab | Dit netselskab. Har du et andet, vælg `andet` (se nedenfor) |
| Elhandlerens tillæg | Tillæg pr. kWh ekskl. moms fra din elregning |
| VW e-mail / kodeord | Samme login som Volkswagen-appen |
| Tuya Access ID / Secret / enheds-ID | Fra dit cloud-projekt på iot.tuya.com |

**Vejret** bruger automatisk den placering, der er sat i Home Assistant (Indstillinger → System → Generelt).

## Tablet i fuld skærm

Åbn `http://<home-assistant-ip>:8765/?kiosk=1` på tabletten og tilføj den til hjemmeskærmen.
Siden kræver ikke login, så brug den kun på dit eget netværk.

## Avancerede indstillinger

Første gang app'en starter, laver den filen `config.yaml` i mappen `addon_configs/…_solar_dashboard` (navnet starter med `local_` eller et kort id).
Du kan redigere den med **File editor**, **Studio Code Server** eller **Samba share**. Her kan du fx:

* skjule, omdøbe og sortere Tuya-enheder
* skrive GLN og tarifkode for et netselskab, der ikke er på listen
* lægge `devices.json` fra `tinytuya wizard`, så enheder kan styres lokalt

Genstart app'en efter ændringer.

## Fejlfinding

Se fanen **Log**. Tryk på *Live/Demo*-feltet nederst på dashboardet for at se, hvilke dele der stadig er demo.

## Familie-planlæggeren (fanen "Familie")

Fanen viser uge og en måned i vægkalender-stil (kolonner pr. person, helligdage og ugenumre) for Karla, Tristan, Mor, Far og en fælles kalender. Kalenderne hentes og skrives via Home Assistant, så alt synkroniserer med Google Kalender.

1. I Home Assistant: **Indstillinger → Enheder & tjenester → Tilføj integration → Google Kalender**. Følg guiden (den beder om et Google-login og en OAuth-klient fra Google Cloud).
2. Opret en Google-kalender pr. person (fx "Karla", "Tristan", "Mor", "Far") og en fælles, og del dem med de rette personer i Google Kalender.
3. I dashboardet: **Familie → tandhjulet** og vælg, hvilken kalender hver person bruger. Gem.
4. Tryk **+** for at tilføje en begivenhed. Tryk på en dag for detaljer og for at slette.

Home Assistant henter ændringer fra Google ca. hvert 15. minut, så noget oprettet på telefonen kan tage et kvarter om at dukke op her. Det du opretter i dashboardet, ligger straks i Google Kalender.

## Ladehistorik (fanen "Bil")

Under "I dag" ligger en graf over opladningerne: kWh og kroner pr. uge (8 uger) eller pr. måned (6 måneder), plus de seneste opladninger med tidspunkt, varighed, kWh og pris. Tallene kommer fra Tuya-laderens tæller og elprisen i det øjeblik, der lades, så grafen fyldes først, efterhånden som du lader. Indtil da vises demo-tal (mærket "Demo").

## 3D-bil (fanen "Bil")

Tryk på **3D** øverst på bil-fliden. Bilen kan drejes med fingeren eller musen og drejer selv, når du slipper den. Karosseriet bygges som en 3D-form ud fra omridset af dit eget ID.3-billede (`img/id3.png`), og billedet lægges på siderne, så bilen får din tegnestil. For, bag og tag er tegnet i 3D og ikke fotos. Skifter du billedet, bruger 3D-bilen det nye. Bruger three.js (MIT) og ingen internetforbindelse.

## Fanen "Energi"

Fliden "Sol & batteri" samler hjemmebatteriet, solproduktionen og dagens tal ét sted.
