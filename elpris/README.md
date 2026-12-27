# Elpris

Enkel, reklamefri side med danske elpriser (spotpris) for prisområderne **DK1** (Vest) og **DK2** (Øst).
Ingen konto, ingen reklamer, ingen sporing. Siden er ren HTML/CSS/JavaScript og kræver ingen byggeproces.

Data kommer fra Energi Data Service (Energinet), datasættet `DayAheadPrices` (15-minutters priser).
Hvis det ikke svarer, bruges `Elspotprices` (time-priser) som reserve.

## Hvad vises

- **Nu**: prisen for det 15-minutters interval, der er i gang, med niveau (billig / normal / dyr) i forhold til dagens priser.
- **Billigst / Gennemsnit / Dyrest** for den valgte dag.
- **Diagram** med en søjle pr. interval. Tryk eller før fingeren hen over for at se tidspunkt og pris.
- **Billigste 3 timer fra nu**, fx til opladning af bilen.
- Skift mellem **inkl. moms** (25 %) og **ekskl. moms**. Valget huskes på enheden.

Priserne er kun **spotprisen**. Nettarif, elafgift og dit elselskabs tillæg kommer oveni og er ikke med.

## Sådan kører du den

Det nemmeste er at åbne `index.html` i en browser.

Vil du have den på tabletten, så start en lille webserver i denne mappe på en computer på samme netværk:

```bash
cd elpris
python3 -m http.server 8090
```

Åbn derefter `http://<computerens-ip>:8090` på tabletten. På Android kan du vælge **Føj til startskærm** i browserens menu, så den starter som en app.

Du kan også vise siden i Home Assistant med et kort af typen *Webpage* eller en *iframe*, der peger på adressen.

## Filer

| Fil | Indhold |
| --- | --- |
| `index.html` | Sidens struktur |
| `style.css` | Udseende (mørkt tema, tilpasser sig tablet og telefon) |
| `app.js` | Henter priser, regner statistik og tegner diagrammet |
| `manifest.webmanifest`, `icon.svg` | Gør siden installerbar som app |
