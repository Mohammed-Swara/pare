/* ==========================================================================
   MONEY / پارە - SHARED SHELL (LOGO, NAV, CASE-INSENSITIVE LOGIN, REPORTS)
   ========================================================================== */

(function () {
  var S = window.PareStore;
  var toastTimer = null;

  var LOGO_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="2" y="6" width="20" height="12" rx="3"></rect>' +
      '<circle cx="12" cy="12" r="2.5"></circle>' +
      '<path d="M6 12h.01M18 12h.01"></path>' +
    '</svg>';

  var LOGO_SVG_LG =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="2" y="6" width="20" height="12" rx="3"></rect>' +
      '<circle cx="12" cy="12" r="2.5"></circle>' +
      '<path d="M6 12h.01M18 12h.01"></path>' +
    '</svg>';

  function showToast(message) {
    if (!message) return;
    var existing = document.getElementById("pare-toast-floater");
    if (existing) existing.remove();
    var div = document.createElement("div");
    div.id = "pare-toast-floater";
    div.className = "toast-floater";
    div.textContent = message;
    document.body.appendChild(div);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (div && div.parentNode) div.remove();
    }, 2300);
  }

  function initialLetter(name) {
    var s = String(name || "?").trim();
    return s ? s.charAt(0).toUpperCase() : "?";
  }

  function renderTopbar(activePage, isSyncing) {
    var prefs = S.getPrefs();
    var cloudUrl = S.getCloudUrl();
    var sessionUser = S.getSessionUser();
    var isAdmin = sessionUser && sessionUser.isAdmin;

    var modeLabel = isSyncing ? S.t("syncing") : (cloudUrl ? S.t("modeCloud") : S.t("modeLocal"));
    var nextThemeLabel = prefs.theme === "dark" ? S.t("themeLight") : S.t("themeDark");

    return (
      '<header class="topbar">' +
        '<div class="topbar-inner">' +
          '<div class="brand-block">' +
            '<span class="brand-mark">' + LOGO_SVG + '</span>' +
            '<span class="brand-title">' + S.escapeHtml(S.t("appName")) + '</span>' +
            '<span class="status-pill">' +
              '<span class="status-dot ' + (cloudUrl ? "online" : "") + '"></span>' +
              S.escapeHtml(modeLabel) +
            '</span>' +
          '</div>' +
          '<div class="topbar-controls">' +
            (cloudUrl && sessionUser ? '<button type="button" class="btn-sm" data-common-action="sync">' + S.escapeHtml(S.t("syncBtn")) + '</button>' : '') +
            '<button type="button" class="btn-sm" data-common-action="toggle-lang">' + S.escapeHtml(S.t("langToggle")) + '</button>' +
            '<button type="button" class="btn-sm" data-common-action="toggle-theme">' + S.escapeHtml(nextThemeLabel) + '</button>' +
            (sessionUser ? '<button type="button" class="btn-sm btn-logout-red" data-common-action="logout">' + S.escapeHtml(S.t("logoutBtn")) + '</button>' : '') +
          '</div>' +
        '</div>' +
        (sessionUser ? (
          '<div class="nav-shell">' +
            '<nav class="nav-segmented">' +
              '<a href="index.html" class="nav-seg-item ' + (activePage === "ledger" ? "active" : "") + '">' + S.escapeHtml(S.t("navLedger")) + '</a>' +
              '<a href="history.html" class="nav-seg-item ' + (activePage === "history" ? "active" : "") + '">' + S.escapeHtml(S.t("navHistory")) + '</a>' +
              '<a href="taxi.html" class="nav-seg-item ' + (activePage === "taxi" ? "active" : "") + '">' + S.escapeHtml(S.t("navTaxi")) + '</a>' +
              (isAdmin
                ? '<a href="settings.html" class="nav-seg-item ' + (activePage === "settings" ? "active" : "") + '">' + S.escapeHtml(S.t("navSettings")) + '</a>'
                : '') +
            '</nav>' +
          '</div>'
        ) : '') +
      '</header>'
    );
  }

  function renderLoginGate(state, loginError) {
    var pubCfg = S.getPublicLoginConfig();
    var showDropdown = Boolean(pubCfg.showLoginNamesList) && pubCfg.loginUsers && pubCfg.loginUsers.length > 0;

    var nameFieldHtml = "";
    if (showDropdown) {
      var optionsHtml = pubCfg.loginUsers.map(function (u) {
        return '<option value="' + S.escapeHtml(u.id) + '">' + S.escapeHtml(u.name) + '</option>';
      }).join("");
      nameFieldHtml =
        '<div>' +
          '<label class="field-label" for="login-user-select">' + S.escapeHtml(S.t("selectUser")) + '</label>' +
          '<select id="login-user-select" name="userId">' + optionsHtml + '</select>' +
        '</div>';
    } else {
      nameFieldHtml =
        '<div>' +
          '<label class="field-label" for="login-name-input">' + S.escapeHtml(S.t("selectUser")) + '</label>' +
          '<input id="login-name-input" name="firstName" type="text" autocomplete="username" maxlength="40" placeholder="' + S.escapeHtml(S.t("typeFirstNamePlaceholder")) + '" required />' +
        '</div>';
    }

    return (
      '<div class="login-wrap">' +
        '<div class="login-card">' +
          '<div class="login-hero">' +
            '<div class="login-logo">' + LOGO_SVG_LG + '</div>' +
            '<h1 class="card-title" style="justify-content:center; font-size:19px;">' + S.escapeHtml(S.t("loginTitle")) + '</h1>' +
            '<p class="card-sub">' + S.escapeHtml(S.t(showDropdown ? "loginSubSelect" : "loginSub")) + '</p>' +
          '</div>' +
          '<div class="card-body">' +
            (loginError ? '<div class="error-msg">' + S.escapeHtml(loginError) + '</div>' : '') +
            '<form id="pare-login-form" class="form-grid">' +
              nameFieldHtml +
              '<div>' +
                '<label class="field-label" for="login-pin-input">' + S.escapeHtml(S.t("enterPin")) + '</label>' +
                '<input id="login-pin-input" name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="32" class="amount-input-lg" placeholder="' + S.escapeHtml(S.t("pinPlaceholder")) + '" required />' +
              '</div>' +
              '<button type="submit" class="btn-primary" style="width:100%; min-height:42px;">' + S.escapeHtml(S.t("enterBtn")) + '</button>' +
            '</form>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  async function handleLoginSubmit(e, setErrorFn, rerenderFn) {
    e.preventDefault();
    var nameEl = document.getElementById("login-name-input");
    var selectEl = document.getElementById("login-user-select");
    var pinEl = document.getElementById("login-pin-input");

    var typedName = nameEl ? nameEl.value : "";
    var userId = selectEl ? selectEl.value : "";
    var pin = pinEl ? pinEl.value : "";

    var res = await S.login({ name: typedName, userId: userId, pin: pin });
    if (!res.ok) {
      if (res.code === "RATE_LIMITED") {
        setErrorFn(S.t("rateLimitedMsg"));
      } else if (res.code === "NETWORK_ERROR") {
        setErrorFn(S.t("networkErrMsg"));
      } else {
        setErrorFn(S.t("wrongPin"));
      }
      rerenderFn();
      return false;
    }
    setErrorFn("");
    rerenderFn();
    return true;
  }

  function renderAttachedReports(item, targetType, state, sessionUser) {
    var openForThis = (state.reports || []).filter(function (r) {
      return !r.resolved && r.targetType === targetType && r.targetId === item.id;
    });
    if (openForThis.length === 0) return "";

    var userMap = {};
    (state.users || []).forEach(function (u) { userMap[u.id] = u.name; });
    var isAdmin = sessionUser && sessionUser.isAdmin;

    var itemsHtml = openForThis.map(function (r) {
      var author = userMap[r.authorId] || "-";
      return (
        '<div class="attached-report-item">' +
          '<div>' +
            '<strong class="ink-neg">' + S.escapeHtml(S.t("reportedByPrefix")) + ' ' + S.escapeHtml(author) + ':</strong> ' +
            '<span>' + S.escapeHtml(r.message) + '</span>' +
          '</div>' +
          (isAdmin
            ? '<button type="button" class="btn-sm btn-pos" data-common-action="resolve-report" data-report-id="' + S.escapeHtml(r.id) + '">' + S.escapeHtml(S.t("resolveBtn")) + '</button>'
            : '') +
        '</div>'
      );
    }).join("");

    return '<div class="attached-reports">' + itemsHtml + '</div>';
  }

  function renderEntryMetaBar(item, targetType, state, sessionUser, paymentSummary, extraRightHtml) {
    var userMap = {};
    (state.users || []).forEach(function (u) { userMap[u.id] = u.name; });
    var reactions = item.reactions || {};
    var stampDefs = [
      { key: "ok", label: S.t("reactOk") },
      { key: "seen", label: S.t("reactSeen") },
      { key: "check", label: S.t("reactCheck") }
    ];

    var buttonsHtml = stampDefs.map(function (st) {
      var ids = Array.isArray(reactions[st.key]) ? reactions[st.key] : [];
      var mine = sessionUser && ids.indexOf(sessionUser.id) !== -1;
      var names = ids.map(function (uid) { return userMap[uid] || uid; }).join(", ");
      var text = names ? (st.label + " · " + names) : st.label;
      return (
        '<button type="button" class="react-btn ' + (mine ? "active" : "") + '" ' +
          'data-common-action="react" ' +
          'data-target-type="' + S.escapeHtml(targetType) + '" ' +
          'data-target-id="' + S.escapeHtml(item.id) + '" ' +
          'data-react-key="' + S.escapeHtml(st.key) + '">' +
          S.escapeHtml(text) +
        '</button>'
      );
    }).join("");

    var reportBtnHtml =
      '<button type="button" class="react-btn report-trigger" ' +
        'data-common-action="open-report" ' +
        'data-target-type="' + S.escapeHtml(targetType) + '" ' +
        'data-target-id="' + S.escapeHtml(item.id) + '" ' +
        'data-target-seq="' + S.escapeHtml(item.seq || "") + '" ' +
        'data-target-summary="' + S.escapeHtml(paymentSummary || "") + '">' +
        S.escapeHtml(S.t("reportBtn")) +
      '</button>';

    return (
      '<div class="entry-meta-bar">' +
        '<div class="reactions-group">' + buttonsHtml + reportBtnHtml + '</div>' +
        (extraRightHtml ? '<div class="chip-row">' + extraRightHtml + '</div>' : '') +
      '</div>'
    );
  }

  var reportsStripOpen = false;

  function renderOpenReportsSection(state, sessionUser, pageFilter) {
    var openReports = (state.reports || []).filter(function (r) {
      if (r.resolved || !r.targetId) return false;
      if (pageFilter === "taxi") return r.targetType === "taxi";
      return r.targetType === "calculation";
    });
    if (openReports.length === 0) return "";

    var userMap = {};
    (state.users || []).forEach(function (u) { userMap[u.id] = u.name; });

    var listHtml = "";
    if (reportsStripOpen) {
      var rows = openReports.map(function (r) {
        var author = userMap[r.authorId] || "-";
        var refLabel = r.targetSummary
          ? ("#" + (r.targetSeq || "?") + " · " + r.targetSummary)
          : ("#" + (r.targetSeq || "?"));
        return (
          '<div class="tap-item">' +
            '<div style="padding:11px 16px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px;">' +
              '<div>' +
                '<div style="font-size:11.5px; font-weight:700;" class="ink-neg">' + S.escapeHtml(refLabel) + '</div>' +
                '<div style="font-size:13px;"><strong>' + S.escapeHtml(author) + ':</strong> ' + S.escapeHtml(r.message) + '</div>' +
              '</div>' +
              '<div class="chip-row">' +
                '<button type="button" class="btn-sm" data-common-action="jump-to-payment" data-target-id="' + S.escapeHtml(r.targetId) + '">' +
                  S.escapeHtml(S.t("jumpToPaymentBtn")) +
                '</button>' +
                (sessionUser && sessionUser.isAdmin
                  ? '<button type="button" class="btn-sm btn-pos" data-common-action="resolve-report" data-report-id="' + S.escapeHtml(r.id) + '">' + S.escapeHtml(S.t("resolveBtn")) + '</button>'
                  : '') +
              '</div>' +
            '</div>' +
          '</div>'
        );
      }).join("");
      listHtml = '<div class="tap-list" style="border-top:1px solid var(--border-subtle);">' + rows + '</div>';
    }

    return (
      '<section class="elevated-card alert-neg">' +
        '<div class="card-head clickable ' + (reportsStripOpen ? "open" : "") + '" data-common-action="toggle-reports-strip">' +
          '<h2 class="card-title ink-neg">' +
            '<span class="dot-indicator neg"></span>' +
            S.escapeHtml(S.t("reportsBannerTitle")) +
            ' <span class="count-pill">' + openReports.length + '</span>' +
          '</h2>' +
          '<span class="tap-chevron">&#9662;</span>' +
        '</div>' +
        listHtml +
      '</section>'
    );
  }

  var activeReportModal = null;

  function renderCommonModal() {
    if (!activeReportModal || !activeReportModal.targetId) return "";
    var refHeader = "#" + (activeReportModal.targetSeq || "?") +
      (activeReportModal.targetSummary ? " · " + activeReportModal.targetSummary : "");

    return (
      '<div class="modal-backdrop" id="common-modal-backdrop">' +
        '<div class="modal-sheet">' +
          '<div class="card-head with-border">' +
            '<h2 class="card-title">' + S.escapeHtml(S.t("reportModalTitle")) + '</h2>' +
            '<button type="button" class="btn-sm btn-ghost" data-common-action="close-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
          '</div>' +
          '<div class="card-body">' +
            '<div class="payment-context-pill">' +
              '<div class="ink-muted" style="font-size:11px; font-weight:700;">' + S.escapeHtml(S.t("reportingOnLabel")) + '</div>' +
              '<div style="font-weight:800; margin-top:2px;">' + S.escapeHtml(refHeader) + '</div>' +
            '</div>' +
            '<form id="common-report-form" class="form-grid">' +
              '<div>' +
                '<textarea id="report-message-input" rows="3" maxlength="500" placeholder="' + S.escapeHtml(S.t("reportPlaceholder")) + '" required></textarea>' +
              '</div>' +
              '<div class="chip-row">' +
                '<button type="submit" class="btn-primary">' + S.escapeHtml(S.t("submitReportBtn")) + '</button>' +
                '<button type="button" data-common-action="close-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  function bindCommonEvents(rootEl, rerenderCallback, onJumpCallback) {
    setTimeout(function () {
      rootEl.classList.remove("boot-animate");
    }, 650);

    rootEl.addEventListener("click", async function (e) {
      if (e.target && e.target.id === "common-modal-backdrop") {
        activeReportModal = null;
        rerenderCallback();
        return;
      }

      var btn = e.target.closest("[data-common-action]");
      if (!btn) return;
      var act = btn.getAttribute("data-common-action");
      var sessionUser = S.getSessionUser();

      if (act === "toggle-lang") {
        var cur = S.getPrefs();
        S.setPrefs({ lang: cur.lang === "en" ? "ku" : "en" });
        rerenderCallback();
      } else if (act === "toggle-theme") {
        var curT = S.getPrefs();
        S.setPrefs({ theme: curT.theme === "dark" ? "light" : "dark" });
        rerenderCallback();
      } else if (act === "sync") {
        await S.syncFromCloud();
      } else if (act === "logout") {
        if (!window.confirm(S.t("confirmLogout"))) return;
        S.logout();
        activeReportModal = null;
        rerenderCallback();
      } else if (act === "toggle-reports-strip") {
        reportsStripOpen = !reportsStripOpen;
        rerenderCallback();
      } else if (act === "close-modal") {
        activeReportModal = null;
        rerenderCallback();
      } else if (act === "react") {
        if (!sessionUser) return;
        await S.dispatch({
          type: "TOGGLE_REACTION",
          payload: {
            targetType: btn.getAttribute("data-target-type"),
            targetId: btn.getAttribute("data-target-id"),
            reactionKey: btn.getAttribute("data-react-key"),
            userId: sessionUser.id
          }
        });
      } else if (act === "open-report") {
        var tid = btn.getAttribute("data-target-id");
        var ttype = btn.getAttribute("data-target-type");
        if (!tid || (ttype !== "calculation" && ttype !== "taxi")) return;
        activeReportModal = {
          targetType: ttype,
          targetId: tid,
          targetSeq: btn.getAttribute("data-target-seq") || "",
          targetSummary: btn.getAttribute("data-target-summary") || ""
        };
        rerenderCallback();
        setTimeout(function () {
          var ta = document.getElementById("report-message-input");
          if (ta) ta.focus();
        }, 30);
      } else if (act === "jump-to-payment") {
        var jumpId = btn.getAttribute("data-target-id");
        if (typeof onJumpCallback === "function") {
          onJumpCallback(jumpId);
        }
        setTimeout(function () {
          var cardEl = document.getElementById("entry-card-" + jumpId);
          if (cardEl) cardEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 40);
      } else if (act === "resolve-report") {
        if (!sessionUser || !sessionUser.isAdmin) return;
        await S.dispatch({
          type: "RESOLVE_REPORT",
          payload: { id: btn.getAttribute("data-report-id") }
        });
        showToast(S.t("toastResolved"));
      }
    });

    rootEl.addEventListener("submit", async function (e) {
      if (e.target && e.target.id === "common-report-form") {
        e.preventDefault();
        var ta = document.getElementById("report-message-input");
        var msg = ta ? ta.value.trim() : "";
        if (!msg || !activeReportModal || !activeReportModal.targetId) return;
        var sessionUser = S.getSessionUser();
        var modalCopy = activeReportModal;
        activeReportModal = null;
        await S.dispatch({
          type: "ADD_REPORT",
          payload: {
            authorId: sessionUser ? sessionUser.id : null,
            targetType: modalCopy.targetType,
            targetId: modalCopy.targetId,
            targetSeq: modalCopy.targetSeq,
            targetSummary: modalCopy.targetSummary,
            message: msg
          }
        });
        showToast(S.t("toastReported"));
      }
    });
  }

  if ((location.protocol === "https:" || location.protocol === "http:") && "serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }

  window.PareUI = {
    showToast: showToast,
    initialLetter: initialLetter,
    renderTopbar: renderTopbar,
    renderLoginGate: renderLoginGate,
    handleLoginSubmit: handleLoginSubmit,
    renderAttachedReports: renderAttachedReports,
    renderEntryMetaBar: renderEntryMetaBar,
    renderOpenReportsSection: renderOpenReportsSection,
    renderCommonModal: renderCommonModal,
    bindCommonEvents: bindCommonEvents
  };
})();
