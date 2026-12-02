# Pakketadressen

Webapp voor een Bpost-routelijst. Je neemt een foto van de lijst en de app haalt er straat, huisnummer, gemeente en producttype uit. Namen, barcodes en de foto zelf worden niet bewaard.

Wat de app toont:
- per dag de adressen, met afvinken
- een ranking van de adressen met de meeste items
- het onderscheid tussen pakjes en aangetekende zendingen
- totalen per week, maand en jaar

## Stack
- Firebase Auth (Google) om in te loggen
- Firestore voor de opslag: `users/{uid}/dagen/{datum}` en `users/{uid}/instellingen/main`
- Foto uitlezen gebeurt **lokaal in de browser** (`ocr.js`): tabelraster zoeken, perspectief rechtzetten, en enkel de cellen ID/Straat, Nr. en Product lezen met Tesseract.js. De kolommen met naam en barcode worden niet gelezen en de foto verlaat het toestel niet. Na het lezen volgt een controlescherm om fouten te verbeteren.

## Bestanden
- `index.html`: de UI en de app-logica
- `backend.js`: Firebase (login, opslag)
- `ocr.js`: lokale uitlezing van de routelijst-foto
- `firebase-config.js`: projectconfig
- `firestore.rules`: elke gebruiker leest en schrijft alleen zijn eigen data
