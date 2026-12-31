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
    sellerState: { requests: [], approved: [], blocked: [], sellerProfiles: [], notifications: [] },
    reports: [],
    orders: [],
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
      group.items.push({ title: order.title, quantity: Number(order.quantity) || 1 });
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
    return actions.map(([action, label, style]) => `
      <button type="button" class="${style}" data-order-action="${action}"
        data-order-id="${escapeHtml(order.id)}" data-buyer-uid="${escapeHtml(order.buyerUid)}"
        data-buyer-username="${escapeHtml(order.buyerUsername)}">${label}</button>`).join("");
    const returns = order.items
      .filter((item) => item.status === "Delivered")
      .map((item) => `
        <button type="button" class="block" data-order-action="return"
          data-order-id="${escapeHtml(item.orderId)}" data-buyer-uid="${escapeHtml(order.buyerUid)}"
          data-buyer-username="${escapeHtml(order.buyerUsername)}">Mark returned · ${escapeHtml(item.title)}</button>`)
      .join("");
    return buttons + returns;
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
        <small>VORTEX commission ledger: ${formatOrderAmount(order.commissionPaise)} · manual COD settlement</small>
        <small class="${paymentClass}">${escapeHtml(paymentStatus)}${reference}</small>
        <small>Delivery ETA: ${escapeHtml(orderEta(order))}</small>
        <ul class="order-items">${items}</ul>
        <small>${whatsapp}</small>
      </div>
      <div class="row-actions">${orderActionButtons(order)}</div>`;
    return row;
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
      state.sellerState = {
        requests: Array.isArray(result.requests) ? result.requests : [],
        approved: Array.isArray(result.approved) ? result.approved : [],
        blocked: Array.isArray(result.blocked) ? result.blocked : [],
        sellerProfiles: Array.isArray(result.sellerProfiles) ? result.sellerProfiles : [],
        notifications: Array.isArray(result.notifications) ? result.notifications : [],
      };
      renderSellerAccess();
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
      state.ordersLoaded = true;
      renderOrders();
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
    const refreshes = [refreshSellerAccess(), refreshContentReports(), refreshOrders()];
    if (state.isOwner) refreshes.push(refreshOwnerCatalog());
    await Promise.all(refreshes);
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
    try {
      const result = await apiFetch(
        `/api/vortex-owner/orders/${orderId}/${action}`,
        { method: "POST", body: "{}" },
      );
      const deliveryUpdates = [];
      if (realtime && state.ownerUid && result.buyerUid && result.buyerUid !== state.ownerUid) {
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
      await refreshOrders();
      const label = {
        accept: "accepted",
        reject: "rejected",
        packed: "marked packed",
        "out-for-delivery": "marked out for delivery",
        delivered: "marked delivered",
        return: "marked returned to the VORTEX Center",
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
      const confirm = target.closest("[data-confirm-request]");
      if (confirm) openConfirm(confirm.dataset.confirmRequest);
      const block = target.closest("[data-block-seller]");
      if (block) void setSellerBlock(block.dataset.blockSeller, true);
      const unblock = target.closest("[data-unblock-seller]");
      if (unblock) void setSellerBlock(unblock.dataset.unblockSeller, false);
      const report = target.closest("[data-report-action]");
      if (report) void resolveContentReport(report.dataset.reportId, report.dataset.reportAction);
      const order = target.closest("[data-order-action]");
      if (order) void resolveOrder(order);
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
