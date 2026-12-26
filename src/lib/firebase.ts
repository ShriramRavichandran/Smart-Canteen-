import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.addScope(SHEETS_SCOPE);

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage).
let cachedSheetsAccessToken: string | null = null;
let cachedSheetsTokenExpiry = 0;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedSheetsAccessToken = null;
    cachedSheetsTokenExpiry = 0;
  }
});

export const signInWithGoogle = async () => {
  const result = await signInWithPopup(auth, googleAuthProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedSheetsAccessToken = credential.accessToken;
    cachedSheetsTokenExpiry = Date.now() + 50 * 60 * 1000;
  }
  return result;
};

/**
 * Re-requests Google consent with Sheets access via popup so returning users
 * can get a fresh in-memory access token without storing anything in browser storage.
 */
export const connectGoogleSheets = async (): Promise<string> => {
  const provider = new GoogleAuthProvider();
  provider.addScope(SHEETS_SCOPE);
  provider.setCustomParameters({ prompt: 'consent' });
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Could not obtain Google Sheets access. Please try again and allow spreadsheet access.');
  }
  cachedSheetsAccessToken = credential.accessToken;
  cachedSheetsTokenExpiry = Date.now() + 50 * 60 * 1000;
  return credential.accessToken;
};

export const getSheetsAccessToken = (): string | null => {
  if (!cachedSheetsAccessToken) return null;
  if (Date.now() >= cachedSheetsTokenExpiry) {
    cachedSheetsAccessToken = null;
    cachedSheetsTokenExpiry = 0;
    return null;
  }
  return cachedSheetsAccessToken;
};

export const clearSheetsAccessToken = (): void => {
  cachedSheetsAccessToken = null;
  cachedSheetsTokenExpiry = 0;
};

function resolveApiUrl(input: string): string {
  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;
  if (!apiBaseUrl || !input.startsWith('/api/')) return input;
  return new URL(input, apiBaseUrl).toString();
}

export const logOut = async () => {
  cachedSheetsAccessToken = null;
  cachedSheetsTokenExpiry = 0;
  await signOut(auth);
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(resolveApiUrl(input), { ...init, headers });
}

