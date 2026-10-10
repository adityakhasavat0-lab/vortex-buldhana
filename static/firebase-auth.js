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
import { registerPlugin } from "@capacitor/core";

const configUrl = new URL("/firebase-config.json", window.location.origin);
const VortexBiometric = registerPlugin("VortexBiometric");
let auth = null;
let phoneConfirmation = null;

async function getConfig() {
  try {
    const response = await fetch(configUrl, { cache: "no-store" });
    if (!response.ok) return null;
    const config = await response.json();
    return config && config.apiKey && config.authDomain && config.projectId ? config : null;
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
  if (!isNative()) {
    const app = getApps()[0] || initializeApp(config);
    auth = getAuth(app);
  }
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
