import { initializeApp, getApps } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  browserLocalPersistence,
  RecaptchaVerifier,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signInAnonymously,
  setPersistence,
  linkWithRedirect,
  getRedirectResult,
  signInWithPhoneNumber,
  linkWithPhoneNumber,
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
let firebaseConfigPromise = null;
let authPersistencePromise = null;
let phoneConfirmation = null;
let phoneRecaptchaSequence = 0;

async function getConfig() {
  const response = await fetch(configUrl, { cache: "no-store" });
  if (response.status === 404 || response.status === 503) return null;
  if (!response.ok) throw new Error(`Firebase client configuration request failed (HTTP ${response.status}).`);
  let config;
  try {
    config = await response.json();
  } catch (error) {
    throw new Error(`Firebase client configuration is not valid JSON: ${error.message}`);
  }
  return config && config.apiKey && config.authDomain && config.projectId
    && typeof config.databaseURL === "string" ? config : null;
}

function loadFirebaseConfig() {
  if (!firebaseConfigPromise) {
    firebaseConfigPromise = getConfig().catch((error) => {
      firebaseConfigPromise = null;
      throw error;
    });
  }
  return firebaseConfigPromise;
}

const capacitor = () => globalThis.Capacitor;
const isNative = () => Boolean(capacitor()?.isNativePlatform?.());

async function ensureConfigured() {
  const config = await loadFirebaseConfig();
  if (!config) throw new Error("Firebase setup is incomplete. Add the Firebase client config and enable Google and Phone in Firebase Console → Authentication → Sign-in method.");
  firebaseConfig = config;
  const app = getApps()[0] || initializeApp(config);
  if (!isNative()) {
    auth = getAuth(app);
    if (!authPersistencePromise) {
      authPersistencePromise = setPersistence(auth, browserLocalPersistence).catch((error) => {
        authPersistencePromise = null;
        throw error;
      });
    }
    await authPersistencePromise;
  }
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
    isAnonymous: user.isAnonymous === true,
  };
}

export async function configurationStatus() {
  const config = await loadFirebaseConfig();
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
  const normalizedEmail = String(email).trim().toLowerCase();
  if (isNative()) {
    return nativeUser(await FirebaseAuthentication.signInWithEmailAndPassword({
      email: normalizedEmail,
      password
    }));
  }
  return (await signInWithEmailAndPassword(auth, normalizedEmail, password)).user;
}

export async function signOutCurrentUser() {
  await ensureConfigured();
  if (isNative()) return FirebaseAuthentication.signOut();
  return signOut(auth);
}

export async function createEmailAccount(email, password) {
  await ensureConfigured();
  const normalizedEmail = String(email).trim().toLowerCase();
  if (isNative()) {
    return nativeUser(await FirebaseAuthentication.createUserWithEmailAndPassword({
      email: normalizedEmail,
      password
    }));
  }
  return (await createUserWithEmailAndPassword(auth, normalizedEmail, password)).user;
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
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const credential = await signInWithPopup(auth, provider);
    return credential.user;
  } catch (error) {
    if (!["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error?.code)) {
      throw error;
    }
    await signInWithRedirect(auth, provider);
    return null;
  }
}

async function ensureLinkableFirebaseUser() {
  await ensureConfigured();
  if (isNative()) {
    const { user } = await FirebaseAuthentication.getCurrentUser();
    return user?.uid ? nativeUser({ user }) : nativeUser(await FirebaseAuthentication.signInAnonymously());
  }
  if (auth.currentUser) return auth.currentUser;
  return (await signInAnonymously(auth)).user;
}

export async function linkGoogleAccount() {
  const currentUser = await ensureLinkableFirebaseUser();
  if (isNative()) {
    const linkedUser = nativeUser(await FirebaseAuthentication.linkWithGoogle());
    if (linkedUser.uid !== currentUser.uid) {
      throw new Error("Google returned a different Firebase identity; this V-User ID was not changed.");
    }
    return linkedUser;
  }
  localStorage.setItem("vortex.google-link-pending-uid", currentUser.uid);
  try {
    await linkWithRedirect(auth.currentUser, new GoogleAuthProvider());
  } catch (error) {
    localStorage.removeItem("vortex.google-link-pending-uid");
    throw error;
  }
  return null;
}

export async function completeGoogleRedirect() {
  await ensureConfigured();
  if (isNative()) return null;
  const expectedUid = localStorage.getItem("vortex.google-link-pending-uid") || "";
  try {
    const result = await getRedirectResult(auth);
    if (result?.user && expectedUid && result.user.uid !== expectedUid) {
      throw new Error("Google returned a different Firebase identity; this V-User ID was not changed.");
    }
    return result?.user || null;
  } finally {
    if (expectedUid) localStorage.removeItem("vortex.google-link-pending-uid");
  }
}

async function createPhoneRecaptchaVerifier() {
  const previousVerifier = window.vortexPhoneRecaptcha;
  window.vortexPhoneRecaptcha = null;
  if (previousVerifier) await previousVerifier.clear();
  document.querySelectorAll('[id^="phone-recaptcha-"]').forEach((container) => container.remove());
  let host = document.getElementById("phone-recaptcha");
  if (!host) {
    host = document.createElement("div");
    host.id = "phone-recaptcha";
    document.body.append(host);
  }
  host.replaceChildren();
  const freshContainer = document.createElement("div");
  freshContainer.id = `phone-recaptcha-${++phoneRecaptchaSequence}`;
  host.append(freshContainer);
  const verifier = new RecaptchaVerifier(auth, freshContainer, { size: "invisible" });
  window.vortexPhoneRecaptcha = verifier;
  return verifier;
}

async function observeNativePhoneVerification(start) {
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
      rejectVerification(Object.assign(new Error(event.message || "Firebase phone verification failed."), {
        code: event.code
      }));
    }),
  ]);
  let timeoutId;
  try {
    await start();
    const timeout = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error("Firebase did not start phone verification. Try again.")), 45_000);
    });
    return await Promise.race([verification, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
    await Promise.all(listeners.map((listener) => listener.remove()));
  }
}

export async function requestPhoneCode(phoneNumber, { linkAccount = false } = {}) {
  await ensureConfigured();
  const linkableUser = linkAccount ? await ensureLinkableFirebaseUser() : null;
  const linkedUid = linkableUser?.uid || "";
  if (isNative()) {
    const result = await observeNativePhoneVerification(async () => {
      if (linkAccount) await FirebaseAuthentication.linkWithPhoneNumber({ phoneNumber });
      else await FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber });
    });
    return { ...result, linkedUid };
  }
  const verifier = await createPhoneRecaptchaVerifier();
  try {
    if (linkAccount) {
      if (!auth.currentUser) throw new Error("Sign in to the Vortex ID before linking a phone number.");
      phoneConfirmation = await linkWithPhoneNumber(auth.currentUser, phoneNumber, verifier);
    } else {
      phoneConfirmation = await signInWithPhoneNumber(auth, phoneNumber, verifier);
    }
  } catch (error) {
    phoneConfirmation = null;
    const verifier = window.vortexPhoneRecaptcha;
    window.vortexPhoneRecaptcha = null;
    if (verifier) {
      try {
        await verifier.clear();
      } catch (cleanupError) {
        console.warn("Could not reset the Firebase phone reCAPTCHA after a failed OTP request.", cleanupError);
      }
    }
    throw error;
  }
  return { verificationId: "web-pending", linkedUid };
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

export async function resendPhoneCode(verificationId, phoneNumber, { linkAccount = false } = {}) {
  await ensureConfigured();
  if (!isNative()) {
    if (window.vortexPhoneRecaptcha) await window.vortexPhoneRecaptcha.clear();
    window.vortexPhoneRecaptcha = null;
    return requestPhoneCode(phoneNumber, { linkAccount });
  }
  return observeNativePhoneVerification(() => {
    if (linkAccount) return FirebaseAuthentication.linkWithPhoneNumber({ phoneNumber, resendCode: true });
    return FirebaseAuthentication.signInWithPhoneNumber({ phoneNumber, resendCode: true });
  });
}

export async function resetPassword(email) {
  await ensureConfigured();
  const normalizedEmail = String(email).trim().toLowerCase();
  if (isNative()) return FirebaseAuthentication.sendPasswordResetEmail({ email: normalizedEmail });
  return sendPasswordResetEmail(auth, normalizedEmail);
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
  } catch (error) {
    return { available: false, enabled: false, reason: error.message || "Could not check device biometric availability." };
  }
}

export async function enableBiometric(accountId, email, password) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  const session = await FirebaseAuthentication.getCurrentUser();
  if (session.user?.uid !== accountId || session.user?.email?.toLowerCase() !== email.toLowerCase()) {
    throw new Error("Sign in to the Firebase account you want to protect before setting up fingerprint unlock.");
  }
  const status = await biometricStatus(accountId);
  if (!status.available) throw new Error(status.reason || "No biometric sensor is available.");
  const verifiedUser = await signInEmail(email, password);
  if (verifiedUser.uid !== accountId) {
    throw new Error("The password belongs to a different Firebase account.");
  }
  await VortexBiometric.verifyIdentity();
  await VortexBiometric.setEnabled({ accountId, enabled: true });
}

export async function biometricLogin(accountId) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  const session = await FirebaseAuthentication.getCurrentUser();
  if (session.user?.uid !== accountId) {
    throw new Error("This device does not have the matching signed-in Firebase session to unlock.");
  }
  const status = await biometricStatus(accountId);
  if (!status.available || !status.enabled) {
    throw new Error(status.reason || "Fingerprint unlock is not enabled for this account.");
  }
  await VortexBiometric.verifyIdentity();
}

export async function setBiometricEnabled(accountId, enabled) {
  if (!isNative()) throw new Error("Fingerprint unlock is available only in the Android app.");
  const session = await FirebaseAuthentication.getCurrentUser();
  if (session.user?.uid !== accountId) {
    throw new Error("Only the currently signed-in Firebase account can change its biometric setting.");
  }
  await VortexBiometric.setEnabled({ accountId, enabled });
}
