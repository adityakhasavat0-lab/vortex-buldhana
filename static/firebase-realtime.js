import { databaseRequest, listenDatabase } from "./firebase-auth.js";

const usernamePattern = /^[A-Za-z0-9._]{3,30}$/;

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
  let conversation = await databaseRequest(`conversations/${conversationId}`);
  const members = { [uid]: true, [otherUid]: true };
  if (!conversation) {
    try {
      await databaseRequest(`conversations/${conversationId}`, {
        method: "PUT",
        body: { members, createdAt: Date.now() }
      });
    } catch (error) {
      conversation = await databaseRequest(`conversations/${conversationId}`);
      if (!conversation) throw error;
    }
    if (!conversation) conversation = { members };
  }
  if (conversation.members?.[uid] !== true || conversation.members?.[otherUid] !== true) {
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
