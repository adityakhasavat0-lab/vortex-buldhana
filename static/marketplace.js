(() => {
  "use strict";

  const categories = ["All", "Kirana & Daily", "Electronics", "Fashion", "Homemade", "Second-Hand"];
  const state = {
    products: [],
    category: "All",
    marketTier: "",
    query: "",
    sort: "newest",
    cart: readJson("vortex.marketplace.cart", []),
    wishlist: readJson("vortex.marketplace.wishlist", []),
    reviews: readJson("vortex.marketplace.reviews", {}),
    config: {
      city: "Buldhana",
      pinCode: "443001",
      deliveryFeePaise: 1500,
      freeDeliveryThresholdPaise: 19900,
    },
    firebaseUser: null,
    role: "user",
    approvedSeller: false,
    accountSession: null,
  };

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const auth = window.VortexFirebaseAuth;
  let phoneVerificationId = "";
  let nativeApiBaseUrlPromise;

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function formatCurrency(paise) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(paise / 100);
  }

  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => node.classList.remove("show"), 3200);
  }

  function openModal(id) {
    $(`#${id}`).hidden = false;
  }

  function closeModal(id) {
    $(`#${id}`).hidden = true;
  }

  function normalizeUsername(value) {
    const normalized = String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9._]/g, "")
      .slice(0, 30);
    return normalized.length >= 3 ? normalized : "vortex.user";
  }

  function userDisplayName() {
    return state.firebaseUser?.displayName
      || state.firebaseUser?.email?.split("@")[0]
      || state.firebaseUser?.phoneNumber
      || "Vortex user";
  }

  function isSeller() {
    return state.role === "admin"
      || (state.role === "approved_seller" && state.approvedSeller);
  }

  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (state.firebaseUser) {
      const token = await auth.getIdToken();
      headers.set("Authorization", `Bearer ${token}`);
    }
    let requestUrl = path;
    if (window.Capacitor?.isNativePlatform?.() === true) {
      if (!nativeApiBaseUrlPromise) {
        nativeApiBaseUrlPromise = fetch("/vortex-config.json", { cache: "no-store" })
          .then(async (configResponse) => {
            if (!configResponse.ok) {
              throw new Error(`VORTEX API config could not be loaded (${configResponse.status}).`);
            }
            const config = await configResponse.json();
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
      requestUrl = new URL(path, await nativeApiBaseUrlPromise).href;
    }
    const response = await fetch(requestUrl, { ...options, headers, cache: "no-store" });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error(`Vortex server returned invalid JSON (${response.status}).`);
    }
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
    return result;
  }

  async function syncAccountSession() {
    if (!state.firebaseUser) return;
    const installKey = localStorage.getItem("vortex.marketplace.install-key")
      || crypto.randomUUID().replaceAll("-", "").toLowerCase();
    const deviceKey = localStorage.getItem("vortex.marketplace.device-key")
      || crypto.randomUUID().replaceAll("-", "").toLowerCase();
    localStorage.setItem("vortex.marketplace.install-key", installKey);
    localStorage.setItem("vortex.marketplace.device-key", deviceKey);
    const result = await apiFetch("/api/account/session", {
      method: "POST",
      body: JSON.stringify({
        installKey,
        deviceKey,
        deviceName: "Vortex Marketplace",
        profile: {
          displayName: userDisplayName(),
          username: normalizeUsername(state.firebaseUser?.email?.split("@")[0] || userDisplayName()),
          bio: "",
          avatar: "",
        },
      }),
    });
    state.accountSession = result;
    state.role = result.role;
    state.approvedSeller = result.isApprovedSeller;
    $("#account-button").textContent = userDisplayName();
    $("#admin-button").hidden = state.role !== "admin";
    $("#seller-button").hidden = !isSeller();
  }

  async function initializeAuth() {
    if (!auth) {
      $("#auth-status").textContent = "Firebase authentication is unavailable.";
      return;
    }
    await auth.observeAuth(async (user) => {
      state.firebaseUser = user;
      if (user) {
        try {
          await syncAccountSession();
        } catch (error) {
          toast(error.message);
        }
      } else {
        state.role = "user";
        state.approvedSeller = false;
        state.accountSession = null;
        $("#account-button").textContent = "Sign in";
        $("#admin-button").hidden = true;
        $("#seller-button").hidden = true;
      }
    });
  }

  async function loadConfig() {
    try {
      state.config = await apiFetch("/api/shop/config");
    } catch {
      state.config = {
        city: "Buldhana",
        pinCode: "443001",
        deliveryFeePaise: 1500,
        freeDeliveryThresholdPaise: 19900,
      };
    }
  }

  async function loadProducts() {
    const params = new URLSearchParams({ limit: "48", offset: "0" });
    if (state.category !== "All") params.set("category", state.category);
    if (state.marketTier) params.set("marketTier", state.marketTier);
    if (state.query) params.set("q", state.query);
    const result = await apiFetch(`/api/shop/products?${params}`);
    if (!result.products) throw new Error(result.error || "Products could not be loaded.");
    state.products = result.products;
    renderProducts();
  }

  function productImage(product) {
    return product.imageData || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400'%3E%3Crect width='400' height='400' fill='%23211f2b'/%3E%3Ctext x='50%25' y='50%25' fill='%23aaa' text-anchor='middle' dominant-baseline='middle'%3EVortex%3C/text%3E%3C/svg%3E";
  }

  function renderProducts() {
    const products = [...state.products];
    products.sort((a, b) => {
      if (state.sort === "price-low") return a.pricePaise - b.pricePaise;
      if (state.sort === "price-high") return b.pricePaise - a.pricePaise;
      return b.createdAt - a.createdAt;
    });
    $("#result-count").textContent = `${products.length} product${products.length === 1 ? "" : "s"}`;
    $("#active-filter").textContent = state.category === "All" ? "" : ` · ${state.category}`;
    const catalog = $("#catalog");
    catalog.replaceChildren();
    if (!products.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "No products match this search.";
      catalog.append(empty);
      return;
    }
    products.forEach((product) => {
      const card = document.createElement("article");
      card.className = "product-card";
      const wished = state.wishlist.includes(product.id);
      card.innerHTML = `
        <div class="product-image">
          <img src="${productImage(product)}" alt="${escapeHtml(product.title)}">
          <span class="market-badge ${product.marketTier}">${product.marketTier === "premium" ? "Premium" : "Local"}</span>
          <button class="wishlist-toggle ${wished ? "active" : ""}" type="button" data-wishlist="${product.id}" aria-label="Toggle wishlist">♥</button>
        </div>
        <div class="product-copy">
          <h3>${escapeHtml(product.title)}</h3>
          <p>${escapeHtml(product.category)} · ${escapeHtml(product.sellerName)}</p>
          <strong class="product-price">${formatCurrency(product.pricePaise)}</strong>
          <div class="product-actions">
            <button type="button" data-detail="${product.id}">View details</button>
            <button type="button" class="secondary" data-cart="${product.id}">Add to cart</button>
          </div>
        </div>`;
      catalog.append(card);
    });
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

  function renderCategories() {
    const nav = $("#category-nav");
    nav.replaceChildren();
    categories.forEach((category) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = category;
      button.classList.toggle("active", state.category === category);
      button.addEventListener("click", () => {
        state.category = category;
        renderCategories();
        void loadProducts();
      });
      nav.append(button);
    });
  }

  function updateCounts() {
    $("#cart-count").textContent = state.cart.length;
    $("#wishlist-count").textContent = state.wishlist.length;
  }

  function toggleWishlist(productId) {
    state.wishlist = state.wishlist.includes(productId)
      ? state.wishlist.filter((id) => id !== productId)
      : [...state.wishlist, productId];
    writeJson("vortex.marketplace.wishlist", state.wishlist);
    updateCounts();
    renderProducts();
    renderWishlist();
  }

  function addToCart(productId) {
    if (!state.cart.includes(productId)) state.cart.push(productId);
    writeJson("vortex.marketplace.cart", state.cart);
    updateCounts();
    renderCart();
    toast("Added to cart.");
  }

  function cartProducts() {
    return state.cart.map((id) => state.products.find((product) => product.id === id)).filter(Boolean);
  }

  function cartTotal() {
    const subtotal = cartProducts().reduce((total, product) => total + product.pricePaise, 0);
    const deliveryFee = subtotal > 0 && subtotal < state.config.freeDeliveryThresholdPaise
      ? state.config.deliveryFeePaise : 0;
    return subtotal + deliveryFee;
  }

  function renderCart() {
    const container = $("#cart-items");
    container.replaceChildren();
    const products = cartProducts();
    if (!products.length) {
      container.textContent = "Your cart is empty.";
    }
    products.forEach((product) => {
      const item = document.createElement("div");
      item.className = "cart-item";
      item.innerHTML = `
        <img src="${productImage(product)}" alt="">
        <div><strong>${escapeHtml(product.title)}</strong><small>${formatCurrency(product.pricePaise)} + delivery</small></div>
        <button type="button" data-remove-cart="${product.id}">Remove</button>`;
      container.append(item);
    });
    $("#cart-subtotal").textContent = formatCurrency(cartTotal());
    updateCounts();
  }

  function renderWishlist() {
    const container = $("#wishlist-items");
    container.replaceChildren();
    const products = state.wishlist
      .map((id) => state.products.find((product) => product.id === id))
      .filter(Boolean);
    if (!products.length) container.textContent = "Your wishlist is empty.";
    products.forEach((product) => {
      const item = document.createElement("div");
      item.className = "wishlist-item";
      item.innerHTML = `
        <img src="${productImage(product)}" alt="">
        <div><strong>${escapeHtml(product.title)}</strong><small>${formatCurrency(product.pricePaise)}</small></div>
        <button type="button" data-wishlist="${product.id}">Remove</button>`;
      container.append(item);
    });
  }

  function showProductDetail(productId) {
    const product = state.products.find((item) => item.id === productId);
    if (!product) return;
    const reviews = state.reviews[productId] || [];
    const detail = $("#product-detail");
    detail.innerHTML = `
      <div class="detail-grid">
        <img src="${productImage(product)}" alt="${escapeHtml(product.title)}">
        <div>
          <span class="market-badge ${product.marketTier}">${product.marketTier === "premium" ? "Premium Market" : "Local Market"}</span>
          <h2>${escapeHtml(product.title)}</h2>
          <strong class="product-price">${formatCurrency(product.pricePaise)}</strong>
          <p>${escapeHtml(product.description || "No description provided.")}</p>
          <p>${escapeHtml(product.category)} · Sold by ${escapeHtml(product.sellerName)}</p>
          <div class="detail-actions">
            <button type="button" class="primary" data-cart="${product.id}">Add to cart</button>
            <button type="button" data-wishlist="${product.id}">Wishlist</button>
          </div>
          <div class="reviews">
            <h3>Reviews</h3>
            ${reviews.length ? reviews.map((review) => `<div class="review"><strong>${review.rating}/5 · ${escapeHtml(review.name)}</strong><small>${escapeHtml(review.text)}</small></div>`).join("") : "<small>No reviews yet.</small>"}
            <form id="review-form">
              <label>Rating<select name="rating"><option>5</option><option>4</option><option>3</option><option>2</option><option>1</option></select></label>
              <label>Review<textarea name="text" maxlength="300" required></textarea></label>
              <button type="submit">Submit review</button>
            </form>
          </div>
        </div>
      </div>`;
    detail.querySelector("#review-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const review = {
        rating: Number(data.get("rating")),
        text: data.get("text").trim(),
        name: state.firebaseUser ? userDisplayName() : "Guest",
      };
      state.reviews[productId] = [...(state.reviews[productId] || []), review];
      writeJson("vortex.marketplace.reviews", state.reviews);
      showProductDetail(productId);
    });
    openModal("product-modal");
  }

  async function startCheckout() {
    if (!state.cart.length) {
      toast("Your cart is empty.");
      return;
    }
    if (!state.firebaseUser) {
      closeModal("cart-drawer");
      openModal("auth-modal");
      return;
    }
    $("#checkout-total").textContent = formatCurrency(cartTotal());
    closeModal("cart-drawer");
    openModal("checkout-modal");
  }

  async function submitCheckout(event) {
    event.preventDefault();
    const status = $("#checkout-status");
    status.textContent = "Processing…";
    const paymentMethod = $("#payment-method").value;
    const payload = {
      productIds: state.cart,
      buyerUsername: normalizeUsername(state.firebaseUser?.email?.split("@")[0] || userDisplayName()),
      dropAddress: $("#checkout-address").value.trim(),
      dropCity: $("#checkout-city").value,
      dropPin: $("#checkout-pin").value,
      paymentMethod,
    };
    try {
      if (paymentMethod === "RAZORPAY") {
        const payment = await apiFetch("/api/marketplace/payment/order", {
          method: "POST",
          body: JSON.stringify({ productIds: state.cart }),
        });
        if (!window.Razorpay) throw new Error("Razorpay Checkout could not load.");
        const checkout = new window.Razorpay({
          key: payment.keyId,
          amount: payment.amountPaise,
          currency: payment.currency,
          order_id: payment.orderId,
          name: "Vortex Marketplace",
          description: "Buldhana marketplace checkout",
          prefill: {
            name: userDisplayName(),
            email: state.firebaseUser?.email || "",
            contact: state.firebaseUser?.phoneNumber || "",
          },
          handler: async (response) => {
            try {
              const result = await apiFetch("/api/marketplace/checkout", {
                method: "POST",
                body: JSON.stringify({
                  ...payload,
                  razorpayOrderId: response.razorpay_order_id,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpaySignature: response.razorpay_signature,
                }),
              });
              completeCheckout(result.orders);
            } catch (error) {
              status.textContent = error.message;
            }
          },
          modal: {
            ondismiss: () => {
              status.textContent = "Payment cancelled. Your cart is still saved.";
            },
          },
        });
        checkout.open();
        return;
      }
      const result = await apiFetch("/api/marketplace/checkout", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      completeCheckout(result.orders);
    } catch (error) {
      status.textContent = error.message;
    }
  }

  function completeCheckout(orders) {
    state.cart = [];
    writeJson("vortex.marketplace.cart", state.cart);
    renderCart();
    closeModal("checkout-modal");
    toast(`${orders.length} order${orders.length === 1 ? "" : "s"} placed.`);
  }

  async function loadOrders() {
    if (!state.firebaseUser) {
      openModal("auth-modal");
      return;
    }
    const result = await apiFetch("/api/shop/dashboard");
    const container = $("#order-list");
    container.replaceChildren();
    if (!result.orders.length) container.textContent = "No orders yet.";
    result.orders.forEach((order) => {
      const item = document.createElement("div");
      item.className = "order-item";
      item.innerHTML = `<div><strong>${escapeHtml(order.title)}</strong><small>${escapeHtml(order.status)} · ${escapeHtml(order.paymentMethod)}</small></div><strong>${formatCurrency(order.totalPaise)}</strong>`;
      container.append(item);
    });
    openModal("orders-modal");
  }

  async function loadSellerDashboard() {
    if (!state.firebaseUser) {
      openModal("auth-modal");
      return;
    }
    openModal("seller-modal");
    const status = $("#seller-role-status");
    if (!isSeller()) {
      status.textContent = "Approved seller access is required.";
      $("#seller-form").hidden = true;
      return;
    }
    status.textContent = state.role === "admin" ? "Admin seller access" : "Approved seller";
    $("#seller-form").hidden = false;
    const result = await apiFetch("/api/shop/dashboard");
    const container = $("#seller-products");
    container.replaceChildren();
    result.products.forEach((product) => {
      const item = document.createElement("div");
      item.className = "seller-item";
      item.innerHTML = `<img src="${productImage(product)}" alt=""><div><strong>${escapeHtml(product.title)}</strong><small>${formatCurrency(product.pricePaise)}</small></div><button type="button" data-delete-product="${product.id}">Delete</button>`;
      container.append(item);
    });
  }

  async function publishProduct(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("image");
    const status = $("#seller-status");
    status.textContent = "Publishing…";
    try {
      const imageData = await fileToDataUrl(file);
      await apiFetch("/api/shop/products", {
        method: "POST",
        body: JSON.stringify({
          sellerUsername: normalizeUsername(state.firebaseUser?.email?.split("@")[0] || userDisplayName()),
          title: data.get("title"),
          pricePaise: Number(data.get("price")) * 100,
          category: data.get("category"),
          marketTier: data.get("marketTier"),
          description: data.get("description"),
          pickupAddress: data.get("pickupAddress"),
          pickupPin: data.get("pickupPin"),
          sellerPhone: data.get("sellerPhone"),
          imageData,
        }),
      });
      form.reset();
      status.textContent = "Product published.";
      await loadSellerDashboard();
      await loadProducts();
    } catch (error) {
      status.textContent = error.message;
    }
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function deleteProduct(productId) {
    await apiFetch(`/api/shop/products/${productId}`, { method: "DELETE" });
    toast("Product deleted.");
    await loadSellerDashboard();
    await loadProducts();
  }

  async function loadAdminUsers() {
    if (!state.firebaseUser) {
      openModal("auth-modal");
      return;
    }
    openModal("admin-modal");
    try {
      const result = await apiFetch("/api/admin/users");
      const container = $("#admin-users");
      container.replaceChildren();
      result.users.forEach((user) => {
        const row = document.createElement("div");
        row.className = "admin-user";
        row.innerHTML = `
          <div><strong>${escapeHtml(user.name || user.username || user.uid)}</strong><small>${escapeHtml(user.uid)}</small></div>
          <select aria-label="Role">
            <option value="user">user</option>
            <option value="approved_seller">approved_seller</option>
            <option value="admin">admin</option>
          </select>
          <label><input type="checkbox"> Approved seller</label>`;
        row.querySelector("select").value = user.role;
        row.querySelector("input").checked = user.isApprovedSeller;
        row.querySelector("select").addEventListener("change", () => updateAdminRole(user.uid, row));
        row.querySelector("input").addEventListener("change", () => updateAdminRole(user.uid, row));
        container.append(row);
      });
    } catch (error) {
      $("#admin-status").textContent = error.message;
    }
  }

  async function updateAdminRole(uid, row) {
    const role = row.querySelector("select").value;
    const isApprovedSeller = row.querySelector("input").checked;
    try {
      await apiFetch(`/api/admin/users/${uid}/role`, {
        method: "POST",
        body: JSON.stringify({ role, isApprovedSeller }),
      });
      $("#admin-status").textContent = "Role updated.";
    } catch (error) {
      $("#admin-status").textContent = error.message;
    }
  }

  function bindEvents() {
    $("#search-form").addEventListener("submit", (event) => {
      event.preventDefault();
      state.query = $("#search-input").value.trim();
      void loadProducts();
    });
    $("#market-filter").addEventListener("change", (event) => {
      state.marketTier = event.target.value;
      void loadProducts();
    });
    $("#sort-filter").addEventListener("change", (event) => {
      state.sort = event.target.value;
      renderProducts();
    });
    $("#cart-button").addEventListener("click", () => {
      renderCart();
      openModal("cart-drawer");
    });
    $("#wishlist-button").addEventListener("click", () => {
      renderWishlist();
      openModal("wishlist-drawer");
    });
    $("#account-button").addEventListener("click", () => {
      if (!state.firebaseUser) openModal("auth-modal");
      else $("#account-menu").hidden = !$("#account-menu").hidden;
    });
    $("#checkout-button").addEventListener("click", startCheckout);
    $("#checkout-form").addEventListener("submit", submitCheckout);
    $("#seller-form").addEventListener("submit", publishProduct);
    $("#orders-button").addEventListener("click", loadOrders);
    $("#seller-button").addEventListener("click", loadSellerDashboard);
    $("#admin-button").addEventListener("click", loadAdminUsers);
    $("#sign-out-button").addEventListener("click", async () => {
      await auth.signOutCurrentUser();
      $("#account-menu").hidden = true;
    });
    $("#google-sign-in").addEventListener("click", async () => {
      try {
        await auth.signInGoogle();
        closeModal("auth-modal");
      } catch (error) {
        $("#auth-status").textContent = error.message;
      }
    });
    $("#phone-code-button").addEventListener("click", async () => {
      try {
        const result = await auth.requestPhoneCode($("#phone-number").value.trim());
        phoneVerificationId = result.verificationId;
        $("#phone-code-label").hidden = false;
        $("#phone-confirm-button").hidden = false;
        $("#auth-status").textContent = "OTP sent.";
      } catch (error) {
        $("#auth-status").textContent = error.message;
      }
    });
    $("#phone-confirm-button").addEventListener("click", async () => {
      try {
        await auth.confirmPhoneCode(phoneVerificationId, $("#phone-code").value.trim());
        closeModal("auth-modal");
      } catch (error) {
        $("#auth-status").textContent = error.message;
      }
    });
    document.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const close = target.closest("[data-close]");
      if (close) closeModal(close.dataset.close);
      const detail = target.closest("[data-detail]");
      if (detail) showProductDetail(detail.dataset.detail);
      const cart = target.closest("[data-cart]");
      if (cart) addToCart(cart.dataset.cart);
      const wish = target.closest("[data-wishlist]");
      if (wish) toggleWishlist(wish.dataset.wishlist);
      const remove = target.closest("[data-remove-cart]");
      if (remove) {
        state.cart = state.cart.filter((id) => id !== remove.dataset.removeCart);
        writeJson("vortex.marketplace.cart", state.cart);
        renderCart();
      }
      const deleteButton = target.closest("[data-delete-product]");
      if (deleteButton) void deleteProduct(deleteButton.dataset.deleteProduct);
    });
  }

  async function initialize() {
    renderCategories();
    bindEvents();
    await loadConfig();
    try {
      const paymentConfig = await apiFetch("/api/marketplace/payment/config");
      $("#payment-razorpay-option").hidden = paymentConfig.razorpayAvailable !== true;
    } catch (error) {
      $("#payment-razorpay-option").hidden = true;
      console.error("Razorpay is unavailable because payment configuration could not be checked.", error);
    }
    await initializeAuth();
    try {
      await loadProducts();
    } catch (error) {
      $("#catalog").innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    }
    renderCart();
    renderWishlist();
    updateCounts();
    const categorySelect = $("#seller-form select[name='category']");
    categories.slice(1).forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      categorySelect.append(option);
    });
  }

  void initialize();
})();
