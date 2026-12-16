/* ==========================================================================
   PARE - STATE, ACCOUNTING ENGINE & GOOGLE DRIVE SYNC
   ========================================================================== */

(function () {
  var STORAGE_KEY = "pare_ledger_state_v1";
  var SESSION_KEY = "pare_user_session_v1";
  var PREFS_KEY = "pare_ui_prefs_v1";
  var CLOUD_URL_KEY = "pare_cloud_api_url_v1";

  function todayISO() {
    var d = new Date();
    var yyyy = d.getFullYear();
    var mm = String(d.getMonth() + 1).padStart(2, "0");
    var dd = String(d.getDate()).padStart(2, "0");
    return yyyy + "-" + mm + "-" + dd;
  }

  function nowStamp() {
    return new Date().toISOString();
  }

  function makeId(prefix) {
    return (prefix || "id") + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  function formatIQD(num, includeCurrency) {
    var n = Math.round(Number(num) || 0);
    var sign = n < 0 ? "-" : "";
    var absStr = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var currency = (window.PARE_CONFIG && window.PARE_CONFIG.CURRENCY) || "IQD";
    return sign + absStr + (includeCurrency ? " " + currency : "");
  }

  function parseCleanInt(raw) {
    if (typeof raw === "number") return Math.round(raw);
    if (!raw) return 0;
    // Normalize Eastern Arabic / Kurdish digits if typed on mobile keyboard
    var normalized = String(raw)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); })
      .replace(/[^0-9.-]/g, "");
    var parsed = Number(normalized);
    return isFinite(parsed) ? Math.round(parsed) : 0;
  }

  function createInitialState() {
    var cfg = window.PARE_CONFIG || {};
    var users = (cfg.DEFAULT_USERS || []).map(function (u) {
      return {
        id: u.id,
        name: u.name,
        pin: String(u.pin || "0000"),
        isAdmin: Boolean(u.isAdmin),
        taxiRole: u.taxiRole || "none",
        active: u.active !== false
      };
    });
    if (users.length === 0) {
      users = [
        { id: "u1", name: "Admin", pin: "1111", isAdmin: true, taxiRole: "payer", active: true },
        { id: "u2", name: "Person2", pin: "2222", isAdmin: false, taxiRole: "payer", active: true },
        { id: "u3", name: "Person3", pin: "3333", isAdmin: false, taxiRole: "driver", active: true },
        { id: "u4", name: "Person4", pin: "4444", isAdmin: false, taxiRole: "driver", active: true }
      ];
    }
    return {
      version: 1,
      updatedAt: nowStamp(),
      nextSeq: 1,
      nextTaxiSeq: 1,
      nextSessionSeq: 1,
      showSettlementsToViewers: false,
      taxiDriveRate: Number(cfg.DEFAULT_TAXI_DRIVE_RATE) || 3000,
      users: users,
      calculations: [],     // active session expenses & repayments
      archivedSessions: [], // closed گایەلەکە sessions visible on History page
      taxiEntries: [],      // fare, drive, payout
      reports: []           // viewer reports on payments
    };
  }

  function normalizeState(raw) {
    var base = createInitialState();
    if (!raw || typeof raw !== "object") return base;
    base.version = raw.version || 1;
    base.updatedAt = raw.updatedAt || nowStamp();
    base.nextSeq = Number(raw.nextSeq) || 1;
    base.nextTaxiSeq = Number(raw.nextTaxiSeq) || 1;
    base.nextSessionSeq = Number(raw.nextSessionSeq) || 1;
    base.showSettlementsToViewers = Boolean(raw.showSettlementsToViewers);
    base.taxiDriveRate = Number(raw.taxiDriveRate) || 3000;
    if (Array.isArray(raw.users) && raw.users.length > 0) {
      base.users = raw.users.map(function (u, idx) {
        return {
          id: u.id || ("u" + (idx + 1)),
          name: String(u.name || ("Person" + (idx + 1))).trim(),
          pin: String(u.pin || "1111").trim(),
          isAdmin: Boolean(u.isAdmin),
          taxiRole: u.taxiRole || "none",
          active: u.active !== false
        };
      });
    }
    base.calculations = Array.isArray(raw.calculations) ? raw.calculations : [];
    base.archivedSessions = Array.isArray(raw.archivedSessions) ? raw.archivedSessions : [];
    base.taxiEntries = Array.isArray(raw.taxiEntries) ? raw.taxiEntries : [];
    base.reports = Array.isArray(raw.reports) ? raw.reports : [];
    return base;
  }

  // Exact integer IQD distribution so sum of individual shares === total amount
  function computeShares(totalAmount, paidById, involvedIds) {
    var amt = Math.max(0, Math.round(Number(totalAmount) || 0));
    var cleanIds = [];
    var seen = {};
    (involvedIds || []).forEach(function (id) {
      if (id && !seen[id]) {
        seen[id] = true;
        cleanIds.push(id);
      }
    });
    var k = cleanIds.length;
    var shares = {};
    if (k === 0 || amt === 0) {
      cleanIds.forEach(function (id) { shares[id] = 0; });
      return shares;
    }
    var base = Math.floor(amt / k);
    var rem = amt - base * k;

    // Order remainder priority so payer absorbs +1 IQD rounding remainder first,
    // keeping non-payers owing clean identical integers whenever possible.
    var priority = cleanIds.slice();
    if (paidById && seen[paidById]) {
      priority = [paidById].concat(cleanIds.filter(function (id) { return id !== paidById; }));
    }

    cleanIds.forEach(function (id) { shares[id] = base; });
    for (var i = 0; i < rem; i++) {
      shares[priority[i]] += 1;
    }
    return shares;
  }

  function isCaseDLoan(paidById, involvedIds) {
    return Array.isArray(involvedIds) && involvedIds.length === 1 && involvedIds[0] !== paidById;
  }

  // Apply an atomic action to state (mirrors Google Apps Script reducer)
  function applyAction(currentState, action) {
    var state = JSON.parse(JSON.stringify(normalizeState(currentState)));
    var p = action.payload || {};

    switch (action.type) {
      case "ADD_CALCULATION": {
        var amount = parseCleanInt(p.amount);
        var involved = Array.isArray(p.involved) ? p.involved : [];
        if (!p.paidBy || amount <= 0 || involved.length === 0) {
          throw new Error("Invalid calculation input.");
        }
        var shares = computeShares(amount, p.paidBy, involved);
        var directLoan = isCaseDLoan(p.paidBy, involved);
        var calc = {
          id: makeId("calc"),
          seq: state.nextSeq++,
          type: "expense",
          date: p.date || todayISO(),
          createdAt: nowStamp(),
          description: String(p.description || "").trim(),
          amount: amount,
          paidBy: p.paidBy,
          involved: involved,
          shares: shares,
          isDirectLoan: directLoan,
          approvalRequiredFrom: directLoan ? involved[0] : null,
          status: directLoan ? "pending" : "approved", // pending | approved | rejected
          statusNote: "",
          approvedAt: directLoan ? null : nowStamp(),
          reactions: {} // { ok: [userId...], seen: [...], check: [...] }
        };
        state.calculations.unshift(calc);
        break;
      }

      case "UPDATE_CALCULATION": {
        var idx = state.calculations.findIndex(function (c) { return c.id === p.id; });
        if (idx === -1) throw new Error("Calculation not found.");
        var existing = state.calculations[idx];
        var newAmount = parseCleanInt(p.amount);
        var newInvolved = Array.isArray(p.involved) ? p.involved : [];
        if (!p.paidBy || newAmount <= 0 || newInvolved.length === 0) {
          throw new Error("Invalid calculation input.");
        }
        var newShares = computeShares(newAmount, p.paidBy, newInvolved);
        var newDirectLoan = isCaseDLoan(p.paidBy, newInvolved);

        // Security rule: if Case D loan amount, payer, borrower, or description changes,
        // require fresh approval from the borrower.
        var needsFreshApproval = false;
        if (newDirectLoan) {
          var targetId = newInvolved[0];
          if (
            existing.status !== "approved" ||
            existing.amount !== newAmount ||
            existing.paidBy !== p.paidBy ||
            existing.approvalRequiredFrom !== targetId ||
            existing.description !== String(p.description || "").trim()
          ) {
            needsFreshApproval = true;
          }
        }

        existing.date = p.date || existing.date;
        existing.description = String(p.description || "").trim();
        existing.amount = newAmount;
        existing.paidBy = p.paidBy;
        existing.involved = newInvolved;
        existing.shares = newShares;
        existing.isDirectLoan = newDirectLoan;
        existing.approvalRequiredFrom = newDirectLoan ? newInvolved[0] : null;
        if (newDirectLoan) {
          if (needsFreshApproval) {
            existing.status = "pending";
            existing.approvedAt = null;
            existing.statusNote = "";
          }
        } else {
          existing.status = "approved";
          existing.approvedAt = nowStamp();
        }
        break;
      }

      case "DELETE_CALCULATION": {
        state.calculations = state.calculations.filter(function (c) { return c.id !== p.id; });
        break;
      }

      case "DECIDE_LOAN": {
        var loan = state.calculations.find(function (c) { return c.id === p.id; });
        if (!loan || !loan.isDirectLoan) throw new Error("Loan record not found.");
        var targetUser = state.users.find(function (u) { return u.id === loan.approvalRequiredFrom; });
        if (!targetUser) throw new Error("Target user not found.");
        if (String(p.pin || "").trim() !== String(targetUser.pin).trim()) {
          var err = new Error("WRONG_PIN");
          err.code = "WRONG_PIN";
          throw err;
        }
        loan.status = p.decision === "reject" ? "rejected" : "approved";
        loan.statusNote = String(p.note || "").trim();
        loan.approvedAt = nowStamp();
        break;
      }

      case "ADD_REPAYMENT": {
        var repAmt = parseCleanInt(p.amount);
        if (!p.fromUser || !p.toUser || p.fromUser === p.toUser || repAmt <= 0) {
          throw new Error("Invalid payback details.");
        }
        var rep = {
          id: makeId("rep"),
          seq: state.nextSeq++,
          type: "repayment",
          date: p.date || todayISO(),
          createdAt: nowStamp(),
          description: String(p.note || "").trim(),
          amount: repAmt,
          paidBy: p.fromUser,
          paidTo: p.toUser,
          involved: [p.toUser],
          shares: {},
          isDirectLoan: false,
          status: "approved",
          reactions: {}
        };
        state.calculations.unshift(rep);
        break;
      }

      case "TOGGLE_REACTION": {
        var list = p.targetType === "taxi" ? state.taxiEntries : state.calculations;
        var item = list.find(function (x) { return x.id === p.targetId; });
        if (!item || !p.userId || !p.reactionKey) break;
        if (!item.reactions || typeof item.reactions !== "object") item.reactions = {};
        if (!Array.isArray(item.reactions[p.reactionKey])) item.reactions[p.reactionKey] = [];
        var arr = item.reactions[p.reactionKey];
        var pos = arr.indexOf(p.userId);
        if (pos === -1) {
          arr.push(p.userId);
        } else {
          arr.splice(pos, 1);
        }
        break;
      }

      case "ADD_REPORT": {
        var msg = String(p.message || "").trim();
        if (!msg) throw new Error("Report message empty.");
        if (!p.targetId || (p.targetType !== "calculation" && p.targetType !== "taxi")) {
          throw new Error("Reports must be attached to a specific payment.");
        }
        state.reports.unshift({
          id: makeId("rep_issue"),
          createdAt: nowStamp(),
          date: todayISO(),
          authorId: p.authorId || null,
          targetType: p.targetType, // calculation | taxi
          targetId: p.targetId,
          targetSeq: p.targetSeq || null,
          targetSummary: String(p.targetSummary || "").trim(),
          message: msg,
          resolved: false,
          resolvedAt: null
        });
        break;
      }

      case "RESOLVE_REPORT": {
        var r = state.reports.find(function (x) { return x.id === p.id; });
        if (r) {
          r.resolved = true;
          r.resolvedAt = nowStamp();
        }
        break;
      }

      case "ADD_TAXI_FARE": {
        var fare = parseCleanInt(p.amount);
        if (!p.userId || fare <= 0) throw new Error("Invalid taxi fare.");
        state.taxiEntries.unshift({
          id: makeId("tx_fare"),
          seq: state.nextTaxiSeq++,
          entryType: "fare",
          date: p.date || todayISO(),
          createdAt: nowStamp(),
          userId: p.userId,
          amount: fare,
          drives: 0,
          rate: 0,
          note: String(p.note || "").trim(),
          settledInPayoutId: null,
          reactions: {}
        });
        break;
      }

      case "ADD_TAXI_DRIVE": {
        var drivesCount = Math.max(1, parseCleanInt(p.drives || 1));
        var rate = parseCleanInt(p.rate || state.taxiDriveRate || 3000);
        if (!p.userId || drivesCount <= 0) throw new Error("Invalid drive count.");
        state.taxiEntries.unshift({
          id: makeId("tx_drive"),
          seq: state.nextTaxiSeq++,
          entryType: "drive",
          date: p.date || todayISO(),
          createdAt: nowStamp(),
          userId: p.userId,
          drives: drivesCount,
          rate: rate,
          amount: drivesCount * rate,
          note: String(p.note || "").trim(),
          settledInPayoutId: null,
          reactions: {}
        });
        break;
      }

      case "DELETE_TAXI_ENTRY": {
        var toDel = state.taxiEntries.find(function (t) { return t.id === p.id; });
        if (toDel && toDel.entryType === "payout") {
          // Unsettle entries that were grouped into this payout if deleted
          state.taxiEntries.forEach(function (t) {
            if (t.settledInPayoutId === toDel.id) {
              t.settledInPayoutId = null;
            }
          });
        }
        state.taxiEntries = state.taxiEntries.filter(function (t) { return t.id !== p.id; });
        break;
      }

      case "MARK_TAXI_PAYOUT": {
        var summary = computeTaxiSummary(state);
        if (summary.grandTotal <= 0) break;
        var payoutId = makeId("tx_payout");
        var breakdown = [];
        state.users.forEach(function (u) {
          var st = summary.byUser[u.id];
          if (st && st.totalMoney > 0) {
            breakdown.push({
              userId: u.id,
              name: u.name,
              role: u.taxiRole,
              drives: st.drives,
              faresCount: st.faresCount,
              amount: st.totalMoney
            });
          }
        });
        state.taxiEntries.forEach(function (t) {
          if (!t.settledInPayoutId && t.entryType !== "payout") {
            t.settledInPayoutId = payoutId;
          }
        });
        state.taxiEntries.unshift({
          id: payoutId,
          seq: state.nextTaxiSeq++,
          entryType: "payout",
          date: todayISO(),
          createdAt: nowStamp(),
          userId: p.adminId || null,
          amount: summary.grandTotal,
          drives: summary.totalDrives,
          breakdown: breakdown,
          note: String(p.note || "").trim(),
          settledInPayoutId: payoutId,
          reactions: {}
        });
        break;
      }

      case "SET_SETTLEMENTS_VISIBILITY": {
        state.showSettlementsToViewers = Boolean(p.visible);
        break;
      }

      case "ARCHIVE_SESSION_GAYALAKA": {
        if (!state.calculations || state.calculations.length === 0) {
          throw new Error("No payments in current session to archive.");
        }
        var approvalMsg = String(p.message || "").trim();
        if (!approvalMsg) {
          throw new Error("Approval message is required.");
        }
        var snapSummary = computeLedgerSummary(state);
        var totalSpend = 0;
        var countedItems = 0;
        state.calculations.forEach(function (c) {
          if (c.type === "expense" && c.status === "approved") {
            totalSpend += c.amount;
            countedItems += 1;
          }
        });
        var userSnapshot = {};
        state.users.forEach(function (u) { userSnapshot[u.id] = u.name; });

        var sessionRecord = {
          id: makeId("sess"),
          seq: state.nextSessionSeq++,
          closedAt: nowStamp(),
          date: todayISO(),
          closedBy: p.adminName || "Admin",
          message: approvalMsg,
          totalSpend: totalSpend,
          paymentsCount: state.calculations.length,
          countedCount: countedItems,
          userMap: userSnapshot,
          calculations: JSON.parse(JSON.stringify(state.calculations)),
          accounts: snapSummary.accountList.map(function (a) {
            return {
              id: a.user.id,
              name: a.user.name,
              paidOut: a.paidOut,
              ownSpend: a.ownSpend,
              toReceive: a.toReceive,
              owesOthers: a.owesOthers,
              netBalance: a.netBalance
            };
          }),
          pairwiseDebts: snapSummary.pairwiseDebts.map(function (d) {
            return {
              debtorId: d.debtorId,
              debtorName: userSnapshot[d.debtorId] || d.debtorId,
              creditorId: d.creditorId,
              creditorName: userSnapshot[d.creditorId] || d.creditorId,
              amount: d.amount
            };
          })
        };

        state.archivedSessions.unshift(sessionRecord);
        // Clear active session calculations & resolve calculation reports
        state.calculations = [];
        state.nextSeq = 1;
        state.showSettlementsToViewers = false;
        state.reports.forEach(function (r) {
          if (r.targetType === "calculation") {
            r.resolved = true;
            r.resolvedAt = nowStamp();
          }
        });
        break;
      }

      case "DELETE_ARCHIVED_SESSION": {
        state.archivedSessions = state.archivedSessions.filter(function (s) { return s.id !== p.id; });
        break;
      }

      case "ADD_USER": {
        var newName = String(p.name || "").trim();
        var newPin = String(p.pin || "").trim();
        if (!newName || !newPin) throw new Error("Name and password required.");
        state.users.push({
          id: makeId("u"),
          name: newName,
          pin: newPin,
          isAdmin: Boolean(p.isAdmin),
          taxiRole: p.taxiRole || "none",
          active: true
        });
        break;
      }

      case "UPDATE_SINGLE_USER": {
        var uTarget = state.users.find(function (u) { return u.id === p.id; });
        if (!uTarget) throw new Error("User not found.");
        var uName = String(p.name || "").trim();
        var uPin = String(p.pin || "").trim();
        if (!uName || !uPin) throw new Error("Name and password required.");
        // Prevent removing admin status from the last active admin
        if (!p.isAdmin && uTarget.isAdmin) {
          var otherAdmins = state.users.filter(function (u) { return u.active !== false && u.isAdmin && u.id !== uTarget.id; });
          if (otherAdmins.length === 0) {
            throw new Error("LAST_ADMIN");
          }
        }
        uTarget.name = uName;
        uTarget.pin = uPin;
        uTarget.isAdmin = Boolean(p.isAdmin);
        uTarget.taxiRole = p.taxiRole || "none";
        break;
      }

      case "REMOVE_USER": {
        var remTarget = state.users.find(function (u) { return u.id === p.id; });
        if (!remTarget) break;
        var activeRemaining = state.users.filter(function (u) { return u.active !== false && u.id !== p.id; });
        if (activeRemaining.length === 0) throw new Error("Cannot remove all users.");
        var remainingAdmins = activeRemaining.filter(function (u) { return u.isAdmin; });
        if (remainingAdmins.length === 0) throw new Error("LAST_ADMIN");

        // If user is referenced by active calculations/taxi entries, soft-remove (active=false) so math stays intact; otherwise remove cleanly
        var isReferenced = state.calculations.some(function (c) {
          return c.paidBy === p.id || c.paidTo === p.id || (Array.isArray(c.involved) && c.involved.indexOf(p.id) !== -1);
        }) || state.taxiEntries.some(function (t) {
          return !t.settledInPayoutId && t.userId === p.id;
        });

        if (isReferenced) {
          remTarget.active = false;
          remTarget.isAdmin = false;
        } else {
          state.users = state.users.filter(function (u) { return u.id !== p.id; });
        }
        break;
      }

      case "SET_TAXI_RATE": {
        var newRate = parseCleanInt(p.rate);
        if (newRate > 0) state.taxiDriveRate = newRate;
        break;
      }

      case "UPDATE_USERS": {
        if (!Array.isArray(p.users) || p.users.length === 0) {
          throw new Error("At least one user required.");
        }
        var hasAdmin = p.users.some(function (u) { return u.isAdmin && u.active !== false; });
        if (!hasAdmin) p.users[0].isAdmin = true;
        state.users = p.users.map(function (u, i) {
          return {
            id: u.id || makeId("u" + (i + 1)),
            name: String(u.name || ("Person" + (i + 1))).trim(),
            pin: String(u.pin || "1111").trim(),
            isAdmin: Boolean(u.isAdmin),
            taxiRole: u.taxiRole || "none",
            active: u.active !== false
          };
        });
        break;
      }

      case "REPLACE_FULL_STATE": {
        state = normalizeState(p.state);
        break;
      }

      default:
        break;
    }

    state.updatedAt = nowStamp();
    return state;
  }

  // Compute all Individual Accounts & Pairwise "Who Owes Whom" balances
  function computeLedgerSummary(state) {
    var users = state.users || [];
    var userMap = {};
    var accounts = {};
    var rawOwed = {};   // rawOwed[debtor][creditor] from counted expenses
    var rawRepaid = {}; // rawRepaid[payer][receiver] from paybacks
    var pairAudit = {}; // pairKey ("idA|idB" sorted) -> list of events

    users.forEach(function (u) {
      userMap[u.id] = u;
      accounts[u.id] = {
        user: u,
        paidOut: 0,
        ownSpend: 0,
        repaidSent: 0,
        repaidReceived: 0,
        toReceive: 0,
        owesOthers: 0,
        netBalance: 0
      };
      rawOwed[u.id] = {};
      rawRepaid[u.id] = {};
    });

    function ensureAccount(uid) {
      if (!accounts[uid]) {
        var fallback = { id: uid, name: uid, pin: "0000", isAdmin: false, taxiRole: "none", active: false };
        userMap[uid] = fallback;
        accounts[uid] = {
          user: fallback,
          paidOut: 0,
          ownSpend: 0,
          repaidSent: 0,
          repaidReceived: 0,
          toReceive: 0,
          owesOthers: 0,
          netBalance: 0
        };
        rawOwed[uid] = {};
        rawRepaid[uid] = {};
      }
    }

    function pairKey(a, b) {
      return a < b ? (a + "|" + b) : (b + "|" + a);
    }

    // Process calculations in chronological order for clean audit history
    var chron = (state.calculations || []).slice().reverse();
    var pendingLoans = [];

    chron.forEach(function (c) {
      if (c.type === "expense") {
        if (c.status === "pending") {
          pendingLoans.push(c);
          return; // NOT COUNTED until approved!
        }
        if (c.status !== "approved") {
          return; // Rejected items NOT COUNTED
        }
        ensureAccount(c.paidBy);
        accounts[c.paidBy].paidOut += c.amount;

        var shares = c.shares || computeShares(c.amount, c.paidBy, c.involved);
        Object.keys(shares).forEach(function (uid) {
          var sh = Number(shares[uid]) || 0;
          ensureAccount(uid);
          accounts[uid].ownSpend += sh;
          if (uid !== c.paidBy && sh > 0) {
            rawOwed[uid][c.paidBy] = (rawOwed[uid][c.paidBy] || 0) + sh;
            var pk = pairKey(uid, c.paidBy);
            if (!pairAudit[pk]) pairAudit[pk] = [];
            pairAudit[pk].push({
              id: c.id,
              seq: c.seq,
              date: c.date,
              kind: "expense",
              description: c.description,
              debtorId: uid,
              creditorId: c.paidBy,
              amount: sh,
              totalAmount: c.amount
            });
          }
        });
      } else if (c.type === "repayment") {
        ensureAccount(c.paidBy);
        ensureAccount(c.paidTo);
        accounts[c.paidBy].repaidSent += c.amount;
        accounts[c.paidTo].repaidReceived += c.amount;
        rawRepaid[c.paidBy][c.paidTo] = (rawRepaid[c.paidBy][c.paidTo] || 0) + c.amount;

        var rpk = pairKey(c.paidBy, c.paidTo);
        if (!pairAudit[rpk]) pairAudit[rpk] = [];
        pairAudit[rpk].push({
          id: c.id,
          seq: c.seq,
          date: c.date,
          kind: "repayment",
          description: c.description,
          debtorId: c.paidTo,    // reverses prior debt: paidBy paid to paidTo
          creditorId: c.paidBy,
          fromId: c.paidBy,
          toId: c.paidTo,
          amount: c.amount,
          totalAmount: c.amount
        });
      }
    });

    // Compute net pairwise debts for every unordered pair (a, b)
    var allIds = Object.keys(accounts);
    var pairwiseDebts = []; // active non-zero pairs: { debtorId, creditorId, amount, audit }

    for (var i = 0; i < allIds.length; i++) {
      for (var j = i + 1; j < allIds.length; j++) {
        var a = allIds[i];
        var b = allIds[j];
        var aOwesB = (rawOwed[a][b] || 0) - (rawRepaid[a][b] || 0);
        var bOwesA = (rawOwed[b][a] || 0) - (rawRepaid[b][a] || 0);
        var netAtoB = aOwesB - bOwesA;
        var pk = pairKey(a, b);
        var audit = (pairAudit[pk] || []).slice().reverse();

        if (netAtoB > 0) {
          pairwiseDebts.push({
            pairKey: pk,
            debtorId: a,
            creditorId: b,
            amount: netAtoB,
            audit: audit
          });
          accounts[a].owesOthers += netAtoB;
          accounts[b].toReceive += netAtoB;
        } else if (netAtoB < 0) {
          var amt = Math.abs(netAtoB);
          pairwiseDebts.push({
            pairKey: pk,
            debtorId: b,
            creditorId: a,
            amount: amt,
            audit: audit
          });
          accounts[b].owesOthers += amt;
          accounts[a].toReceive += amt;
        }
      }
    }

    allIds.forEach(function (uid) {
      var acc = accounts[uid];
      acc.netBalance = acc.toReceive - acc.owesOthers;
    });

    pairwiseDebts.sort(function (x, y) { return y.amount - x.amount; });

    return {
      userMap: userMap,
      accounts: accounts,
      accountList: users.map(function (u) { return accounts[u.id]; }),
      pairwiseDebts: pairwiseDebts,
      pendingLoans: pendingLoans.reverse()
    };
  }

  // Compute separate Taxi Page balances (NOT distributed between payers!)
  function computeTaxiSummary(state) {
    var byUser = {};
    (state.users || []).forEach(function (u) {
      byUser[u.id] = {
        user: u,
        faresCount: 0,
        fareMoney: 0,
        drives: 0,
        driveMoney: 0,
        totalMoney: 0
      };
    });

    var payersSubtotal = 0;
    var driversSubtotal = 0;
    var totalDrives = 0;

    (state.taxiEntries || []).forEach(function (t) {
      if (t.settledInPayoutId || t.entryType === "payout") return;
      if (!byUser[t.userId]) {
        byUser[t.userId] = {
          user: { id: t.userId, name: t.userId, taxiRole: t.entryType === "drive" ? "driver" : "payer" },
          faresCount: 0,
          fareMoney: 0,
          drives: 0,
          driveMoney: 0,
          totalMoney: 0
        };
      }
      var slot = byUser[t.userId];
      if (t.entryType === "fare") {
        slot.faresCount += 1;
        slot.fareMoney += t.amount;
        slot.totalMoney += t.amount;
        payersSubtotal += t.amount;
      } else if (t.entryType === "drive") {
        var dCount = Number(t.drives) || 0;
        slot.drives += dCount;
        slot.driveMoney += t.amount;
        slot.totalMoney += t.amount;
        driversSubtotal += t.amount;
        totalDrives += dCount;
      }
    });

    var payers = (state.users || [])
      .filter(function (u) { return u.active !== false && u.taxiRole === "payer"; })
      .map(function (u) { return byUser[u.id]; });

    var drivers = (state.users || [])
      .filter(function (u) { return u.active !== false && u.taxiRole === "driver"; })
      .map(function (u) { return byUser[u.id]; });

    return {
      byUser: byUser,
      payers: payers,
      drivers: drivers,
      payersSubtotal: payersSubtotal,
      driversSubtotal: driversSubtotal,
      totalDrives: totalDrives,
      grandTotal: payersSubtotal + driversSubtotal
    };
  }

  // Local Storage & Cloud API Management
  function getCloudUrl() {
    // Check URL query param ?api=... for automatic mobile setup
    try {
      var params = new URLSearchParams(window.location.search);
      var apiParam = params.get("api");
      if (apiParam && /^https:\/\/script\.google\.com\//.test(apiParam)) {
        localStorage.setItem(CLOUD_URL_KEY, apiParam.trim());
        params.delete("api");
        var cleanQuery = params.toString();
        var cleanUrl = window.location.pathname + (cleanQuery ? "?" + cleanQuery : "") + window.location.hash;
        window.history.replaceState({}, "", cleanUrl);
      }
    } catch (e) {}

    var saved = localStorage.getItem(CLOUD_URL_KEY);
    if (saved && saved.trim()) return saved.trim();
    var cfgUrl = window.PARE_CONFIG && window.PARE_CONFIG.CLOUD_API_URL;
    return cfgUrl ? String(cfgUrl).trim() : "";
  }

  function setCloudUrl(url) {
    var clean = String(url || "").trim();
    if (clean) {
      localStorage.setItem(CLOUD_URL_KEY, clean);
    } else {
      localStorage.removeItem(CLOUD_URL_KEY);
    }
  }

  function loadLocalState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) {}
    var initial = createInitialState();
    saveLocalState(initial);
    return initial;
  }

  function saveLocalState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  var memoryState = loadLocalState();
  var listeners = [];
  var syncInFlight = false;

  function notify() {
    listeners.forEach(function (fn) {
      try { fn(memoryState, syncInFlight); } catch (e) { console.error(e); }
    });
  }

  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (x) { return x !== fn; });
    };
  }

  async function syncFromCloud() {
    var url = getCloudUrl();
    if (!url) return memoryState;
    syncInFlight = true;
    notify();
    try {
      var sep = url.indexOf("?") === -1 ? "?" : "&";
      var res = await fetch(url + sep + "action=getState&t=" + Date.now(), {
        method: "GET",
        redirect: "follow"
      });
      var data = await res.json();
      if (data && data.ok && data.state) {
        memoryState = normalizeState(data.state);
        saveLocalState(memoryState);
      }
    } catch (err) {
      console.warn("Cloud sync fetch failed, using cached state:", err);
    } finally {
      syncInFlight = false;
      notify();
    }
    return memoryState;
  }

  async function dispatch(action) {
    // Validate & apply locally first
    var nextState = applyAction(memoryState, action);
    memoryState = nextState;
    saveLocalState(memoryState);
    notify();

    var url = getCloudUrl();
    if (!url) return memoryState;

    syncInFlight = true;
    notify();
    try {
      // Use text/plain to prevent CORS OPTIONS preflight rejection on Google Apps Script
      var res = await fetch(url, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: action })
      });
      var data = await res.json();
      if (data && data.ok && data.state) {
        memoryState = normalizeState(data.state);
        saveLocalState(memoryState);
      } else if (data && !data.ok) {
        throw new Error(data.error || "Cloud error");
      }
    } finally {
      syncInFlight = false;
      notify();
    }
    return memoryState;
  }

  // Session & UI Preferences
  function getSessionUser() {
    try {
      var raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      var u = (memoryState.users || []).find(function (x) { return x.id === parsed.userId && x.active !== false; });
      return u || null;
    } catch (e) {
      return null;
    }
  }

  function loginWithPin(userId, pin) {
    var u = (memoryState.users || []).find(function (x) { return x.id === userId && x.active !== false; });
    if (!u) return { ok: false };
    if (String(u.pin).trim() !== String(pin || "").trim()) {
      return { ok: false };
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: u.id, loggedAt: nowStamp() }));
    return { ok: true, user: u };
  }

  function logout() {
    localStorage.removeItem(SESSION_KEY);
  }

  function getPrefs() {
    var cfg = window.PARE_CONFIG || {};
    var defaults = {
      lang: cfg.DEFAULT_LANG || "en",
      theme: cfg.DEFAULT_THEME || "light"
    };
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        var p = JSON.parse(raw);
        return {
          lang: p.lang === "ku" ? "ku" : (p.lang === "en" ? "en" : defaults.lang),
          theme: p.theme === "dark" ? "dark" : (p.theme === "light" ? "light" : defaults.theme)
        };
      }
    } catch (e) {}
    return defaults;
  }

  function setPrefs(patch) {
    var cur = getPrefs();
    var next = {
      lang: patch.lang || cur.lang,
      theme: patch.theme || cur.theme
    };
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
    applyDocumentPrefs(next);
    return next;
  }

  function applyDocumentPrefs(prefs) {
    var p = prefs || getPrefs();
    var dict = (window.PARE_I18N && window.PARE_I18N[p.lang]) || window.PARE_I18N.en;
    document.documentElement.setAttribute("lang", p.lang);
    document.documentElement.setAttribute("dir", dict.dir);
    document.documentElement.setAttribute("data-theme", p.theme);
  }

  function t(key, vars) {
    var p = getPrefs();
    var dict = (window.PARE_I18N && window.PARE_I18N[p.lang]) || window.PARE_I18N.en;
    var str = dict[key] !== undefined ? dict[key] : (window.PARE_I18N.en[key] || key);
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        str = str.replace(new RegExp("\\{" + k + "\\}", "g"), vars[k]);
      });
    }
    return str;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  window.PareStore = {
    todayISO: todayISO,
    formatIQD: formatIQD,
    parseCleanInt: parseCleanInt,
    computeShares: computeShares,
    isCaseDLoan: isCaseDLoan,
    computeLedgerSummary: computeLedgerSummary,
    computeTaxiSummary: computeTaxiSummary,
    getState: function () { return memoryState; },
    subscribe: subscribe,
    dispatch: dispatch,
    syncFromCloud: syncFromCloud,
    getCloudUrl: getCloudUrl,
    setCloudUrl: setCloudUrl,
    getSessionUser: getSessionUser,
    loginWithPin: loginWithPin,
    logout: logout,
    getPrefs: getPrefs,
    setPrefs: setPrefs,
    applyDocumentPrefs: applyDocumentPrefs,
    t: t,
    escapeHtml: escapeHtml
  };
})();
