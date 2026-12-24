import { databaseRequest, listenDatabase } from "./firebase-auth.js";

const usernamePattern = /^[A-Za-z0-9._]{3,30}$/;
const firebaseUidPattern = /^[A-Za-z0-9_-]{1,128}$/;

function assertFirebaseUid(uid) {
  if (typeof uid !== "string" || !firebaseUidPattern.test(uid)) {
    throw new Error("A valid Firebase account is required to sync Vortex account data.");
  }
}

function newDatabaseKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function usernameIndexKey(username) {
  return Array.from(new TextEncoder().encode(username), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function normalizeUsername(username) {
  const normalized = String(username || "").trim();
  if (!usernamePattern.test(normalized)) {
    throw new Error("Username must be 3-30 characters using letters, numbers, dots, or underscores.");
  }
  return normalized;
}

export async function getAccountSync(uid) {
  assertFirebaseUid(uid);
  return (await databaseRequest(`accountSync/${uid}`)) || null;
}

export async function saveAccountSync(uid, data) {
  assertFirebaseUid(uid);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Vortex account sync data must be an object.");
  }
  await databaseRequest(`accountSync/${uid}`, { method: "PATCH", body: data });
}

export function listenAccountSync(uid, onValue, onError) {
  assertFirebaseUid(uid);
  return listenDatabase(`accountSync/${uid}`, onValue, onError);
}

function cleanPublicProfile(profile) {
  if (!profile || typeof profile !== "object") return null;
  return {
    username: profile.username,
    displayName: profile.displayName,
    avatar: profile.avatar
  };
}

export async function claimUsername(uid, { username, displayName, avatar = "" }) {
  const safeUsername = normalizeUsername(username);
  const usernameLower = safeUsername.toLowerCase();
  const indexKey = usernameIndexKey(usernameLower);
  const current = await databaseRequest(`usernames/${indexKey}`);
  if (current && current.uid !== uid) throw new Error("That username is already in use.");
  const claimedIndex = !current;
  if (claimedIndex) {
    await databaseRequest(`usernames/${indexKey}`, {
      method: "PUT",
      body: { uid, usernameLower }
    });
  }
  try {
    await databaseRequest(`users/${uid}`, {
      method: "PUT",
      body: {
        username: safeUsername,
        usernameLower,
        usernameKey: indexKey,
        displayName: String(displayName || safeUsername).trim().slice(0, 60),
        avatar: String(avatar || "").slice(0, 2048),
        updatedAt: Date.now()
      }
    });
  } catch (error) {
    if (claimedIndex) {
      try {
        await databaseRequest(`usernames/${indexKey}`, { method: "DELETE" });
      } catch (cleanupError) {
        throw new Error(`${error.message}; username reservation cleanup failed: ${cleanupError.message}`);
      }
    }
    throw error;
  }
  return { username: safeUsername, displayName: String(displayName || safeUsername).trim().slice(0, 60), avatar: String(avatar || "").slice(0, 2048) };
}

export async function searchUsers(searchText) {
  const query = String(searchText || "").trim().toLowerCase();
  if (!query) return [];
  const users = await databaseRequest("users", {
    query: {
      orderBy: JSON.stringify('"usernameLower"'),
      startAt: JSON.stringify(query),
      endAt: JSON.stringify(`${query}\uf8ff`),
      limitToFirst: 20
    }
  });
  return Object.entries(users || {})
    .map(([uid, user]) => ({ uid, ...cleanPublicProfile(user) }));
}

export async function getPublicUser(uid) {
  const profile = await databaseRequest(`users/${uid}`);
  return profile ? { uid, ...cleanPublicProfile(profile) } : null;
}

export async function listUserChats(uid) {
  return (await databaseRequest(`userChats/${uid}`)) || {};
}

export function conversationIdFor(uid, otherUid) {
  if (!uid || !otherUid || uid === otherUid) throw new Error("Choose another registered user to start a chat.");
  return `c_${[uid, otherUid].sort().map((value) =>
    Array.from(new TextEncoder().encode(value), (byte) => byte.toString(16).padStart(2, "0")).join("")
  ).join("_")}`;
}

export async function ensureConversation(uid, otherUid) {
  const conversationId = conversationIdFor(uid, otherUid);
  const existingId = await databaseRequest(`userChats/${uid}/${otherUid}`);
  if (existingId && existingId !== conversationId) {
    throw new Error("The saved chat reference does not match these Firebase users.");
  }
  let members = existingId
    ? await databaseRequest(`conversations/${conversationId}/members`)
    : null;
  const expectedMembers = { [uid]: true, [otherUid]: true };
  if (!members) {
    try {
      await databaseRequest(`conversations/${conversationId}`, {
        method: "PUT",
        body: { members: expectedMembers, createdAt: Date.now() }
      });
    } catch (error) {
      members = await databaseRequest(`conversations/${conversationId}/members`);
      if (!members) throw error;
    }
  }
  if (members?.[uid] !== true || members?.[otherUid] !== true) {
    throw new Error("Existing conversation membership does not match these Firebase users.");
  }
  await Promise.all([
    databaseRequest(`userChats/${uid}/${otherUid}`, { method: "PUT", body: conversationId }),
    databaseRequest(`userChats/${otherUid}/${uid}`, { method: "PUT", body: conversationId })
  ]);
  return conversationId;
}

export async function sendMessage(uid, conversationId, text) {
  const messageText = String(text || "").trim();
  if (!messageText || messageText.length > 500) throw new Error("Messages must contain 1-500 characters.");
  const messageId = newDatabaseKey();
  const message = { senderId: uid, text: messageText, createdAt: Date.now() };
  await databaseRequest(`conversations/${conversationId}/messages/${messageId}`, { method: "PUT", body: message });
  return { id: messageId, ...message };
}

export async function setTypingStatus(uid, conversationId, isTyping) {
  if (!uid || !conversationId) throw new Error("A signed-in user and conversation are required.");
  const path = `conversations/${conversationId}/typing/${uid}`;
  return databaseRequest(path, isTyping
    ? { method: "PUT", body: Date.now() }
    : { method: "DELETE" });
}

export function listenTyping(conversationId, onTyping, onError) {
  return listenDatabase(`conversations/${conversationId}/typing`, (typing) => {
    onTyping(typing || {});
  }, onError);
}

export async function getConversationBlockState(conversationId) {
  if (!conversationId) throw new Error("A conversation is required.");
  return databaseRequest(`conversations/${conversationId}/blockState`);
}

export function listenConversationBlock(conversationId, onBlockState, onError) {
  return listenDatabase(`conversations/${conversationId}/blockState`, (state) => {
    onBlockState(state || null);
  }, onError);
}

export async function setConversationBlocked(uid, conversationId, blocked) {
  if (!uid || !conversationId) throw new Error("A signed-in user and conversation are required.");
  return databaseRequest(`conversations/${conversationId}/blockState`, blocked
    ? { method: "PUT", body: { blocked: true, blockedBy: uid, createdAt: Date.now() } }
    : { method: "DELETE" });
}

export async function sendNotification(senderId, recipientId, entry) {
  if (!senderId || !recipientId || senderId === recipientId) {
    throw new Error("Notifications require a different registered recipient.");
  }
  if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.actionText !== "string") {
    throw new Error("Notification data is incomplete.");
  }
  const notificationId = newDatabaseKey();
  const notification = {
    id: entry.id.slice(0, 100),
    senderId,
    recipientId,
    actionType: String(entry.actionType || "").slice(0, 40),
    actionText: entry.actionText.slice(0, 120),
    senderUsername: String(entry.senderUsername || "").slice(0, 30),
    senderName: String(entry.senderName || "").slice(0, 60),
    senderAvatar: String(entry.senderAvatar || "").slice(0, 2048),
    detail: String(entry.detail || "").slice(0, 180),
    thumbnail: String(entry.thumbnail || "").slice(0, 2048),
    targetType: String(entry.targetType || "").slice(0, 30),
    targetId: String(entry.targetId || "").slice(0, 160),
    createdAt: Date.parse(entry.createdAt) || Date.now(),
    read: false
  };
  await databaseRequest(`notifications/${recipientId}/${notificationId}`, {
    method: "PUT",
    body: notification
  });
  return notificationId;
}

export function listenNotifications(uid, onNotifications, onError) {
  return listenDatabase(`notifications/${uid}`, (notifications) => {
    onNotifications(notifications || {});
  }, onError, {
    orderBy: JSON.stringify('"createdAt"'),
    limitToLast: 300
  });
}

export async function markNotificationRead(uid, notificationId) {
  if (!uid || !notificationId) throw new Error("A recipient and notification are required.");
  return databaseRequest(`notifications/${uid}/${notificationId}/read`, {
    method: "PUT",
    body: true
  });
}

export function listenMessages(conversationId, onMessages, onError) {
  return listenDatabase(`conversations/${conversationId}/messages`, (messages) => {
    const result = Object.entries(messages || {}).map(([id, message]) => ({ id, ...message }));
    result.sort((a, b) => a.createdAt - b.createdAt);
    onMessages(result);
  }, onError, {
    orderBy: JSON.stringify('"createdAt"'),
    limitToLast: 100
  });
}

export function listenIncomingCalls(uid, onCalls, onError) {
  return listenDatabase(`userCalls/${uid}`, async (callRefs) => {
    const calls = await Promise.all(Object.keys(callRefs || {}).map((id) => databaseRequest(`calls/${id}`)));
    onCalls(calls.filter((call) => call && call.recipientId === uid && call.status === "ringing"));
  }, onError);
}

export async function createCall(uid, recipientUid, type, offer) {
  if (!recipientUid || uid === recipientUid) throw new Error("Select another registered user to call.");
  if (type !== "audio" && type !== "video") throw new Error("Call type must be audio or video.");
  const callId = newDatabaseKey();
  const call = {
    callerId: uid,
    recipientId: recipientUid,
    type,
    status: "ringing",
    createdAt: Date.now(),
    offer: { type: offer.type, sdp: offer.sdp }
  };
  await databaseRequest(`calls/${callId}`, { method: "PUT", body: call });
  await Promise.all([
    databaseRequest(`userCalls/${uid}/${callId}`, { method: "PUT", body: true }),
    databaseRequest(`userCalls/${recipientUid}/${callId}`, { method: "PUT", body: true })
  ]);
  return callId;
}

export async function setCallStatus(callId, status) {
  if (!["accepted", "rejected", "ended"].includes(status)) throw new Error("Unsupported call status.");
  return databaseRequest(`calls/${callId}/status`, { method: "PUT", body: status });
}

export async function removeCallReferences(uid, callId) {
  const response = await databaseRequest(`userCalls/${uid}/${callId}`, { method: "DELETE" });
  return response;
}

export async function addCallAnswer(callId, answer) {
  return databaseRequest(`calls/${callId}/answer`, { method: "PUT", body: { type: answer.type, sdp: answer.sdp } });
}

export async function addIceCandidate(callId, side, candidate) {
  if (side !== "caller" && side !== "callee") throw new Error("Invalid call participant role.");
  const candidateId = newDatabaseKey();
  return databaseRequest(`calls/${callId}/${side}Candidates/${candidateId}`, {
    method: "PUT",
    body: {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid || "",
      sdpMLineIndex: candidate.sdpMLineIndex ?? 0
    }
  });
}

export function listenCall(callId, onCall, onError) {
  return listenDatabase(`calls/${callId}`, onCall, onError);
}

export function listenCallCandidates(callId, side, onCandidates, onError) {
  if (side !== "caller" && side !== "callee") throw new Error("Invalid call participant role.");
  return listenDatabase(`calls/${callId}/${side}Candidates`, (items) => {
    onCandidates(Object.entries(items || {}).map(([id, candidate]) => ({ id, ...candidate })));
  }, onError);
}

export async function getCallCandidates(callId, side) {
  if (side !== "caller" && side !== "callee") throw new Error("Invalid call participant role.");
  const candidates = await databaseRequest(`calls/${callId}/${side}Candidates`);
  return Object.values(candidates || {});
}
