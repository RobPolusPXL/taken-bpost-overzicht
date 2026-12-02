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
- Firebase AI Logic (Gemini Developer API) om de foto uit te lezen
- App Check (reCAPTCHA Enterprise), vereist door AI Logic

## Bestanden
- `index.html`: de UI en de app-logica
- `backend.js`: Firebase (login, opslag, foto uitlezen)
- `firebase-config.js`: projectconfig, reCAPTCHA-sleutel en modelnaam
- `firestore.rules`: elke gebruiker leest en schrijft alleen zijn eigen data
