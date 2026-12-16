/* ==========================================================================
   PARE - ARCHIVED SESSIONS HISTORY PAGE (VISIBLE TO EVERYONE)
   Displays sessions archived via Admin's گایەلەکە button & approval message.
   Details are hidden until the user taps a session.
   ========================================================================== */

(function () {
  var S = window.PareStore;
  var UI = window.PareUI;
  var appEl = document.getElementById("app");

  S.applyDocumentPrefs();

  var loginError = "";
  var expandedSessions = {};       // sessionId -> boolean
  var expandedSessionCalcs = {};   // calcId -> boolean

  function renderSessionsList(state, sessionUser) {
    var sessions = state.archivedSessions || [];
    var isAdmin = sessionUser && sessionUser.isAdmin;

    if (sessions.length === 0) {
      return (
        '<section class="elevated-card stagger-1">' +
          '<div class="card-head with-border">' +
            '<h2 class="card-title">' + S.escapeHtml(S.t("historyPageTitle")) + '</h2>' +
          '</div>' +
          '<div class="card-body"><span class="ink-muted">' + S.escapeHtml(S.t("noHistoryYet")) + '</span></div>' +
        '</section>'
      );
    }

    var cards = sessions.map(function (sess) {
      var isOpen = Boolean(expandedSessions[sess.id]);
      var userMap = sess.userMap || {};
      (state.users || []).forEach(function (u) {
        if (!userMap[u.id]) userMap[u.id] = u.name;
      });

      var detailsHtml = "";
      if (isOpen) {
        var calcs = sess.calculations || [];
        var calcRows = calcs.map(function (c) {
          var payerName = userMap[c.paidBy] || c.paidBy;
          var cOpen = Boolean(expandedSessionCalcs[c.id]);
          var title = c.type === "repayment"
            ? S.t("paidBackText", { from: payerName, to: userMap[c.paidTo] || c.paidTo })
            : c.description;

          var cSplit = "";
          if (cOpen && c.type === "expense") {
            var shares = c.shares || S.computeShares(c.amount, c.paidBy, c.involved);
            var tags = (c.involved || []).map(function (uid) {
              return '<span class="split-tag"><strong>' + S.escapeHtml(userMap[uid] || uid) + ':</strong> <span class="num">' + S.escapeHtml(S.formatIQD(shares[uid] || 0, false)) + '</span></span>';
            }).join("");
            cSplit = '<div class="split-tags" style="margin-top:7px; margin-bottom:2px;">' + tags + '</div>';
          }

          return (
            '<div style="padding:8px 10px; border-bottom:1px solid var(--border-subtle); cursor:pointer;" data-history-action="toggle-calc" data-calc-id="' + S.escapeHtml(c.id) + '">' +
              '<div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">' +
                '<div>' +
                  '<strong>' + S.escapeHtml(title) + '</strong> ' +
                  '<span class="ink-muted" style="font-size:11.5px;">(' + S.escapeHtml(payerName) + ' · <span class="num">' + S.escapeHtml(c.date) + '</span>)</span>' +
                '</div>' +
                '<div style="display:flex; align-items:center; gap:6px;">' +
                  '<span class="num" style="font-weight:700;">' + S.escapeHtml(S.formatIQD(c.amount, true)) + '</span>' +
                  (c.type === "expense" ? '<span class="tap-chevron" style="font-size:10px;">&#9662;</span>' : '') +
                '</div>' +
              '</div>' +
              cSplit +
            '</div>'
          );
        }).join("");

        var balancesPills = (sess.accounts || []).map(function (acc) {
          var net = acc.netBalance || 0;
          var cls = net > 0 ? "ink-pos" : (net < 0 ? "ink-neg" : "ink-muted");
          var pref = net > 0 ? "+" : "";
          return (
            '<span class="split-tag">' +
              '<strong>' + S.escapeHtml(acc.name) + ':</strong> ' +
              '<span class="num ' + cls + '" style="font-weight:700;">' + pref + S.escapeHtml(S.formatIQD(net, false)) + '</span>' +
            '</span>'
          );
        }).join("");

        var dirArrow = S.getPrefs().lang === "ku" ? "&larr;" : "&rarr;";
        var finalDebts = (sess.pairwiseDebts || []).map(function (d) {
          return (
            '<span class="split-tag">' +
              S.escapeHtml(d.debtorName) + ' ' + dirArrow + ' ' + S.escapeHtml(d.creditorName) + ': ' +
              '<strong class="num ink-neg">' + S.escapeHtml(S.formatIQD(d.amount, true)) + '</strong>' +
            '</span>'
          );
        }).join("");

        detailsHtml =
          '<div class="tap-details">' +
            '<div class="detail-surface">' +
              '<div style="font-size:12px; margin-bottom:10px;" class="ink-muted">' +
                S.escapeHtml(S.t("approvedByLabel")) + ' <strong>' + S.escapeHtml(sess.closedBy || "Admin") + '</strong> · <span class="num">' + S.escapeHtml(sess.date) + '</span>' +
              '</div>' +
              (balancesPills ? (
                '<div style="margin-bottom:10px;">' +
                  '<div class="field-label">' + S.escapeHtml(S.t("finalBalancesLabel")) + '</div>' +
                  '<div class="split-tags" style="margin-bottom:0;">' + balancesPills + '</div>' +
                '</div>'
              ) : '') +
              (finalDebts ? (
                '<div style="margin-bottom:10px;">' +
                  '<div class="field-label">' + S.escapeHtml(S.t("finalSettlementsLabel")) + '</div>' +
                  '<div class="split-tags" style="margin-bottom:0;">' + finalDebts + '</div>' +
                '</div>'
              ) : '') +
              '<div style="background:var(--surface-1); border:1px solid var(--border-subtle); border-radius:10px; overflow:hidden;">' +
                calcRows +
              '</div>' +
              (isAdmin ? (
                '<div style="margin-top:10px; display:flex; justify-content:flex-end;">' +
                  '<button type="button" class="btn-sm btn-ghost ink-neg" data-history-action="delete-session" data-session-id="' + S.escapeHtml(sess.id) + '">' +
                    S.escapeHtml(S.t("deleteBtn")) +
                  '</button>' +
                '</div>'
              ) : '') +
            '</div>' +
          '</div>';
      }

      return (
        '<section class="elevated-card stagger-1 ' + (isOpen ? "open" : "") + '">' +
          '<div class="tap-item ' + (isOpen ? "open" : "") + '">' +
            '<div class="tap-row" data-history-action="toggle-session" data-session-id="' + S.escapeHtml(sess.id) + '">' +
              '<div class="tap-left">' +
                '<span class="avatar-mono">#' + sess.seq + '</span>' +
                '<div class="tap-title-group">' +
                  '<div class="tap-title">' + S.escapeHtml(sess.message) + '</div>' +
                  '<div class="tap-subtitle">' +
                    '<span class="num">' + S.escapeHtml(sess.date) + '</span> · ' +
                    '<span class="num">' + sess.paymentsCount + '</span> ' + S.escapeHtml(S.t("paymentsWord")) +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="tap-right">' +
                '<span class="tap-amount"><span class="num">' + S.escapeHtml(S.formatIQD(sess.totalSpend, true)) + '</span></span>' +
                '<span class="tap-chevron">&#9662;</span>' +
              '</div>' +
            '</div>' +
            detailsHtml +
          '</div>' +
        '</section>'
      );
    }).join("");

    return (
      '<div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between;">' +
        '<h1 class="card-title">' + S.escapeHtml(S.t("historyPageTitle")) + ' <span class="count-pill">' + sessions.length + '</span></h1>' +
      '</div>' +
      cards
    );
  }

  function render(state, isSyncing) {
    S.applyDocumentPrefs();
    document.title = S.t("historyAppName");

    var sessionUser = S.getSessionUser();
    if (!sessionUser) {
      appEl.innerHTML =
        UI.renderTopbar("history", isSyncing) +
        UI.renderLoginGate(state, loginError);
      return;
    }

    appEl.innerHTML =
      UI.renderTopbar("history", isSyncing) +
      '<main class="container">' +
        renderSessionsList(state, sessionUser) +
      '</main>' +
      UI.renderCommonModal();
  }

  UI.bindCommonEvents(appEl, function () {
    render(S.getState(), false);
  });

  appEl.addEventListener("click", async function (e) {
    var btn = e.target.closest("[data-history-action]");
    if (!btn) return;
    var act = btn.getAttribute("data-history-action");
    var state = S.getState();

    if (act === "toggle-session") {
      var sid = btn.getAttribute("data-session-id");
      expandedSessions[sid] = !expandedSessions[sid];
      render(state, false);
    } else if (act === "toggle-calc") {
      var cid = btn.getAttribute("data-calc-id");
      expandedSessionCalcs[cid] = !expandedSessionCalcs[cid];
      render(state, false);
    } else if (act === "delete-session") {
      var delSid = btn.getAttribute("data-session-id");
      if (!window.confirm(S.t("confirmDelete"))) return;
      await S.dispatch({ type: "DELETE_ARCHIVED_SESSION", payload: { id: delSid } });
      UI.showToast(S.t("toastDeleted"));
    }
  });

  appEl.addEventListener("submit", function (e) {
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
    }
  });

  S.subscribe(function (st, syncing) {
    render(st, syncing);
  });

  render(S.getState(), false);
  if (S.getCloudUrl()) {
    S.syncFromCloud();
  }
})();
