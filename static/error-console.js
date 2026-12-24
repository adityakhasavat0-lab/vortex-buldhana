(() => {
  "use strict";

  const storageKey = "vortex.diagnostics.v1";
  const resolvedStorageKey = "vortex.diagnostics.resolved.v1";
  const reviewedRemoteStorageKey = "vortex.diagnostics.reviewed-remote.v1";
  const maxEntries = 100;
  const maxTextLength = 2400;
  let storageIssue = "";
  let ownerStatus = "Owner monitoring is off.";
  let activeTab = "current";
  let selectedId = null;
  let dialog;
  let list;
  let details;
  let summary;
  let badge;
  let ownerNotice;
  let tabs;
  let currentCount;
  let resolvedCount;
  let monitorButton;
  let resolutionButton;
  const reviewedRemoteIds = loadReviewedRemoteIds();
  let monitorTimer = null;
  let remoteErrors = [];
  let ownerRequestPending = false;
  let resolvedIds = loadResolvedIds();
  const records = loadRecords();
  selectedId = records[0]?.id ?? null;
  let monitorEnabled = loadMonitorEnabled();

  function redact(value) {
    return String(value)
      .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
      .replace(/([?&][^=&#\s]+)=([^&#\s]*)/g, "$1=[redacted]")
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email]")
      .replace(/\+?\d[\d\s().-]{7,}\d/g, "[phone]")
      .replace(/(api[_-]?key|token|password|secret)(["'\s:=]+)[^&\s,}]+/gi, "$1$2[redacted]")
      .slice(0, maxTextLength);
  }

  function loadRecords() {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(parsed)
        ? parsed.filter((item) =>
            item && typeof item.id === "string" && typeof item.title === "string"
            && typeof item.kind === "string" && typeof item.message === "string"
            && typeof item.firstSeen === "string" && typeof item.lastSeen === "string"
            && Number.isSafeInteger(item.count) && typeof item.reviewed === "boolean")
            .slice(0, maxEntries)
        : [];
    } catch (error) {
      storageIssue = `Local diagnostic history could not be read: ${redact(error.message || error)}`;
      return [];
    }
  }

  function updateMonitorControls() {
    if (!monitorButton) return;
    monitorButton.textContent = monitorEnabled ? "Stop Firestore monitor" : "Monitor Firestore";
    monitorButton.setAttribute("aria-pressed", String(monitorEnabled));
  }

  function persistRecords() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(records.slice(0, maxEntries)));
      storageIssue = "";
    } catch (error) {
      storageIssue = `Local diagnostic history could not be saved: ${redact(error.message || error)}`;
    }
  }

  function loadResolvedIds() {
    try {
      const stored = JSON.parse(localStorage.getItem(resolvedStorageKey) || "{}");
      if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
      return Object.fromEntries(
        Object.entries(stored)
          .filter(([id, timestamp]) => typeof id === "string" && typeof timestamp === "string")
          .slice(0, maxEntries)
      );
    } catch (error) {
      storageIssue = `Resolved error history could not be read: ${redact(error.message || error)}`;
      return {};
    }
  }

  function persistResolvedIds() {
    try {
      localStorage.setItem(resolvedStorageKey, JSON.stringify(resolvedIds));
      storageIssue = "";
      return true;
    } catch (error) {
      storageIssue = `Resolved error history could not be saved: ${redact(error.message || error)}`;
      return false;
    }
  }

  function loadReviewedRemoteIds() {
    try {
      const stored = JSON.parse(localStorage.getItem(reviewedRemoteStorageKey) || "[]");
      return new Set(
        Array.isArray(stored)
          ? stored.filter((id) => typeof id === "string").slice(0, maxEntries)
          : []
      );
    } catch (error) {
      storageIssue = `Firestore review history could not be read: ${redact(error.message || error)}`;
      return new Set();
    }
  }

  function persistReviewedRemoteIds() {
    try {
      localStorage.setItem(
        reviewedRemoteStorageKey,
        JSON.stringify(Array.from(reviewedRemoteIds).slice(-maxEntries))
      );
      storageIssue = "";
      return true;
    } catch (error) {
      storageIssue = `Firestore review history could not be saved: ${redact(error.message || error)}`;
      return false;
    }
  }

  function loadMonitorEnabled() {
    try {
      return localStorage.getItem("vortex.diagnostics.monitor.v1") === "true";
    } catch (error) {
      storageIssue = `Monitoring preference could not be read: ${redact(error.message || error)}`;
      return false;
    }
  }

  function allRecords() {
    const remote = remoteErrors.map((item) => ({
      ...item,
      id: `firestore:${item.id}`,
      documentId: item.id,
      kind: "Firestore",
      details: item.description,
      firstSeen: item.timestamp || new Date().toISOString(),
      lastSeen: item.timestamp || new Date().toISOString(),
      count: 1,
      resolved: item.status !== "Unresolved",
      resolvedAt: item.status === "Unresolved" ? "" : item.timestamp || "",
      reviewed: reviewedRemoteIds.has(item.id),
      remote: true
    }));
    const local = records.map((item) => ({
      ...item,
      resolved: Boolean(resolvedIds[item.id]),
      resolvedAt: resolvedIds[item.id] || ""
    }));
    return [...local, ...remote]
      .sort((left, right) => right.lastSeen.localeCompare(left.lastSeen))
      .slice(0, maxEntries);
  }

  function formatArgument(value) {
    if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack || ""}`;
    if (typeof value === "string") return value;
    if (value && typeof value.message === "string") return value.message;
    return String(value);
  }

  function capture(kind, title, message, stack = "") {
    const safeTitle = redact(title || "Application error");
    const safeMessage = redact(message || safeTitle);
    const safeStack = redact(stack);
    const fingerprint = `${kind}\n${safeTitle}\n${safeMessage}`.toLowerCase();
    const existing = records.find((item) => item.fingerprint === fingerprint);
    const now = new Date().toISOString();

    if (existing) {
      existing.count += 1;
      existing.lastSeen = now;
      existing.reviewed = false;
      delete resolvedIds[existing.id];
      persistResolvedIds();
      if (safeStack && !existing.details) existing.details = safeStack;
    } else {
      records.unshift({
        id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        fingerprint,
        kind,
        title: safeTitle,
        message: safeMessage,
        details: safeStack,
        firstSeen: now,
        lastSeen: now,
        count: 1,
        reviewed: false
      });
    }
    records.sort((left, right) => right.lastSeen.localeCompare(left.lastSeen));
    records.splice(maxEntries);
    persistRecords();
    render();
  }

  function installCapture() {
    window.addEventListener("error", (event) => {
      if (event.target && event.target !== window) {
        const target = event.target;
        const source = target.src || target.href || target.tagName || "resource";
        let path = String(source);
        try {
          path = new URL(path, location.href).pathname;
        } catch {
          path = target.tagName || "resource";
        }
        capture("Resource", `Failed to load ${target.tagName || "resource"}`, path);
        return;
      }
      capture(
        "JavaScript",
        event.message || "Uncaught JavaScript error",
        `${event.filename || location.pathname}:${event.lineno || 0}:${event.colno || 0}`,
        event.error?.stack || ""
      );
    }, true);

    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      capture(
        "Promise",
        reason instanceof Error ? reason.name : "Unhandled promise rejection",
        formatArgument(reason),
        reason instanceof Error ? reason.stack || "" : ""
      );
    });

    const originalError = console.error.bind(console);
    console.error = (...args) => {
      try {
        const message = args.map(formatArgument).join(" ");
        capture("Console", redact(args[0] || "Application error"), message,
          args.find((value) => value instanceof Error)?.stack || "");
      } catch (error) {
        storageIssue = `Could not record a console diagnostic: ${redact(error.message || error)}`;
      }
      originalError(...args);
    };

    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      let path = "network request";
      let method = "GET";
      try {
        const input = args[0];
        const request = input instanceof Request ? input : null;
        const url = new URL(request ? request.url : input, location.href);
        path = url.pathname;
        method = String(args[1]?.method || request?.method || "GET").toUpperCase();
        const response = await originalFetch(...args);
        const expectedOwnerGate = path.startsWith("/api/owner/") && [401, 403].includes(response.status);
        if (!expectedOwnerGate && (response.status >= 500 || (path.startsWith("/api/") && response.status >= 400))) {
          capture("HTTP", `${method} ${path} · HTTP ${response.status}`,
            `The server returned HTTP ${response.status} for this request.`);
        }
        return response;
      } catch (error) {
        if (error?.name !== "AbortError") {
          capture("Network", `${method} ${path} · request failed`,
            error?.message || "The request could not reach its server.",
            error?.stack || "");
        }
        throw error;
      }
    };
  }

  async function ownerRequest(path, options = {}, fetcher = window.fetch) {
    const response = await fetcher(path, {
      cache: "no-store",
      ...options
    });
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new Error(`Owner service returned invalid JSON (HTTP ${response.status}).`);
    }
    if (!response.ok) {
      const error = new Error(payload?.error || `Owner service returned HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  async function refreshOwnerErrors() {
    if (!monitorEnabled || ownerRequestPending) return;
    ownerRequestPending = true;
    try {
      const response = await ownerRequest("/api/owner/ai-errors");
      if (!monitorEnabled) return;
      const nextErrors = Array.isArray(response.errors) ? response.errors : [];
      remoteErrors = nextErrors;
      const currentRemoteCount = remoteErrors.filter((item) => item.status === "Unresolved").length;
      const resolvedRemoteCount = remoteErrors.length - currentRemoteCount;
      ownerStatus = `Monitoring Firestore · ${currentRemoteCount} current · ${resolvedRemoteCount} resolved`;
    } catch (error) {
      if (error.status === 401) {
        ownerStatus = "Sign in with the verified owner Firebase account to monitor Firestore.";
      } else if (error.status === 403) {
        ownerStatus = "This Firebase account is not authorized for owner diagnostics.";
      } else {
        ownerStatus = `Firestore monitor unavailable: ${redact(error.message || error)}`;
      }
    } finally {
      ownerRequestPending = false;
      render();
    }
  }

  function setMonitorEnabled(enabled) {
    monitorEnabled = enabled;
    try {
      localStorage.setItem("vortex.diagnostics.monitor.v1", String(enabled));
    } catch (error) {
      storageIssue = `Monitoring preference could not be saved: ${redact(error.message || error)}`;
    }
    if (monitorTimer) {
      clearInterval(monitorTimer);
      monitorTimer = null;
    }
    if (enabled) {
      void refreshOwnerErrors();
      monitorTimer = setInterval(() => {
        if (document.visibilityState === "visible") void refreshOwnerErrors();
      }, 20_000);
    } else {
      remoteErrors = [];
      ownerStatus = "Owner monitoring is off.";
      render();
    }
  }

  function element(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function addField(parent, label, value, className = "") {
    const field = element("div", "error-console-field");
    field.append(element("strong", "", label), element("p", className, value || "No additional details."));
    parent.append(field);
  }

  function createDialog() {
    const style = element("style");
    style.textContent = `
      .error-console-badge { position:absolute; top:0; right:-2px; width:9px; height:9px; border:2px solid #000; border-radius:50%; background:#ff4e78; }
      #open-error-console { position:relative; }
      #error-console-overlay[hidden], .error-console-badge[hidden] { display:none; }
      #error-console-overlay { position:fixed; z-index:240; inset:0; display:grid; place-items:center; padding:16px; background:#000c; }
      .error-console-card { display:flex; width:min(1120px,100%); height:min(780px,90dvh); flex-direction:column; overflow:hidden; border:1px solid #7d65a8; border-radius:18px; background:#111116; color:#f4f1fa; box-shadow:0 24px 80px #000c; }
      .error-console-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:16px 18px; border-bottom:1px solid #393542; }
      .error-console-heading { display:flex; min-width:0; align-items:center; gap:10px; }
      .error-console-heading-icon { color:#ffd36e; font-size:22px; }
      .error-console-head h2 { margin:0; font-size:17px; }
      .error-console-subtitle { margin:4px 0 0; color:#a9a4b1; font-size:11px; }
      .error-console-actions { display:flex; flex:0 0 auto; gap:7px; }
      .error-console-button { min-height:34px; padding:6px 10px; border:1px solid #45414e; border-radius:8px; background:#201e25; color:#f4f1fa; cursor:pointer; font:inherit; font-size:11px; font-weight:700; }
      .error-console-button:disabled { opacity:.45; cursor:default; }
      .error-console-close { width:36px; font-size:20px; }
      .error-console-notice { margin:0; padding:8px 18px; background:#211a2b; color:#c5b3e3; font-size:10px; line-height:1.5; }
      .error-console-monitor-bar { display:flex; flex-wrap:wrap; align-items:center; gap:7px; padding:8px 14px; border-bottom:1px solid #302c36; }
      .error-console-owner-status { min-width:140px; flex:1; color:#c7bfce; font-size:10px; line-height:1.4; }
      .error-console-storage-issue { padding:8px 18px; background:#391820; color:#ffabb7; font-size:11px; }
      .error-console-grid { display:grid; min-height:0; flex:1; grid-template-columns:minmax(280px, .85fr) minmax(0,1.5fr); gap:12px; padding:12px; }
      .error-console-pane { display:flex; min-width:0; min-height:0; flex-direction:column; overflow:hidden; border:1px solid #3a3542; border-radius:13px; background:#09090c; }
      .error-console-pane-title { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:12px; border-bottom:1px solid #302c36; color:#ffd36e; font-size:12px; font-weight:800; }
      .error-console-pane-title span:last-child { color:#a9a4b1; font-size:10px; font-weight:600; }
      .error-console-tabs { display:flex; gap:6px; }
      .error-console-tab { display:flex; align-items:center; gap:6px; padding:6px 9px; border:1px solid #45414e; border-radius:8px; background:#17151b; color:#c7bfce; cursor:pointer; font:inherit; font-size:10px; }
      .error-console-tab[aria-selected="true"] { border-color:#9b68e7; background:#241b32; color:#fff; }
      .error-console-tab span { min-width:17px; padding:2px 4px; border-radius:9px; background:#35313c; text-align:center; }
      .error-console-list { min-height:0; flex:1; overflow:auto; padding:8px; }
      .error-console-empty { display:grid; min-height:120px; place-items:center; padding:18px; color:#aaa5b1; font-size:12px; text-align:center; }
      .error-console-row { display:grid; width:100%; gap:5px; margin-bottom:7px; padding:10px; border:1px solid #34303a; border-radius:9px; background:#17151b; color:#eee; cursor:pointer; font:inherit; text-align:left; }
      .error-console-row[aria-current="true"] { border-color:#9b68e7; background:#241b32; }
      .error-console-row-title { overflow-wrap:anywhere; font-size:11px; font-weight:750; }
      .error-console-row-meta { color:#aaa5b1; font-size:9px; }
      .error-console-row-status { color:#ff9d82; font-size:9px; }
      .error-console-row-status[data-reviewed="true"] { color:#8ce4ae; }
      .error-console-row-status[data-resolved="true"] { color:#8ce4ae; }
      .error-console-detail { min-height:0; flex:1; overflow:auto; padding:14px; }
      .error-console-detail h3 { margin:0 0 6px; overflow-wrap:anywhere; font-size:15px; }
      .error-console-detail > p { margin:0 0 14px; color:#aaa5b1; font-size:10px; }
      .error-console-field { margin:10px 0; }
      .error-console-field strong { color:#bda3e5; font-size:10px; }
      .error-console-field p { margin:4px 0 0; overflow-wrap:anywhere; white-space:pre-wrap; color:#ddd8e5; font-size:11px; line-height:1.5; }
      .error-console-stack { max-height:190px; overflow:auto; padding:8px; border:1px solid #302c36; border-radius:7px; background:#050506; font:10px/1.5 ui-monospace,monospace !important; }
      .error-console-detail-actions { display:flex; flex-wrap:wrap; gap:8px; padding:10px 14px; border-top:1px solid #302c36; }
      @media(max-width:640px) {
        #error-console-overlay { padding:8px; }
        .error-console-card { height:92dvh; }
        .error-console-head { align-items:flex-start; padding:12px; }
        .error-console-head h2 { font-size:14px; }
        .error-console-grid { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(130px, .78fr) minmax(170px, 1.22fr); gap:8px; padding:8px; }
        .error-console-actions { flex-wrap:wrap; justify-content:flex-end; }
        .error-console-button { font-size:10px; }
      }
    `;
    document.head.append(style);

    const overlay = element("section");
    overlay.id = "error-console-overlay";
    overlay.hidden = true;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "error-console-title");

    const card = element("div", "error-console-card");
    const header = element("header", "error-console-head");
    const heading = element("div", "error-console-heading");
    heading.append(
      element("span", "error-console-heading-icon", "✧"),
      element("div")
    );
    const headingCopy = heading.lastElementChild;
    headingCopy.append(
      element("h2", "", "Vortex Live Error Console"),
      element("p", "error-console-subtitle", "Local diagnostics and owner Firestore logs")
    );
    headingCopy.firstElementChild.id = "error-console-title";
    header.append(heading);

    const actions = element("div", "error-console-actions");
    const clearButton = element("button", "error-console-button", "Clear history");
    clearButton.type = "button";
    clearButton.addEventListener("click", () => {
      if (!records.length || !confirm("Clear locally stored Vortex diagnostics on this device?")) return;
      records.forEach((record) => delete resolvedIds[record.id]);
      records.splice(0, records.length);
      selectedId = null;
      persistRecords();
      persistResolvedIds();
      render();
    });
    monitorButton = element("button", "error-console-button");
    monitorButton.type = "button";
    monitorButton.addEventListener("click", () => setMonitorEnabled(!monitorEnabled));
    const closeButton = element("button", "error-console-button error-console-close", "×");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", "Close error console");
    closeButton.addEventListener("click", closeDialog);
    actions.append(clearButton, monitorButton, closeButton);
    header.append(actions);
    card.append(header);
    card.append(element(
      "p",
      "error-console-notice",
      "Local errors stay on this device. Resolved means a fix was applied and verified; Firestore records are read-only and use their server status."
    ));

    const monitorBar = element("div", "error-console-monitor-bar");
    ownerNotice = element("span", "error-console-owner-status", ownerStatus);
    monitorBar.append(ownerNotice);
    card.append(monitorBar);

    const storageNotice = element("div", "error-console-storage-issue");
    storageNotice.hidden = true;
    card.append(storageNotice);
    const grid = element("div", "error-console-grid");
    const listPane = element("section", "error-console-pane");
    const listTitle = element("div", "error-console-pane-title");
    summary = element("span", "", "Errors");
    listTitle.append(summary);
    tabs = element("div", "error-console-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Error status");
    const currentTab = element("button", "error-console-tab", "Current");
    currentTab.type = "button";
    currentTab.dataset.tab = "current";
    currentCount = element("span", "", "0");
    currentTab.append(currentCount);
    currentTab.addEventListener("click", () => {
      activeTab = "current";
      selectedId = null;
      render();
    });
    const resolvedTab = element("button", "error-console-tab", "Resolved");
    resolvedTab.type = "button";
    resolvedTab.dataset.tab = "resolved";
    resolvedCount = element("span", "", "0");
    resolvedTab.append(resolvedCount);
    resolvedTab.addEventListener("click", () => {
      activeTab = "resolved";
      selectedId = null;
      render();
    });
    tabs.append(currentTab, resolvedTab);
    listTitle.append(tabs);
    list = element("div", "error-console-list");
    list.setAttribute("aria-label", "Captured Vortex errors");
    listPane.append(listTitle, list);

    const detailPane = element("section", "error-console-pane");
    const detailTitle = element("div", "error-console-pane-title");
    detailTitle.append(element("span", "", "Selected error"));
    details = element("div", "error-console-detail");
    const detailActions = element("div", "error-console-detail-actions");
    const reviewButton = element("button", "error-console-button", "Mark reviewed");
    reviewButton.type = "button";
    reviewButton.addEventListener("click", () => {
      const selected = allRecords().find((item) => item.id === selectedId);
      if (!selected) return;
      if (selected.remote) {
        if (reviewedRemoteIds.has(selected.documentId)) reviewedRemoteIds.delete(selected.documentId);
        else reviewedRemoteIds.add(selected.documentId);
        if (!persistReviewedRemoteIds()) {
          if (reviewedRemoteIds.has(selected.documentId)) reviewedRemoteIds.delete(selected.documentId);
          else reviewedRemoteIds.add(selected.documentId);
        }
      } else {
        selected.reviewed = !selected.reviewed;
        persistRecords();
      }
      render();
    });
    resolutionButton = element("button", "error-console-button", "Mark resolved");
    resolutionButton.type = "button";
    resolutionButton.addEventListener("click", () => {
      const selected = allRecords().find((item) => item.id === selectedId);
      if (!selected || selected.remote) return;
      if (selected.resolved) {
        const previousResolution = resolvedIds[selected.id];
        delete resolvedIds[selected.id];
        if (!persistResolvedIds()) {
          resolvedIds[selected.id] = previousResolution;
          render();
          return;
        }
        activeTab = "current";
      } else {
        if (!confirm("Mark this local error resolved only if you have applied a fix and verified it with a successful test or reproduction.")) return;
        resolvedIds[selected.id] = new Date().toISOString();
        if (!persistResolvedIds()) {
          delete resolvedIds[selected.id];
          render();
          return;
        }
        activeTab = "resolved";
      }
      render();
    });
    const copyButton = element("button", "error-console-button", "Copy details");
    copyButton.type = "button";
    copyButton.addEventListener("click", async () => {
      const selected = allRecords().find((item) => item.id === selectedId);
      if (!selected) return;
      try {
        await navigator.clipboard.writeText(
          `${selected.kind}: ${selected.title}\n${selected.message || selected.description}\n${selected.details || ""}`
        );
        copyButton.textContent = "Copied";
      } catch (error) {
        copyButton.textContent = `Copy failed: ${redact(error.message || error).slice(0, 50)}`;
      }
    });
    detailActions.append(reviewButton, copyButton, resolutionButton);
    detailPane.append(detailTitle, details, detailActions);
    grid.append(listPane, detailPane);
    card.append(grid);
    overlay.append(card);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeDialog();
    });
    document.body.append(overlay);
    dialog = overlay;
    badge = document.querySelector("#error-console-badge");
    document.querySelector("#open-error-console")?.addEventListener("click", openDialog);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !dialog.hidden) closeDialog();
    });
    updateMonitorControls();
    if (monitorEnabled) setMonitorEnabled(true);
  }

  function render() {
    if (!dialog) return;
    updateMonitorControls();
    const openButton = document.querySelector("#open-error-console");
    const allVisibleRecords = allRecords();
    const currentRecords = allVisibleRecords.filter((item) => !item.resolved);
    const resolvedRecords = allVisibleRecords.filter((item) => item.resolved);
    const visibleRecords = activeTab === "resolved" ? resolvedRecords : currentRecords;
    const unreviewedCount = currentRecords.filter((item) => !item.reviewed).length;
    if (badge) {
      badge.hidden = unreviewedCount === 0;
      badge.title = `${unreviewedCount} current diagnostic errors`;
    }
    if (openButton) {
      openButton.setAttribute("aria-label",
        `Open Vortex error console${unreviewedCount ? `, ${unreviewedCount} unreviewed errors` : ""}`);
    }
    summary.textContent = activeTab === "current" ? "Current errors" : "Resolved errors";
    currentCount.textContent = String(currentRecords.length);
    resolvedCount.textContent = String(resolvedRecords.length);
    tabs.querySelectorAll(".error-console-tab").forEach((tab) => {
      const selected = tab.dataset.tab === activeTab;
      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("role", "tab");
      tab.tabIndex = selected ? 0 : -1;
    });
    if (ownerNotice) ownerNotice.textContent = ownerStatus;
    const storageNotice = dialog.querySelector(".error-console-storage-issue");
    storageNotice.textContent = storageIssue;
    storageNotice.hidden = !storageIssue;
    list.replaceChildren();

    visibleRecords.forEach((record) => {
      const row = element("button", "error-console-row");
      row.type = "button";
      row.setAttribute("aria-current", String(record.id === selectedId));
      const statusText = record.resolved
        ? `Resolved${record.resolvedAt ? ` · ${new Date(record.resolvedAt).toLocaleString()}` : ""}`
        : record.reviewed ? "Reviewed · still current" : "Needs review";
      const status = element("span", "error-console-row-status", statusText);
      status.dataset.reviewed = String(record.reviewed);
      status.dataset.resolved = String(record.resolved);
      row.append(
        element("span", "error-console-row-title", record.title),
        element("span", "error-console-row-meta",
          `${record.remote ? "Firestore" : `${record.kind} · ${record.count} occurrence${record.count === 1 ? "" : "s"}`} · ${new Date(record.lastSeen).toLocaleString()}`),
        status
      );
      row.addEventListener("click", () => {
        selectedId = record.id;
        render();
      });
      list.append(row);
    });

    if (!visibleRecords.length) {
      list.append(element("div", "error-console-empty",
        activeTab === "resolved"
          ? "No verified resolved errors are recorded."
          : monitorEnabled
            ? "No current local or Firestore errors are visible."
            : "No local errors have been captured. Turn on Firestore monitoring to load owner error logs."));
      details.replaceChildren(element("div", "error-console-empty", "Select an error to inspect its details."));
      dialog.querySelector(".error-console-detail-actions").hidden = true;
      return;
    }

    if (!visibleRecords.some((item) => item.id === selectedId)) selectedId = visibleRecords[0].id;
    const selected = visibleRecords.find((item) => item.id === selectedId);
    details.replaceChildren();
    details.append(
      element("h3", "", selected.title),
      element("p", "", `${selected.kind} · first seen ${new Date(selected.firstSeen).toLocaleString()}`)
    );
    addField(details, selected.remote ? "Firestore description" : "Observed message",
      selected.message || selected.description);
    addField(details, "Occurrences / last seen",
      `${selected.count} · ${new Date(selected.lastSeen).toLocaleString()}`);
    if (selected.remote && selected.filePath) {
      addField(details, "Reported file", `${selected.filePath}${selected.line ? `:${selected.line}` : ""}`);
    }
    if (selected.details) addField(details, "Technical details", selected.details, "error-console-stack");
    const guidance = element("p", "", selected.resolved
      ? selected.remote
        ? `Firestore reports this record as ${selected.status}.`
        : "Marked resolved on this device after user confirmation. A recurrence moves it back to Current."
      : selected.remote
        ? `Firestore reports status ${selected.status || "Unresolved"}. This record is read-only in this console.`
        : "Inspect the message and technical details, reproduce the issue, apply a fix, and verify it before marking resolved.");
    details.append(guidance);
    const reviewButton = dialog.querySelector(".error-console-detail-actions .error-console-button");
    reviewButton.textContent = selected.reviewed ? "Undo review" : "Mark reviewed";
    dialog.querySelector(".error-console-detail-actions").hidden = false;
    resolutionButton.hidden = selected.remote;
    resolutionButton.textContent = selected.resolved ? "Move to current" : "Mark resolved";
  }

  function openDialog() {
    dialog.hidden = false;
    render();
    dialog.querySelector(".error-console-close").focus();
  }

  function closeDialog() {
    dialog.hidden = true;
    document.querySelector("#open-error-console")?.focus();
  }

  installCapture();
  createDialog();
  render();
})();
