// Tiny CSV reader / writer (comma-separated, quotes allowed), no dependencies.

function parseCsv(text) {
  text = text.replace(/^﻿/, ""); // remove Excel's invisible "BOM" mark if present
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }

  const header = rows.shift();
  return {
    header,
    records: rows
      .filter((r) => r.some((v) => v !== ""))
      .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""]))),
  };
}

function toCsv(header, records) {
  const cell = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // The BOM at the start lets Excel open the file with the right accents (é, è, ç…)
  return "﻿" + [header, ...records.map((r) => header.map((h) => r[h]))]
    .map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

module.exports = { parseCsv, toCsv };
