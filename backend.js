// Firebase-laag: login (Google), opslag (Firestore) en foto uitlezen (Firebase AI Logic / Gemini).
import { firebaseConfig, recaptchaSiteKey, geminiModel } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut as fbSignOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js";
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-ai.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const configured = !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

let auth, db, model, uid = null;

if (configured) {
  const app = initializeApp(firebaseConfig);
  if (recaptchaSiteKey) initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey), isTokenAutoRefreshEnabled: true });
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
    model: geminiModel,
    generationConfig: {
      responseMimeType: "application/json", temperature: 0, maxOutputTokens: 32768,
      thinkingConfig: { thinkingLevel: "LOW" },
      responseSchema: Schema.object({
        properties: {
          date: Schema.string({ nullable: true }),
          declared_items: Schema.integer({ nullable: true }),
          rows: Schema.array({ items: Schema.object({
            properties: {
              id: Schema.integer({ nullable: true }),
              street: Schema.string({ nullable: true }),
              nr: Schema.string({ nullable: true }),
              gemeente: Schema.string({ nullable: true }),
              product: Schema.string({ nullable: true }),
              later: Schema.boolean()
            }
          }) })
        }
      })
    }
  });
}

export function onUser(cb) {
  if (!configured) { cb(null); return () => {}; }
  return onAuthStateChanged(auth, (u) => { uid = u ? u.uid : null; cb(u ? { uid: u.uid, email: u.email } : null); });
}
export function signIn() { return signInWithPopup(auth, new GoogleAuthProvider()); }
export function signOut() { return fbSignOut(auth); }

// Alle documenten van deze gebruiker: users/{uid}/dagen/{datum} en users/{uid}/instellingen/main
export function subscribe(onData, onError) {
  const unsubs = [];
  let dagen = null, inst = null;
  const emit = () => { if (dagen && inst) onData({ dagen, instellingen: inst }); };
  unsubs.push(onSnapshot(collection(db, "users", uid, "dagen"), (s) => { dagen = s.docs.map((d) => d.data()); emit(); }, onError));
  unsubs.push(onSnapshot(doc(db, "users", uid, "instellingen", "main"), (s) => { inst = s.exists() ? s.data() : {}; emit(); }, onError));
  return () => unsubs.forEach((u) => u());
}
export function saveDay(day) { return setDoc(doc(db, "users", uid, "dagen", day.date), day); }
export function deleteDay(date) { return deleteDoc(doc(db, "users", uid, "dagen", date)); }
export function saveSettings(data) { return setDoc(doc(db, "users", uid, "instellingen", "main"), data); }

async function toBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}
export async function readPhoto(prompt, blob) {
  const res = await model.generateContent([prompt, { inlineData: { data: await toBase64(blob), mimeType: "image/jpeg" } }]);
  return res.response.text();
}
