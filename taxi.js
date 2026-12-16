/* ==========================================================================
   PARE - STREAMLINED TAXI PAGE CONTROLLER (RTL & LTR PERFECT ALIGNMENT)
   - Clean, uncluttered layout with collapsible forms and tap-to-reveal log
   - Every number wrapped in <span class="num"> inside flex-start containers
   ========================================================================== */

(function () {
  var S = window.PareStore;
  var UI = window.PareUI;
  var appEl = document.getElementById("app");

  S.applyDocumentPrefs();

  var loginError = "";
  var fareError = "";
  var driveError = "";

  var fareFormOpen = false;
  var customDriveFormOpen = false;
  var expandedTaxiEntries = {};

  var fareDraft = {
    userId: null,
    amountRaw: "",
    date: S.todayISO(),
    note: ""
  };

  var driveDraft = {
    userId: null,
    drivesRaw: "1",
    date: S.todayISO(),
    note: ""
  };

  function ensureTaxiDrafts(summary) {
    if (summary.payers.length > 0) {
      var hasPayer = summary.payers.some(function (p) { return p.user.id === fareDraft.userId; });
      if (!hasPayer) fareDraft.userId = summary.payers[0].user.id;
    }
    if (summary.drivers.length > 0) {
      var hasDriver = summary.drivers.some(function (d) { return d.user.id === driveDraft.userId; });
      if (!hasDriver) driveDraft.userId = summary.drivers[0].user.id;
    }
  }

  function syncInputsFromDOM() {
    var fa = document.getElementById("taxi-fare-amount");
    var fd = document.getElementById("taxi-fare-date");
    var fn = document.getElementById("taxi-fare-note");
    if (fa) fareDraft.amountRaw = fa.value;
    if (fd && fd.value) fareDraft.date = fd.value;
    if (fn) fareDraft.note = fn.value;

    var dc = document.getElementById("taxi-drive-count");
    var dd = document.getElementById("taxi-drive-date");
    var dn = document.getElementById("taxi-drive-note");
    if (dc) driveDraft.drivesRaw = dc.value;
    if (dd && dd.value) driveDraft.date = dd.value;
    if (dn) driveDraft.note = dn.value;
  }

  function renderTaxiHero(state, txSummary, isAdmin) {
    var rate = state.taxiDriveRate || 3000;
    var allParticipants = txSummary.payers.concat(txSummary.drivers);

    var personSlots = allParticipants.map(function (slot) {
      var isDriver = slot.user.taxiRole === "driver";
      var countNum = isDriver ? slot.drives : slot.faresCount;
      var unitWord = isDriver ? S.t("drivesUnit") : S.t("faresUnit");
      return (
        '<div class="taxi-person-slot">' +
          '<div class="taxi-slot-name">' + S.escapeHtml(slot.user.name) + '</div>' +
          '<div class="taxi-slot-role"><span class="num">' + countNum + '</span> ' + S.escapeHtml(unitWord) + '</div>' +
          '<div class="taxi-slot-amt"><span class="num">' + S.escapeHtml(S.formatIQD(slot.totalMoney, true)) + '</span></div>' +
        '</div>'
      );
    }).join("");

    return (
      '<section class="taxi-hero-card stagger-1">' +
        '<div class="taxi-hero-metrics">' +
          '<div class="taxi-stat-box">' +
            '<div class="taxi-hero-stat-label">' + S.escapeHtml(S.t("taxiGrandTotalLabel")) + '</div>' +
            '<div class="taxi-hero-stat-val grand-amber"><span class="num">' + S.escapeHtml(S.formatIQD(txSummary.grandTotal, true)) + '</span></div>' +
          '</div>' +
          '<div class="taxi-stat-box">' +
            '<div class="taxi-hero-stat-label">' + S.escapeHtml(S.t("taxiPayersTotalLabel")) + '</div>' +
            '<div class="taxi-hero-stat-val"><span class="num">' + S.escapeHtml(S.formatIQD(txSummary.payersSubtotal, true)) + '</span></div>' +
          '</div>' +
          '<div class="taxi-stat-box">' +
            '<div class="taxi-hero-stat-label">' + S.escapeHtml(S.t("taxiDriversTotalLabel")) + ' (<span class="num">' + txSummary.totalDrives + '</span>)</div>' +
            '<div class="taxi-hero-stat-val"><span class="num">' + S.escapeHtml(S.formatIQD(txSummary.driversSubtotal, true)) + '</span></div>' +
          '</div>' +
        '</div>' +
        (personSlots ? '<div class="taxi-person-pills">' + personSlots + '</div>' : '') +
        '<div class="taxi-hero-footer">' +
          '<div>' +
            '<span>' + S.escapeHtml(S.t("taxiRateLabel")) + '</span> ' +
            '<strong style="color:#fbbf24;"><span class="num">' + S.escapeHtml(S.formatIQD(rate, true)) + '</span></strong>' +
          '</div>' +
          (isAdmin ? (
            '<div class="chip-row">' +
              '<button type="button" class="btn-sm" data-taxi-action="change-rate">' + S.escapeHtml(S.t("editDriveRateBtn")) + '</button>' +
              (txSummary.grandTotal > 0
                ? '<button type="button" class="btn-sm btn-warn" data-taxi-action="mark-payout">' + S.escapeHtml(S.t("taxiPayoutBtn")) + '</button>'
                : '') +
            '</div>'
          ) : '') +
        '</div>' +
      '</section>'
    );
  }

  function renderPayersPanel(txSummary, isAdmin) {
    var cards = txSummary.payers.map(function (slot) {
      return (
        '<div class="tally-card">' +
          '<div class="tally-top-row">' +
            '<div class="tally-person">' +
              '<span class="avatar-mono">' + S.escapeHtml(UI.initialLetter(slot.user.name)) + '</span>' +
              '<span>' + S.escapeHtml(slot.user.name) + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="tally-numbers">' +
            '<div class="tally-big-num"><span class="num">' + S.escapeHtml(S.formatIQD(slot.fareMoney, true)) + '</span></div>' +
            '<div class="tally-sub-num"><span class="num">' + slot.faresCount + '</span> ' + S.escapeHtml(S.t("faresUnit")) + '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    var adminForm = "";
    if (isAdmin && txSummary.payers.length > 0 && fareFormOpen) {
      var payerChips = txSummary.payers.map(function (slot) {
        var sel = fareDraft.userId === slot.user.id;
        return (
          '<button type="button" class="person-chip ' + (sel ? "selected" : "") + '" ' +
            'data-taxi-action="select-payer" data-user-id="' + S.escapeHtml(slot.user.id) + '">' +
            S.escapeHtml(slot.user.name) +
          '</button>'
        );
      }).join("");

      var farePresets = [3000, 4000, 5000, 6000].map(function (v) {
        return (
          '<button type="button" class="quick-amt-chip num" data-taxi-action="set-fare-preset" data-amt="' + v + '">' +
            S.formatIQD(v, false) +
          '</button>'
        );
      }).join("");

      adminForm =
        '<div style="border-top:1px solid var(--border-subtle); margin-top:12px; padding-top:12px;">' +
          (fareError ? '<div class="error-msg">' + S.escapeHtml(fareError) + '</div>' : '') +
          '<form id="taxi-fare-form" class="form-grid">' +
            '<div>' +
              '<label class="field-label">' + S.escapeHtml(S.t("taxiWhoPaid")) + '</label>' +
              '<div class="chip-row">' + payerChips + '</div>' +
            '</div>' +
            '<div style="display:grid; grid-template-columns:1.15fr 1fr; gap:10px;">' +
              '<div>' +
                '<label class="field-label" for="taxi-fare-amount">' + S.escapeHtml(S.t("taxiFareAmount")) + '</label>' +
                '<input id="taxi-fare-amount" type="text" inputmode="numeric" class="num amount-input-lg" value="' + S.escapeHtml(fareDraft.amountRaw) + '" placeholder="4,000" required />' +
                '<div class="quick-amounts">' + farePresets + '</div>' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="taxi-fare-date">' + S.escapeHtml(S.t("dateLabel")) + '</label>' +
                '<input id="taxi-fare-date" type="date" class="num" value="' + S.escapeHtml(fareDraft.date) + '" />' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="taxi-fare-note">' + S.escapeHtml(S.t("taxiNoteLabel")) + '</label>' +
              '<input id="taxi-fare-note" type="text" value="' + S.escapeHtml(fareDraft.note) + '" placeholder="' + S.escapeHtml(S.t("taxiNotePlaceholder")) + '" />' +
            '</div>' +
            '<button type="submit" class="btn-primary">' + S.escapeHtml(S.t("taxiSaveFareBtn")) + '</button>' +
          '</form>' +
        '</div>';
    }

    return (
      '<section class="elevated-card" style="margin-bottom:0;">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' + S.escapeHtml(S.t("taxiPayersPanelTitle")) + '</h2>' +
          (isAdmin && txSummary.payers.length > 0
            ? '<button type="button" class="btn-sm ' + (fareFormOpen ? "" : "btn-primary") + '" data-taxi-action="toggle-fare-form">' +
                S.escapeHtml(fareFormOpen ? S.t("closeComposerBtn") : S.t("taxiAddFareBtn")) +
              '</button>'
            : '') +
        '</div>' +
        '<div class="card-body">' +
          '<div class="tally-cards">' + cards + '</div>' +
          adminForm +
        '</div>' +
      '</section>'
    );
  }

  function renderDriversPanel(state, txSummary, isAdmin) {
    var rate = state.taxiDriveRate || 3000;

    var cards = txSummary.drivers.map(function (slot) {
      return (
        '<div class="tally-card driver-card">' +
          '<div>' +
            '<div class="tally-top-row">' +
              '<div class="tally-person">' +
                '<span class="avatar-mono" style="background:var(--taxi-amber-soft); color:var(--taxi-amber);">' + S.escapeHtml(UI.initialLetter(slot.user.name)) + '</span>' +
                '<span>' + S.escapeHtml(slot.user.name) + '</span>' +
              '</div>' +
            '</div>' +
            '<div class="tally-numbers">' +
              '<div class="tally-big-num"><span class="num">' + slot.drives + '</span> <span style="font-size:13px; font-weight:600;" class="ink-muted">' + S.escapeHtml(S.t("drivesUnit")) + '</span></div>' +
              '<div class="tally-sub-num"><strong style="color:var(--taxi-amber);"><span class="num">' + S.escapeHtml(S.formatIQD(slot.driveMoney, true)) + '</span></strong></div>' +
            '</div>' +
          '</div>' +
          (isAdmin
            ? '<button type="button" class="quick-drive-btn" style="white-space:nowrap;" data-taxi-action="quick-drive" data-user-id="' + S.escapeHtml(slot.user.id) + '">' +
                '<span class="num">+1</span> ' + S.escapeHtml(S.t("drivesUnit")) + ' · <span class="num">' + S.escapeHtml(S.formatIQD(rate, false)) + '</span>' +
              '</button>'
            : '') +
        '</div>'
      );
    }).join("");

    var adminForm = "";
    if (isAdmin && txSummary.drivers.length > 0 && customDriveFormOpen) {
      var driverChips = txSummary.drivers.map(function (slot) {
        var sel = driveDraft.userId === slot.user.id;
        return (
          '<button type="button" class="person-chip ' + (sel ? "selected" : "") + '" ' +
            'data-taxi-action="select-driver" data-user-id="' + S.escapeHtml(slot.user.id) + '">' +
            S.escapeHtml(slot.user.name) +
          '</button>'
        );
      }).join("");

      adminForm =
        '<div style="border-top:1px solid var(--border-subtle); margin-top:12px; padding-top:12px;">' +
          (driveError ? '<div class="error-msg">' + S.escapeHtml(driveError) + '</div>' : '') +
          '<form id="taxi-drive-form" class="form-grid">' +
            '<div>' +
              '<label class="field-label">' + S.escapeHtml(S.t("taxiWhoDrove")) + '</label>' +
              '<div class="chip-row">' + driverChips + '</div>' +
            '</div>' +
            '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
              '<div>' +
                '<label class="field-label" for="taxi-drive-count">' + S.escapeHtml(S.t("taxiDrivesCountInput")) + '</label>' +
                '<input id="taxi-drive-count" type="number" min="1" step="1" inputmode="numeric" class="num amount-input-lg" value="' + S.escapeHtml(driveDraft.drivesRaw) + '" required />' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="taxi-drive-date">' + S.escapeHtml(S.t("dateLabel")) + '</label>' +
                '<input id="taxi-drive-date" type="date" class="num" value="' + S.escapeHtml(driveDraft.date) + '" />' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="taxi-drive-note">' + S.escapeHtml(S.t("taxiNoteLabel")) + '</label>' +
              '<input id="taxi-drive-note" type="text" value="' + S.escapeHtml(driveDraft.note) + '" placeholder="' + S.escapeHtml(S.t("taxiNotePlaceholder")) + '" />' +
            '</div>' +
            '<button type="submit" class="btn-primary">' + S.escapeHtml(S.t("taxiAddDriveBtn")) + '</button>' +
          '</form>' +
        '</div>';
    }

    return (
      '<section class="elevated-card" style="margin-bottom:0;">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' + S.escapeHtml(S.t("taxiDriversPanelTitle")) + '</h2>' +
          (isAdmin && txSummary.drivers.length > 0
            ? '<button type="button" class="btn-sm" data-taxi-action="toggle-drive-form">' +
                S.escapeHtml(customDriveFormOpen ? S.t("closeComposerBtn") : S.t("taxiCustomDriveBtn")) +
              '</button>'
            : '') +
        '</div>' +
        '<div class="card-body">' +
          '<div class="tally-cards">' + cards + '</div>' +
          adminForm +
        '</div>' +
      '</section>'
    );
  }

  function renderTaxiLog(state, sessionUser) {
    var entries = state.taxiEntries || [];
    var isAdmin = sessionUser && sessionUser.isAdmin;
    var userMap = {};
    (state.users || []).forEach(function (u) { userMap[u.id] = u.name; });

    var bodyHtml = "";
    if (entries.length === 0) {
      bodyHtml = '<div class="card-body"><span class="ink-muted">' + S.escapeHtml(S.t("noTaxiEntries")) + '</span></div>';
    } else {
      var rows = entries.map(function (t) {
        var uName = userMap[t.userId] || "-";
        var isOpen = Boolean(expandedTaxiEntries[t.id]);
        var hasOpenReport = (state.reports || []).some(function (r) {
          return !r.resolved && r.targetType === "taxi" && r.targetId === t.id;
        });

        var titleText = "";
        var subText = "";
        var summaryStr = "";
        var extraInside = "";

        if (t.entryType === "fare") {
          titleText = uName + (t.note ? " — " + t.note : "");
          subText = S.t("taxiTypeFare");
          summaryStr = S.t("taxiTypeFare") + " · " + uName + " — " + S.formatIQD(t.amount, true);
        } else if (t.entryType === "drive") {
          titleText = uName + " (" + t.drives + " " + S.t("drivesUnit") + ")" + (t.note ? " — " + t.note : "");
          subText = S.t("taxiTypeDrive");
          summaryStr = S.t("taxiTypeDrive") + " · " + uName + " — " + S.formatIQD(t.amount, true);
          extraInside = '<div style="font-size:12px; margin-bottom:8px;" class="ink-muted"><span class="num">' + t.drives + ' &times; ' + S.escapeHtml(S.formatIQD(t.rate || 3000, true)) + '</span></div>';
        } else {
          titleText = S.t("taxiTypePayout");
          subText = t.date;
          summaryStr = S.t("taxiTypePayout") + " — " + S.formatIQD(t.amount, true);
          var tags = (t.breakdown || []).map(function (b) {
            return '<span class="split-tag"><strong>' + S.escapeHtml(b.name) + ':</strong> <span class="num">' + S.escapeHtml(S.formatIQD(b.amount, true)) + '</span></span>';
          }).join("");
          if (tags) extraInside = '<div class="split-tags">' + tags + '</div>';
        }

        var detailsHtml = "";
        if (isOpen) {
          var rightHtml = isAdmin
            ? '<button type="button" class="btn-sm btn-ghost ink-neg" data-taxi-action="delete-entry" data-entry-id="' + S.escapeHtml(t.id) + '">' + S.escapeHtml(S.t("deleteBtn")) + '</button>'
            : '';

          detailsHtml =
            '<div class="tap-details">' +
              '<div class="detail-surface">' +
                '<div style="font-size:11.5px; margin-bottom:8px;" class="ink-muted"><span class="num">#' + t.seq + ' · ' + S.escapeHtml(t.date) + '</span></div>' +
                extraInside +
                UI.renderAttachedReports(t, "taxi", state, sessionUser) +
                UI.renderEntryMetaBar(t, "taxi", state, sessionUser, summaryStr, rightHtml) +
              '</div>' +
            '</div>';
        }

        var mutedStyle = t.settledInPayoutId && t.entryType !== "payout" ? ' style="opacity:0.62;"' : "";
        var itemCls = "tap-item" + (isOpen ? " open" : "") + (hasOpenReport ? " is-reported" : "");

        return (
          '<div class="' + itemCls + '" id="entry-card-' + S.escapeHtml(t.id) + '"' + mutedStyle + '>' +
            '<div class="tap-row" data-taxi-action="toggle-entry" data-entry-id="' + S.escapeHtml(t.id) + '">' +
              '<div class="tap-left">' +
                (hasOpenReport ? '<span class="dot-indicator neg"></span>' : '') +
                '<div class="tap-title-group">' +
                  '<div class="tap-title">' + S.escapeHtml(titleText) + '</div>' +
                  '<div class="tap-subtitle">' + S.escapeHtml(subText) + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="tap-right">' +
                '<span class="tap-amount"><span class="num">' + S.escapeHtml(S.formatIQD(t.amount, true)) + '</span></span>' +
                '<span class="tap-chevron">&#9662;</span>' +
              '</div>' +
            '</div>' +
            detailsHtml +
          '</div>'
        );
      }).join("");

      bodyHtml = '<div class="tap-list">' + rows + '</div>';
    }

    return (
      '<section class="elevated-card stagger-3">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' +
            S.escapeHtml(S.t("taxiLogTitle")) +
            ' <span class="count-pill">' + entries.length + '</span>' +
          '</h2>' +
        '</div>' +
        bodyHtml +
      '</section>'
    );
  }

  function render(state, isSyncing) {
    syncInputsFromDOM();
    S.applyDocumentPrefs();
    document.title = S.t("taxiAppName");

    var sessionUser = S.getSessionUser();
    if (!sessionUser) {
      appEl.innerHTML =
        UI.renderTopbar("taxi", isSyncing) +
        UI.renderLoginGate(state, loginError);
      return;
    }

    var txSummary = S.computeTaxiSummary(state);
    ensureTaxiDrafts(txSummary);
    var isAdmin = Boolean(sessionUser.isAdmin);

    appEl.innerHTML =
      UI.renderTopbar("taxi", isSyncing) +
      '<main class="container">' +
        UI.renderOpenReportsSection(state, sessionUser, "taxi") +
        renderTaxiHero(state, txSummary, isAdmin) +
        '<div class="taxi-two-col stagger-2">' +
          renderPayersPanel(txSummary, isAdmin) +
          renderDriversPanel(state, txSummary, isAdmin) +
        '</div>' +
        renderTaxiLog(state, sessionUser) +
      '</main>' +
      UI.renderCommonModal();
  }

  UI.bindCommonEvents(
    appEl,
    function () { render(S.getState(), false); },
    function (jumpId) {
      expandedTaxiEntries[jumpId] = true;
      render(S.getState(), false);
    }
  );

  appEl.addEventListener("click", async function (e) {
    var btn = e.target.closest("[data-taxi-action]");
    if (!btn) return;
    var act = btn.getAttribute("data-taxi-action");
    var state = S.getState();
    var sessionUser = S.getSessionUser();
    syncInputsFromDOM();

    if (act === "toggle-fare-form") {
      fareFormOpen = !fareFormOpen;
      render(state, false);
    } else if (act === "toggle-drive-form") {
      customDriveFormOpen = !customDriveFormOpen;
      render(state, false);
    } else if (act === "toggle-entry") {
      var eid = btn.getAttribute("data-entry-id");
      expandedTaxiEntries[eid] = !expandedTaxiEntries[eid];
      render(state, false);
    } else if (act === "select-payer") {
      fareDraft.userId = btn.getAttribute("data-user-id");
      render(state, false);
    } else if (act === "set-fare-preset") {
      fareDraft.amountRaw = btn.getAttribute("data-amt") || "";
      render(state, false);
    } else if (act === "select-driver") {
      driveDraft.userId = btn.getAttribute("data-user-id");
      render(state, false);
    } else if (act === "quick-drive") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      var driverId = btn.getAttribute("data-user-id");
      await S.dispatch({
        type: "ADD_TAXI_DRIVE",
        payload: {
          userId: driverId,
          drives: 1,
          rate: state.taxiDriveRate || 3000,
          date: S.todayISO(),
          note: ""
        }
      });
      UI.showToast(S.t("toastSaved"));
    } else if (act === "delete-entry") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      if (!window.confirm(S.t("confirmDelete"))) return;
      await S.dispatch({
        type: "DELETE_TAXI_ENTRY",
        payload: { id: btn.getAttribute("data-entry-id") }
      });
      UI.showToast(S.t("toastDeleted"));
    } else if (act === "mark-payout") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      if (!window.confirm(S.t("taxiPayoutConfirm"))) return;
      await S.dispatch({
        type: "MARK_TAXI_PAYOUT",
        payload: { adminId: sessionUser.id }
      });
      UI.showToast(S.t("toastSettled"));
    } else if (act === "change-rate") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      var raw = window.prompt(S.t("taxiRateLabel"), String(state.taxiDriveRate || 3000));
      if (raw == null) return;
      var parsed = S.parseCleanInt(raw);
      if (parsed > 0) {
        await S.dispatch({ type: "SET_TAXI_RATE", payload: { rate: parsed } });
        UI.showToast(S.t("savedMsg"));
      }
    }
  });

  appEl.addEventListener("submit", async function (e) {
    if (e.target && e.target.id === "pare-login-form") {
      e.preventDefault();
      var uid = document.getElementById("login-user-select").value;
      var pin = document.getElementById("login-pin-input").value;
      var res = S.loginWithPin(uid, pin);
      if (!res.ok) {
        loginError = S.t("wrongPin");
        render(S.getState(), false);
        return;
      }
      loginError = "";
      render(S.getState(), false);
      return;
    }

    if (e.target && e.target.id === "taxi-fare-form") {
      e.preventDefault();
      syncInputsFromDOM();
      var amt = S.parseCleanInt(fareDraft.amountRaw);
      if (amt <= 0 || !fareDraft.userId) {
        fareError = S.t("errEnterAmount");
        render(S.getState(), false);
        return;
      }
      fareError = "";
      var payload = {
        userId: fareDraft.userId,
        amount: amt,
        date: fareDraft.date || S.todayISO(),
        note: fareDraft.note
      };
      fareDraft.amountRaw = "";
      fareDraft.note = "";
      fareFormOpen = false;
      await S.dispatch({ type: "ADD_TAXI_FARE", payload: payload });
      UI.showToast(S.t("toastSaved"));
      return;
    }

    if (e.target && e.target.id === "taxi-drive-form") {
      e.preventDefault();
      syncInputsFromDOM();
      var cnt = S.parseCleanInt(driveDraft.drivesRaw);
      if (cnt <= 0 || !driveDraft.userId) {
        driveError = S.t("errEnterAmount");
        render(S.getState(), false);
        return;
      }
      driveError = "";
      var dPayload = {
        userId: driveDraft.userId,
        drives: cnt,
        rate: S.getState().taxiDriveRate || 3000,
        date: driveDraft.date || S.todayISO(),
        note: driveDraft.note
      };
      driveDraft.drivesRaw = "1";
      driveDraft.note = "";
      customDriveFormOpen = false;
      await S.dispatch({ type: "ADD_TAXI_DRIVE", payload: dPayload });
      UI.showToast(S.t("toastSaved"));
    }
  });

  S.subscribe(function (st, syncing) {
    render(st, syncing);
  });

  render(S.getState(), false);
  if (S.getCloudUrl()) {
    S.syncFromCloud();
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && S.getCloudUrl()) {
      S.syncFromCloud();
    }
  });
})();
