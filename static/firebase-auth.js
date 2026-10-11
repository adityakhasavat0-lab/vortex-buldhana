import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithPhoneNumber,
  signOut,
  updatePassword,
  updateProfile,
  reauthenticateWithCredential,
} from "firebase/auth";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { App } from "@capacitor/app";
import { registerPlugin } from "@capacitor/core";

const configUrl = new URL("/firebase-config.json", window.location.origin);
const VortexBiometric = registerPlugin("VortexBiometric");
let auth = null;
let firebaseConfig = null;
let phoneConfirmation = null;

async function getConfig() {
  try {
    const response = await fetch(configUrl, { cache: "no-store" });
    if (!response.ok) return null;
    const config = await response.json();
    return config && config.apiKey && config.authDomain && config.projectId
      && typeof config.databaseURL === "string" ? config : null;
  } catch {
    return null;
  }
}

const configPromise = getConfig();
const capacitor = () => globalThis.Capacitor;
const isNative = () => Boolean(capacitor()?.isNativePlatform?.());

async function ensureConfigured() {
  const config = await configPromise;
  if (!config) throw new Error("Firebase setup is incomplete. Add your Firebase Web config and enable Email/Password, Phone, and Google providers.");
  firebaseConfig = config;
  const app = getApps()[0] || initializeApp(config);
  if (!isNative()) auth = getAuth(app);
}

export async function getIdToken() {
  await ensureConfigured();
  if (isNative()) {
    const result = await FirebaseAuthentication.getIdToken({ forceRefresh: false });
    if (!result.token) throw new Error("Firebase did not provide an authentication token.");
    return result.token;
  }
  if (!auth.currentUser) throw new Error("Sign in to Firebase before using realtime features.");
  return auth.currentUser.getIdToken();
}

export async function getIceServers() {
  await ensureConfigured();
  const configured = firebaseConfig.iceServers;
  return Array.isArray(configured) && configured.length
    ? configured
    : [{ urls: "stun:stun.l.google.com:19302" }];
}

function databaseEndpoint(path, token) {
  if (!firebaseConfig?.databaseURL) throw new Error("Firebase Realtime Database URL is missing from the app configuration.");
  const segments = String(path || "").split("/").filter(Boolean);
  if (segments.some((segment) => /[.#$\[\]]/.test(segment))) {
    throw new Error("Realtime Database path contains an invalid key.");
  }
  const baseUrl = firebaseConfig.databaseURL.replace(/\/+$/, "");
  const encodedPath = segments.map((segment) => encodeURIComponent(segment)).join("/");
  const url = new URL(`${baseUrl}/${encodedPath}.json`);
  url.searchParams.set("auth", token);
  return url;
}

export async function databaseRequest(path, { method = "GET", body, query = {}, ifMatch } = {}) {
  const token = await getIdToken();
  const url = databaseEndpoint(path, token);
  Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, String(value)));
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (ifMatch) headers["If-Match"] = ifMatch;
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let result = null;
  if (response.status !== 204) {
    try {
      result = await response.json();
    } catch (error) {
      throw new Error(`Firebase Realtime Database returned invalid JSON: ${error.message}`);
    }
  }
  if (!response.ok) {
    const detail = result && typeof result.error === "string" ? result.error : `HTTP ${response.status}`;
    throw new Error(`Realtime Database request failed: ${detail}`);
  }
  return result;
}

export function listenDatabase(path, onValue, onError = console.error, query = {}) {
  const controller = new AbortController();
  let stopped = false;
  const connect = async () => {
    let retryDelay = 1000;
    while (!stopped) {
      try {
        const token = await getIdToken();
        const url = databaseEndpoint(path, token);
        Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, String(value)));
        const response = await fetch(url, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal
        });
        if (!response.ok || !response.body) throw new Error(`Realtime Database listener failed (HTTP ${response.status}).`);
        retryDelay = 1000;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const eventName = block.match(/^event:\s*(.+)$/m)?.[1];
            if (!["put", "patch"].includes(eventName)) continue;
            const dataLine = block.match(/^data:\s*(.+)$/m)?.[1];
            if (!dataLine) continue;
            let event;
            try {
              event = JSON.parse(dataLine);
            } catch (error) {
              onError(new Error(`Realtime Database sent malformed listener data: ${error.message}`));
              continue;
            }
            const snapshot = await databaseRequest(path, { query });
            Promise.resolve(onValue(snapshot, event)).catch(onError);
          }
        }
      } catch (error) {
        if (stopped || error.name === "AbortError") return;
        onError(error);
      }
      if (!stopped) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay));
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
    }
  };
  void connect();
  return () => {
    stopped = true;
    controller.abort();
  };
}

function nativeUser(result) {
  const user = result?.user;
  if (!user?.uid) throw new Error("Firebase did not return a signed-in user.");
  return {
    uid: user.uid,
    email: user.email || "",
    displayName: user.displayName || "",
    photoURL: user.photoUrl || "",
    phoneNumber: user.phoneNumber || "",
    providerId: user.providerId || "",
  };
}

export async function configurationStatus() {
  const config = await configPromise;
  return { configured: Boolean(config), native: isNative() };
}

export async function observeAuth(callback) {
  await ensureConfigured();
  if (isNative()) {
    const listener = await FirebaseAuthentication.addListener("authStateChange", ({ user }) => {
      callback(user ? nativeUser({ user }) : null);
    });
    const { user } = await FirebaseAuthentication.getCurrentUser();
    callback(user ? nativeUser({ user }) : null);
    return () => listener.remove();
  }
  return onAuthStateChanged(auth, callback);
}

export async function signInEmail(email, password) {
  await ensureConfigured();
  if (isNative()) return nativeUser(await FirebaseAuthentication.signInWithEmailAndPassword({ email, password }));
  return (await signInWithEmailAndPassword(auth, email, password)).user;
}

export async function createEmailAccount(email, password) {
  await ensureConfigured();
  if (isNative()) return nativeUser(await FirebaseAuthentication.createUserWithEmailAndPassword({ email, password }));
  return (await createUserWithEmailAndPassword(auth, email, password)).user;
}

export async function setDisplayName(name) {
  await ensureConfigured();
  const displayName = String(name).trim().slice(0, 60);
  if (isNative()) return FirebaseAuthentication.updateProfile({ displayName });
  if (!auth.currentUser) throw new Error("Sign in before updating your display name.");
  return updateProfile(auth.currentUser, { displayName });
}

export async function signInGoogle() {
  await ensureConfigured();
  if (isNative()) return nativeUser(await FirebaseAuthentication.signInWithGoogle());
  const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
  return user;
}

export async function requestPhoneCode(phoneNumber) {
  await ensureConfigured();
  if (isNative()) {
    let resolveVerification;
    let rejectVerification;
    const verification = new Promise((resolve, reject) => {
      resolveVerification = resolve;
      rejectVerification = reject;
    });
    const listeners = await Promise.all([
      FirebaseAuthentication.addListener("phoneCodeSent", (event) => {
        phoneConfirmation = { verificationId: event.verificationId, native: true };
        resolveVerification({ verificationId: event.verificationId });
      }),
      FirebaseAuthentication.addListener("phoneVerificationCompleted", (event) => {
        resolveVerification({ user: nativeUser(event) });
      }),
      FirebaseAuthentication.addListener("phoneVerificationFailed", (event) => {
        rejectVerification(new Error(event.message));
      }),
    ]);
    try {
      await FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber });
      const timeout = new Promise((_, reject) => {
        setTimeout(() => reject(new Error("Firebase did not start phone verification. Try again.")), 45_000);
      });
      return await Promise.race([verification, timeout]);
    } finally {
      await Promise.all(listeners.map((listener) => listener.remove()));
    }
  }
  if (!window.vortexPhoneRecaptcha) {
    window.vortexPhoneRecaptcha = new RecaptchaVerifier(auth, "phone-recaptcha", { size: "invisible" });
  }
  phoneConfirmation = await signInWithPhoneNumber(auth, phoneNumber, window.vortexPhoneRecaptcha);
  return { verificationId: "web-pending" };
}

export async function confirmPhoneCode(verificationId, code) {
  await ensureConfigured();
  if (isNative()) {
    const result = await FirebaseAuthentication.confirmVerificationCode({ verificationId, verificationCode: code });
    phoneConfirmation = null;
    return nativeUser(result);
  }
  if (!phoneConfirmation) throw new Error("Request a phone verification code first.");
  const result = await phoneConfirmation.confirm(code);
  phoneConfirmation = null;
  return result.user;
}

export async function resendPhoneCode(verificationId, phoneNumber) {
  await ensureConfigured();
  if (!isNative()) {
    if (window.vortexPhoneRecaptcha) await window.vortexPhoneRecaptcha.clear();
    window.vortexPhoneRecaptcha = null;
    return requestPhoneCode(phoneNumber);
  }
  return FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber, resendCode: true });
}

export async function resetPassword(email) {
  await ensureConfigured();
  if (isNative()) return FirebaseAuthentication.sendPasswordResetEmail({ email });
  return sendPasswordResetEmail(auth, email);
}

export async function changePassword(currentPassword, password) {
  await ensureConfigured();
  if (!auth && isNative()) {
    if (!currentPassword) throw new Error("Enter your current password to reauthenticate this account.");
    const user = await FirebaseAuthentication.getCurrentUser();
    if (!user.user?.email) throw new Error("Password changes are supported for Firebase email/password accounts.");
    await signInEmail(user.user.email, currentPassword);
    return FirebaseAuthentication.updatePassword({ newPassword: password });
  }
  if (!auth.currentUser) throw new Error("Sign in again before changing your password.");
  if (!auth.currentUser.email || !currentPassword) throw new Error("Enter your current password to reauthenticate this account.");
  await reauthenticateWithCredential(
    auth.currentUser,
    EmailAuthProvider.credential(auth.currentUser.email, currentPassword)
  );
  return updatePassword(auth.currentUser, password);
}

export async function logout() {
  if (isNative()) return FirebaseAuthentication.signOut();
  if (auth) return signOut(auth);
}

export async function addBackButtonListener(callback) {
  if (!isNative()) return null;
  return App.addListener("backButton", callback);
}

export async function exitApp() {
  if (!isNative()) return;
  return App.exitApp();
}

export async function biometricStatus(accountId = "") {
  if (!isNative()) return { available: false, reason: "Fingerprint unlock requires the Android app." };
  try {
    const result = await VortexBiometric.isAvailable();
    const lock = accountId ? await VortexBiometric.isEnabled({ accountId }) : { enabled: false };
    return { available: Boolean(result.isAvailable), enabled: Boolean(lock.enabled) };
  } catch {
    return { available: false, reason: "No biometric sensor is available on this device." };
  }
}

export async function enableBiometric(accountId, email, password) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  const status = await biometricStatus(accountId);
  if (!status.available) throw new Error(status.reason || "No biometric sensor is available.");
  await signInEmail(email, password);
  await VortexBiometric.verifyIdentity();
  await VortexBiometric.setEnabled({ accountId, enabled: true });
}

export async function biometricLogin(accountId) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  const status = await biometricStatus(accountId);
  if (!status.available || !status.enabled) {
    throw new Error(status.reason || "Fingerprint unlock is not enabled for this account.");
  }
  await VortexBiometric.verifyIdentity();
}

export async function setBiometricEnabled(accountId, enabled) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  await VortexBiometric.setEnabled({ accountId, enabled });
}
