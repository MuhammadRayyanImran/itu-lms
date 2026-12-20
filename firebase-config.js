import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBVcPYU6kSc1amMTrav3wYPCY4gbTvSM2U",
  authDomain: "itu-nexus.firebaseapp.com",
  projectId: "itu-nexus",
  storageBucket: "itu-nexus.firebasestorage.app",
  messagingSenderId: "727302225290",
  appId: "1:727302225290:web:679f07021fc84e54d3dc73",
  measurementId: "G-S88FGWBKBW"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);