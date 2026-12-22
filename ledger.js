/* ==========================================================================
   PARE - STREAMLINED MAIN PAGE CONTROLLER
   - Payments list right in the primary top spot (tap any payment for details)
   - Who Owes Whom hidden from viewers until Admin approves visibility
   - Individual Account details hidden until tapped
   - گایەلەکە archives the whole session with Admin approval message to History
   ========================================================================== */

(function () {
  var S = window.PareStore;
  var UI = window.PareUI;
  var appEl = document.getElementById("app");

  S.applyDocumentPrefs();

  var loginError = "";
  var formError = "";
  var filterPersonId = "ALL";

  // Progressive disclosure toggles (details hidden until tapped)
  var composerOpen = false;
  var expandedPayments = {};  // calcId -> boolean
  var expandedAccounts = {};  // userId -> boolean
  var settlementsBodyOpen = true;
  var expandedPairs = {};     // pairKey -> boolean

  var formDraft = {
    editId: null,
    description: "",
    amountRaw: "",
    date: S.todayISO(),
    paidBy: null,
    involved: [],
    directLoanMode: false
  };

  // Page modals: loan-decision | settle | gayalaka
  var pageModal = null;

  function ensureDraftDefaults(state) {
    var activeUsers = (state.users || []).filter(function (u) { return u.active !== false; });
    if (activeUsers.length === 0) return;
    var validIds = {};
    activeUsers.forEach(function (u) { validIds[u.id] = true; });
    var sessionUser = S.getSessionUser();

    if (!formDraft.paidBy || !validIds[formDraft.paidBy]) {
      formDraft.paidBy = (sessionUser && validIds[sessionUser.id]) ? sessionUser.id : activeUsers[0].id;
    }
    formDraft.involved = (formDraft.involved || []).filter(function (id) { return validIds[id]; });
    if (formDraft.involved.length === 0 && !formDraft.directLoanMode && !formDraft.editId) {
      formDraft.involved = [formDraft.paidBy];
    }
  }

  function syncDraftInputsFromDOM() {
    var descEl = document.getElementById("calc-desc-input");
    var amtEl = document.getElementById("calc-amount-input");
    var dateEl = document.getElementById("calc-date-input");
    if (descEl) formDraft.description = descEl.value;
    if (amtEl) formDraft.amountRaw = amtEl.value;
    if (dateEl && dateEl.value) formDraft.date = dateEl.value;
  }

  function renderCompactSummaryStrip(state, summary, sessionUser) {
    var myAcc = summary.accounts[sessionUser.id] || { netBalance: 0 };
    var myNet = myAcc.netBalance || 0;
    var netCls = myNet > 0 ? "ink-pos" : (myNet < 0 ? "ink-neg" : "");
    var netPrefix = myNet > 0 ? "+" : "";

    var totalGroupSpend = 0;
    (state.calculations || []).forEach(function (c) {
      if (c.type === "expense" && c.status === "approved") {
        totalGroupSpend += c.amount;
      }
    });

    var roleText = sessionUser.isAdmin ? S.t("roleAdmin") : S.t("roleViewer");
    var showMyNet = sessionUser.isAdmin || Boolean(state.showAccountsToViewers);

    return (
      '<section class="summary-strip stagger-1">' +
        '<div class="summary-user">' +
          '<div style="cursor:pointer;" data-common-action="open-own-avatar" title="' + S.escapeHtml(S.t("profilePhotoLabel")) + '">' +
            UI.renderUserAvatar(sessionUser) +
          '</div>' +
          '<div>' +
            '<div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">' +
              '<strong>' + S.escapeHtml(sessionUser.name) + '</strong>' +
              '<span class="role-pill ' + (sessionUser.isAdmin ? "admin" : "") + '">' + S.escapeHtml(roleText) + '</span>' +
              '<button type="button" class="btn-sm btn-ghost" style="padding:2px 7px; min-height:22px; font-size:11px;" data-common-action="open-own-avatar">' +
                S.escapeHtml(S.t("changeOwnPhotoBtn")) +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="summary-metrics">' +
          (showMyNet ? (
            '<div>' +
              '<div class="summary-stat-label">' + S.escapeHtml(S.t("yourNetLabel")) + '</div>' +
              '<div class="summary-stat-val ' + netCls + '"><span class="num">' + netPrefix + S.escapeHtml(S.formatIQD(myNet, true)) + '</span></div>' +
            '</div>'
          ) : '') +
          '<div>' +
            '<div class="summary-stat-label">' + S.escapeHtml(S.t("sessionTotalLabel")) + '</div>' +
            '<div class="summary-stat-val"><span class="num">' + S.escapeHtml(S.formatIQD(totalGroupSpend, true)) + '</span></div>' +
          '</div>' +
        '</div>' +
      '</section>'
    );
  }

  function renderPendingUsersStrip(state, sessionUser) {
    if (!sessionUser || !sessionUser.isAdmin) return "";
    var pendingUsers = state.pendingUsers || [];
    if (pendingUsers.length === 0) return "";

    var rows = pendingUsers.map(function (pu) {
      return (
        '<div class="tap-item">' +
          '<div style="padding:11px 16px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">' +
            '<div style="display:flex; align-items:center; gap:10px;">' +
              UI.renderUserAvatar(pu) +
              '<strong>' + S.escapeHtml(pu.name) + '</strong>' +
            '</div>' +
            '<div class="chip-row">' +
              '<button type="button" class="btn-sm btn-pos" data-ledger-action="approve-user-req" data-req-id="' + S.escapeHtml(pu.id) + '">' +
                S.escapeHtml(S.t("approveUserBtn")) +
              '</button>' +
              '<button type="button" class="btn-sm btn-neg" data-ledger-action="reject-user-req" data-req-id="' + S.escapeHtml(pu.id) + '">' +
                S.escapeHtml(S.t("rejectUserBtn")) +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    return (
      '<section class="elevated-card alert-warn stagger-1">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title ink-warn">' +
            '<span class="dot-indicator warn"></span>' +
            S.escapeHtml(S.t("pendingUsersTitle")) +
            ' <span class="count-pill">' + pendingUsers.length + '</span>' +
          '</h2>' +
        '</div>' +
        '<div class="tap-list">' + rows + '</div>' +
      '</section>'
    );
  }

  // Strictly visible ONLY to Admin and the involved recipient (c.approvalRequiredFrom)
  function renderPendingLoansStrip(summary, sessionUser) {
    var pending = (summary.pendingLoans || []).filter(function (c) {
      return S.canUserSeePendingLoan(c, sessionUser);
    });
    if (pending.length === 0) return "";
    var userMap = summary.userMap;

    var rows = pending.map(function (c) {
      var payerName = (userMap[c.paidBy] && userMap[c.paidBy].name) || c.paidBy;
      var isAdminQueue = c.approvalRequiredFrom === "ADMIN" || c.needsAdminApproval;
      var targetId = c.approvalRequiredFrom || (c.involved && c.involved[0]);
      var targetName = isAdminQueue
        ? S.t("roleAdmin")
        : ((userMap[targetId] && userMap[targetId].name) || targetId);
      var subDetail = isAdminQueue
        ? ('(' + S.escapeHtml(payerName) + ' · <span class="num">' + (c.involved ? c.involved.length : 1) + '</span>)')
        : ('(' + S.escapeHtml(payerName) + ' ' + S.escapeHtml(S.t("paidForOnly")) + ' <strong>' + S.escapeHtml(targetName) + '</strong>)');

      return (
        '<div class="tap-item">' +
          '<div style="padding:11px 16px; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px;">' +
            '<div>' +
              '<strong>' + S.escapeHtml(c.description) + '</strong> ' +
              '<span class="ink-muted" style="font-size:12px;">' + subDetail + '</span>' +
            '</div>' +
            '<div class="chip-row">' +
              '<span class="tap-amount ink-warn"><span class="num">' + S.escapeHtml(S.formatIQD(c.amount, true)) + '</span></span>' +
              '<button type="button" class="btn-sm btn-pos" data-ledger-action="open-loan-decision" data-calc-id="' + S.escapeHtml(c.id) + '" data-decision="approve">' +
                S.escapeHtml(S.t("approveBtn")) +
              '</button>' +
              '<button type="button" class="btn-sm btn-neg" data-ledger-action="open-loan-decision" data-calc-id="' + S.escapeHtml(c.id) + '" data-decision="reject">' +
                S.escapeHtml(S.t("rejectBtn")) +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }).join("");

    return (
      '<section class="elevated-card alert-warn stagger-1">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title ink-warn">' +
            '<span class="dot-indicator warn"></span>' +
            S.escapeHtml(S.t("pendingSectionTitle")) +
            ' <span class="count-pill">' + pending.length + '</span>' +
          '</h2>' +
        '</div>' +
        '<div class="tap-list">' + rows + '</div>' +
      '</section>'
    );
  }

  function renderSplitPreviewContent(state) {
    var activeUsers = (state.users || []).filter(function (u) { return u.active !== false; });
    var userMap = {};
    (state.users || []).forEach(function (u) { userMap[u.id] = u.name; });

    var amt = S.parseCleanInt(formDraft.amountRaw);
    var involved = formDraft.involved || [];
    var paidBy = formDraft.paidBy;

    if (involved.length === 0) {
      return '<div class="ink-muted" style="font-size:12px;">' + S.escapeHtml(S.t("errSelectInvolved")) + '</div>';
    }

    var isAll = activeUsers.length > 1 && involved.length === activeUsers.length &&
      activeUsers.every(function (u) { return involved.indexOf(u.id) !== -1; });
    var isLoan = S.isCaseDLoan(paidBy, involved);
    var payerIncluded = involved.indexOf(paidBy) !== -1;

    var headerText = "";
    if (isLoan) {
      headerText = S.t("caseDirectLoanText", { name: userMap[involved[0]] || involved[0] });
    } else if (isAll) {
      headerText = S.t("caseAllText", { n: involved.length });
    } else if (!payerIncluded) {
      headerText = S.t("caseMultiNoPayerText", { n: involved.length });
    } else {
      headerText = S.t("caseSubsetText", { n: involved.length });
    }

    var sessionUser = S.getSessionUser();
    var viewerNeedsAdmin = sessionUser && !sessionUser.isAdmin && !isLoan && !formDraft.editId;
    if (viewerNeedsAdmin) {
      headerText += " · " + S.t("needsAdminApprovalHint");
    }

    var shares = S.computeShares(amt, paidBy, involved);
    var itemsHtml = involved.map(function (uid) {
      var uName = userMap[uid] || uid;
      var sh = shares[uid] || 0;
      return (
        '<div class="share-pill">' +
          '<strong>' + S.escapeHtml(uName) + ':</strong>' +
          '<span class="num" style="font-weight:800;">' + S.escapeHtml(S.formatIQD(sh, false)) + '</span>' +
        '</div>'
      );
    }).join("");

    return (
      '<div class="preview-header ' + ((isLoan || viewerNeedsAdmin) ? "ink-warn" : "") + '">' + S.escapeHtml(headerText) + '</div>' +
      '<div class="share-grid">' + itemsHtml + '</div>'
    );
  }

  function updatePreviewInPlace() {
    var box = document.getElementById("split-preview-box");
    if (box) box.innerHTML = renderSplitPreviewContent(S.getState());
  }

  function renderAdminComposer(state, sessionUser) {
    if (!sessionUser) return "";
    ensureDraftDefaults(state);

    var isOpen = composerOpen || Boolean(formDraft.editId);
    if (!isOpen) {
      return (
        '<div style="margin-bottom:14px;" class="stagger-2">' +
          '<button type="button" class="btn-add-green" style="width:100%; min-height:44px; border-radius:14px;" data-ledger-action="toggle-composer">' +
            S.escapeHtml(S.t("addPaymentToggle")) +
          '</button>' +
        '</div>'
      );
    }

    var activeUsers = (state.users || []).filter(function (u) { return u.active !== false; });
    var isAllSelected = activeUsers.length > 0 &&
      formDraft.involved.length === activeUsers.length &&
      activeUsers.every(function (u) { return formDraft.involved.indexOf(u.id) !== -1; });

    var paidByChips = activeUsers.map(function (u) {
      var sel = formDraft.paidBy === u.id;
      return (
        '<button type="button" class="person-chip ' + (sel ? "selected" : "") + '" ' +
          'data-ledger-action="select-payer" data-user-id="' + S.escapeHtml(u.id) + '">' +
          S.escapeHtml(u.name) +
        '</button>'
      );
    }).join("");

    var involvedChips = activeUsers.map(function (u) {
      var sel = formDraft.involved.indexOf(u.id) !== -1;
      return (
        '<button type="button" class="person-chip ' + (sel ? "selected" : "") + '" ' +
          'data-ledger-action="toggle-involved" data-user-id="' + S.escapeHtml(u.id) + '">' +
          S.escapeHtml(u.name) +
        '</button>'
      );
    }).join("");

    var isLoanNow = S.isCaseDLoan(formDraft.paidBy, formDraft.involved);

    var quickAmts = [1000, 5000, 10000, 25000].map(function (val) {
      return (
        '<button type="button" class="quick-amt-chip num" data-ledger-action="add-quick-amount" data-add-amt="' + val + '">' +
          '+' + S.formatIQD(val, false) +
        '</button>'
      );
    }).join("");

    return (
      '<section class="elevated-card stagger-2" id="composer-card">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' + S.escapeHtml(formDraft.editId ? S.t("editCalcTitle") : S.t("addPaymentToggle")) + '</h2>' +
          '<button type="button" class="btn-sm btn-ghost" data-ledger-action="' + (formDraft.editId ? "cancel-edit" : "toggle-composer") + '">' +
            S.escapeHtml(formDraft.editId ? S.t("cancelEditBtn") : S.t("closeComposerBtn")) +
          '</button>' +
        '</div>' +
        '<div class="card-body">' +
          (formError ? '<div class="error-msg">' + S.escapeHtml(formError) + '</div>' : '') +
          '<form id="admin-calc-form" class="form-grid">' +
            '<div class="composer-top-row">' +
              '<div>' +
                '<label class="field-label" for="calc-desc-input">' + S.escapeHtml(S.t("descLabel")) + '</label>' +
                '<input id="calc-desc-input" type="text" value="' + S.escapeHtml(formDraft.description) + '" placeholder="' + S.escapeHtml(S.t("descPlaceholder")) + '" />' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="calc-amount-input">' + S.escapeHtml(S.t("amountLabel")) + '</label>' +
                '<input id="calc-amount-input" type="text" inputmode="numeric" class="num amount-input-lg" value="' + S.escapeHtml(formDraft.amountRaw) + '" placeholder="' + S.escapeHtml(S.t("amountPlaceholder")) + '" />' +
                '<div class="quick-amounts">' + quickAmts + '</div>' +
              '</div>' +
              '<div>' +
                '<label class="field-label" for="calc-date-input">' + S.escapeHtml(S.t("dateLabel")) + '</label>' +
                '<input id="calc-date-input" type="date" class="num" value="' + S.escapeHtml(formDraft.date) + '" />' +
              '</div>' +
            '</div>' +

            '<div>' +
              '<label class="field-label">' + S.escapeHtml(S.t("paidByLabel")) + '</label>' +
              '<div class="chip-row">' + paidByChips + '</div>' +
            '</div>' +

            '<div>' +
              '<label class="field-label">' + S.escapeHtml(S.t("involvedLabel")) + '</label>' +
              '<div class="chip-row" style="margin-bottom:6px;">' +
                '<button type="button" class="person-chip gshti-btn ' + (isAllSelected ? "selected" : "") + '" data-ledger-action="select-gshti">' +
                  S.escapeHtml(S.t("gshtiBtn")) +
                '</button>' +
                involvedChips +
              '</div>' +
              '<div class="chip-row">' +
                '<button type="button" class="btn-sm ' + (isLoanNow || formDraft.directLoanMode ? "btn-warn" : "") + '" data-ledger-action="mode-direct-loan">' +
                  S.escapeHtml(S.t("directLoanBtn")) +
                '</button>' +
                '<button type="button" class="btn-sm btn-ghost" data-ledger-action="reset-involved">' +
                  S.escapeHtml(S.t("clearBtn")) +
                '</button>' +
              '</div>' +
            '</div>' +

            '<div class="preview-box" id="split-preview-box">' +
              renderSplitPreviewContent(state) +
            '</div>' +

            '<div class="chip-row">' +
              '<button type="submit" class="btn-add-green" style="min-width:150px;">' +
                S.escapeHtml(formDraft.editId ? S.t("updateCalcBtn") : S.t("saveCalcBtn")) +
              '</button>' +
              (formDraft.editId ? '<button type="button" data-ledger-action="cancel-edit">' + S.escapeHtml(S.t("cancelEditBtn")) + '</button>' : '') +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>'
    );
  }

  function buildPaymentSummaryString(c, userMap) {
    var payerName = (userMap[c.paidBy] && userMap[c.paidBy].name) || c.paidBy;
    if (c.type === "repayment") {
      var toName = (userMap[c.paidTo] && userMap[c.paidTo].name) || c.paidTo;
      return S.t("paidBackText", { from: payerName, to: toName }) + " — " + S.formatIQD(c.amount, true);
    }
    return (c.description || "-") + " — " + S.formatIQD(c.amount, true) + " (" + payerName + ")";
  }

  // PRIMARY SECTION: Simple Payments List right at the top (details hidden until tapped!)
  function renderPaymentsSection(state, summary, sessionUser) {
    var userMap = summary.userMap;
    var isAdmin = sessionUser && sessionUser.isAdmin;

    var rowsData = (state.calculations || []).filter(function (c) {
      if (!S.canUserSeePendingLoan(c, sessionUser)) return false;
      if (filterPersonId === "ALL") return true;
      if (c.paidBy === filterPersonId || c.paidTo === filterPersonId) return true;
      if (Array.isArray(c.involved) && c.involved.indexOf(filterPersonId) !== -1) return true;
      return false;
    });

    var filterIndicator = "";
    if (filterPersonId !== "ALL") {
      var fName = (userMap[filterPersonId] && userMap[filterPersonId].name) || filterPersonId;
      filterIndicator =
        '<button type="button" class="btn-sm" data-ledger-action="filter-person" data-user-id="ALL">' +
          S.escapeHtml(fName) + ' &times; (' + S.escapeHtml(S.t("showAllRows")) + ')' +
        '</button>';
    }

    var listContent = "";
    if (rowsData.length === 0) {
      listContent = '<div class="card-body"><span class="ink-muted">' + S.escapeHtml(S.t("noCalculations")) + '</span></div>';
    } else {
      var itemsHtml = rowsData.map(function (c) {
        var payerName = (userMap[c.paidBy] && userMap[c.paidBy].name) || c.paidBy;
        var isOpen = Boolean(expandedPayments[c.id]);
        var hasOpenReport = (state.reports || []).some(function (r) {
          return !r.resolved && r.targetType === "calculation" && r.targetId === c.id;
        });

        var titleText = "";
        var subtitleText = "";
        if (c.type === "repayment") {
          var toName = (userMap[c.paidTo] && userMap[c.paidTo].name) || c.paidTo;
          titleText = S.t("paidBackText", { from: payerName, to: toName });
          subtitleText = S.t("repaymentTag");
        } else {
          titleText = c.description;
          subtitleText = payerName;
        }

        var statusDot = "";
        if (hasOpenReport) {
          statusDot = '<span class="dot-indicator neg"></span>';
        } else if (c.status === "pending") {
          statusDot = '<span class="dot-indicator warn"></span>';
        }

        var itemCls = "tap-item" + (isOpen ? " open" : "");
        if (c.status === "pending") itemCls += " is-pending";
        else if (hasOpenReport) itemCls += " is-reported";

        var detailsHtml = "";
        if (isOpen) {
          var splitTagsHtml = "";
          if (c.type === "expense") {
            var shares = c.shares || S.computeShares(c.amount, c.paidBy, c.involved);
            var tags = (c.involved || []).map(function (uid) {
              var nm = (userMap[uid] && userMap[uid].name) || uid;
              return '<span class="split-tag"><strong>' + S.escapeHtml(nm) + ':</strong> <span class="num">' + S.escapeHtml(S.formatIQD(shares[uid] || 0, false)) + '</span></span>';
            }).join("");
            splitTagsHtml = '<div class="split-tags">' + tags + '</div>';
          } else if (c.description) {
            splitTagsHtml = '<div style="font-size:12.5px; margin-bottom:8px;" class="ink-muted">' + S.escapeHtml(c.description) + '</div>';
          }

          var statusText = c.type === "repayment"
            ? S.t("repaymentTag")
            : (c.status === "pending" ? S.t("statusPending") : (c.status === "rejected" ? S.t("statusRejected") : S.t("statusCounted")));

          var rightControls = "";
          if (c.type === "expense" && c.status === "pending" && (isAdmin || (sessionUser && sessionUser.id === c.approvalRequiredFrom))) {
            rightControls +=
              '<button type="button" class="btn-sm btn-pos" data-ledger-action="open-loan-decision" data-calc-id="' + S.escapeHtml(c.id) + '" data-decision="approve">' + S.escapeHtml(S.t("approveBtn")) + '</button>' +
              '<button type="button" class="btn-sm btn-neg" data-ledger-action="open-loan-decision" data-calc-id="' + S.escapeHtml(c.id) + '" data-decision="reject">' + S.escapeHtml(S.t("rejectBtn")) + '</button>';
          }
          if (isAdmin) {
            if (c.type === "expense") {
              rightControls += '<button type="button" class="btn-sm btn-ghost" data-ledger-action="edit-calc" data-calc-id="' + S.escapeHtml(c.id) + '">' + S.escapeHtml(S.t("editBtn")) + '</button>';
            }
            rightControls += '<button type="button" class="btn-sm btn-ghost ink-neg" data-ledger-action="delete-calc" data-calc-id="' + S.escapeHtml(c.id) + '">' + S.escapeHtml(S.t("deleteBtn")) + '</button>';
          }

          var summaryStr = buildPaymentSummaryString(c, userMap);

          detailsHtml =
            '<div class="tap-details">' +
              '<div class="detail-surface">' +
                '<div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; margin-bottom:8px;" class="ink-muted">' +
                  '<span class="num">#' + c.seq + ' · ' + S.escapeHtml(c.date) + '</span>' +
                  '<span class="mini-badge ' + (c.status === "pending" ? "warn" : (c.status === "rejected" ? "neg" : "pos")) + '">' + S.escapeHtml(statusText) + '</span>' +
                '</div>' +
                splitTagsHtml +
                UI.renderAttachedReports(c, "calculation", state, sessionUser) +
                UI.renderEntryMetaBar(c, "calculation", state, sessionUser, summaryStr, rightControls) +
              '</div>' +
            '</div>';
        }

        var amtStyle = c.status === "rejected" ? ' style="text-decoration:line-through; opacity:0.55;"' : "";

        return (
          '<div class="' + itemCls + '" id="entry-card-' + S.escapeHtml(c.id) + '">' +
            '<div class="tap-row" data-ledger-action="toggle-payment" data-calc-id="' + S.escapeHtml(c.id) + '">' +
              '<div class="tap-left">' +
                statusDot +
                '<div class="tap-title-group">' +
                  '<div class="tap-title">' + S.escapeHtml(titleText) + '</div>' +
                  '<div class="tap-subtitle">' + S.escapeHtml(subtitleText) + '</div>' +
                '</div>' +
              '</div>' +
              '<div class="tap-right">' +
                '<span class="tap-amount"' + amtStyle + '><span class="num">' + S.escapeHtml(S.formatIQD(c.amount, true)) + '</span></span>' +
                '<span class="tap-chevron">&#9662;</span>' +
              '</div>' +
            '</div>' +
            detailsHtml +
          '</div>'
        );
      }).join("");

      listContent = '<div class="tap-list">' + itemsHtml + '</div>';
    }

    return (
      '<section class="elevated-card stagger-2">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' +
            S.escapeHtml(S.t("ledgerTitle")) +
            ' <span class="count-pill">' + rowsData.length + '</span>' +
          '</h2>' +
          filterIndicator +
        '</div>' +
        listContent +
      '</section>'
    );
  }

  // INDIVIDUAL ACCOUNTS: Hidden from viewers until Admin approves!
  function renderAccountsSection(state, summary, sessionUser) {
    var isAdmin = sessionUser && sessionUser.isAdmin;
    var visibleToViewers = Boolean(state.showAccountsToViewers);
    if (!isAdmin && !visibleToViewers) {
      return "";
    }

    var visibilityControls = "";
    if (isAdmin) {
      visibilityControls =
        '<div class="chip-row">' +
          '<span class="mini-badge ' + (visibleToViewers ? "pos" : "warn") + '">' +
            S.escapeHtml(visibleToViewers ? S.t("visibleToAllTag") : S.t("hiddenFromViewersTag")) +
          '</span>' +
          '<button type="button" class="btn-sm ' + (visibleToViewers ? "" : "btn-pos") + '" data-ledger-action="toggle-accounts-visibility">' +
            S.escapeHtml(visibleToViewers ? S.t("hideFromAllBtn") : S.t("showToAllBtn")) +
          '</button>' +
        '</div>';
    }

    var list = (summary.accountList || []).filter(function (a) { return a && a.user.active !== false; });
    var itemsHtml = list.map(function (a) {
      var uid = a.user.id;
      var isOpen = Boolean(expandedAccounts[uid]);
      var net = a.netBalance;
      var netCls = net > 0 ? "ink-pos" : (net < 0 ? "ink-neg" : "ink-muted");
      var netPrefix = net > 0 ? "+" : "";

      var detailsHtml = "";
      if (isOpen) {
        detailsHtml =
          '<div class="tap-details">' +
            '<div class="detail-surface">' +
              '<div class="stats-grid-4">' +
                '<div class="stat-cell">' +
                  '<div class="stat-cell-label">' + S.escapeHtml(S.t("colTotalPaid")) + '</div>' +
                  '<div class="stat-cell-val"><span class="num">' + S.escapeHtml(S.formatIQD(a.paidOut, false)) + '</span></div>' +
                '</div>' +
                '<div class="stat-cell">' +
                  '<div class="stat-cell-label">' + S.escapeHtml(S.t("colTotalSpent")) + '</div>' +
                  '<div class="stat-cell-val"><span class="num">' + S.escapeHtml(S.formatIQD(a.ownSpend, false)) + '</span></div>' +
                '</div>' +
                '<div class="stat-cell">' +
                  '<div class="stat-cell-label">' + S.escapeHtml(S.t("colToReceive")) + '</div>' +
                  '<div class="stat-cell-val ink-pos"><span class="num">' + S.escapeHtml(S.formatIQD(a.toReceive, false)) + '</span></div>' +
                '</div>' +
                '<div class="stat-cell">' +
                  '<div class="stat-cell-label">' + S.escapeHtml(S.t("colOwesOthers")) + '</div>' +
                  '<div class="stat-cell-val ink-neg"><span class="num">' + S.escapeHtml(S.formatIQD(a.owesOthers, false)) + '</span></div>' +
                '</div>' +
              '</div>' +
              '<div style="margin-top:9px;">' +
                '<button type="button" class="btn-sm" data-ledger-action="filter-person" data-user-id="' + S.escapeHtml(filterPersonId === uid ? "ALL" : uid) + '">' +
                  S.escapeHtml(filterPersonId === uid ? S.t("showAllRows") : S.t("filterPaymentsBtn")) +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>';
      }

      return (
        '<div class="tap-item ' + (isOpen ? "open" : "") + '">' +
          '<div class="tap-row" data-ledger-action="toggle-account" data-user-id="' + S.escapeHtml(uid) + '">' +
            '<div class="tap-left">' +
              UI.renderUserAvatar(a.user) +
              '<span class="tap-title">' + S.escapeHtml(a.user.name) + '</span>' +
            '</div>' +
            '<div class="tap-right">' +
              '<span class="tap-amount ' + netCls + '"><span class="num">' + netPrefix + S.escapeHtml(S.formatIQD(net, true)) + '</span></span>' +
              '<span class="tap-chevron">&#9662;</span>' +
            '</div>' +
          '</div>' +
          detailsHtml +
        '</div>'
      );
    }).join("");

    return (
      '<section class="elevated-card stagger-3">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' + S.escapeHtml(S.t("accountsTitle")) + '</h2>' +
          visibilityControls +
        '</div>' +
        '<div class="tap-list">' + itemsHtml + '</div>' +
      '</section>'
    );
  }

  // WHO OWES WHOM: Hidden from viewers until Admin approves showing it!
  function renderSettlementsSection(state, summary, sessionUser) {
    var isAdmin = sessionUser && sessionUser.isAdmin;
    var visibleToViewers = Boolean(state.showSettlementsToViewers);

    // Completely hidden for viewers unless Admin approved!
    if (!isAdmin && !visibleToViewers) {
      return "";
    }

    var debts = summary.pairwiseDebts || [];
    var userMap = summary.userMap;

    var visibilityControls = "";
    if (isAdmin) {
      visibilityControls =
        '<div class="chip-row">' +
          '<span class="mini-badge ' + (visibleToViewers ? "pos" : "warn") + '">' +
            S.escapeHtml(visibleToViewers ? S.t("visibleToAllTag") : S.t("hiddenFromViewersTag")) +
          '</span>' +
          '<button type="button" class="btn-sm ' + (visibleToViewers ? "" : "btn-pos") + '" data-ledger-action="toggle-settlements-visibility">' +
            S.escapeHtml(visibleToViewers ? S.t("hideFromAllBtn") : S.t("showToAllBtn")) +
          '</button>' +
        '</div>';
    }

    var listHtml = "";
    if (settlementsBodyOpen) {
      if (debts.length === 0) {
        listHtml = '<div class="card-body" style="border-top:1px solid var(--border-subtle);"><span class="ink-pos" style="font-weight:700;">' + S.escapeHtml(S.t("noDebts")) + '</span></div>';
      } else {
        var rows = debts.map(function (d) {
          var debtorName = (userMap[d.debtorId] && userMap[d.debtorId].name) || d.debtorId;
          var creditorName = (userMap[d.creditorId] && userMap[d.creditorId].name) || d.creditorId;
          var isPairOpen = Boolean(expandedPairs[d.pairKey]);

          var pairDetails = "";
          if (isPairOpen) {
            var lines = (d.audit || []).map(function (ev) {
              var sign = ev.debtorId === d.debtorId ? "+" : "-";
              var cls = sign === "+" ? "ink-neg" : "ink-pos";
              var label = ev.kind === "repayment"
                ? S.t("paidBackText", {
                    from: (userMap[ev.fromId] && userMap[ev.fromId].name) || ev.fromId,
                    to: (userMap[ev.toId] && userMap[ev.toId].name) || ev.toId
                  })
                : (ev.description || "-");
              return (
                '<div style="display:flex; justify-content:space-between; gap:8px; padding:5px 0; border-bottom:1px solid var(--border-subtle); font-size:12px;">' +
                  '<span>' + S.escapeHtml(label) + ' <span class="ink-muted num">(' + S.escapeHtml(ev.date) + ')</span></span>' +
                  '<span class="' + cls + '" style="font-weight:700;"><span class="num">' + sign + S.escapeHtml(S.formatIQD(ev.amount, false)) + '</span></span>' +
                '</div>'
              );
            }).join("");

            pairDetails =
              '<div class="tap-details">' +
                '<div class="detail-surface">' +
                  lines +
                  (isAdmin ? (
                    '<div style="margin-top:10px;">' +
                      '<button type="button" class="btn-sm btn-pos" data-ledger-action="open-settle" ' +
                        'data-from-id="' + S.escapeHtml(d.debtorId) + '" ' +
                        'data-to-id="' + S.escapeHtml(d.creditorId) + '" ' +
                        'data-amount="' + d.amount + '">' +
                        S.escapeHtml(S.t("settleBtn")) +
                      '</button>' +
                    '</div>'
                  ) : '') +
                '</div>' +
              '</div>';
          }

          var dirArrow = S.getPrefs().lang === "ku" ? "&larr;" : "&rarr;";
          return (
            '<div class="tap-item ' + (isPairOpen ? "open" : "") + '">' +
              '<div class="tap-row" data-ledger-action="toggle-pair-audit" data-pair-key="' + S.escapeHtml(d.pairKey) + '">' +
                '<div class="tap-left">' +
                  '<span class="tap-title">' +
                    '<span>' + S.escapeHtml(debtorName) + '</span>' +
                    '<span class="mini-badge neg">' + S.escapeHtml(S.t("owesConnector")) + ' ' + dirArrow + '</span>' +
                    '<span>' + S.escapeHtml(creditorName) + '</span>' +
                  '</span>' +
                '</div>' +
                '<div class="tap-right">' +
                  '<span class="tap-amount ink-neg"><span class="num">' + S.escapeHtml(S.formatIQD(d.amount, true)) + '</span></span>' +
                  '<span class="tap-chevron">&#9662;</span>' +
                '</div>' +
              '</div>' +
              pairDetails +
            '</div>'
          );
        }).join("");

        listHtml = '<div class="tap-list" style="border-top:1px solid var(--border-subtle);">' + rows + '</div>';
      }
    }

    return (
      '<section class="elevated-card stagger-3">' +
        '<div class="card-head">' +
          '<h2 class="card-title" style="cursor:pointer;" data-ledger-action="toggle-settlements-body">' +
            S.escapeHtml(S.t("settlementsTitle")) +
            ' <span class="count-pill">' + debts.length + '</span>' +
          '</h2>' +
          visibilityControls +
        '</div>' +
        listHtml +
      '</section>'
    );
  }

  // ADMIN گایەلەکە SESSION CLOSURE CARD
  function renderGayalakaSection(state, sessionUser) {
    if (!sessionUser || !sessionUser.isAdmin) return "";
    if (!state.calculations || state.calculations.length === 0) return "";

    return (
      '<section class="elevated-card stagger-4">' +
        '<div class="card-body" style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px;">' +
          '<div>' +
            '<div class="card-title">' + S.escapeHtml(S.t("gayalakaCardTitle")) + '</div>' +
            '<p class="card-sub">' + S.escapeHtml(S.t("gayalakaCardSub")) + '</p>' +
          '</div>' +
          '<button type="button" class="btn-gayalaka" data-ledger-action="open-gayalaka">' +
            S.escapeHtml(S.t("gayalakaBtn")) +
          '</button>' +
        '</div>' +
      '</section>'
    );
  }

  function renderPageModal(state, summary) {
    if (!pageModal) return "";
    var userMap = summary.userMap;

    if (pageModal.type === "loan-decision") {
      var calc = (state.calculations || []).find(function (c) { return c.id === pageModal.calcId; });
      if (!calc) return "";
      var sessionUserNow = S.getSessionUser();
      var targetId = calc.approvalRequiredFrom;
      var targetName = (userMap[targetId] && userMap[targetId].name) || targetId;
      var payerName = (userMap[calc.paidBy] && userMap[calc.paidBy].name) || calc.paidBy;
      var isReject = pageModal.decision === "reject";
      var title = isReject ? S.t("rejectModalTitle") : S.t("approveModalTitle");
      var promptText = isReject
        ? S.t("rejectPromptFor", { name: (sessionUserNow && sessionUserNow.isAdmin ? sessionUserNow.name : targetName) })
        : ((sessionUserNow && sessionUserNow.isAdmin && sessionUserNow.id !== targetId)
            ? S.t("approvePromptAdminOrTarget", { name: targetName })
            : S.t("approvePromptFor", { name: targetName }));

      return (
        '<div class="modal-backdrop" id="ledger-modal-backdrop">' +
          '<div class="modal-sheet">' +
            '<div class="card-head with-border">' +
              '<h2 class="card-title">' + S.escapeHtml(title) + '</h2>' +
              '<button type="button" class="btn-sm btn-ghost" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
            '</div>' +
            '<div class="card-body">' +
              '<div class="payment-context-pill">' +
                '<strong>' + S.escapeHtml(calc.description) + '</strong> — ' +
                '<span class="num" style="font-weight:800;">' + S.escapeHtml(S.formatIQD(calc.amount, true)) + '</span>' +
                '<div class="ink-muted" style="font-size:12px; margin-top:2px;">' + S.escapeHtml(payerName) + ' &rarr; ' + S.escapeHtml(targetName) + '</div>' +
              '</div>' +
              (pageModal.error ? '<div class="error-msg">' + S.escapeHtml(pageModal.error) + '</div>' : '') +
              '<form id="loan-decision-form" class="form-grid">' +
                '<div>' +
                  '<label class="field-label" for="loan-pin-input">' + S.escapeHtml(promptText) + '</label>' +
                  '<input id="loan-pin-input" type="password" inputmode="numeric" autocomplete="off" class="amount-input-lg" placeholder="' + S.escapeHtml(S.t("pinPlaceholder")) + '" required />' +
                '</div>' +
                '<div>' +
                  '<label class="field-label" for="loan-note-input">' + S.escapeHtml(S.t("optionalReason")) + '</label>' +
                  '<input id="loan-note-input" type="text" />' +
                '</div>' +
                '<div class="chip-row">' +
                  '<button type="submit" class="' + (isReject ? "btn-neg" : "btn-primary") + '">' + S.escapeHtml(S.t("confirmBtn")) + '</button>' +
                  '<button type="button" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
                '</div>' +
              '</form>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    if (pageModal.type === "settle") {
      var fromName = (userMap[pageModal.fromId] && userMap[pageModal.fromId].name) || pageModal.fromId;
      var toName = (userMap[pageModal.toId] && userMap[pageModal.toId].name) || pageModal.toId;

      return (
        '<div class="modal-backdrop" id="ledger-modal-backdrop">' +
          '<div class="modal-sheet">' +
            '<div class="card-head with-border">' +
              '<h2 class="card-title">' + S.escapeHtml(S.t("settleModalTitle")) + '</h2>' +
              '<button type="button" class="btn-sm btn-ghost" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
            '</div>' +
            '<div class="card-body">' +
              '<div class="payment-context-pill"><strong>' + S.escapeHtml(S.t("settleFromTo", { from: fromName, to: toName })) + '</strong></div>' +
              (pageModal.error ? '<div class="error-msg">' + S.escapeHtml(pageModal.error) + '</div>' : '') +
              '<form id="settle-debt-form" class="form-grid">' +
                '<div>' +
                  '<label class="field-label" for="settle-amount-input">' + S.escapeHtml(S.t("amountLabel")) + '</label>' +
                  '<input id="settle-amount-input" type="text" inputmode="numeric" class="num amount-input-lg" value="' + S.escapeHtml(String(pageModal.amount)) + '" required />' +
                '</div>' +
                '<div>' +
                  '<label class="field-label" for="settle-note-input">' + S.escapeHtml(S.t("optionalReason")) + '</label>' +
                  '<input id="settle-note-input" type="text" placeholder="' + S.escapeHtml(S.t("settleNotePlaceholder")) + '" />' +
                '</div>' +
                '<div class="chip-row">' +
                  '<button type="submit" class="btn-primary">' + S.escapeHtml(S.t("confirmBtn")) + '</button>' +
                  '<button type="button" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
                '</div>' +
              '</form>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    if (pageModal.type === "gayalaka") {
      var tot = 0;
      (state.calculations || []).forEach(function (c) {
        if (c.type === "expense" && c.status === "approved") tot += c.amount;
      });

      return (
        '<div class="modal-backdrop" id="ledger-modal-backdrop">' +
          '<div class="modal-sheet">' +
            '<div class="card-head with-border">' +
              '<h2 class="card-title">' + S.escapeHtml(S.t("gayalakaModalTitle")) + '</h2>' +
              '<button type="button" class="btn-sm btn-ghost" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
            '</div>' +
            '<div class="card-body">' +
              '<div class="payment-context-pill">' +
                '<strong><span class="num">' + state.calculations.length + '</span> ' + S.escapeHtml(S.t("paymentsWord")) + '</strong> · ' +
                '<span class="num" style="font-weight:800;">' + S.escapeHtml(S.formatIQD(tot, true)) + '</span>' +
              '</div>' +
              (pageModal.error ? '<div class="error-msg">' + S.escapeHtml(pageModal.error) + '</div>' : '') +
              '<form id="gayalaka-form" class="form-grid">' +
                '<div>' +
                  '<label class="field-label" for="gayalaka-msg-input">' + S.escapeHtml(S.t("gayalakaPromptLabel")) + '</label>' +
                  '<textarea id="gayalaka-msg-input" rows="3" placeholder="' + S.escapeHtml(S.t("gayalakaPlaceholder")) + '" required></textarea>' +
                '</div>' +
                '<div class="chip-row">' +
                  '<button type="submit" class="btn-gayalaka">' + S.escapeHtml(S.t("gayalakaConfirmBtn")) + '</button>' +
                  '<button type="button" data-ledger-action="close-page-modal">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
                '</div>' +
              '</form>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    return "";
  }

  function render(state, isSyncing) {
    syncDraftInputsFromDOM();
    S.applyDocumentPrefs();
    document.title = S.t("appName");

    var sessionUser = S.getSessionUser();
    if (!sessionUser) {
      appEl.innerHTML =
        UI.renderTopbar("ledger", isSyncing) +
        UI.renderLoginGate(state, loginError);
      return;
    }

    var summary = S.computeLedgerSummary(state);

    appEl.innerHTML =
      UI.renderTopbar("ledger", isSyncing) +
      '<main class="container">' +
        renderCompactSummaryStrip(state, summary, sessionUser) +
        renderPendingUsersStrip(state, sessionUser) +
        UI.renderOpenReportsSection(state, sessionUser, "ledger") +
        renderPendingLoansStrip(summary, sessionUser) +
        renderAdminComposer(state, sessionUser) +
        renderPaymentsSection(state, summary, sessionUser) +
        renderSettlementsSection(state, summary, sessionUser) +
        renderAccountsSection(state, summary, sessionUser) +
        renderGayalakaSection(state, sessionUser) +
      '</main>' +
      renderPageModal(state, summary) +
      UI.renderCommonModal();
  }

  UI.bindCommonEvents(
    appEl,
    function () { render(S.getState(), false); },
    function (jumpId) {
      expandedPayments[jumpId] = true;
      render(S.getState(), false);
    }
  );

  appEl.addEventListener("input", function (e) {
    if (e.target && e.target.id === "calc-amount-input") {
      formDraft.amountRaw = e.target.value;
      updatePreviewInPlace();
    } else if (e.target && e.target.id === "calc-desc-input") {
      formDraft.description = e.target.value;
    } else if (e.target && e.target.id === "calc-date-input") {
      formDraft.date = e.target.value;
    }
  });

  appEl.addEventListener("click", async function (e) {
    if (e.target && e.target.id === "ledger-modal-backdrop") {
      pageModal = null;
      render(S.getState(), false);
      return;
    }

    var btn = e.target.closest("[data-ledger-action]");
    if (!btn) return;
    var act = btn.getAttribute("data-ledger-action");
    var state = S.getState();
    var sessionUser = S.getSessionUser();
    var activeUsers = (state.users || []).filter(function (u) { return u.active !== false; });

    syncDraftInputsFromDOM();

    if (act === "toggle-composer") {
      composerOpen = !composerOpen;
      formError = "";
      render(state, false);
    } else if (act === "approve-user-req") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      await S.dispatch({
        type: "APPROVE_USER_REQUEST",
        payload: { requestId: btn.getAttribute("data-req-id"), taxiRole: "none" }
      });
      UI.showToast(S.t("toastApproved"));
    } else if (act === "reject-user-req") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      await S.dispatch({
        type: "REJECT_USER_REQUEST",
        payload: { requestId: btn.getAttribute("data-req-id") }
      });
      UI.showToast(S.t("toastRejected"));
    } else if (act === "toggle-payment") {
      var pid = btn.getAttribute("data-calc-id");
      expandedPayments[pid] = !expandedPayments[pid];
      render(state, false);
    } else if (act === "toggle-account") {
      var auid = btn.getAttribute("data-user-id");
      expandedAccounts[auid] = !expandedAccounts[auid];
      render(state, false);
    } else if (act === "toggle-settlements-body") {
      settlementsBodyOpen = !settlementsBodyOpen;
      render(state, false);
    } else if (act === "toggle-settlements-visibility") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      var nextVis = !state.showSettlementsToViewers;
      await S.dispatch({
        type: "SET_SETTLEMENTS_VISIBILITY",
        payload: { visible: nextVis }
      });
      UI.showToast(nextVis ? S.t("toastVisibilityOn") : S.t("toastVisibilityOff"));
    } else if (act === "toggle-accounts-visibility") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      var nextAccVis = !state.showAccountsToViewers;
      await S.dispatch({
        type: "SET_ACCOUNTS_VISIBILITY",
        payload: { visible: nextAccVis }
      });
      UI.showToast(nextAccVis ? S.t("toastVisibilityOn") : S.t("toastVisibilityOff"));
    } else if (act === "add-quick-amount") {
      var addVal = Number(btn.getAttribute("data-add-amt")) || 0;
      var curVal = S.parseCleanInt(formDraft.amountRaw);
      formDraft.amountRaw = String(Math.max(0, curVal) + addVal);
      render(state, false);
    } else if (act === "select-payer") {
      var newPayer = btn.getAttribute("data-user-id");
      var oldPayer = formDraft.paidBy;
      formDraft.paidBy = newPayer;
      if (formDraft.directLoanMode) {
        formDraft.involved = formDraft.involved.filter(function (id) { return id !== newPayer; });
      } else {
        if (formDraft.involved.length === 1 && formDraft.involved[0] === oldPayer) {
          formDraft.involved = [newPayer];
        } else if (formDraft.involved.indexOf(newPayer) === -1 && formDraft.involved.indexOf(oldPayer) !== -1) {
          formDraft.involved.push(newPayer);
        }
      }
      render(state, false);
    } else if (act === "toggle-involved") {
      var uid = btn.getAttribute("data-user-id");
      if (formDraft.directLoanMode && uid !== formDraft.paidBy) {
        formDraft.involved = [uid];
        formDraft.directLoanMode = false;
      } else {
        var idx = formDraft.involved.indexOf(uid);
        if (idx === -1) formDraft.involved.push(uid);
        else formDraft.involved.splice(idx, 1);
        formDraft.directLoanMode = false;
      }
      render(state, false);
    } else if (act === "select-gshti") {
      formDraft.directLoanMode = false;
      formDraft.involved = activeUsers.map(function (u) { return u.id; });
      render(state, false);
    } else if (act === "mode-direct-loan") {
      formDraft.directLoanMode = true;
      var others = formDraft.involved.filter(function (id) { return id !== formDraft.paidBy; });
      formDraft.involved = others.length === 1 ? others : [];
      render(state, false);
    } else if (act === "reset-involved") {
      formDraft.directLoanMode = false;
      formDraft.involved = [];
      render(state, false);
    } else if (act === "edit-calc") {
      var cid = btn.getAttribute("data-calc-id");
      var found = (state.calculations || []).find(function (c) { return c.id === cid; });
      if (!found) return;
      composerOpen = true;
      formDraft = {
        editId: found.id,
        description: found.description,
        amountRaw: String(found.amount),
        date: found.date || S.todayISO(),
        paidBy: found.paidBy,
        involved: (found.involved || []).slice(),
        directLoanMode: Boolean(found.isDirectLoan)
      };
      formError = "";
      render(state, false);
      var comp = document.getElementById("composer-card");
      if (comp) comp.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (act === "cancel-edit") {
      composerOpen = false;
      formDraft = {
        editId: null,
        description: "",
        amountRaw: "",
        date: S.todayISO(),
        paidBy: activeUsers[0] ? activeUsers[0].id : null,
        involved: activeUsers[0] ? [activeUsers[0].id] : [],
        directLoanMode: false
      };
      formError = "";
      render(state, false);
    } else if (act === "delete-calc") {
      var delId = btn.getAttribute("data-calc-id");
      if (!window.confirm(S.t("confirmDelete"))) return;
      await S.dispatch({ type: "DELETE_CALCULATION", payload: { id: delId } });
      UI.showToast(S.t("toastDeleted"));
    } else if (act === "open-loan-decision") {
      var targetCalcId = btn.getAttribute("data-calc-id");
      var decType = btn.getAttribute("data-decision");
      var targetCalc = (state.calculations || []).find(function (c) { return c.id === targetCalcId; });
      // If it's a viewer-submitted shared payment awaiting Admin approval, Admin approves in 1 tap!
      if (targetCalc && (targetCalc.approvalRequiredFrom === "ADMIN" || targetCalc.needsAdminApproval) && sessionUser && sessionUser.isAdmin) {
        await S.dispatch({
          type: "DECIDE_LOAN",
          payload: { id: targetCalcId, decision: decType, pin: "", note: "" }
        });
        UI.showToast(decType === "reject" ? S.t("toastRejected") : S.t("toastApproved"));
        return;
      }
      pageModal = {
        type: "loan-decision",
        calcId: targetCalcId,
        decision: decType,
        error: ""
      };
      render(state, false);
      setTimeout(function () {
        var pIn = document.getElementById("loan-pin-input");
        if (pIn) pIn.focus();
      }, 30);
    } else if (act === "open-settle") {
      pageModal = {
        type: "settle",
        fromId: btn.getAttribute("data-from-id"),
        toId: btn.getAttribute("data-to-id"),
        amount: Number(btn.getAttribute("data-amount")) || 0,
        error: ""
      };
      render(state, false);
    } else if (act === "open-gayalaka") {
      if (!sessionUser || !sessionUser.isAdmin) return;
      pageModal = { type: "gayalaka", error: "" };
      render(state, false);
      setTimeout(function () {
        var gm = document.getElementById("gayalaka-msg-input");
        if (gm) gm.focus();
      }, 30);
    } else if (act === "close-page-modal") {
      pageModal = null;
      render(state, false);
    } else if (act === "toggle-pair-audit") {
      var pk = btn.getAttribute("data-pair-key");
      expandedPairs[pk] = !expandedPairs[pk];
      render(state, false);
    } else if (act === "filter-person") {
      filterPersonId = btn.getAttribute("data-user-id") || "ALL";
      render(state, false);
    }
  });

  appEl.addEventListener("submit", async function (e) {
    if (e.target && e.target.id === "pare-login-form") {
      var ok = await UI.handleLoginSubmit(
        e,
        function (msg) { loginError = msg; },
        function () { render(S.getState(), false); }
      );
      if (ok) {
        appEl.classList.add("boot-animate");
        setTimeout(function () { appEl.classList.remove("boot-animate"); }, 650);
      }
      return;
    }

    if (e.target && e.target.id === "admin-calc-form") {
      e.preventDefault();
      syncDraftInputsFromDOM();
      var desc = String(formDraft.description || "").trim();
      var amt = S.parseCleanInt(formDraft.amountRaw);
      if (!desc) {
        formError = S.t("errEnterDesc");
        render(S.getState(), false);
        return;
      }
      if (amt <= 0) {
        formError = S.t("errEnterAmount");
        render(S.getState(), false);
        return;
      }
      if (!formDraft.paidBy) {
        formError = S.t("errSelectPayer");
        render(S.getState(), false);
        return;
      }
      if (!formDraft.involved || formDraft.involved.length === 0) {
        formError = S.t("errSelectInvolved");
        render(S.getState(), false);
        return;
      }

      formError = "";
      var payload = {
        id: formDraft.editId,
        description: desc,
        amount: amt,
        date: formDraft.date || S.todayISO(),
        paidBy: formDraft.paidBy,
        involved: formDraft.involved.slice()
      };
      var isEditing = Boolean(formDraft.editId);

      composerOpen = false;
      formDraft = {
        editId: null,
        description: "",
        amountRaw: "",
        date: payload.date,
        paidBy: payload.paidBy,
        involved: [payload.paidBy],
        directLoanMode: false
      };

      var curUserForSubmit = S.getSessionUser();
      var isNonAdminSubmit = Boolean(curUserForSubmit && !curUserForSubmit.isAdmin && !isEditing);
      await S.dispatch({
        type: isEditing ? "UPDATE_CALCULATION" : "ADD_CALCULATION",
        payload: payload
      });
      var wasPendingSubmit = isNonAdminSubmit || S.isCaseDLoan(payload.paidBy, payload.involved);
      UI.showToast(isEditing ? S.t("toastUpdated") : (wasPendingSubmit ? S.t("toastSentForApproval") : S.t("toastSaved")));
      return;
    }

    if (e.target && e.target.id === "loan-decision-form") {
      e.preventDefault();
      if (!pageModal || pageModal.type !== "loan-decision") return;
      var pinVal = document.getElementById("loan-pin-input").value;
      var noteVal = document.getElementById("loan-note-input").value;
      var decisionCopy = pageModal.decision;
      try {
        await S.dispatch({
          type: "DECIDE_LOAN",
          payload: {
            id: pageModal.calcId,
            decision: decisionCopy,
            pin: pinVal,
            note: noteVal
          }
        });
        pageModal = null;
        UI.showToast(decisionCopy === "reject" ? S.t("toastRejected") : S.t("toastApproved"));
        render(S.getState(), false);
      } catch (err) {
        pageModal.error = S.t("wrongPin");
        render(S.getState(), false);
      }
      return;
    }

    if (e.target && e.target.id === "settle-debt-form") {
      e.preventDefault();
      if (!pageModal || pageModal.type !== "settle") return;
      var amtVal = S.parseCleanInt(document.getElementById("settle-amount-input").value);
      var noteTxt = document.getElementById("settle-note-input").value;
      if (amtVal <= 0) {
        pageModal.error = S.t("errEnterAmount");
        render(S.getState(), false);
        return;
      }
      var fromId = pageModal.fromId;
      var toId = pageModal.toId;
      pageModal = null;
      await S.dispatch({
        type: "ADD_REPAYMENT",
        payload: {
          fromUser: fromId,
          toUser: toId,
          amount: amtVal,
          note: noteTxt,
          date: S.todayISO()
        }
      });
      UI.showToast(S.t("toastSettled"));
      return;
    }

    if (e.target && e.target.id === "gayalaka-form") {
      e.preventDefault();
      if (!pageModal || pageModal.type !== "gayalaka") return;
      var msgInput = document.getElementById("gayalaka-msg-input");
      var approvalText = msgInput ? msgInput.value.trim() : "";
      if (!approvalText) {
        pageModal.error = S.t("errGayalakaMsg");
        render(S.getState(), false);
        return;
      }
      if (!window.confirm(S.t("gayalakaFinalConfirm"))) {
        return;
      }
      var curState = S.getState();
      var snap = S.computeLedgerSummary(curState);
      var sessionUser = S.getSessionUser();
      var userSnap = {};
      curState.users.forEach(function (u) { userSnap[u.id] = u.name; });

      var accountsSnapshot = snap.accountList.map(function (a) {
        return {
          id: a.user.id,
          name: a.user.name,
          paidOut: a.paidOut,
          ownSpend: a.ownSpend,
          toReceive: a.toReceive,
          owesOthers: a.owesOthers,
          netBalance: a.netBalance
        };
      });
      var pairwiseSnapshot = snap.pairwiseDebts.map(function (d) {
        return {
          debtorId: d.debtorId,
          debtorName: userSnap[d.debtorId] || d.debtorId,
          creditorId: d.creditorId,
          creditorName: userSnap[d.creditorId] || d.creditorId,
          amount: d.amount
        };
      });

      pageModal = null;
      await S.dispatch({
        type: "ARCHIVE_SESSION_GAYALAKA",
        payload: {
          message: approvalText,
          adminName: sessionUser ? sessionUser.name : "Admin",
          accountsSnapshot: accountsSnapshot,
          pairwiseSnapshot: pairwiseSnapshot
        }
      });
      UI.showToast(S.t("toastGayalakaDone"));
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
