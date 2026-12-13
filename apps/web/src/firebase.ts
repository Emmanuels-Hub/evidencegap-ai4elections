import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";

const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID ?? "demo-evidencegap";
const useEmulators = import.meta.env.VITE_USE_EMULATORS !== "false";

const app = initializeApp({
  projectId,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY ?? "demo-key",
  authDomain: projectId + ".firebaseapp.com",
});
export const auth = getAuth(app);
if (useEmulators) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
export const emulated = useEmulators;
