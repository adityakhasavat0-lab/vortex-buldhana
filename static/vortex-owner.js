(() => {
  "use strict";

  const auth = window.VortexFirebaseAuth;
  const realtime = window.VortexFirebaseRealtime;
  const state = {
    firebaseUser: null,
    ownerUid: "",
    pendingRequestId: "",
    sellerState: { requests: [], approved: [], blocked: [], notifications: [] },
    orders: [],
    isOwner: false,
  };
  const $ = (selector) => document.querySelector(selector);

  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => node.classList.remove("show"), 3400);
  }

  function openModal(id) {
    $(`#${id}`).hidden = false;
  }

  function closeModal(id) {
    $(`#${id}`).hidden = true;
  }

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
  }

  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (state.firebaseUser) {
      const token = await auth.getIdToken();
      headers.set("Authorization", `Bearer ${token}`);
    }
    const response = await fetch(path, { ...options, headers, cache: "no-store" });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(`Vortex server returned invalid JSON (${response.status}).`);
    }
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
    return result;
  }

  async function initializeAuth() {
    if (!auth) {
      $("#sign-in-status").textContent = "Firebase authentication bundle is unavailable.";
      return;
    }
    await auth.observeAuth((user) => {
      state.firebaseUser = user;
      state.ownerUid = user?.uid || "";
      state.isOwner = user?.uid === "5haazfEbFFNkwclF00uGvR39GV03";
      const requestButton = $("#request-button");
      requestButton.disabled = state.isOwner;
      requestButton.textContent = state.isOwner ? "Manage" : "Request";
      requestButton.title = state.isOwner
        ? "Owner account — manage seller access and orders"
        : "Request seller access";
      if (!user) openModal("sign-in-modal");
      else {
        closeModal("sign-in-modal");
        void refreshOwnerData();
      }
    });
  }

  function empty(container, message) {
    container.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
  }

  function renderSellerAccess() {
    const pending = $("#pending-requests");
    const approved = $("#approved-sellers");
    const blocked = $("#blocked-sellers");
    pending.replaceChildren();
    approved.replaceChildren();
    blocked.replaceChildren();

    const pendingHeading = document.querySelector("#pending-seller-heading");
    if (pendingHeading) {
      pendingHeading.textContent =
        `Pending seller requests (${state.sellerState.requests.length})`;
    }
    if (!state.sellerState.requests.length) empty(pending, "No pending seller requests.");
    state.sellerState.requests.forEach((request) => {
      const row = document.createElement("div");
      row.className = "request-row";
      row.innerHTML = `
        <div><strong>${escapeHtml(request.name || request.username)}</strong><small>user_id: ${escapeHtml(request.userId)}</small></div>
        <div class="row-actions"><button type="button" class="accept" data-confirm-request="${request.id}">Approve</button></div>`;
      pending.append(row);
    });

    if (!state.sellerState.approved.length) empty(approved, "No approved sellers yet.");
    state.sellerState.approved.forEach((seller) => {
      const row = document.createElement("div");
      row.className = "seller-row";
      row.innerHTML = `
        <div><strong>${escapeHtml(seller.name || seller.username)}</strong><small>user_id: ${escapeHtml(seller.userId)}</small></div>
        <div class="row-actions">
          <button type="button" class="block" data-block-seller="${seller.userId}">Block</button>
          <button type="button" data-unblock-seller="${seller.userId}">Unblock</button>
        </div>`;
      approved.append(row);
    });

    if (!state.sellerState.blocked.length) empty(blocked, "No blocked accounts.");
    state.sellerState.blocked.forEach((seller) => {
      const row = document.createElement("div");
      row.className = "seller-row";
      row.innerHTML = `
        <div><strong>${escapeHtml(seller.name || seller.username)}</strong><small>user_id: ${escapeHtml(seller.userId)} · blocked</small></div>
        <div class="row-actions"><button type="button" data-unblock-seller="${seller.userId}">Unblock</button></div>`;
      blocked.append(row);
    });
  }

  function renderOrders() {
    const container = $("#order-queue");
    container.replaceChildren();
    if (!state.orders.length) {
      empty(container, "No incoming orders.");
      return;
    }
    state.orders.forEach((order) => {
      const row = document.createElement("div");
      row.className = "order-row";
      const paymentMethod = order.paymentMethod === "UPI_QR" ? "UPI QR" : (order.paymentMethod || "COD");
      const paymentStatus = order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"
        ? "PAYMENT PENDING VERIFICATION"
        : (order.paymentStatus || "pending");
      const amount = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format((Number(order.totalPaise) || 0) / 100);
      const upiReference = order.upiReference
        ? ` · UTR/reference ${escapeHtml(order.upiReference)}`
        : "";
      const checkoutReference = order.checkoutReference && order.checkoutReference !== order.id
        ? ` · Checkout ${escapeHtml(order.checkoutReference)}`
        : "";
      const paymentStatusClass = order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"
        ? "payment-pending-verification"
        : "";
      const deliverySlots = order.deliverySlots || "12 PM & 6 PM";
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(order.title)}</strong>
          <small>Order ${escapeHtml(order.id)}${checkoutReference} · Buyer @${escapeHtml(order.buyerUsername)} · ${escapeHtml(order.status)}</small>
          <small class="${paymentStatusClass}">${escapeHtml(amount)} · ${escapeHtml(paymentMethod)} · ${escapeHtml(paymentStatus)}${upiReference}</small>
          <small>Buldhana delivery slots: ${escapeHtml(deliverySlots)}</small>
        </div>
        <div class="row-actions">
          <button type="button" class="accept" data-order-action="accept" data-order-id="${order.id}" data-buyer-uid="${order.buyerUid}" data-buyer-username="${order.buyerUsername}">Accept</button>
          <button type="button" class="reject" data-order-action="reject" data-order-id="${order.id}" data-buyer-uid="${order.buyerUid}" data-buyer-username="${order.buyerUsername}">Reject</button>
        </div>`;
      container.append(row);
    });
  }

  async function refreshSellerAccess() {
    try {
      state.sellerState = await apiFetch("/api/vortex-owner/seller-access");
      renderSellerAccess();
      $("#access-status").textContent =
        `${state.sellerState.requests.length} pending · ${state.sellerState.notifications.length} notification${state.sellerState.notifications.length === 1 ? "" : "s"}`;
    } catch (error) {
      $("#access-status").textContent = error.message;
    }
  }

  async function refreshOrders() {
    const button = $("#refresh-orders");
    const status = $("#order-status");
    button.disabled = true;
    button.textContent = "Loading…";
    status.textContent = "Loading live orders…";
    try {
      const result = await apiFetch("/api/vortex-owner/orders");
      state.orders = result.orders;
      renderOrders();
      status.textContent = `${state.orders.length} incoming order${state.orders.length === 1 ? "" : "s"}`;
    } catch (error) {
      status.textContent = `Could not refresh live orders: ${error.message}`;
    } finally {
      button.disabled = false;
      button.textContent = "Refresh";
    }
  }

  async function refreshOwnerData() {
    await Promise.all([refreshSellerAccess(), refreshOrders()]);
  }

  async function requestSellerAccess() {
    if (state.isOwner) {
      toast("Owner account: use the Approved Sellers / Access Control boxes below.");
      return;
    }
    if (!state.firebaseUser) {
      openModal("sign-in-modal");
      return;
    }
    try {
      await apiFetch("/api/vortex-owner/seller-access/request", { method: "POST", body: "{}" });
      toast("Seller-access request sent to the VORTEX owner.");
      await refreshOwnerData();
    } catch (error) {
      toast(error.message);
    }
  }

  function openConfirm(requestId) {
    state.pendingRequestId = requestId;
    const request = state.sellerState.requests.find((item) => item.id === requestId);
    $("#confirm-copy").textContent = request
      ? `Grant sell permission to ${request.name || request.username} (${request.userId})?`
      : "Grant sell permission to this user?";
    openModal("confirm-modal");
  }

  async function resolveRequest(action) {
    if (!state.pendingRequestId) return;
    try {
      await apiFetch(
        `/api/vortex-owner/seller-access/requests/${state.pendingRequestId}/${action}`,
        { method: "POST", body: "{}" },
      );
      closeModal("confirm-modal");
      toast(action === "confirm" ? "Seller access confirmed." : "User blocked.");
      await refreshSellerAccess();
    } catch (error) {
      toast(error.message);
    }
  }

  async function setSellerBlock(userId, blocked) {
    try {
      await apiFetch(
        `/api/vortex-owner/sellers/${encodeURIComponent(userId)}/${blocked ? "block" : "unblock"}`,
        { method: "POST", body: "{}" },
      );
      toast(blocked ? "Seller blocked." : "Seller unblocked.");
      await refreshSellerAccess();
    } catch (error) {
      toast(error.message);
    }
  }

  async function resolveOrder(button) {
    const action = button.dataset.orderAction;
    const orderId = button.dataset.orderId;
    const buyerUid = button.dataset.buyerUid;
    const buyerUsername = button.dataset.buyerUsername;
    try {
      const result = await apiFetch(
        `/api/vortex-owner/orders/${orderId}/${action}`,
        { method: "POST", body: "{}" },
      );
      if (realtime && state.ownerUid && buyerUid) {
        const conversationId = await realtime.ensureConversation(state.ownerUid, buyerUid);
        await realtime.sendMessage(state.ownerUid, conversationId, result.message);
      }
      toast(action === "accept" ? "Order accepted and buyer messaged." : "Order rejected and buyer messaged.");
      await refreshOrders();
    } catch (error) {
      toast(error.message);
    }
  }

  function bindEvents() {
    $("#request-button").addEventListener("click", requestSellerAccess);
    $("#followers-button").addEventListener("click", () => toast("Followers: 0"));
    $("#refresh-orders").addEventListener("click", refreshOrders);
    $("#confirm-access").addEventListener("click", () => resolveRequest("confirm"));
    $("#block-access").addEventListener("click", () => resolveRequest("block"));
    $("#google-sign-in").addEventListener("click", async () => {
      try {
        await auth.signInGoogle();
        closeModal("sign-in-modal");
      } catch (error) {
        $("#sign-in-status").textContent = error.message;
      }
    });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const close = target.closest("[data-close]");
      if (close) closeModal(close.dataset.close);
      const confirm = target.closest("[data-confirm-request]");
      if (confirm) openConfirm(confirm.dataset.confirmRequest);
      const block = target.closest("[data-block-seller]");
      if (block) void setSellerBlock(block.dataset.blockSeller, true);
      const unblock = target.closest("[data-unblock-seller]");
      if (unblock) void setSellerBlock(unblock.dataset.unblockSeller, false);
      const order = target.closest("[data-order-action]");
      if (order) void resolveOrder(order);
    });
  }

  async function initialize() {
    bindEvents();
    await initializeAuth();
    window.setInterval(() => {
      if (state.firebaseUser) void refreshOwnerData();
    }, 15000);
  }

  void initialize();
})();
