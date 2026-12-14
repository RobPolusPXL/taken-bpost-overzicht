// Vul dit in met de config van je Firebase-webapp
// (Firebase console > Projectinstellingen > Jouw apps > SDK-instellingen en configuratie).
export const firebaseConfig = {
  apiKey: "AIzaSyBuYom2s5t4k-XoOSodwGDz051R4ctk6ss",
  authDomain: "bpost-taken-overzicht.firebaseapp.com",
  projectId: "bpost-taken-overzicht",
  storageBucket: "bpost-taken-overzicht.firebasestorage.app",
  messagingSenderId: "924271540212",
  appId: "1:924271540212:web:2ff2d8d8d31462d3c02ba1"
};

// reCAPTCHA (Fraud Defense / Enterprise) key voor App Check (Firebase dwingt App Check af voor Gemini).
export const recaptchaSiteKey = "6LfQrD0uAAAAAJB-yXjCamQG6H_a4u8hDK30KMG8";

// Gemini-model om de routelijst uit te lezen.
export const geminiModel = "gemini-3.6-flash";

// Valt de eerste mislukt of geeft die 0 rijen, dan probeert de app deze modellen in volgorde.
export const geminiFallbackModels = ["gemini-3.5-flash", "gemini-3.5-flash-lite"];
