/* ==========================================================================
   MONEY / پارە - STATE, ACCOUNTING, SECURITY & CLOUD SYNC ENGINE (V3)
   - User registration requests with Admin approval
   - SHA-256 Admin Forgot-Password recovery (works on HTTPS & file://)
   - 9 MB max profile picture validation + automatic Retina square optimization
   - Strict privacy on pending Case D approvals (Admin & involved recipient only)
   ========================================================================== */

(function () {
  var STORAGE_KEY = "pare_ledger_state_v2";
  var PUBLIC_BOOT_KEY = "pare_public_boot_v2";
  var SESSION_KEY = "pare_user_session_v2";
  var PREFS_KEY = "pare_ui_prefs_v1";
  var CLOUD_URL_KEY = "pare_cloud_api_url_v1";

  var MAX_AVATAR_FILE_BYTES = 9 * 1024 * 1024; // Exact 9 MB limit

  var localFailedAttempts = 0;
  var localLockoutUntil = 0;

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

  function safeJsonParse(raw) {
    return JSON.parse(raw, function (key, value) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        return undefined;
      }
      return value;
    });
  }

  function sanitizeText(val, maxLen) {
    var limit = maxLen || 240;
    var s = String(val == null ? "" : val)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
      .trim();
    if (s.length > limit) s = s.slice(0, limit);
    return s;
  }

  function cleanAvatar(val) {
    if (!val) return "";
    var s = String(val).trim();
    if (s.length > 30000) return "";
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) {
      return "";
    }
    return s;
  }

  function compactStateForStorage(state) {
    if (!state || typeof state !== "object") return state;
    (state.users || []).forEach(function (u) {
      if (u.active === false) {
        u.avatar = "";
        u.pin = "";
      } else {
        u.avatar = cleanAvatar(u.avatar);
      }
    });
    state.reports = (state.reports || []).filter(function (r) { return !r.resolved; });
    (state.calculations || []).forEach(function (c) {
      if (!c.statusNote) delete c.statusNote;
      if (!c.approvedAt) delete c.approvedAt;
      if (!c.createdAt) delete c.createdAt;
      if (c.reactions && typeof c.reactions === "object") {
        Object.keys(c.reactions).forEach(function (rk) {
          if (!Array.isArray(c.reactions[rk]) || c.reactions[rk].length === 0) {
            delete c.reactions[rk];
          }
        });
      }
    });
    (state.taxiEntries || []).forEach(function (t) {
      if (!t.note) delete t.note;
      if (!t.createdAt) delete t.createdAt;
      if (t.reactions && typeof t.reactions === "object") {
        Object.keys(t.reactions).forEach(function (rk) {
          if (!Array.isArray(t.reactions[rk]) || t.reactions[rk].length === 0) {
            delete t.reactions[rk];
          }
        });
      }
    });
    return state;
  }

  function cleanDate(val) {
    var s = sanitizeText(val, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : todayISO();
  }

  // Pure-JS + WebCrypto SHA-256 (guaranteed identical on HTTPS & local file://)
  async function sha256Hex(input) {
    var normalized = String(input == null ? "" : input).trim();
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      try {
        var buf = new TextEncoder().encode(normalized);
        var digest = await window.crypto.subtle.digest("SHA-256", buf);
        var arr = Array.from(new Uint8Array(digest));
        return arr.map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      } catch (e) {}
    }
    // Pure JS UTF-8 SHA-256 fallback for file:// contexts
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    var utf8 = unescape(encodeURIComponent(normalized));
    var mathPow = Math.pow;
    var maxWord = mathPow(2, 32);
    var i, j;
    var result = "";
    var words = [];
    var asciiBitLength = utf8.length * 8;
    var hash = [];
    var k = [];
    var primeCounter = 0;
    var isComposite = {};
    for (var candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    utf8 += "\x80";
    while ((utf8.length % 64) - 56) utf8 += "\x00";
    for (i = 0; i < utf8.length; i++) {
      j = utf8.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (j = 0; j < words.length;) {
      var w = words.slice(j, (j += 16));
      var oldHash = hash.slice(0);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2];
        var a = hash[0], e = hash[4];
        var temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        var temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) {
      for (j = 3; j + 1; j--) {
        var b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? "0" : "") + b.toString(16);
      }
    }
    return result;
  }

  // Validates <= 9 MB file size & safe raster image type, then produces a crisp 220x220 square data URL
  function processAvatarFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) {
        resolve("");
        return;
      }
      if (file.size > MAX_AVATAR_FILE_BYTES) {
        var sizeErr = new Error("AVATAR_TOO_LARGE");
        sizeErr.code = "AVATAR_TOO_LARGE";
        reject(sizeErr);
        return;
      }
      var allowedMime = /^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/i;
      var blockedSvg = /svg/i;
      if (blockedSvg.test(file.type || "") || blockedSvg.test(file.name || "") || (file.type && !allowedMime.test(file.type))) {
        var typeErr = new Error("AVATAR_INVALID_TYPE");
        typeErr.code = "AVATAR_INVALID_TYPE";
        reject(typeErr);
        return;
      }

      var reader = new FileReader();
      reader.onerror = function () {
        var rErr = new Error("AVATAR_READ_ERROR");
        rErr.code = "AVATAR_INVALID_TYPE";
        reject(rErr);
      };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () {
          var iErr = new Error("AVATAR_DECODE_ERROR");
          iErr.code = "AVATAR_INVALID_TYPE";
          reject(iErr);
        };
        img.onload = function () {
          try {
            // 128x128 square (~3x-4x Retina for 32-44px avatars) keeps DB tiny (~4-7KB per photo)
            var targetSize = 128;
            var canvas = document.createElement("canvas");
            canvas.width = targetSize;
            canvas.height = targetSize;
            var ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, targetSize, targetSize);

            var sw = img.naturalWidth || img.width;
            var sh = img.naturalHeight || img.height;
            var side = Math.min(sw, sh);
            var sx = Math.floor((sw - side) / 2);
            var sy = Math.floor((sh - side) / 2);
            ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

            // Prefer WebP for ~40% smaller footprint, fall back to JPEG
            var outUrl = canvas.toDataURL("image/webp", 0.72);
            if (outUrl.indexOf("data:image/webp") !== 0 || outUrl.length > 28000) {
              outUrl = canvas.toDataURL("image/jpeg", 0.72);
            }
            if (outUrl.length > 28000) {
              outUrl = canvas.toDataURL("image/jpeg", 0.55);
            }
            resolve(cleanAvatar(outUrl));
          } catch (err) {
            reject(err);
          }
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  function formatIQD(num, includeCurrency) {
    var n = Math.round(Number(num) || 0);
    var sign = n < 0 ? "-" : "";
    var absStr = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    var currency = (window.PARE_CONFIG && window.PARE_CONFIG.CURRENCY) || "IQD";
    return sign + absStr + (includeCurrency ? " " + currency : "");
  }

  function parseCleanInt(raw) {
    if (typeof raw === "number") {
      var rn = Math.round(raw);
      return isFinite(rn) && Math.abs(rn) <= 1000000000 ? rn : 0;
    }
    if (!raw) return 0;
    var normalized = String(raw)
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); })
      .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 1776); })
      .replace(/[^0-9.-]/g, "");
    var parsed = Number(normalized);
    if (!isFinite(parsed)) return 0;
    var rounded = Math.round(parsed);
    if (Math.abs(rounded) > 1000000000) return 0;
    return rounded;
  }

  function createInitialState() {
    var cfg = window.PARE_CONFIG || {};
    var users = (cfg.DEFAULT_USERS || []).map(function (u) {
      return {
        id: sanitizeText(u.id, 40),
        name: sanitizeText(u.name, 40),
        pin: sanitizeText(u.pin || "1111", 32),
        isAdmin: Boolean(u.isAdmin),
        taxiRole: u.taxiRole || "none",
        avatar: cleanAvatar(u.avatar),
        active: u.active !== false
      };
    });
    if (users.length === 0) {
      users = [
        { id: "u1", name: "Admin", pin: "1111", isAdmin: true, taxiRole: "payer", avatar: "", active: true },
        { id: "u2", name: "Person2", pin: "2222", isAdmin: false, taxiRole: "payer", avatar: "", active: true },
        { id: "u3", name: "Person3", pin: "3333", isAdmin: false, taxiRole: "driver", avatar: "", active: true },
        { id: "u4", name: "Person4", pin: "4444", isAdmin: false, taxiRole: "driver", avatar: "", active: true }
      ];
    }
    return {
      version: 3,
      updatedAt: nowStamp(),
      nextSeq: 1,
      nextTaxiSeq: 1,
      nextSessionSeq: 1,
      showSettlementsToViewers: false,
      showAccountsToViewers: false,
      showLoginNamesList: false,
      hasAdminRecovery: false,
      adminRecoveryHash: "",
      taxiDriveRate: Number(cfg.DEFAULT_TAXI_DRIVE_RATE) || 3000,
      users: users,
      pendingUsers: [],
      calculations: [],
      archivedSessions: [],
      taxiEntries: [],
      reports: []
    };
  }

  function normalizeState(raw) {
    var base = createInitialState();
    if (!raw || typeof raw !== "object") return base;
    base.version = raw.version || 3;
    base.updatedAt = raw.updatedAt || nowStamp();
    base.nextSeq = Number(raw.nextSeq) || 1;
    base.nextTaxiSeq = Number(raw.nextTaxiSeq) || 1;
    base.nextSessionSeq = Number(raw.nextSessionSeq) || 1;
    base.showSettlementsToViewers = Boolean(raw.showSettlementsToViewers);
    base.showAccountsToViewers = Boolean(raw.showAccountsToViewers);
    base.showLoginNamesList = Boolean(raw.showLoginNamesList);
    base.adminRecoveryHash = sanitizeText(raw.adminRecoveryHash || "", 128);
    base.hasAdminRecovery = Boolean(raw.hasAdminRecovery || base.adminRecoveryHash);
    base.taxiDriveRate = Number(raw.taxiDriveRate) || 3000;
    if (Array.isArray(raw.users) && raw.users.length > 0) {
      base.users = raw.users.map(function (u, idx) {
        return {
          id: sanitizeText(u.id || ("u" + (idx + 1)), 40),
          name: sanitizeText(u.name || ("Person" + (idx + 1)), 40),
          pin: sanitizeText(u.pin == null ? "" : u.pin, 32),
          isAdmin: Boolean(u.isAdmin),
          taxiRole: u.taxiRole || "none",
          avatar: cleanAvatar(u.avatar),
          active: u.active !== false
        };
      });
    }
    base.pendingUsers = Array.isArray(raw.pendingUsers)
      ? raw.pendingUsers.map(function (pu) {
          return {
            id: sanitizeText(pu.id, 60),
            name: sanitizeText(pu.name, 40),
            pin: sanitizeText(pu.pin || "", 32),
            avatar: cleanAvatar(pu.avatar),
            requestedAt: pu.requestedAt || ""
          };
        })
      : [];
    base.calculations = Array.isArray(raw.calculations) ? raw.calculations : [];
    base.archivedSessions = Array.isArray(raw.archivedSessions) ? raw.archivedSessions : [];
    base.taxiEntries = Array.isArray(raw.taxiEntries) ? raw.taxiEntries : [];
    base.reports = Array.isArray(raw.reports) ? raw.reports : [];
    return base;
  }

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

  // Strictly controls who sees unapproved pending payments & approval buttons:
  // - Admin-approval shared payments: ONLY Admin
  // - 1-on-1 Case D acceptance payments: ONLY Admin and the involved recipient (approvalRequiredFrom)
  function canUserSeePendingLoan(calc, sessionUser) {
    if (!calc || calc.status === "approved") return true;
    if (!sessionUser) return false;
    if (sessionUser.isAdmin) return true;
    if (calc.approvalRequiredFrom && calc.approvalRequiredFrom !== "ADMIN") {
      return sessionUser.id === calc.approvalRequiredFrom;
    }
    return false;
  }

  function applyAction(currentState, action) {
    var state = JSON.parse(JSON.stringify(normalizeState(currentState)));
    var p = action.payload || {};

    switch (action.type) {
      case "ADD_CALCULATION": {
        var amount = parseCleanInt(p.amount);
        var desc = sanitizeText(p.description, 240);
        var involved = Array.isArray(p.involved) ? p.involved.map(function (id) { return sanitizeText(id, 40); }) : [];
        if (!p.paidBy || !desc || amount <= 0 || involved.length === 0) {
          throw new Error("Invalid calculation input.");
        }
        var paidByClean = sanitizeText(p.paidBy, 40);
        var shares = computeShares(amount, paidByClean, involved);
        var directLoan = isCaseDLoan(paidByClean, involved);
        var currentActor = getSessionUser();
        var addedByNonAdmin = Boolean(p.addedByNonAdmin !== undefined ? p.addedByNonAdmin : (currentActor && !currentActor.isAdmin));
        var needsApproval = directLoan || addedByNonAdmin;
        var approverId = directLoan ? involved[0] : (addedByNonAdmin ? "ADMIN" : null);

        state.calculations.unshift({
          id: makeId("calc"),
          seq: state.nextSeq++,
          type: "expense",
          date: cleanDate(p.date),
          description: desc,
          amount: amount,
          paidBy: paidByClean,
          submittedBy: currentActor ? currentActor.id : paidByClean,
          involved: involved,
          shares: shares,
          isDirectLoan: directLoan,
          needsAdminApproval: Boolean(!directLoan && addedByNonAdmin),
          approvalRequiredFrom: approverId,
          status: needsApproval ? "pending" : "approved",
          reactions: {}
        });
        break;
      }

      case "UPDATE_CALCULATION": {
        var idx = state.calculations.findIndex(function (c) { return c.id === p.id; });
        if (idx === -1) throw new Error("Calculation not found.");
        var existing = state.calculations[idx];
        var newAmount = parseCleanInt(p.amount);
        var newDesc = sanitizeText(p.description, 240);
        var newPaidBy = sanitizeText(p.paidBy, 40);
        var newInvolved = Array.isArray(p.involved) ? p.involved.map(function (id) { return sanitizeText(id, 40); }) : [];
        if (!newPaidBy || !newDesc || newAmount <= 0 || newInvolved.length === 0) {
          throw new Error("Invalid calculation input.");
        }
        var newShares = computeShares(newAmount, newPaidBy, newInvolved);
        var newDirectLoan = isCaseDLoan(newPaidBy, newInvolved);
        var needsFreshApproval = false;
        if (newDirectLoan) {
          var targetId = newInvolved[0];
          if (
            existing.status !== "approved" ||
            existing.amount !== newAmount ||
            existing.paidBy !== newPaidBy ||
            existing.approvalRequiredFrom !== targetId ||
            existing.description !== newDesc
          ) {
            needsFreshApproval = true;
          }
        }
        existing.date = cleanDate(p.date || existing.date);
        existing.description = newDesc;
        existing.amount = newAmount;
        existing.paidBy = newPaidBy;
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
        if (!loan || loan.status === "approved") throw new Error("Pending payment not found.");
        var actor = getSessionUser();

        // Shared payment added by a regular user -> Admin approves directly
        if (loan.approvalRequiredFrom === "ADMIN" || loan.needsAdminApproval) {
          if (actor && !actor.isAdmin) throw new Error("FORBIDDEN");
          loan.status = p.decision === "reject" ? "rejected" : "approved";
          var aNote = sanitizeText(p.note, 200);
          if (aNote) loan.statusNote = aNote;
          break;
        }

        // 1-on-1 Direct payment -> Person 2 (recipient) PIN OR Admin PIN
        var targetUser = state.users.find(function (u) { return u.id === loan.approvalRequiredFrom; });
        if (!targetUser) throw new Error("Target user not found.");
        var cleanSupplied = sanitizeText(p.pin, 32);
        var targetPinOk = targetUser.pin && cleanSupplied === sanitizeText(targetUser.pin, 32);
        var adminPinOk = actor && actor.isAdmin && actor.pin && cleanSupplied === sanitizeText(actor.pin, 32);
        if ((targetUser.pin || (actor && actor.pin)) && !targetPinOk && !adminPinOk) {
          var err = new Error("WRONG_PIN");
          err.code = "WRONG_PIN";
          throw err;
        }
        loan.status = p.decision === "reject" ? "rejected" : "approved";
        var sNote = sanitizeText(p.note, 200);
        if (sNote) loan.statusNote = sNote;
        break;
      }

      case "ADD_REPAYMENT": {
        var repAmt = parseCleanInt(p.amount);
        var fromU = sanitizeText(p.fromUser, 40);
        var toU = sanitizeText(p.toUser, 40);
        if (!fromU || !toU || fromU === toU || repAmt <= 0) {
          throw new Error("Invalid payback details.");
        }
        state.calculations.unshift({
          id: makeId("rep"),
          seq: state.nextSeq++,
          type: "repayment",
          date: cleanDate(p.date),
          createdAt: nowStamp(),
          description: sanitizeText(p.note, 200),
          amount: repAmt,
          paidBy: fromU,
          paidTo: toU,
          involved: [toU],
          shares: {},
          isDirectLoan: false,
          status: "approved",
          reactions: {}
        });
        break;
      }

      case "TOGGLE_REACTION": {
        var allowedKeys = { ok: true, seen: true, check: true };
        if (!allowedKeys[p.reactionKey]) break;
        var list = p.targetType === "taxi" ? state.taxiEntries : state.calculations;
        var item = list.find(function (x) { return x.id === p.targetId; });
        if (!item || !p.userId) break;
        if (!item.reactions || typeof item.reactions !== "object") item.reactions = {};
        if (!Array.isArray(item.reactions[p.reactionKey])) item.reactions[p.reactionKey] = [];
        var arr = item.reactions[p.reactionKey];
        var pos = arr.indexOf(p.userId);
        if (pos === -1) arr.push(p.userId);
        else arr.splice(pos, 1);
        break;
      }

      case "ADD_REPORT": {
        var msg = sanitizeText(p.message, 500);
        if (!msg) throw new Error("Report message empty.");
        if (!p.targetId || (p.targetType !== "calculation" && p.targetType !== "taxi")) {
          throw new Error("Reports must be attached to a specific payment.");
        }
        state.reports.unshift({
          id: makeId("rep_issue"),
          createdAt: nowStamp(),
          date: todayISO(),
          authorId: sanitizeText(p.authorId, 40) || null,
          targetType: p.targetType,
          targetId: sanitizeText(p.targetId, 60),
          targetSeq: Number(p.targetSeq) || null,
          targetSummary: sanitizeText(p.targetSummary, 200),
          message: msg,
          resolved: false,
          resolvedAt: null
        });
        break;
      }

      case "RESOLVE_REPORT": {
        state.reports = state.reports.filter(function (x) { return x.id !== p.id; });
        break;
      }

      case "ADD_TAXI_FARE": {
        var fare = parseCleanInt(p.amount);
        if (!p.userId || fare <= 0) throw new Error("Invalid taxi fare.");
        state.taxiEntries.unshift({
          id: makeId("tx_fare"),
          seq: state.nextTaxiSeq++,
          entryType: "fare",
          date: cleanDate(p.date),
          createdAt: nowStamp(),
          userId: sanitizeText(p.userId, 40),
          amount: fare,
          drives: 0,
          rate: 0,
          note: sanitizeText(p.note, 180),
          settledInPayoutId: null,
          reactions: {}
        });
        break;
      }

      case "ADD_TAXI_DRIVE": {
        var drivesCount = Math.min(500, Math.max(1, parseCleanInt(p.drives || 1)));
        var rate = parseCleanInt(p.rate || state.taxiDriveRate || 3000);
        if (!p.userId || drivesCount <= 0 || rate <= 0) throw new Error("Invalid drive count.");
        state.taxiEntries.unshift({
          id: makeId("tx_drive"),
          seq: state.nextTaxiSeq++,
          entryType: "drive",
          date: cleanDate(p.date),
          createdAt: nowStamp(),
          userId: sanitizeText(p.userId, 40),
          drives: drivesCount,
          rate: rate,
          amount: drivesCount * rate,
          note: sanitizeText(p.note, 180),
          settledInPayoutId: null,
          reactions: {}
        });
        break;
      }

      case "DELETE_TAXI_ENTRY": {
        var toDel = state.taxiEntries.find(function (t) { return t.id === p.id; });
        if (toDel && toDel.entryType === "payout") {
          state.taxiEntries.forEach(function (t) {
            if (t.settledInPayoutId === toDel.id) t.settledInPayoutId = null;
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
          if (!t.settledInPayoutId && t.entryType !== "payout") t.settledInPayoutId = payoutId;
        });
        state.taxiEntries.unshift({
          id: payoutId,
          seq: state.nextTaxiSeq++,
          entryType: "payout",
          date: todayISO(),
          createdAt: nowStamp(),
          userId: sanitizeText(p.adminId, 40) || null,
          amount: summary.grandTotal,
          drives: summary.totalDrives,
          breakdown: breakdown,
          note: sanitizeText(p.note, 180),
          settledInPayoutId: payoutId,
          reactions: {}
        });
        break;
      }

      case "SET_SETTLEMENTS_VISIBILITY": {
        state.showSettlementsToViewers = Boolean(p.visible);
        break;
      }

      case "SET_ACCOUNTS_VISIBILITY": {
        state.showAccountsToViewers = Boolean(p.visible);
        break;
      }

      case "SET_LOGIN_NAMES_VISIBILITY": {
        state.showLoginNamesList = Boolean(p.visible);
        break;
      }

      case "SET_ADMIN_RECOVERY_KEY": {
        var rHash = sanitizeText(p.recoveryHash, 128).toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(rHash)) throw new Error("Invalid hash.");
        state.adminRecoveryHash = rHash;
        state.hasAdminRecovery = true;
        break;
      }

      case "UPDATE_OWN_AVATAR": {
        var selfU = state.users.find(function (u) { return u.id === p.userId; });
        if (selfU) {
          selfU.avatar = cleanAvatar(p.avatar);
        }
        break;
      }

      case "REQUEST_NEW_USER": {
        var reqName = sanitizeText(p.name, 40);
        var reqPin = sanitizeText(p.pin, 32);
        var reqAvatar = cleanAvatar(p.avatar);
        if (!reqName || !reqPin) throw new Error("Name and password required.");
        var lowR = reqName.toLowerCase();
        var exAct = state.users.some(function (u) { return u.active !== false && u.name.trim().toLowerCase() === lowR; });
        var exPen = (state.pendingUsers || []).some(function (u) { return u.name.trim().toLowerCase() === lowR; });
        if (exAct || exPen) {
          var rqErr = new Error("DUPLICATE_NAME");
          rqErr.code = "DUPLICATE_NAME";
          throw rqErr;
        }
        state.pendingUsers.push({
          id: makeId("req_u"),
          name: reqName,
          pin: reqPin,
          avatar: reqAvatar,
          requestedAt: nowStamp()
        });
        break;
      }

      case "APPROVE_USER_REQUEST": {
        var qIdx = (state.pendingUsers || []).findIndex(function (pu) { return pu.id === p.requestId; });
        if (qIdx === -1) break;
        var reqUser = state.pendingUsers[qIdx];
        state.pendingUsers.splice(qIdx, 1);
        var dupActive = state.users.some(function (u) {
          return u.active !== false && u.name.trim().toLowerCase() === reqUser.name.trim().toLowerCase();
        });
        if (dupActive) {
          var daErr = new Error("DUPLICATE_NAME");
          daErr.code = "DUPLICATE_NAME";
          throw daErr;
        }
        state.users.push({
          id: makeId("u"),
          name: reqUser.name,
          pin: reqUser.pin || "1111",
          isAdmin: false,
          taxiRole: p.taxiRole || "none",
          avatar: cleanAvatar(reqUser.avatar),
          active: true
        });
        break;
      }

      case "REJECT_USER_REQUEST": {
        state.pendingUsers = (state.pendingUsers || []).filter(function (pu) { return pu.id !== p.requestId; });
        break;
      }

      case "ARCHIVE_SESSION_GAYALAKA": {
        if (!state.calculations || state.calculations.length === 0) {
          throw new Error("No payments in current session to archive.");
        }
        var approvalMsg = sanitizeText(p.message, 300);
        if (!approvalMsg) throw new Error("Approval message is required.");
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

        state.archivedSessions.unshift({
          id: makeId("sess"),
          seq: state.nextSessionSeq++,
          closedAt: nowStamp(),
          date: todayISO(),
          closedBy: sanitizeText(p.adminName || "Admin", 40),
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
        });

        state.calculations = [];
        state.nextSeq = 1;
        state.showSettlementsToViewers = false;
        state.showAccountsToViewers = false;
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
        var newName = sanitizeText(p.name, 40);
        var newPin = sanitizeText(p.pin, 32);
        if (!newName || !newPin) throw new Error("Name and password required.");
        var dup = state.users.some(function (u) {
          return u.active !== false && u.name.trim().toLowerCase() === newName.toLowerCase();
        });
        if (dup) {
          var dupErr = new Error("DUPLICATE_NAME");
          dupErr.code = "DUPLICATE_NAME";
          throw dupErr;
        }
        state.users.push({
          id: makeId("u"),
          name: newName,
          pin: newPin,
          isAdmin: Boolean(p.isAdmin),
          taxiRole: p.taxiRole || "none",
          avatar: cleanAvatar(p.avatar),
          active: true
        });
        break;
      }

      case "UPDATE_SINGLE_USER": {
        var uTarget = state.users.find(function (u) { return u.id === p.id; });
        if (!uTarget) throw new Error("User not found.");
        var uName = sanitizeText(p.name, 40);
        var uPin = sanitizeText(p.pin, 32);
        if (!uName || !uPin) throw new Error("Name and password required.");
        var dupEdit = state.users.some(function (u) {
          return u.active !== false && u.id !== p.id && u.name.trim().toLowerCase() === uName.toLowerCase();
        });
        if (dupEdit) {
          var dErr = new Error("DUPLICATE_NAME");
          dErr.code = "DUPLICATE_NAME";
          throw dErr;
        }
        if (!p.isAdmin && uTarget.isAdmin) {
          var otherAdmins = state.users.filter(function (u) { return u.active !== false && u.isAdmin && u.id !== uTarget.id; });
          if (otherAdmins.length === 0) {
            var aErr = new Error("LAST_ADMIN");
            aErr.code = "LAST_ADMIN";
            throw aErr;
          }
        }
        uTarget.name = uName;
        uTarget.pin = uPin;
        uTarget.isAdmin = Boolean(p.isAdmin);
        uTarget.taxiRole = p.taxiRole || "none";
        if (p.avatar !== undefined) {
          uTarget.avatar = cleanAvatar(p.avatar);
        }
        break;
      }

      case "REMOVE_USER": {
        var remTarget = state.users.find(function (u) { return u.id === p.id; });
        if (!remTarget) break;
        var activeRemaining = state.users.filter(function (u) { return u.active !== false && u.id !== p.id; });
        if (activeRemaining.length === 0) throw new Error("Cannot remove all users.");
        var remainingAdmins = activeRemaining.filter(function (u) { return u.isAdmin; });
        if (remainingAdmins.length === 0) {
          var lErr = new Error("LAST_ADMIN");
          lErr.code = "LAST_ADMIN";
          throw lErr;
        }
        var isReferenced = state.calculations.some(function (c) {
          return c.paidBy === p.id || c.paidTo === p.id || (Array.isArray(c.involved) && c.involved.indexOf(p.id) !== -1);
        }) || state.taxiEntries.some(function (t) {
          return !t.settledInPayoutId && t.userId === p.id;
        });
        if (isReferenced) {
          remTarget.active = false;
          remTarget.isAdmin = false;
          remTarget.avatar = "";
          remTarget.pin = "";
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

      case "REPLACE_FULL_STATE": {
        state = normalizeState(p.state);
        break;
      }

      default:
        break;
    }

    state.updatedAt = nowStamp();
    return compactStateForStorage(state);
  }

  function computeLedgerSummary(state) {
    var users = state.users || [];
    var userMap = {};
    var accounts = {};
    var rawOwed = {};
    var rawRepaid = {};
    var pairAudit = {};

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
        var fallback = { id: uid, name: uid, pin: "", isAdmin: false, taxiRole: "none", avatar: "", active: false };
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

    var chron = (state.calculations || []).slice().reverse();
    var pendingLoans = [];

    chron.forEach(function (c) {
      if (c.type === "expense") {
        if (c.status === "pending") {
          pendingLoans.push(c);
          return;
        }
        if (c.status !== "approved") return;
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
          debtorId: c.paidTo,
          creditorId: c.paidBy,
          fromId: c.paidBy,
          toId: c.paidTo,
          amount: c.amount,
          totalAmount: c.amount
        });
      }
    });

    var allIds = Object.keys(accounts);
    var pairwiseDebts = [];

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
          pairwiseDebts.push({ pairKey: pk, debtorId: a, creditorId: b, amount: netAtoB, audit: audit });
          accounts[a].owesOthers += netAtoB;
          accounts[b].toReceive += netAtoB;
        } else if (netAtoB < 0) {
          var amt = Math.abs(netAtoB);
          pairwiseDebts.push({ pairKey: pk, debtorId: b, creditorId: a, amount: amt, audit: audit });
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
          user: { id: t.userId, name: t.userId, avatar: "", taxiRole: t.entryType === "drive" ? "driver" : "payer" },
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

  function getCloudUrl() {
    try {
      var params = new URLSearchParams(window.location.search);
      var apiParam = params.get("api");
      if (apiParam && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(apiParam.trim())) {
        localStorage.setItem(CLOUD_URL_KEY, apiParam.trim());
        params.delete("api");
        var cleanQuery = params.toString();
        var cleanUrl = window.location.pathname + (cleanQuery ? "?" + cleanQuery : "") + window.location.hash;
        window.history.replaceState({}, "", cleanUrl);
      }
    } catch (e) {}

    var saved = localStorage.getItem(CLOUD_URL_KEY);
    if (saved && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(saved.trim())) {
      return saved.trim();
    }
    var cfgUrl = window.PARE_CONFIG && window.PARE_CONFIG.CLOUD_API_URL;
    return cfgUrl ? String(cfgUrl).trim() : "";
  }

  function setCloudUrl(url) {
    var clean = String(url || "").trim();
    if (!clean) {
      localStorage.removeItem(CLOUD_URL_KEY);
      return true;
    }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(clean)) {
      return false;
    }
    localStorage.setItem(CLOUD_URL_KEY, clean);
    return true;
  }

  function loadLocalState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(safeJsonParse(raw));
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

  function loadPublicBoot() {
    try {
      var raw = localStorage.getItem(PUBLIC_BOOT_KEY);
      if (raw) return safeJsonParse(raw);
    } catch (e) {}
    return { showLoginNamesList: false, hasAdminRecovery: false, loginUsers: [] };
  }

  function savePublicBoot(boot) {
    try {
      localStorage.setItem(PUBLIC_BOOT_KEY, JSON.stringify(boot));
    } catch (e) {}
  }

  var memoryState = loadLocalState();
  var publicBoot = loadPublicBoot();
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

  function readRawSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      return safeJsonParse(raw);
    } catch (e) {
      return null;
    }
  }

  function writeRawSession(sessObj) {
    var s = JSON.stringify(sessObj);
    try { sessionStorage.setItem(SESSION_KEY, s); } catch (e) {}
    try { localStorage.setItem(SESSION_KEY, s); } catch (e) {}
  }

  function getSessionUser() {
    var parsed = readRawSession();
    if (!parsed || !parsed.userId) return null;
    var u = (memoryState.users || []).find(function (x) { return x.id === parsed.userId && x.active !== false; });
    return u || null;
  }

  function logout() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
    try { localStorage.removeItem(SESSION_KEY); } catch (e) {}
  }

  function getPublicLoginConfig() {
    var url = getCloudUrl();
    if (url) {
      return {
        showLoginNamesList: Boolean(publicBoot.showLoginNamesList),
        hasAdminRecovery: Boolean(publicBoot.hasAdminRecovery),
        loginUsers: Array.isArray(publicBoot.loginUsers) ? publicBoot.loginUsers : []
      };
    }
    var active = (memoryState.users || []).filter(function (u) { return u.active !== false; });
    return {
      showLoginNamesList: Boolean(memoryState.showLoginNamesList),
      hasAdminRecovery: Boolean(memoryState.adminRecoveryHash || memoryState.hasAdminRecovery),
      loginUsers: memoryState.showLoginNamesList
        ? active.map(function (u) { return { id: u.id, name: u.name }; })
        : []
    };
  }

  // Public Action: Submit a New User Registration Request (awaits Admin approval)
  async function requestNewUser(info) {
    var name = sanitizeText(info && info.name, 40);
    var pin = sanitizeText(info && info.pin, 32);
    var avatar = cleanAvatar(info && info.avatar);
    if (!name || !pin) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    var url = getCloudUrl();
    if (url) {
      syncInFlight = true;
      notify();
      try {
        var res = await fetch(url, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: {
              type: "REQUEST_NEW_USER",
              payload: { name: name, pin: pin, avatar: avatar }
            }
          })
        });
        var data = safeJsonParse(await res.text());
        if (!data || !data.ok) {
          return { ok: false, code: (data && data.code) || "ERROR" };
        }
        // V1 compatibility fallback if server returned state without requested:true
        if (!data.requested && data.state) {
          var patched = applyAction(data.state, {
            type: "REQUEST_NEW_USER",
            payload: { name: name, pin: pin, avatar: avatar }
          });
          await fetch(url, {
            method: "POST",
            redirect: "follow",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: { type: "REPLACE_FULL_STATE", payload: { state: patched } }
            })
          });
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, code: (err && err.code) || "NETWORK_ERROR" };
      } finally {
        syncInFlight = false;
        notify();
      }
    }

    try {
      memoryState = applyAction(memoryState, {
        type: "REQUEST_NEW_USER",
        payload: { name: name, pin: pin, avatar: avatar }
      });
      saveLocalState(memoryState);
      notify();
      return { ok: true };
    } catch (e) {
      return { ok: false, code: (e && e.code) || "ERROR" };
    }
  }

  // Public Action: Admin Forgot-Password / Recovery Key reset
  async function recoverAdminPin(info) {
    var recoveryKey = String((info && info.recoveryKey) || "").trim();
    var newPin = sanitizeText(info && info.newPin, 32);
    var adminName = sanitizeText(info && info.adminName, 40);
    if (!recoveryKey || !newPin) {
      return { ok: false, code: "INVALID_INPUT" };
    }

    var recoveryHash = await sha256Hex(recoveryKey);
    var url = getCloudUrl();

    if (url) {
      syncInFlight = true;
      notify();
      try {
        var res = await fetch(url, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: {
              type: "ADMIN_RECOVER_PIN",
              payload: {
                adminName: adminName,
                recoveryHash: recoveryHash,
                newPin: newPin
              }
            }
          })
        });
        var data = safeJsonParse(await res.text());
        if (!data || !data.ok) {
          return { ok: false, code: (data && data.code) || "WRONG_RECOVERY_KEY" };
        }
        // V1 fallback check
        if (!data.recoveredAdminName && data.state) {
          var st = normalizeState(data.state);
          if (!st.adminRecoveryHash) return { ok: false, code: "RECOVERY_NOT_SET" };
          if (st.adminRecoveryHash.toLowerCase() !== recoveryHash.toLowerCase()) {
            return { ok: false, code: "WRONG_RECOVERY_KEY" };
          }
          var adm = st.users.find(function (u) { return u.active !== false && u.isAdmin; });
          if (!adm) return { ok: false, code: "NO_ADMIN" };
          adm.pin = newPin;
          await fetch(url, {
            method: "POST",
            redirect: "follow",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: { type: "REPLACE_FULL_STATE", payload: { state: st } }
            })
          });
          return { ok: true, adminName: adm.name };
        }
        return { ok: true, adminName: data.recoveredAdminName };
      } catch (err) {
        return { ok: false, code: "NETWORK_ERROR" };
      } finally {
        syncInFlight = false;
        notify();
      }
    }

    if (Date.now() < localLockoutUntil) {
      return { ok: false, code: "RATE_LIMITED" };
    }
    if (!memoryState.adminRecoveryHash) {
      return { ok: false, code: "RECOVERY_NOT_SET" };
    }
    if (memoryState.adminRecoveryHash.toLowerCase() !== recoveryHash.toLowerCase()) {
      localFailedAttempts += 1;
      if (localFailedAttempts >= 5) {
        localLockoutUntil = Date.now() + 60000;
        localFailedAttempts = 0;
      }
      return { ok: false, code: "WRONG_RECOVERY_KEY" };
    }
    localFailedAttempts = 0;
    var targetAdmin = memoryState.users.find(function (u) {
      if (u.active === false || !u.isAdmin) return false;
      return !adminName || u.name.trim().toLowerCase() === adminName.toLowerCase();
    }) || memoryState.users.find(function (u) { return u.active !== false && u.isAdmin; });

    if (!targetAdmin) return { ok: false, code: "NO_ADMIN" };
    targetAdmin.pin = newPin;
    saveLocalState(memoryState);
    notify();
    return { ok: true, adminName: targetAdmin.name };
  }

  async function login(credentials) {
    var typedName = sanitizeText(credentials && credentials.name, 40);
    var userId = sanitizeText(credentials && credentials.userId, 40);
    var pin = sanitizeText(credentials && credentials.pin, 32);

    if ((!typedName && !userId) || !pin) {
      return { ok: false, code: "EMPTY" };
    }

    var url = getCloudUrl();
    if (url) {
      syncInFlight = true;
      notify();
      try {
        var res = await fetch(url, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: {
              type: "LOGIN",
              payload: { name: typedName, userId: userId, pin: pin }
            }
          })
        });
        var data = safeJsonParse(await res.text());
        if (!data || !data.ok) {
          return { ok: false, code: (data && data.code) || "INVALID_CREDENTIALS" };
        }
        if (!data.authUser && data.state && Array.isArray(data.state.users)) {
          if (Date.now() < localLockoutUntil) {
            return { ok: false, code: "RATE_LIMITED" };
          }
          if (typedName && Array.isArray(data.state.pendingUsers)) {
            var pMatch = data.state.pendingUsers.find(function (pu) {
              return String(pu.name || "").trim().toLowerCase() === typedName.toLowerCase();
            });
            if (pMatch && sanitizeText(pMatch.pin, 32) === pin) {
              return { ok: false, code: "ACCOUNT_PENDING_APPROVAL" };
            }
          }
          var v1Match = null;
          if (typedName) {
            var lowN = typedName.toLowerCase();
            v1Match = data.state.users.find(function (x) {
              return x.active !== false && String(x.name || "").trim().toLowerCase() === lowN;
            });
          } else if (userId) {
            v1Match = data.state.users.find(function (x) {
              return x.active !== false && x.id === userId;
            });
          }
          if (!v1Match || sanitizeText(v1Match.pin, 32) !== pin) {
            localFailedAttempts += 1;
            if (localFailedAttempts >= 5) {
              localLockoutUntil = Date.now() + 60000;
              localFailedAttempts = 0;
            }
            return { ok: false, code: "INVALID_CREDENTIALS" };
          }
          localFailedAttempts = 0;
          data.authUser = { id: v1Match.id, name: v1Match.name, isAdmin: Boolean(v1Match.isAdmin), taxiRole: v1Match.taxiRole || "none" };
        }
        memoryState = normalizeState(data.state);
        saveLocalState(memoryState);
        savePublicBoot({
          showLoginNamesList: Boolean(memoryState.showLoginNamesList),
          hasAdminRecovery: Boolean(memoryState.hasAdminRecovery || memoryState.adminRecoveryHash),
          loginUsers: memoryState.showLoginNamesList
            ? memoryState.users.filter(function (u) { return u.active !== false; }).map(function (u) { return { id: u.id, name: u.name }; })
            : []
        });
        writeRawSession({
          userId: data.authUser.id,
          pin: pin,
          loggedAt: nowStamp()
        });
        return { ok: true, user: getSessionUser() };
      } catch (err) {
        return { ok: false, code: "NETWORK_ERROR" };
      } finally {
        syncInFlight = false;
        notify();
      }
    }

    if (Date.now() < localLockoutUntil) {
      return { ok: false, code: "RATE_LIMITED" };
    }

    if (typedName) {
      var pendLocal = (memoryState.pendingUsers || []).find(function (pu) {
        return pu.name.trim().toLowerCase() === typedName.toLowerCase();
      });
      if (pendLocal && sanitizeText(pendLocal.pin, 32) === pin) {
        return { ok: false, code: "ACCOUNT_PENDING_APPROVAL" };
      }
    }

    var matched = null;
    if (typedName) {
      var low = typedName.toLowerCase();
      matched = (memoryState.users || []).find(function (x) {
        return x.active !== false && x.name.trim().toLowerCase() === low;
      });
    } else if (userId) {
      matched = (memoryState.users || []).find(function (x) {
        return x.id === userId && x.active !== false;
      });
    }

    if (!matched || sanitizeText(matched.pin, 32) !== pin) {
      localFailedAttempts += 1;
      if (localFailedAttempts >= 5) {
        localLockoutUntil = Date.now() + 60000;
        localFailedAttempts = 0;
      }
      return { ok: false, code: "INVALID_CREDENTIALS" };
    }

    localFailedAttempts = 0;
    writeRawSession({ userId: matched.id, pin: pin, loggedAt: nowStamp() });
    return { ok: true, user: matched };
  }

  async function syncFromCloud() {
    var url = getCloudUrl();
    if (!url) return memoryState;
    var rawSess = readRawSession();

    syncInFlight = true;
    notify();
    try {
      if (!rawSess || !rawSess.userId || !rawSess.pin) {
        var sep = url.indexOf("?") === -1 ? "?" : "&";
        var bRes = await fetch(url + sep + "t=" + Date.now(), { method: "GET", redirect: "follow" });
        var bData = safeJsonParse(await bRes.text());
        if (bData && bData.ok) {
          if (bData.publicBootstrap) {
            publicBoot = {
              showLoginNamesList: Boolean(bData.showLoginNamesList),
              hasAdminRecovery: Boolean(bData.hasAdminRecovery),
              loginUsers: Array.isArray(bData.loginUsers) ? bData.loginUsers : []
            };
          } else if (bData.state) {
            var stBoot = normalizeState(bData.state);
            publicBoot = {
              showLoginNamesList: Boolean(stBoot.showLoginNamesList),
              hasAdminRecovery: Boolean(stBoot.adminRecoveryHash || stBoot.hasAdminRecovery),
              loginUsers: stBoot.showLoginNamesList
                ? stBoot.users.filter(function (u) { return u.active !== false; }).map(function (u) { return { id: u.id, name: u.name }; })
                : []
            };
          }
          savePublicBoot(publicBoot);
        }
        return memoryState;
      }

      var res = await fetch(url, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          auth: { userId: rawSess.userId, pin: rawSess.pin },
          action: { type: "GET_STATE" }
        })
      });
      var data = safeJsonParse(await res.text());
      if (data && data.ok && data.state) {
        memoryState = normalizeState(data.state);
        saveLocalState(memoryState);
        publicBoot = {
          showLoginNamesList: Boolean(memoryState.showLoginNamesList),
          hasAdminRecovery: Boolean(memoryState.hasAdminRecovery || memoryState.adminRecoveryHash),
          loginUsers: memoryState.showLoginNamesList
            ? memoryState.users.filter(function (u) { return u.active !== false; }).map(function (u) { return { id: u.id, name: u.name }; })
            : []
        };
        savePublicBoot(publicBoot);
      } else if (data && data.code === "UNAUTHORIZED") {
        logout();
      }
    } catch (err) {
      console.warn("Cloud sync failed, using cached state.");
    } finally {
      syncInFlight = false;
      notify();
    }
    return memoryState;
  }

  async function dispatch(action) {
    var prevSnapshot = memoryState;
    var rawSess = readRawSession();

    var nextState = applyAction(memoryState, action);
    memoryState = nextState;
    saveLocalState(memoryState);

    if (action.type === "UPDATE_SINGLE_USER" && rawSess && action.payload && action.payload.id === rawSess.userId && action.payload.pin) {
      var oldPinForAuth = rawSess.pin;
      var updatedPin = sanitizeText(action.payload.pin, 32);
      notify();

      var cUrl = getCloudUrl();
      if (!cUrl) {
        writeRawSession({ userId: rawSess.userId, pin: updatedPin, loggedAt: nowStamp() });
        return memoryState;
      }

      syncInFlight = true;
      notify();
      try {
        var uRes = await fetch(cUrl, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            auth: { userId: rawSess.userId, pin: oldPinForAuth },
            action: action
          })
        });
        var uData = safeJsonParse(await uRes.text());
        if (!uData || !uData.ok) {
          memoryState = prevSnapshot;
          saveLocalState(memoryState);
          var uErr = new Error((uData && uData.error) || "Cloud error");
          uErr.code = (uData && uData.code) || "ERROR";
          throw uErr;
        }
        writeRawSession({ userId: rawSess.userId, pin: updatedPin, loggedAt: nowStamp() });
        // Prevent older V1/V2/V3 cloud backend from wiping newly saved avatar field!
        if (!uData.backendVersion || uData.backendVersion < 4) {
          var fixRes = await fetch(cUrl, {
            method: "POST",
            redirect: "follow",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              auth: { userId: rawSess.userId, pin: updatedPin },
              action: { type: "REPLACE_FULL_STATE", payload: { state: nextState } }
            })
          });
          var fixData = safeJsonParse(await fixRes.text());
          if (fixData && fixData.ok && fixData.state) uData = fixData;
        }
        memoryState = normalizeState(uData.state);
        saveLocalState(memoryState);
      } finally {
        syncInFlight = false;
        notify();
      }
      return memoryState;
    }

    notify();

    var url = getCloudUrl();
    if (!url) return memoryState;

    syncInFlight = true;
    notify();
    try {
      var res = await fetch(url, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          auth: rawSess ? { userId: rawSess.userId, pin: rawSess.pin } : null,
          action: action
        })
      });
      var data = safeJsonParse(await res.text());
      // Legacy V1 server fallback for actions whose V1 handler lacked V4 approval modes (e.g. DECIDE_LOAN on viewer shared payment or Admin PIN)
      if (data && !data.ok && !data.backendVersion && !data.code && action.type === "DECIDE_LOAN") {
        var v1FixRes = await fetch(url, {
          method: "POST",
          redirect: "follow",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            auth: rawSess ? { userId: rawSess.userId, pin: rawSess.pin } : null,
            action: { type: "REPLACE_FULL_STATE", payload: { state: nextState } }
          })
        });
        var v1FixData = safeJsonParse(await v1FixRes.text());
        if (v1FixData && v1FixData.ok && v1FixData.state) data = v1FixData;
      }
      if (data && data.ok && data.state) {
        // Prevent older V1/V2/V3 cloud backend from wiping avatars, user payment pending flags, or new V4 fields!
        if (!data.backendVersion || data.backendVersion < 4) {
          var syncRes = await fetch(url, {
            method: "POST",
            redirect: "follow",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              auth: rawSess ? { userId: rawSess.userId, pin: rawSess.pin } : null,
              action: { type: "REPLACE_FULL_STATE", payload: { state: nextState } }
            })
          });
          var syncData = safeJsonParse(await syncRes.text());
          if (syncData && syncData.ok && syncData.state) data = syncData;
        }
        memoryState = normalizeState(data.state);
        saveLocalState(memoryState);
        publicBoot = {
          showLoginNamesList: Boolean(memoryState.showLoginNamesList),
          hasAdminRecovery: Boolean(memoryState.hasAdminRecovery || memoryState.adminRecoveryHash),
          loginUsers: memoryState.showLoginNamesList
            ? memoryState.users.filter(function (u) { return u.active !== false; }).map(function (u) { return { id: u.id, name: u.name }; })
            : []
        };
        savePublicBoot(publicBoot);
      } else if (data && !data.ok) {
        memoryState = prevSnapshot;
        saveLocalState(memoryState);
        if (data.code === "UNAUTHORIZED") logout();
        var sErr = new Error(data.error || "Cloud error");
        sErr.code = data.code || "ERROR";
        throw sErr;
      }
    } finally {
      syncInFlight = false;
      notify();
    }
    return memoryState;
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
        var p = safeJsonParse(raw);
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
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");
  }

  window.PareStore = {
    MAX_AVATAR_FILE_BYTES: MAX_AVATAR_FILE_BYTES,
    todayISO: todayISO,
    sanitizeText: sanitizeText,
    sha256Hex: sha256Hex,
    processAvatarFile: processAvatarFile,
    formatIQD: formatIQD,
    parseCleanInt: parseCleanInt,
    computeShares: computeShares,
    isCaseDLoan: isCaseDLoan,
    canUserSeePendingLoan: canUserSeePendingLoan,
    computeLedgerSummary: computeLedgerSummary,
    computeTaxiSummary: computeTaxiSummary,
    getState: function () { return memoryState; },
    getPublicLoginConfig: getPublicLoginConfig,
    subscribe: subscribe,
    dispatch: dispatch,
    syncFromCloud: syncFromCloud,
    getCloudUrl: getCloudUrl,
    setCloudUrl: setCloudUrl,
    getSessionUser: getSessionUser,
    login: login,
    requestNewUser: requestNewUser,
    recoverAdminPin: recoverAdminPin,
    logout: logout,
    getPrefs: getPrefs,
    setPrefs: setPrefs,
    applyDocumentPrefs: applyDocumentPrefs,
    t: t,
    escapeHtml: escapeHtml
  };
})();
