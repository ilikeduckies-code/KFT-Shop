/**
 * KFT Singles → your sales sheet.
 * Adds a row to your History tab for every site request you close on the vendor page
 * (Completed → Sold, No-show → Cancelled), in the same columns as your own quotes.
 *
 * Setup, once:
 *   1. In your sheet: Extensions → Apps Script → + (Add a file) → Script, name it "KFT Singles sync", paste this whole file.
 *   2. Put the key Kung Fu Tea sent you between the quotes on the SHEET_KEY line below. Save.
 *   3. Pick installKftSinglesSync in the function list at the top, click Run, and allow it when Google asks.
 *      It adds any closed requests now, then checks again every 15 minutes.
 * To stop it: Apps Script → Triggers (clock icon) → delete the kftSinglesSync trigger.
 *
 * It only reads your own closed requests from the site. It never sees player emails, and it only ever adds rows to History.
 */
const KFT_SINGLES = {
  SHEET_KEY: "",                                           // from Kung Fu Tea; keep it private
  TAB: "History",
  URL: "https://wkylxpwbtldrkfobpnid.supabase.co/rest/v1/rpc/vendor_history",
  PUBLIC_KEY: "sb_publishable_2uVWtmLGpCiHuX-td9GQtg_Yd9Oz-Rx",                    // the site's public key (same one the website uses)
};

function installKftSinglesSync() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "kftSinglesSync").forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("kftSinglesSync").timeBased().everyMinutes(15).create();
  kftSinglesSync();
}

function kftSinglesSync() {
  if (!KFT_SINGLES.SHEET_KEY) throw new Error("Add your SHEET_KEY at the top of the KFT Singles sync script.");
  const lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return; // the sheet's own buttons may be writing
  try {
    const props = PropertiesService.getScriptProperties(), since = props.getProperty("kftSinglesSince") || "1970-01-01T00:00:00Z";
    const res = UrlFetchApp.fetch(KFT_SINGLES.URL, {
      method: "post", contentType: "application/json", muteHttpExceptions: true,
      headers: { apikey: KFT_SINGLES.PUBLIC_KEY, Authorization: "Bearer " + KFT_SINGLES.PUBLIC_KEY },
      payload: JSON.stringify({ p_token: KFT_SINGLES.SHEET_KEY, p_since: since }),
    });
    if (res.getResponseCode() !== 200) throw new Error("KFT Singles answered " + res.getResponseCode() + ": " + res.getContentText().slice(0, 200));
    const rows = JSON.parse(res.getContentText());
    if (!rows.length) return;

    const sh = SpreadsheetApp.getActive().getSheetByName(KFT_SINGLES.TAB);
    const colA = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 1).getValues().map(r => String(r[0]));
    const have = new Set(colA);                            // never add the same request twice
    let last = colA.length; while (last > 1 && !colA[last - 1]) last--;
    const out = rows.filter(r => !have.has(r.code)).map(r => [
      r.code, r.status, r.customer, toDate_(r.quoted), toDate_(r.closed), r.cards, Number(r.total), "CAD", r.short, Number(r.lost), r.list || "",
    ]);
    if (out.length) {
      const range = sh.getRange(last + 1, 1, out.length, out[0].length);
      if (last >= 2) sh.getRange(last, 1, 1, out[0].length).copyFormatToRange(sh, 1, out[0].length, last + 1, last + out.length); // match your formats
      range.setValues(out);
    }
    props.setProperty("kftSinglesSince", rows[rows.length - 1].closedAt);
  } finally { lock.releaseLock(); }
}

// "2026-12-18T19:42:05" in Calgary time → a real date cell, so your monthly totals pick it up.
function toDate_(s) { const [d, t] = s.split("T"), [y, m, day] = d.split("-").map(Number), [h, mi, se] = t.split(":").map(Number); return new Date(y, m - 1, day, h, mi, se); }
