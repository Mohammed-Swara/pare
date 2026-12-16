/* ==========================================================================
   PARE - SYSTEM CONFIGURATION
   Edit CLOUD_API_URL below after deploying google-drive-backend.gs (optional:
   you can also paste it directly inside the app Settings screen).
   ========================================================================== */

window.PARE_CONFIG = {
  // Paste your deployed Google Apps Script Web App URL here so every phone
  // opening your GitHub Pages website connects automatically:
  // Example: "https://script.google.com/macros/s/AKfycb.../exec"
  CLOUD_API_URL: "https://script.google.com/macros/s/AKfycbzBUGq3kSnEMUfu3x7ZtO1wFKM4PYe61b50pIhJThC5Wiwg6F8kebvODW8DMvZ163xe/exec",

  CURRENCY: "IQD",
  DEFAULT_TAXI_DRIVE_RATE: 3000,
  DEFAULT_LANG: "en", // "en" or "ku"
  DEFAULT_THEME: "light", // "light" or "dark"

  // Initial 4 users (Admin can rename first names, change PINs, add more
  // people, and change Taxi roles directly inside the app Settings).
  DEFAULT_USERS: [
    { id: "u1", name: "Admin",   pin: "1111", isAdmin: true,  taxiRole: "payer",  active: true },
    { id: "u2", name: "Person2", pin: "2222", isAdmin: false, taxiRole: "payer",  active: true },
    { id: "u3", name: "Person3", pin: "3333", isAdmin: false, taxiRole: "driver", active: true },
    { id: "u4", name: "Person4", pin: "4444", isAdmin: false, taxiRole: "driver", active: true }
  ]
};
