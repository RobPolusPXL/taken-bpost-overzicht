// Firebase-laag: login (Google), opslag (Firestore) en foto uitlezen (Firebase AI Logic / Gemini).
import { firebaseConfig, recaptchaSiteKey, geminiModel, geminiFallbackModels } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut as fbSignOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeAppCheck, getToken, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app-check.js";
import { getAI, getGenerativeModel, GoogleAIBackend } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-ai.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const configured = !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

let auth, db, models = [], appCheck, uid = null;

if (configured) {
  const app = initializeApp(firebaseConfig);
  if (recaptchaSiteKey) appCheck = initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey), isTokenAutoRefreshEnabled: true });
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  const ai = getAI(app, { backend: new GoogleAIBackend() });
  models = [geminiModel].concat(geminiFallbackModels || []).map((m) => getGenerativeModel(ai, { model: m, generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens: 32768 } }));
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
export function modelCount() { return models.length; }
export async function readPhoto(prompt, blob, i = 0) {
  const res = await models[i].generateContent([prompt, { inlineData: { data: await toBase64(blob), mimeType: "image/jpeg" } }]);
  return res.response.text();
}

// Diagnose: kan de app een App Check-token krijgen? (Firebase AI Logic weigert aanvragen zonder geldig token)
export async function appCheckStatus() {
  if (!appCheck) return "App Check niet actief";
  try { await getToken(appCheck, false); return "App Check: token OK"; }
  catch (e) { return "App Check-fout: " + ((e && (e.code || e.message)) || e); }
}
