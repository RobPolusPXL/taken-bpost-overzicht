// Firebase-laag: login (Google) en opslag (Firestore). Foto uitlezen gebeurt lokaal (ocr.js).
import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut as fbSignOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, deleteDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const configured = !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

let auth, db, uid = null;

if (configured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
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
