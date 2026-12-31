(() => {
  "use strict";

  const auth = window.VortexFirebaseAuth;
  const realtime = window.VortexFirebaseRealtime;
  const OWNER_UID = "5haazfEbFFNkwclF00uGvR39GV03";
  const OWNER_EMAIL = "adityaking31443@gmail.com";
  const state = {
    firebaseUser: null,
    ownerUid: "",
    pendingRequestId: "",
    sellerStateRendered: false,
    sellerState: { requests: [], approved: [], blocked: [], sellerProfiles: [], notifications: [] },
    reports: [],
    orders: [],
    returnCandidates: [],
    finance: { sellers: [], riders: [], sellerPayouts: [], riderPayments: [] },
    orderFilter: "all",
    isOwner: false,
    ordersLoaded: false,
    catalogLoadedAt: 0,
    catalogRequestId: 0,
  };
  const $ = (selector) => document.querySelector(selector);

  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => node.classList.remove("show"), 3400);
  }

  function renderReturnCandidates() {
    const container = $("#return-queue");
    container.replaceChildren();
    const groups = groupCheckoutOrders(state.returnCandidates);
    if (!groups.length) {
      empty(container, "No delivered items are awaiting return intake.");
      return;
    }
    groups.forEach((order) => container.append(renderOrderCard(order)));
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

  let nativeApiBaseUrlPromise;
  async function apiRequestUrl(path) {
    if (window.Capacitor?.isNativePlatform?.() !== true) return path;
    if (!nativeApiBaseUrlPromise) {
      nativeApiBaseUrlPromise = fetch("/vortex-config.json", { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error(`VORTEX API config could not be loaded (${response.status}).`);
          const config = await response.json();
          if (typeof config.apiBaseUrl !== "string" || !config.apiBaseUrl) {
            throw new Error("The packaged VORTEX API URL is missing.");
          }
          const apiBaseUrl = new URL(config.apiBaseUrl);
          if (apiBaseUrl.protocol !== "https:") {
            throw new Error("The packaged VORTEX API URL must use HTTPS.");
          }
          return apiBaseUrl;
        });
    }
    return new URL(path, await nativeApiBaseUrlPromise).href;
  }

  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (state.firebaseUser) {
      const token = await auth.getIdToken();
      headers.set("Authorization", `Bearer ${token}`);
    }
    const response = await fetch(await apiRequestUrl(path), { ...options, headers, cache: "no-store" });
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
      state.isOwner = user?.uid === OWNER_UID
        && String(user.email || "").trim().toLowerCase() === OWNER_EMAIL;
      const requestButton = $("#request-button");
      requestButton.hidden = state.isOwner;
      $("#owner-add-actions").hidden = !state.isOwner;
      requestButton.textContent = "Request";
      requestButton.title = "Request seller access";
      if (!user) {
        $("#owner-main").hidden = true;
        $("#owner-access-denied").hidden = true;
        openModal("sign-in-modal");
        return;
      }
      closeModal("sign-in-modal");
      if (!state.isOwner) {
        $("#owner-main").hidden = true;
        $("#owner-access-denied").hidden = false;
        return;
      }
      $("#owner-access-denied").hidden = true;
      $("#owner-main").hidden = false;
      void refreshOwnerData();
    });
  }

  function empty(container, message) {
    container.innerHTML = `<div class="empty">${escapeHtml(message)}</div>`;
  }

  function renderSellerAccess() {
    const pending = $("#pending-requests");
    const approved = $("#approved-sellers");
    const blocked = $("#blocked-sellers");
    const pendingProfiles = $("#pending-seller-profiles");
    const ownerProfiles = $("#owner-seller-profiles");
    pending.replaceChildren();
    approved.replaceChildren();
    blocked.replaceChildren();

    const pendingHeading = document.querySelector("#pending-seller-heading");
    if (pendingHeading) {
      pendingHeading.textContent =
        `Pending seller requests (${state.sellerState.requests.length})`;
    }
    const ownerPending = state.sellerState.sellerProfiles.filter((profile) => profile.status === "pending");
    const profilePendingHeading = $("#pending-seller-profiles-heading");
    profilePendingHeading.textContent = `Pending owner approvals (${ownerPending.length})`;
    if (!ownerPending.length) empty(pendingProfiles, "No seller profiles awaiting approval.");
    ownerPending.forEach((profile) => pendingProfiles.append(renderSellerProfile(profile, true)));
    const onboardedProfiles = state.sellerState.sellerProfiles.filter((profile) => profile.status !== "pending");
    if (!onboardedProfiles.length) empty(ownerProfiles, "No owner-onboarded sellers yet.");
    onboardedProfiles.forEach((profile) => ownerProfiles.append(renderSellerProfile(profile, false)));

    if (!state.sellerState.requests.length) empty(pending, "No pending seller requests.");
    state.sellerState.requests.forEach((request) => {
      const row = document.createElement("div");
      row.className = "request-row";
      row.innerHTML = `
        <div><strong>${escapeHtml(request.name || request.username)}</strong><small>user_id: ${escapeHtml(request.userId)}</small></div>
        <div class="row-actions">
          <button type="button" class="accept" data-approve-request="${request.id}">Approve</button>
          <button type="button" class="block" data-block-request="${request.id}">Block</button>
        </div>`;
      const approveButton = row.querySelector("[data-approve-request]");
      approveButton.addEventListener("click", () =>
        void resolveRequest("confirm", request.id, approveButton));
      row.querySelector("[data-block-request]").addEventListener("click", () =>
        openBlockConfirm(request.id));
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

  function renderSellerProfile(profile, pending) {
    const row = document.createElement("article");
    row.className = "seller-row seller-profile-row";
    const identity = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = profile.businessName || profile.name || "Buldhana seller";
    const details = document.createElement("small");
    details.textContent =
      `${profile.name} · ${profile.email} · ${profile.marketTier === "premium" ? "Premium" : "Local"} Market`;
    const collection = document.createElement("small");
    collection.textContent =
      `${profile.collectionName} · ${profile.phone} · ₹${(Number(profile.commissionPaise) || 0) / 100} per eligible item`;
    const status = document.createElement("small");
    status.className = "seller-profile-status";
    status.textContent = profile.status === "approved"
      ? (profile.firebaseUid ? "Approved · VORTEX account linked" : "Approved · waiting for seller sign-in")
      : "Blocked";
    identity.append(name, details, collection, status);
    const actions = document.createElement("div");
    actions.className = "row-actions";
    if (pending || profile.status === "blocked") {
      const approve = document.createElement("button");
      approve.className = "accept";
      approve.type = "button";
      approve.dataset.ownerProfileAction = "approve";
      approve.dataset.ownerProfileId = profile.id;
      approve.textContent = "Approve";
      actions.append(approve);
    }
    if (profile.status !== "blocked") {
      const block = document.createElement("button");
      block.className = "block";
      block.type = "button";
      block.dataset.ownerProfileAction = "block";
      block.dataset.ownerProfileId = profile.id;
      block.textContent = "Block";
      actions.append(block);
    }
    row.append(identity, actions);
    return row;
  }

  function formatProductPrice(pricePaise) {
    const price = Number(pricePaise);
    if (!Number.isSafeInteger(price) || price < 0) return "Price unavailable";
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(price / 100);
  }

  function renderOwnerCatalog(products) {
    const shelves = $("#owner-store-shelves");
    const groups = new Map();
    products.forEach((product) => {
      const key = `${product.marketTier}|${product.sellerUid}`;
      if (!groups.has(key)) {
        groups.set(key, {
          sellerName: product.sellerName || product.sellerUsername || "V-Shop Seller",
          marketTier: product.marketTier,
          products: [],
        });
      }
      groups.get(key).products.push(product);
    });

    shelves.replaceChildren();
    if (!groups.size) {
      empty(shelves, "No verified seller products are listed yet.");
      return;
    }
    groups.forEach((shop) => {
      const shelf = document.createElement("section");
      shelf.className = "owner-shop-shelf";
      const heading = document.createElement("header");
      heading.className = "owner-shop-heading";
      const identity = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = shop.sellerName;
      const categories = [...new Set(shop.products.map((product) => product.category).filter(Boolean))];
      const subtitle = document.createElement("small");
      subtitle.textContent = `${shop.products[0].city || "Buldhana"} · ${categories.join(" · ") || "V-Shop"}`;
      identity.append(name, subtitle);
      const market = document.createElement("span");
      market.className = "owner-shop-market";
      market.dataset.market = shop.marketTier;
      market.textContent = shop.marketTier === "premium" ? "Premium Market" : "Local Market";
      heading.append(identity, market);

      const row = document.createElement("div");
      row.className = "owner-shop-products";
      row.setAttribute("aria-label", `${shop.sellerName} products`);
      shop.products.forEach((product) => {
        const card = document.createElement("article");
        card.className = "owner-product-card";
        const image = document.createElement("img");
        image.alt = product.title || "Seller product";
        image.loading = "lazy";
        if (typeof product.imageData === "string" && product.imageData) {
          image.src = product.imageData;
        } else {
          image.hidden = true;
        }
        const copy = document.createElement("div");
        copy.className = "owner-product-card-copy";
        const title = document.createElement("strong");
        title.textContent = product.title || "Untitled product";
        const details = document.createElement("small");
        details.textContent = product.category || "V-Shop product";
        const price = document.createElement("b");
        price.textContent = formatProductPrice(product.pricePaise);
        copy.append(title, details, price);
        card.append(image, copy);
        row.append(card);
      });
      shelf.append(heading, row);
      shelves.append(shelf);
    });
  }

  async function refreshOwnerCatalog(force = false) {
    const status = $("#owner-catalog-status");
    const refreshButton = $("#refresh-owner-catalog");
    if (!force && Date.now() - state.catalogLoadedAt < 60_000) return;
    const requestId = ++state.catalogRequestId;
    refreshButton.disabled = true;
    status.classList.remove("owner-catalog-error");
    status.textContent = "Loading verified seller shops…";
    try {
      const markets = ["local", "premium"];
      const catalogs = await Promise.all(markets.map(async (marketTier) => {
        const result = await apiFetch(
          `/api/shop/products?marketTier=${marketTier}&limit=48&offset=0`,
        );
        if (!Array.isArray(result.products)) {
          throw new Error(`The ${marketTier} seller catalog response is invalid.`);
        }
        return result.products.filter((product) =>
          product && product.marketTier === marketTier
          && product.sellerVerified === true
          && product.isDemo !== true
          && typeof product.sellerUid === "string"
          && product.sellerUid.length > 0
          && /^shop-[a-f0-9]{32}$/.test(product.id));
      }));
      if (requestId !== state.catalogRequestId) return;
      const products = catalogs.flat();
      renderOwnerCatalog(products);
      state.catalogLoadedAt = Date.now();
      status.textContent = `${products.length} verified listing${products.length === 1 ? "" : "s"}`;
    } catch (error) {
      if (requestId !== state.catalogRequestId) return;
      status.classList.add("owner-catalog-error");
      status.textContent = `Seller shops could not load: ${error.message}`;
    } finally {
      if (requestId === state.catalogRequestId) refreshButton.disabled = false;
    }
  }

  function renderOrders() {
    const container = $("#order-queue");
    container.replaceChildren();
    const orders = groupCheckoutOrders(state.orders);
    const today = buldhanaDateKey(0);
    const tomorrow = buldhanaDateKey(1);
    const filtered = orders.filter((order) => {
      if (state.orderFilter === "today") return order.deliveryDate === today;
      if (state.orderFilter === "tomorrow") return order.deliveryDate === tomorrow;
      if (state.orderFilter === "pending-upi") {
        return order.paymentMethod === "UPI_QR"
          && order.paymentStatus === "PAYMENT_PENDING_VERIFICATION";
      }
      if (state.orderFilter === "packed") return order.status === "Packed";
      if (state.orderFilter === "out-for-delivery") return order.status === "Out for Delivery";
      return true;
    });
    if (!filtered.length) {
      empty(container, "No incoming orders.");
      return;
    }
    const groups = new Map();
    filtered.forEach((order) => {
      const location = String(order.areaZone || order.dropAddress || "Buldhana").trim();
      const key = `${order.deliveryDate || "Unscheduled"}|${order.deliverySlot || "12 PM"}|${location.toLowerCase()}`;
      if (!groups.has(key)) {
        groups.set(key, { date: order.deliveryDate, slot: order.deliverySlot, location, orders: [] });
      }
      groups.get(key).orders.push(order);
    });
    [...groups.values()].forEach((group) => {
      const section = document.createElement("section");
      section.className = "order-group";
      const heading = document.createElement("div");
      heading.className = "order-group-heading";
      const dateLabel = group.date ? formatDeliveryDate(group.date) : "Date not set";
      heading.innerHTML = `<strong>${escapeHtml(dateLabel)} · ${escapeHtml(group.slot || "12 PM")}</strong><small>${escapeHtml(group.location)}</small>`;
      section.append(heading);
      group.orders.forEach((order) => section.append(renderOrderCard(order)));
      container.append(section);
    });
  }

  function groupCheckoutOrders(orders) {
    const groups = new Map();
    orders.forEach((order) => {
      const groupId = order.checkoutReference || order.id;
      let group = groups.get(groupId);
      if (!group) {
        group = {
          ...order,
          id: groupId,
          orderIds: [],
          items: [],
          itemCount: 0,
          totalPaise: 0,
          commissionPaise: 0,
        };
        groups.set(groupId, group);
      }
      group.orderIds.push(order.id);
      group.items.push({
        orderId: order.id,
        title: order.title,
        quantity: Number(order.quantity) || 1,
        status: order.status,
      });
      group.itemCount += Number(order.quantity) || 1;
      group.totalPaise += Number(order.totalPaise) || 0;
      group.commissionPaise += Number(order.commissionPaise) || 0;
      if (order.paymentStatus === "PAYMENT_PENDING_VERIFICATION") {
        group.paymentStatus = order.paymentStatus;
      }
      if (order.upiReference) group.upiReference = order.upiReference;
    });
    return [...groups.values()];
  }

  function buldhanaDateKey(daysAhead) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + daysAhead));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  }

  function formatDeliveryDate(value) {
    const date = new Date(`${value}T00:00:00+05:30`);
    if (Number.isNaN(date.getTime())) return value || "Date not set";
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      weekday: "short",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  }

  function orderEta(order) {
    return `${formatDeliveryDate(order.deliveryDate)} · ${order.deliverySlot || "12 PM"}`;
  }

  function formatOrderAmount(paise) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format((Number(paise) || 0) / 100);
  }

  function orderActionButtons(order) {
    const actions = {
      "Awaiting local delivery assignment": [
        ["accept", "Accept", "accept"],
        ["reject", "Reject", "reject"],
      ],
      Accepted: [["packed", "Mark Packed", ""]],
      Packed: [["out-for-delivery", "Out for Delivery", "accept"]],
      "Out for Delivery": [["delivered", "Delivered", "accept"]],
    }[order.status] || [];
    const buttons = actions.map(([action, label, style]) => `
      <button type="button" class="${style}" data-order-action="${action}"
        data-order-id="${escapeHtml(order.id)}" data-buyer-uid="${escapeHtml(order.buyerUid)}"
        data-buyer-username="${escapeHtml(order.buyerUsername)}">${label}</button>`).join("");
    const activeRiders = state.finance.riders.filter((rider) => rider.active);
    const assignRider = ["Accepted", "Packed"].includes(order.status)
      ? `<div class="rider-assignment">
          <label class="visually-hidden" for="rider-${escapeHtml(order.id)}">Delivery rider for order ${escapeHtml(order.id)}</label>
          <select id="rider-${escapeHtml(order.id)}" data-rider-select aria-label="Choose delivery rider">
            <option value="">Choose rider</option>
            ${activeRiders.map((rider) => `<option value="${escapeHtml(rider.id)}" ${rider.id === order.deliveryRiderId ? "selected" : ""}>${escapeHtml(rider.name)}</option>`).join("")}
          </select>
          <button type="button" data-assign-rider="${escapeHtml(order.id)}" ${activeRiders.length ? "" : "disabled"}>Assign rider</button>
        </div>`
      : "";
    const verifyPayment = order.paymentMethod === "UPI_QR"
      && order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"
      && !["Rejected", "Returned"].includes(order.status)
      ? `<div class="order-payment-verify">
          <input type="text" maxlength="50" data-payment-reference placeholder="Verified UPI UTR" aria-label="Verified UPI reference">
          <button type="button" class="accept" data-order-action="verify-payment" data-order-id="${escapeHtml(order.id)}">Verify UPI</button>
        </div>`
      : "";
    const cashHandover = order.paymentMethod === "COD"
      && order.status === "Delivered"
      && !order.cashHandoverAt
      ? `<button type="button" class="accept" data-order-action="cash-handover"
          data-order-id="${escapeHtml(order.id)}" data-total-paise="${Number(order.totalPaise) || 0}">Confirm cash received · ${formatOrderAmount(order.totalPaise)}</button>`
      : "";
    const returns = order.items
      .filter((item) => item.status === "Delivered")
      .map((item) => `
        <button type="button" class="block" data-order-action="return"
          data-order-id="${escapeHtml(item.orderId)}" data-buyer-uid="${escapeHtml(order.buyerUid)}"
          data-buyer-username="${escapeHtml(order.buyerUsername)}">Mark returned · ${escapeHtml(item.title)}</button>`)
      .join("");
    return assignRider + buttons + verifyPayment + cashHandover + returns;
  }

  function renderOrderCard(order) {
    const row = document.createElement("article");
    row.className = "order-row";
    const method = order.paymentMethod === "UPI_QR" ? "UPI QR" : (order.paymentMethod || "COD");
    const paymentStatus = order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"
      ? "PAYMENT PENDING VERIFICATION"
      : (order.paymentStatus || "pending");
    const phone = String(order.buyerPhone || "").replace(/\D/g, "");
    const whatsappPhone = phone.length === 10 ? `91${phone}` : phone;
    const contact = phone
      ? `<a href="tel:${phone}">${escapeHtml(order.buyerPhone)}</a>`
      : "Phone not provided";
    const whatsappText = `VORTEX order ${order.id} · ${orderEta(order)} · ${formatOrderAmount(order.totalPaise)} · ${method}: ${paymentStatus}`;
    const whatsapp = phone
      ? `<a href="https://wa.me/${whatsappPhone}?text=${encodeURIComponent(whatsappText)}" target="_blank" rel="noopener noreferrer">WhatsApp update</a>`
      : "";
    const items = order.items.map((item) =>
      `<li>${escapeHtml(item.title)}${item.quantity > 1 ? ` × ${item.quantity}` : ""}</li>`).join("");
    const reference = order.upiReference ? ` · UTR ${escapeHtml(order.upiReference)}` : "";
    const paymentClass = order.paymentStatus === "PAYMENT_PENDING_VERIFICATION"
      ? "payment-pending-verification" : "";
    row.innerHTML = `
      <div>
        <strong>${escapeHtml(order.buyerName || order.buyerUsername || "VORTEX buyer")}</strong>
        <small>Order ${escapeHtml(order.id)} · @${escapeHtml(order.buyerUsername)} · ${escapeHtml(order.status)}</small>
        <small>Call: ${contact} · ${escapeHtml(order.dropAddress || "Buldhana 443001")}</small>
        <small>${order.itemCount} item(s) · ${formatOrderAmount(order.totalPaise)} · ${escapeHtml(method)}</small>
        <small>VORTEX commission ledger: ${formatOrderAmount(order.commissionPaise)} · delivery rider: ${escapeHtml(order.deliveryRiderName || "not assigned")}</small>
        <small>Cash handover: ${order.cashHandoverAt ? "reconciled at VORTEX Center" : (method === "COD" ? "awaiting VORTEX Center handover" : "not applicable")}</small>
        <small class="${paymentClass}">${escapeHtml(paymentStatus)}${reference}</small>
        <small>Delivery ETA: ${escapeHtml(orderEta(order))}</small>
        <ul class="order-items">${items}</ul>
        <small>${whatsapp}</small>
      </div>
      <div class="row-actions">${orderActionButtons(order)}</div>`;
    return row;
  }

  function renderFinance() {
    const sellerContainer = $("#owner-seller-finance");
    const riderContainer = $("#owner-rider-finance");
    const historyContainer = $("#owner-finance-history");
    sellerContainer.replaceChildren();
    riderContainer.replaceChildren();
    historyContainer.replaceChildren();
    $("#payroll-period").textContent = state.finance.periodMonth || "";

    if (!state.finance.sellers.length) empty(sellerContainer, "No approved seller accounts have a settlement balance yet.");
    state.finance.sellers.forEach((seller) => {
      const card = document.createElement("article");
      card.className = "finance-card";
      const balance = Number(seller.balancePaise) || 0;
      const payoutDisabled = balance <= 0;
      card.innerHTML = `
        <header>
          <div>
            <strong>${escapeHtml(seller.businessName)}</strong>
            <small>${escapeHtml(seller.collectionName)} · ${escapeHtml(seller.marketTier)} market · ${escapeHtml(seller.status)}</small>
          </div>
          <b class="finance-balance">${formatOrderAmount(balance)} payable</b>
        </header>
        <div class="finance-metrics">
          <span>Confirmed sales <b>${formatOrderAmount(seller.grossSalesPaise)}</b></span>
          <span>Returns <b>${formatOrderAmount(seller.returnedSalesPaise)}</b></span>
          <span>Commission <b>${formatOrderAmount(seller.commissionPaise)}</b></span>
          <span>Commission reversed <b>${formatOrderAmount(seller.commissionReversedPaise)}</b></span>
          <span>Already paid <b>${formatOrderAmount(seller.paidPaise)}</b></span>
          <span>Today sales <b>${formatOrderAmount(seller.todaySalesPaise)}</b></span>
          <span>Today commission <b>${formatOrderAmount(seller.todayCommissionPaise)}</b></span>
          <span>Payment awaiting verification <b>${formatOrderAmount(seller.pendingPaymentPaise)}</b></span>
          <span>COD cash outstanding <b>${formatOrderAmount(seller.cashWithRiderPaise)}</b></span>
        </div>
        <form class="finance-form seller-payout-form" data-seller-uid="${escapeHtml(seller.sellerUid)}">
          <label>Pay now (₹)<input name="amountRupees" type="number" min="0.01" max="${Math.max(0, balance) / 100}" step="0.01" value="${Math.max(0, balance) / 100}" required ${payoutDisabled ? "disabled" : ""}></label>
          <label>Method<select name="paymentMethod" ${payoutDisabled ? "disabled" : ""}><option>UPI</option><option>Bank transfer</option><option>Cash</option></select></label>
          <label>UTR / transaction reference<input name="reference" maxlength="100" ${payoutDisabled ? "disabled" : ""}></label>
          <label>Note (cash payouts require a note)<input name="note" maxlength="200" ${payoutDisabled ? "disabled" : ""}></label>
          <button type="submit" class="accept" ${payoutDisabled ? "disabled" : ""}>Record payout</button>
        </form>`;
      sellerContainer.append(card);
    });

    if (!state.finance.riders.length) empty(riderContainer, "Add a delivery rider to assign orders and manage monthly pay.");
    state.finance.riders.forEach((rider) => {
      const card = document.createElement("article");
      card.className = "finance-card";
      card.innerHTML = `
        <header>
          <div><strong>${escapeHtml(rider.name)}</strong><small>${escapeHtml(rider.phone)} · ${rider.active ? "active" : "inactive"}</small></div>
          <b class="finance-balance">${formatOrderAmount(rider.duePaise)} payroll due</b>
        </header>
        <div class="finance-metrics">
          <span>Monthly salary <b>${formatOrderAmount(rider.periodBaseSalaryPaise)}</b></span>
          <span>Bonus <b>${formatOrderAmount(rider.bonusPaise)}</b></span>
          <span>Advances <b>${formatOrderAmount(rider.advancePaise)}</b></span>
          <span>Deductions <b>${formatOrderAmount(rider.deductionPaise)}</b></span>
          <span>Paid this month <b>${formatOrderAmount(rider.paidPaise)}</b></span>
          <span>COD cash with rider <b>${formatOrderAmount(rider.cashWithRiderPaise)}</b></span>
        </div>
        <form class="finance-form rider-config-form" data-rider-id="${escapeHtml(rider.id)}">
          <label>Name<input name="name" maxlength="80" value="${escapeHtml(rider.name)}" required></label>
          <label>Phone<input name="phone" type="tel" inputmode="numeric" maxlength="10" pattern="[6-9][0-9]{9}" value="${escapeHtml(rider.phone)}" required></label>
          <label>Monthly salary (₹)<input name="monthlySalaryRupees" type="number" min="0" max="1000000" step="0.01" value="${(Number(rider.monthlySalaryPaise) || 0) / 100}" required></label>
          <label class="finance-check"><input name="active" type="checkbox" ${rider.active ? "checked" : ""}> Active for new deliveries</label>
          <button type="submit">Save rider</button>
        </form>
        <form class="finance-form rider-adjustment-form" data-rider-id="${escapeHtml(rider.id)}">
          <input type="hidden" name="periodMonth" value="${escapeHtml(state.finance.periodMonth)}">
          <label>Adjustment<select name="kind"><option value="advance">Advance</option><option value="deduction">Deduction</option><option value="bonus">Bonus</option></select></label>
          <label>Amount (₹)<input name="amountRupees" type="number" min="0.01" max="1000000" step="0.01" required></label>
          <label>Reason<input name="note" maxlength="200" minlength="3" required></label>
          <button type="submit">Add adjustment</button>
        </form>
        <form class="finance-form rider-payment-form" data-rider-id="${escapeHtml(rider.id)}">
          <input type="hidden" name="periodMonth" value="${escapeHtml(state.finance.periodMonth)}">
          <label>Pay salary (₹)<input name="amountRupees" type="number" min="0.01" max="${Math.max(0, Number(rider.duePaise) || 0) / 100}" step="0.01" required ${rider.duePaise <= 0 ? "disabled" : ""}></label>
          <label>Transfer / receipt reference<input name="reference" maxlength="100" required ${rider.duePaise <= 0 ? "disabled" : ""}></label>
          <button type="submit" class="accept" ${rider.duePaise <= 0 ? "disabled" : ""}>Record salary payment</button>
        </form>`;
      riderContainer.append(card);
    });

    const history = [
      ...state.finance.sellerPayouts.map((entry) => ({ ...entry, kind: "Seller payout", name: entry.businessName })),
      ...state.finance.riderPayments.map((entry) => ({ ...entry, kind: `Rider payroll · ${entry.periodMonth}`, name: entry.riderName })),
    ].sort((left, right) => Number(right.paidAt) - Number(left.paidAt));
    if (!history.length) empty(historyContainer, "No seller or rider payments have been recorded yet.");
    history.slice(0, 50).forEach((entry) => {
      const row = document.createElement("div");
      row.className = "finance-history-row";
      row.innerHTML = `<div><strong>${escapeHtml(entry.kind)} · ${escapeHtml(entry.name)}</strong><small>${escapeHtml(entry.paymentMethod || "Payroll")} · ${escapeHtml(entry.reference || "No reference")}</small></div><div><b>${formatOrderAmount(entry.amountPaise)}</b><small>${escapeHtml(new Date(Number(entry.paidAt)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))}</small></div>`;
      historyContainer.append(row);
    });
  }

  function tomorrowPackingList() {
    const deliveryDate = buldhanaDateKey(1);
    const orders = groupCheckoutOrders(state.orders).filter((order) => order.deliveryDate === deliveryDate);
    const stops = new Map();
    const itemTotals = new Map();
    orders.forEach((order) => {
      const address = String(order.dropAddress || "Buldhana 443001").trim();
      const stopKey = `${order.deliverySlot || "12 PM"}|${address.toLowerCase()}`;
      if (!stops.has(stopKey)) {
        stops.set(stopKey, { name: order.buyerName || order.buyerUsername, address, slot: order.deliverySlot || "12 PM" });
      }
      order.items.forEach((item) => {
        itemTotals.set(item.title, (itemTotals.get(item.title) || 0) + item.quantity);
      });
    });
    const lines = [
      `VORTEX Buldhana Packing List — ${deliveryDate}`,
      `Stops: ${stops.size} · Items: ${[...itemTotals.values()].reduce((total, count) => total + count, 0)}`,
      "",
      "ITEM TOTALS",
      ...(itemTotals.size ? [...itemTotals.entries()].map(([title, count]) => `- ${title} × ${count}`) : ["- No orders scheduled"]),
      "",
      "DELIVERY STOPS",
      ...(stops.size
        ? [...stops.values()].map((stop, index) => `${index + 1}. ${stop.slot} · ${stop.name} · ${stop.address}`)
        : ["- No stops scheduled"]),
    ];
    return { deliveryDate, orders, stops, itemTotals, text: lines.join("\n") };
  }

  function showTomorrowPackingList() {
    const summary = tomorrowPackingList();
    const container = $("#packing-list-print");
    container.replaceChildren();
    const heading = document.createElement("h2");
    heading.textContent = `VORTEX Buldhana Packing List — ${summary.deliveryDate}`;
    const totals = document.createElement("p");
    totals.textContent = `Stops: ${summary.stops.size} · Items: ${[...summary.itemTotals.values()].reduce((count, value) => count + value, 0)}`;
    const list = document.createElement("ul");
    const entries = summary.itemTotals.size ? [...summary.itemTotals.entries()] : [["No orders scheduled", 0]];
    entries.forEach(([title, count]) => {
      const item = document.createElement("li");
      item.textContent = count ? `${title} × ${count}` : title;
      list.append(item);
    });
    const stops = document.createElement("ul");
    summary.stops.forEach((stop) => {
      const item = document.createElement("li");
      item.textContent = `${stop.slot} · ${stop.name} · ${stop.address}`;
      stops.append(item);
    });
    container.append(heading, totals, document.createTextNode("Item totals"), list);
    if (summary.stops.size) container.append(document.createTextNode("Delivery stops"), stops);
    return summary;
  }

  async function refreshSellerAccess() {
    try {
      const result = await apiFetch("/api/vortex-owner/seller-access");
      const nextSellerState = {
        requests: Array.isArray(result.requests) ? result.requests : [],
        approved: Array.isArray(result.approved) ? result.approved : [],
        blocked: Array.isArray(result.blocked) ? result.blocked : [],
        sellerProfiles: Array.isArray(result.sellerProfiles) ? result.sellerProfiles : [],
        notifications: Array.isArray(result.notifications) ? result.notifications : [],
      };
      if (!state.sellerStateRendered
          || JSON.stringify(state.sellerState) !== JSON.stringify(nextSellerState)) {
        state.sellerState = nextSellerState;
        renderSellerAccess();
        state.sellerStateRendered = true;
      }
      $("#access-status").textContent =
        `${state.sellerState.requests.length} pending · ${state.sellerState.notifications.length} notification${state.sellerState.notifications.length === 1 ? "" : "s"}`;
    } catch (error) {
      $("#access-status").textContent = error.message;
    }
  }

  async function readSellerImage(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 256 * 1024) {
      throw new Error("Choose a JPEG, PNG or WebP image smaller than 256 KB.");
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        if (typeof reader.result !== "string") {
          reject(new Error("The selected seller image could not be read."));
          return;
        }
        resolve(reader.result);
      }, { once: true });
      reader.addEventListener("error", () => reject(new Error("The selected seller image could not be read.")), { once: true });
      reader.readAsDataURL(file);
    });
  }

  async function submitSellerProfile(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const status = $("#seller-onboard-status");
    const submit = $("#seller-onboard-submit");
    const fields = new FormData(form);
    const file = fields.get("image");
    submit.disabled = true;
    status.textContent = "Saving seller profile…";
    try {
      const imageData = await readSellerImage(file);
      await apiFetch("/api/vortex-owner/seller-profiles", {
        method: "POST",
        body: JSON.stringify({
          email: fields.get("email"),
          name: fields.get("name"),
          phone: fields.get("phone"),
          address: fields.get("address"),
          businessName: fields.get("businessName"),
          collectionName: fields.get("collectionName"),
          marketTier: fields.get("marketTier"),
          commissionRupees: fields.get("commissionRupees"),
          imageData,
        }),
      });
      form.reset();
      $("#seller-onboard-image-preview").hidden = true;
      closeModal("seller-onboard-modal");
      toast("Seller added. Approve their profile when you are ready.");
      await refreshSellerAccess();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  }

  async function resolveSellerProfile(profileId, action) {
    try {
      await apiFetch(
        `/api/vortex-owner/seller-profiles/${encodeURIComponent(profileId)}/${action}`,
        { method: "POST", body: "{}" },
      );
      toast(action === "approve" ? "Seller approved. They can sign in with the invited Google email." : "Seller profile blocked.");
      await refreshSellerAccess();
    } catch (error) {
      toast(error.message);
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
      const previousOrderIds = new Set(groupCheckoutOrders(state.orders).map((order) => order.id));
      const newOrders = state.ordersLoaded
        ? groupCheckoutOrders(result.orders).filter((order) => !previousOrderIds.has(order.id))
        : [];
      state.orders = result.orders;
      state.returnCandidates = Array.isArray(result.returnCandidates) ? result.returnCandidates : [];
      state.ordersLoaded = true;
      renderOrders();
      renderReturnCandidates();
      const count = groupCheckoutOrders(state.orders).length;
      status.textContent = `${count} active checkout${count === 1 ? "" : "s"}`;
      if (newOrders.length) {
        const order = newOrders[0];
        const itemNames = order.items.map((item) =>
          `${item.title}${item.quantity > 1 ? ` × ${item.quantity}` : ""}`).join(", ");
        const message = `${order.buyerName || order.buyerUsername || "A customer"}: ${itemNames} · ${orderEta(order)}`;
        toast(`New order: ${message}`);
        if ("Notification" in window && Notification.permission === "granted") {
          try {
            new Notification("New VORTEX order", {
              body: newOrders.length > 1 ? `${newOrders.length} new orders. ${message}` : message,
              tag: order.id,
            });
          } catch (error) {
            toast(`New order is listed, but the browser alert failed: ${error.message}`);
          }
        }
      }
    } catch (error) {
      status.textContent = `Could not refresh live orders: ${error.message}`;
    } finally {
      button.disabled = false;
      button.textContent = "Refresh";
    }
  }

  function renderContentReports() {
    const container = $("#content-reports");
    container.replaceChildren();
    if (!state.reports.length) {
      empty(container, "No pending safety reports.");
      return;
    }
    state.reports.forEach((report) => {
      const row = document.createElement("article");
      row.className = "report-row";
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(report.targetName || report.targetUsername || "VORTEX user")}</strong>
          <small>Reported by ${escapeHtml(report.reporterName || "VORTEX user")} · ${escapeHtml(report.reporterUid)}</small>
          <p>${escapeHtml(report.reason)}</p>
        </div>
        <div class="row-actions">
          <button type="button" class="block" data-report-action="restrict-seller" data-report-id="${escapeHtml(report.id)}">Restrict seller</button>
          <button type="button" data-report-action="dismiss" data-report-id="${escapeHtml(report.id)}">Dismiss</button>
        </div>`;
      container.append(row);
    });
  }

  async function refreshContentReports() {
    const status = $("#moderation-status");
    status.textContent = "Loading reports…";
    try {
      const result = await apiFetch("/api/vortex-owner/reports");
      state.reports = Array.isArray(result.reports) ? result.reports : [];
      renderContentReports();
      status.textContent = `${state.reports.length} pending report${state.reports.length === 1 ? "" : "s"}`;
    } catch (error) {
      status.textContent = `Could not load reports: ${error.message}`;
    }
  }

  async function resolveContentReport(reportId, action) {
    try {
      await apiFetch(`/api/vortex-owner/reports/${encodeURIComponent(reportId)}/${action}`, {
        method: "POST",
        body: "{}",
      });
      toast(action === "dismiss" ? "Report dismissed." : "Seller access restricted.");
      await refreshContentReports();
      await refreshSellerAccess();
    } catch (error) {
      toast(error.message);
    }
  }

  async function refreshOwnerData() {
    const refreshes = [
      refreshSellerAccess(),
      refreshContentReports(),
      refreshOrders(),
      refreshFinance(),
    ];
    if (state.isOwner) refreshes.push(refreshOwnerCatalog());
    await Promise.all(refreshes);
  }

  async function refreshFinance() {
    try {
      const result = await apiFetch("/api/vortex-owner/finance");
      state.finance = {
        periodMonth: result.periodMonth || "",
        sellers: Array.isArray(result.sellers) ? result.sellers : [],
        riders: Array.isArray(result.riders) ? result.riders : [],
        sellerPayouts: Array.isArray(result.sellerPayouts) ? result.sellerPayouts : [],
        riderPayments: Array.isArray(result.riderPayments) ? result.riderPayments : [],
      };
      renderFinance();
      renderOrders();
    } catch (error) {
      empty($("#owner-seller-finance"), `Could not load seller finance: ${error.message}`);
      empty($("#owner-rider-finance"), `Could not load delivery payroll: ${error.message}`);
    }
  }

  async function submitFinanceForm(form, path, successMessage) {
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const fields = new FormData(form);
      const payload = Object.fromEntries(fields.entries());
      if (fields.has("active")) payload.active = fields.get("active") === "on";
      await apiFetch(path, { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      toast(successMessage);
      await Promise.all([refreshFinance(), refreshOrders()]);
    } catch (error) {
      toast(error.message);
    } finally {
      submit.disabled = false;
    }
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

  function openBlockConfirm(requestId) {
    if (typeof requestId !== "string" || !/^seller-[a-f0-9]{32}$/.test(requestId)) {
      toast("This seller request is invalid. Refresh Delivery Desk and try again.");
      return;
    }
    state.pendingRequestId = requestId;
    const request = state.sellerState.requests.find((item) => item.id === requestId);
    $("#confirm-copy").textContent = request
      ? `Block seller access for ${request.name || request.username} (${request.userId})?`
      : "Block this seller access request?";
    $("#block-access").hidden = false;
    $("#block-access").textContent = "Confirm block";
    openModal("confirm-modal");
  }

  async function resolveRequest(action, requestId, triggerButton) {
    const selectedRequestId = requestId || state.pendingRequestId;
    if (!["confirm", "block"].includes(action)
        || !selectedRequestId || !/^seller-[a-f0-9]{32}$/.test(selectedRequestId)) {
      toast("Select a pending seller request before continuing.");
      return;
    }
    const button = triggerButton || $("#block-access");
    const originalText = button.textContent;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = action === "confirm" ? "Approving…" : "Blocking…";
    $("#access-status").textContent = action === "confirm"
      ? "Approving seller request…"
      : "Blocking seller request…";
    try {
      const result = await apiFetch(
        `/api/vortex-owner/seller-access/requests/${selectedRequestId}/${action}`,
        { method: "POST", body: "{}" },
      );
      const expectedStatus = action === "confirm" ? "approved" : "blocked";
      if (result.status !== expectedStatus || typeof result.userId !== "string") {
        throw new Error("The server did not confirm the seller request update. Refresh Delivery Desk and retry.");
      }
      state.pendingRequestId = "";
      if (action === "block") closeModal("confirm-modal");
      toast(action === "confirm" ? "Seller approved. Their V-Shop panel is now enabled." : "Seller request blocked.");
      await refreshSellerAccess();
    } catch (error) {
      console.error("Could not resolve seller-access request.", error);
      $("#access-status").textContent = `Seller request update failed: ${error.message}`;
      toast(error.message);
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      button.textContent = originalText;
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
    try {
      let body = {};
      if (action === "verify-payment") {
        const reference = button.closest(".order-row")?.querySelector("[data-payment-reference]")?.value.trim();
        if (!reference) throw new Error("Enter the UPI reference you verified in your bank account.");
        body = { reference };
      } else if (action === "cash-handover") {
        if (!window.confirm(`Confirm that ${formatOrderAmount(button.dataset.totalPaise)} COD cash was received at the VORTEX Center?`)) return;
        body = { amountPaise: Number(button.dataset.totalPaise) };
      }
      const result = await apiFetch(
        `/api/vortex-owner/orders/${orderId}/${action}`,
        { method: "POST", body: JSON.stringify(body) },
      );
      const deliveryUpdates = [];
      if (!["verify-payment", "cash-handover"].includes(action)
        && realtime && state.ownerUid && result.buyerUid && result.buyerUid !== state.ownerUid) {
        try {
          const conversationId = await realtime.ensureConversation(state.ownerUid, result.buyerUid);
          await realtime.sendMessage(state.ownerUid, conversationId, result.message);
        } catch (error) {
          deliveryUpdates.push(`Direct message was not sent: ${error.message}`);
        }
        try {
          await realtime.sendNotification(state.ownerUid, result.buyerUid, {
            id: `${result.orderId}-${result.status}-${Date.now()}`,
            actionType: "shop_order_status",
            actionText: `VORTEX order ${result.status.toLowerCase()}`,
            senderUsername: "adityaking.000001",
            senderName: "VORTEX Owner",
            detail: `${result.eta} · ${formatOrderAmount(result.totalPaise)} · ${result.paymentStatus}`,
            targetType: "shop_order",
            targetId: result.orderId,
            createdAt: new Date().toISOString(),
          });
        } catch (error) {
          deliveryUpdates.push(`In-app notification could not sync: ${error.message}`);
        }
      }
      await Promise.all([refreshOrders(), refreshFinance()]);
      const label = {
        accept: "accepted",
        reject: "rejected",
        packed: "marked packed",
        "out-for-delivery": "marked out for delivery",
        delivered: "marked delivered",
        return: "marked returned to the VORTEX Center",
        "verify-payment": "UPI payment verified",
        "cash-handover": "COD cash reconciled at the VORTEX Center",
      }[action] || "updated";
      toast(`Order ${label}.${deliveryUpdates.length ? ` ${deliveryUpdates.join(" ")}` : ""}`);
    } catch (error) {
      toast(error.message);
    }
  }

  function bindEvents() {
    $("#request-button").addEventListener("click", requestSellerAccess);
    $("#owner-add-toggle").addEventListener("click", () => {
      $("#seller-onboard-status").textContent = "";
      $("#seller-onboard-form").reset();
      $("#seller-onboard-image-preview").hidden = true;
      openModal("seller-onboard-modal");
    });
    $("#seller-onboard-form").addEventListener("submit", (event) => void submitSellerProfile(event));
    $("#seller-onboard-form").elements.image.addEventListener("change", async (event) => {
      const image = $("#seller-onboard-image-preview");
      const file = event.currentTarget.files[0];
      if (!file) {
        image.hidden = true;
        return;
      }
      try {
        image.src = await readSellerImage(file);
        image.hidden = false;
        $("#seller-onboard-status").textContent = "";
      } catch (error) {
        event.currentTarget.value = "";
        image.hidden = true;
        $("#seller-onboard-status").textContent = error.message;
      }
    });
    $("#refresh-owner-catalog").addEventListener("click", () => void refreshOwnerCatalog(true));
    $("#refresh-orders").addEventListener("click", refreshOrders);
    $("#refresh-owner-finance").addEventListener("click", refreshFinance);
    $("#rider-create-form").addEventListener("submit", (event) => {
      event.preventDefault();
      void submitFinanceForm(event.currentTarget, "/api/vortex-owner/riders", "Delivery rider added.");
    });
    $("#enable-order-alerts").addEventListener("click", async () => {
      if (!("Notification" in window)) {
        toast("Browser notifications are not supported here. Keep this page open to see in-app order alerts.");
        return;
      }
      try {
        const permission = await Notification.requestPermission();
        toast(permission === "granted"
          ? "Order alerts enabled. Keep this page open to receive them."
          : "Order alerts were not enabled. Check this page for incoming orders.");
      } catch (error) {
        toast(`Could not enable browser order alerts: ${error.message}`);
      }
    });
    $("#order-filters").addEventListener("click", (event) => {
      const filterButton = event.target instanceof Element
        ? event.target.closest("[data-order-filter]") : null;
      if (!filterButton) return;
      state.orderFilter = filterButton.dataset.orderFilter;
      $("#order-filters").querySelectorAll("[data-order-filter]").forEach((button) => {
        button.setAttribute("aria-pressed", String(button === filterButton));
      });
      renderOrders();
    });
    $("#copy-tomorrow-packing-list").addEventListener("click", async () => {
      try {
        const summary = tomorrowPackingList();
        await navigator.clipboard.writeText(summary.text);
        toast("Tomorrow's packing list copied.");
      } catch (error) {
        toast(`Could not copy tomorrow's packing list: ${error.message}`);
      }
    });
    $("#print-tomorrow-packing-list").addEventListener("click", () => {
      showTomorrowPackingList();
      $("#packing-list-print").hidden = false;
      window.print();
      $("#packing-list-print").hidden = true;
    });
    $("#refresh-reports").addEventListener("click", () => void refreshContentReports());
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
      if (!target.closest("#owner-add-actions")) {
        $("#owner-add-menu").hidden = true;
        $("#owner-add-toggle").setAttribute("aria-expanded", "false");
      }
      const close = target.closest("[data-close]");
      if (close) closeModal(close.dataset.close);
      const ownerProfile = target.closest("[data-owner-profile-action]");
      if (ownerProfile) {
        void resolveSellerProfile(ownerProfile.dataset.ownerProfileId, ownerProfile.dataset.ownerProfileAction);
      }
      const block = target.closest("[data-block-seller]");
      if (block) void setSellerBlock(block.dataset.blockSeller, true);
      const unblock = target.closest("[data-unblock-seller]");
      if (unblock) void setSellerBlock(unblock.dataset.unblockSeller, false);
      const report = target.closest("[data-report-action]");
      if (report) void resolveContentReport(report.dataset.reportId, report.dataset.reportAction);
      const order = target.closest("[data-order-action]");
      if (order) void resolveOrder(order);
      const assignRider = target.closest("[data-assign-rider]");
      if (assignRider) {
        const riderId = assignRider.closest(".order-row")?.querySelector("[data-rider-select]")?.value;
        if (!riderId) {
          toast("Choose an active delivery rider first.");
          return;
        }
        void apiFetch(`/api/vortex-owner/orders/${assignRider.dataset.assignRider}/assign-rider`, {
          method: "POST",
          body: JSON.stringify({ riderId }),
        }).then(async () => {
          toast("Delivery rider assigned.");
          await Promise.all([refreshOrders(), refreshFinance()]);
        }).catch((error) => toast(error.message));
      }
    });
    document.addEventListener("submit", (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      event.preventDefault();
      if (form.matches(".seller-payout-form")) {
        void submitFinanceForm(form, "/api/vortex-owner/seller-payouts", "Seller payout recorded.");
      } else if (form.matches(".rider-config-form")) {
        void submitFinanceForm(
          form,
          `/api/vortex-owner/riders/${encodeURIComponent(form.dataset.riderId)}`,
          "Delivery rider details saved.",
        );
      } else if (form.matches(".rider-adjustment-form")) {
        void submitFinanceForm(
          form,
          `/api/vortex-owner/riders/${encodeURIComponent(form.dataset.riderId)}/adjustments`,
          "Payroll adjustment recorded.",
        );
      } else if (form.matches(".rider-payment-form")) {
        void submitFinanceForm(
          form,
          `/api/vortex-owner/riders/${encodeURIComponent(form.dataset.riderId)}/payments`,
          "Rider payroll payment recorded.",
        );
      } else {
        event.preventDefault();
      }
    });
  }

  async function initialize() {
    bindEvents();
    await initializeAuth();
    window.setInterval(() => {
      if (state.isOwner) void refreshOwnerData();
    }, 15000);
  }

  void initialize();
})();
