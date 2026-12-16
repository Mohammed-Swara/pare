/* ==========================================================================
   MONEY / پارە - DEDICATED ADMIN SETTINGS PAGE
   - Toggle viewer visibility for Accounts, Who Owes Whom, and Sign-In Name List
   - Edit each user's First Name, Password/PIN, Role, and Taxi Role (tap user)
   - Add new users or Remove existing users
   - Collapsible Cloud Database & Backup section
   ========================================================================== */

(function () {
  var S = window.PareStore;
  var UI = window.PareUI;
  var appEl = document.getElementById("app");

  S.applyDocumentPrefs();

  var loginError = "";
  var settingsError = "";
  var addDrawerOpen = false;
  var expandedUserId = null;
  var cloudSectionOpen = false;

  function renderVisibilityControlsSection(state) {
    var accOn = Boolean(state.showAccountsToViewers);
    var setOn = Boolean(state.showSettlementsToViewers);
    var listOn = Boolean(state.showLoginNamesList);

    function toggleRow(labelKey, hintKey, isOn, actionName) {
      return (
        '<div class="tap-item">' +
          '<div style="padding:13px 16px; display:flex; align-items:center; justify-content:space-between; gap:12px;">' +
            '<div>' +
              '<div class="tap-title">' + S.escapeHtml(S.t(labelKey)) + '</div>' +
              (hintKey ? '<div class="tap-subtitle">' + S.escapeHtml(S.t(hintKey)) + '</div>' : '') +
            '</div>' +
            '<button type="button" class="btn-sm ' + (isOn ? "btn-pos" : "") + '" data-settings-action="' + actionName + '">' +
              S.escapeHtml(isOn ? S.t("stateOn") : S.t("stateOff")) +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }

    return (
      '<section class="elevated-card stagger-1">' +
        '<div class="card-head with-border">' +
          '<h2 class="card-title">' + S.escapeHtml(S.t("visibilitySettingsTitle")) + '</h2>' +
        '</div>' +
        '<div class="tap-list">' +
          toggleRow("visAccountsLabel", null, accOn, "toggle-vis-accounts") +
          toggleRow("visSettlementsLabel", null, setOn, "toggle-vis-settlements") +
          toggleRow("visLoginListLabel", "visLoginListHint", listOn, "toggle-vis-login-list") +
        '</div>' +
      '</section>'
    );
  }

  function renderAddUserDrawer() {
    if (!addDrawerOpen) return "";
    return (
      '<div class="card-body" style="border-bottom:1px solid var(--border-subtle); background:var(--surface-2);">' +
        '<form id="add-user-form" class="form-grid">' +
          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
            '<div>' +
              '<label class="field-label" for="new-user-name">' + S.escapeHtml(S.t("colFirstName")) + '</label>' +
              '<input id="new-user-name" type="text" maxlength="40" required />' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="new-user-pin">' + S.escapeHtml(S.t("colPin")) + '</label>' +
              '<input id="new-user-pin" type="text" inputmode="numeric" maxlength="32" class="num" placeholder="1234" required />' +
            '</div>' +
          '</div>' +
          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
            '<div>' +
              '<label class="field-label" for="new-user-role">' + S.escapeHtml(S.t("colRole")) + '</label>' +
              '<select id="new-user-role">' +
                '<option value="false">' + S.escapeHtml(S.t("roleViewer")) + '</option>' +
                '<option value="true">' + S.escapeHtml(S.t("roleAdmin")) + '</option>' +
              '</select>' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="new-user-taxi">' + S.escapeHtml(S.t("colTaxiGroup")) + '</label>' +
              '<select id="new-user-taxi">' +
                '<option value="none">' + S.escapeHtml(S.t("taxiRoleNone")) + '</option>' +
                '<option value="payer">' + S.escapeHtml(S.t("taxiRolePayer")) + '</option>' +
                '<option value="driver">' + S.escapeHtml(S.t("taxiRoleDriver")) + '</option>' +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="chip-row">' +
            '<button type="submit" class="btn-add-green">' + S.escapeHtml(S.t("createUserBtn")) + '</button>' +
            '<button type="button" data-settings-action="toggle-add-user">' + S.escapeHtml(S.t("cancelBtn")) + '</button>' +
          '</div>' +
        '</form>' +
      '</div>'
    );
  }

  function renderUsersSection(state) {
    var activeUsers = (state.users || []).filter(function (u) { return u.active !== false; });

    var rowsHtml = activeUsers.map(function (u) {
      var isOpen = expandedUserId === u.id;
      var roleText = u.isAdmin ? S.t("roleAdmin") : S.t("roleViewer");
      var taxiLabel = u.taxiRole === "payer"
        ? S.t("taxiRolePayer")
        : (u.taxiRole === "driver" ? S.t("taxiRoleDriver") : "");

      var detailsHtml = "";
      if (isOpen) {
        detailsHtml =
          '<div class="tap-details">' +
            '<div class="detail-surface">' +
              '<form class="form-grid edit-user-form" data-user-id="' + S.escapeHtml(u.id) + '">' +
                '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
                  '<div>' +
                    '<label class="field-label">' + S.escapeHtml(S.t("colFirstName")) + '</label>' +
                    '<input type="text" name="name" maxlength="40" value="' + S.escapeHtml(u.name) + '" required />' +
                  '</div>' +
                  '<div>' +
                    '<label class="field-label">' + S.escapeHtml(S.t("colPin")) + '</label>' +
                    '<input type="text" inputmode="numeric" maxlength="32" class="num" name="pin" value="' + S.escapeHtml(u.pin) + '" required />' +
                  '</div>' +
                '</div>' +
                '<div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">' +
                  '<div>' +
                    '<label class="field-label">' + S.escapeHtml(S.t("colRole")) + '</label>' +
                    '<select name="isAdmin">' +
                      '<option value="false" ' + (!u.isAdmin ? "selected" : "") + '>' + S.escapeHtml(S.t("roleViewer")) + '</option>' +
                      '<option value="true" ' + (u.isAdmin ? "selected" : "") + '>' + S.escapeHtml(S.t("roleAdmin")) + '</option>' +
                    '</select>' +
                  '</div>' +
                  '<div>' +
                    '<label class="field-label">' + S.escapeHtml(S.t("colTaxiGroup")) + '</label>' +
                    '<select name="taxiRole">' +
                      '<option value="payer" ' + (u.taxiRole === "payer" ? "selected" : "") + '>' + S.escapeHtml(S.t("taxiRolePayer")) + '</option>' +
                      '<option value="driver" ' + (u.taxiRole === "driver" ? "selected" : "") + '>' + S.escapeHtml(S.t("taxiRoleDriver")) + '</option>' +
                      '<option value="none" ' + (u.taxiRole === "none" ? "selected" : "") + '>' + S.escapeHtml(S.t("taxiRoleNone")) + '</option>' +
                    '</select>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:8px;">' +
                  '<button type="submit" class="btn-primary">' + S.escapeHtml(S.t("saveUserBtn")) + '</button>' +
                  '<button type="button" class="btn-neg" data-settings-action="remove-user" data-user-id="' + S.escapeHtml(u.id) + '" data-user-name="' + S.escapeHtml(u.name) + '">' +
                    S.escapeHtml(S.t("removeUserBtn")) +
                  '</button>' +
                '</div>' +
              '</form>' +
            '</div>' +
          '</div>';
      }

      return (
        '<div class="tap-item ' + (isOpen ? "open" : "") + '">' +
          '<div class="tap-row" data-settings-action="toggle-user" data-user-id="' + S.escapeHtml(u.id) + '">' +
            '<div class="tap-left">' +
              '<span class="avatar-mono">' + S.escapeHtml(UI.initialLetter(u.name)) + '</span>' +
              '<div class="tap-title-group">' +
                '<div class="tap-title">' +
                  S.escapeHtml(u.name) +
                  ' <span class="role-pill ' + (u.isAdmin ? "admin" : "") + '">' + S.escapeHtml(roleText) + '</span>' +
                '</div>' +
                (taxiLabel ? '<div class="tap-subtitle">' + S.escapeHtml(taxiLabel) + '</div>' : '') +
              '</div>' +
            '</div>' +
            '<div class="tap-right">' +
              '<span class="tap-chevron">&#9662;</span>' +
            '</div>' +
          '</div>' +
          detailsHtml +
        '</div>'
      );
    }).join("");

    return (
      '<section class="elevated-card stagger-2">' +
        '<div class="card-head with-border">' +
          '<h1 class="card-title">' +
            S.escapeHtml(S.t("usersManageTitle")) +
            ' <span class="count-pill">' + activeUsers.length + '</span>' +
          '</h1>' +
          '<button type="button" class="btn-sm ' + (addDrawerOpen ? "" : "btn-add-green") + '" data-settings-action="toggle-add-user">' +
            S.escapeHtml(addDrawerOpen ? S.t("closeComposerBtn") : S.t("addUserToggleBtn")) +
          '</button>' +
        '</div>' +
        (settingsError ? '<div style="padding:10px 16px 0;"><div class="error-msg" style="margin-bottom:0;">' + S.escapeHtml(settingsError) + '</div></div>' : '') +
        renderAddUserDrawer() +
        '<div class="tap-list">' + rowsHtml + '</div>' +
      '</section>'
    );
  }

  function renderCloudSyncSection() {
    var cloudUrl = S.getCloudUrl();
    var bodyHtml = "";
    if (cloudSectionOpen) {
      bodyHtml =
        '<div class="card-body" style="border-top:1px solid var(--border-subtle);">' +
          '<div class="form-grid">' +
            '<div>' +
              '<label class="field-label" for="settings-cloud-url">' + S.escapeHtml(S.t("cloudUrlLabel")) + '</label>' +
              '<input id="settings-cloud-url" type="text" class="num" placeholder="https://script.google.com/macros/s/.../exec" value="' + S.escapeHtml(cloudUrl) + '" />' +
            '</div>' +
            '<div class="chip-row">' +
              '<button type="button" class="btn-primary" data-settings-action="save-cloud-url">' + S.escapeHtml(S.t("saveCloudBtn")) + '</button>' +
              (cloudUrl ? '<button type="button" data-settings-action="push-cloud">' + S.escapeHtml(S.t("pushLocalToCloudBtn")) + '</button>' : '') +
              (cloudUrl ? '<button type="button" data-settings-action="copy-invite">' + S.escapeHtml(S.t("copyInviteBtn")) + '</button>' : '') +
            '</div>' +
            '<div class="chip-row" style="padding-top:8px; border-top:1px solid var(--border-subtle);">' +
              '<button type="button" class="btn-sm" data-settings-action="export-json">' + S.escapeHtml(S.t("exportJsonBtn")) + '</button>' +
              '<label class="btn btn-sm" style="cursor:pointer;">' +
                S.escapeHtml(S.t("importJsonBtn")) +
                '<input type="file" id="import-json-input" accept=".json,application/json" class="hidden" />' +
              '</label>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    return (
      '<section class="elevated-card stagger-3">' +
        '<div class="card-head clickable ' + (cloudSectionOpen ? "open" : "") + '" data-settings-action="toggle-cloud">' +
          '<h2 class="card-title">' + S.escapeHtml(S.t("cloudTitle")) + '</h2>' +
          '<span class="tap-chevron">&#9662;</span>' +
        '</div>' +
        bodyHtml +
      '</section>'
    );
  }

  function render(state, isSyncing) {
    S.applyDocumentPrefs();
    document.title = S.t("appName");

    var sessionUser = S.getSessionUser();
    if (!sessionUser) {
      appEl.innerHTML =
        UI.renderTopbar("settings", isSyncing) +
        UI.renderLoginGate(state, loginError);
      return;
    }

    if (!sessionUser.isAdmin) {
      window.location.href = "index.html";
      return;
    }

    appEl.innerHTML =
      UI.renderTopbar("settings", isSyncing) +
      '<main class="container">' +
        renderVisibilityControlsSection(state) +
        renderUsersSection(state) +
        renderCloudSyncSection() +
      '</main>';
  }

  UI.bindCommonEvents(appEl, function () {
    render(S.getState(), false);
  });

  appEl.addEventListener("click", async function (e) {
    var btn = e.target.closest("[data-settings-action]");
    if (!btn) return;
    var act = btn.getAttribute("data-settings-action");
    var state = S.getState();

    if (act === "toggle-vis-accounts") {
      var nextAcc = !state.showAccountsToViewers;
      await S.dispatch({ type: "SET_ACCOUNTS_VISIBILITY", payload: { visible: nextAcc } });
      UI.showToast(nextAcc ? S.t("toastVisibilityOn") : S.t("toastVisibilityOff"));
    } else if (act === "toggle-vis-settlements") {
      var nextSet = !state.showSettlementsToViewers;
      await S.dispatch({ type: "SET_SETTLEMENTS_VISIBILITY", payload: { visible: nextSet } });
      UI.showToast(nextSet ? S.t("toastVisibilityOn") : S.t("toastVisibilityOff"));
    } else if (act === "toggle-vis-login-list") {
      var nextList = !state.showLoginNamesList;
      await S.dispatch({ type: "SET_LOGIN_NAMES_VISIBILITY", payload: { visible: nextList } });
      UI.showToast(S.t("savedMsg"));
    } else if (act === "toggle-add-user") {
      addDrawerOpen = !addDrawerOpen;
      settingsError = "";
      render(state, false);
      if (addDrawerOpen) {
        setTimeout(function () {
          var inp = document.getElementById("new-user-name");
          if (inp) inp.focus();
        }, 30);
      }
    } else if (act === "toggle-user") {
      var uid = btn.getAttribute("data-user-id");
      expandedUserId = expandedUserId === uid ? null : uid;
      settingsError = "";
      render(state, false);
    } else if (act === "remove-user") {
      var remId = btn.getAttribute("data-user-id");
      var remName = btn.getAttribute("data-user-name") || "";
      if (!window.confirm(S.t("confirmRemoveUser", { name: remName }))) return;
      try {
        settingsError = "";
        await S.dispatch({ type: "REMOVE_USER", payload: { id: remId } });
        expandedUserId = null;
        UI.showToast(S.t("toastDeleted"));
        if (!S.getSessionUser()) {
          render(S.getState(), false);
        }
      } catch (err) {
        settingsError = S.t("errLastAdmin");
        render(S.getState(), false);
      }
    } else if (act === "toggle-cloud") {
      cloudSectionOpen = !cloudSectionOpen;
      render(state, false);
    } else if (act === "save-cloud-url") {
      var inp = document.getElementById("settings-cloud-url");
      var val = inp ? inp.value.trim() : "";
      S.setCloudUrl(val);
      if (val) await S.syncFromCloud();
      UI.showToast(S.t("savedMsg"));
      render(S.getState(), false);
    } else if (act === "push-cloud") {
      await S.dispatch({ type: "REPLACE_FULL_STATE", payload: { state: S.getState() } });
      UI.showToast(S.t("savedMsg"));
    } else if (act === "copy-invite") {
      var cUrl = S.getCloudUrl();
      if (!cUrl) return;
      var indexHref = window.location.href.split("?")[0].split("#")[0].replace(/settings\.html$/i, "index.html");
      var invite = indexHref + "?api=" + encodeURIComponent(cUrl);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(invite);
      } else {
        window.prompt("Copy link:", invite);
      }
      UI.showToast(S.t("inviteCopied"));
    } else if (act === "export-json") {
      var blob = new Blob([JSON.stringify(S.getState(), null, 2)], { type: "application/json" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "money-backup-" + S.todayISO() + ".json";
      a.click();
    }
  });

  appEl.addEventListener("submit", async function (e) {
    if (e.target && e.target.id === "pare-login-form") {
      await UI.handleLoginSubmit(
        e,
        function (msg) { loginError = msg; },
        function () { render(S.getState(), false); }
      );
      return;
    }

    if (e.target && e.target.id === "add-user-form") {
      e.preventDefault();
      var name = document.getElementById("new-user-name").value.trim();
      var pinVal = document.getElementById("new-user-pin").value.trim();
      var isAdm = document.getElementById("new-user-role").value === "true";
      var taxiRole = document.getElementById("new-user-taxi").value;
      if (!name || !pinVal) {
        settingsError = S.t("errNamePinReq");
        render(S.getState(), false);
        return;
      }
      try {
        settingsError = "";
        addDrawerOpen = false;
        await S.dispatch({
          type: "ADD_USER",
          payload: { name: name, pin: pinVal, isAdmin: isAdm, taxiRole: taxiRole }
        });
        UI.showToast(S.t("savedMsg"));
      } catch (err) {
        addDrawerOpen = true;
        settingsError = (err && err.code === "DUPLICATE_NAME") ? S.t("errDuplicateName") : S.t("errNamePinReq");
        render(S.getState(), false);
      }
      return;
    }

    if (e.target && e.target.classList.contains("edit-user-form")) {
      e.preventDefault();
      var form = e.target;
      var editUid = form.getAttribute("data-user-id");
      var uName = form.elements.name.value.trim();
      var uPin = form.elements.pin.value.trim();
      var uAdm = form.elements.isAdmin.value === "true";
      var uTaxi = form.elements.taxiRole.value;
      if (!uName || !uPin) {
        settingsError = S.t("errNamePinReq");
        render(S.getState(), false);
        return;
      }
      try {
        settingsError = "";
        await S.dispatch({
          type: "UPDATE_SINGLE_USER",
          payload: { id: editUid, name: uName, pin: uPin, isAdmin: uAdm, taxiRole: uTaxi }
        });
        expandedUserId = null;
        UI.showToast(S.t("savedMsg"));
      } catch (err) {
        settingsError = (err && err.code === "DUPLICATE_NAME")
          ? S.t("errDuplicateName")
          : S.t("errLastAdmin");
        render(S.getState(), false);
      }
    }
  });

  appEl.addEventListener("change", function (e) {
    if (e.target && e.target.id === "import-json-input") {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = async function () {
        try {
          var parsed = JSON.parse(String(reader.result));
          await S.dispatch({ type: "REPLACE_FULL_STATE", payload: { state: parsed } });
          UI.showToast(S.t("savedMsg"));
        } catch (err) {
          alert("Invalid JSON file.");
        }
      };
      reader.readAsText(file);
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
