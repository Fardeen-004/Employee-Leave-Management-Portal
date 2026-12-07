(function (root, factory) {
  const api = factory(root.LeavePortalStorage);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.LeavePortalHolidays = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function (Store) {
  "use strict";

  const COLUMNS = [
    "Location",
    "Year",
    "Holiday Name",
    "Holiday Date (YYYY-MM-DD)",
    "Holiday Description",
    "Applicable (Yes/No)",
    "Source / HR Approval",
    "Status"
  ];

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
      const character = text[index];
      if (quoted) {
        if (character === '"' && text[index + 1] === '"') {
          cell += '"';
          index++;
        } else if (character === '"') quoted = false;
        else cell += character;
      } else if (character === '"' && !cell) quoted = true;
      else if (character === ",") {
        row.push(cell);
        cell = "";
      } else if (character === "\n" || character === "\r") {
        row.push(cell);
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
        cell = "";
        if (character === "\r" && text[index + 1] === "\n") index++;
      } else cell += character;
    }
    if (quoted) throw new Error("CSV contains an unclosed quoted field.");
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
    return rows;
  }

  function serialToDate(value) {
    if (!/^\d+(?:\.\d+)?$/.test(value.trim())) return value.trim();
    const serial = Number(value);
    if (!Number.isFinite(serial) || serial < 1) throw new Error(`Invalid Excel date serial: ${value}.`);
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
    return date.toISOString().slice(0, 10);
  }

  function parseHolidayCsv(text) {
    const rows = parseCsv(text);
    if (!rows.length) throw new Error("The holiday CSV is empty.");
    const normalizeHeader = value => value.replace(/^\uFEFF/, "").trim().toLowerCase();
    const headers = rows[0].map(normalizeHeader);
    const columns = COLUMNS.map(column => headers.indexOf(column.toLowerCase()));
    const missing = COLUMNS.filter((column, index) => columns[index] === -1);
    if (missing.length) throw new Error(`Missing holiday columns: ${missing.join(", ")}.`);
    const records = rows.slice(1).map((cells, index) => {
      const rowNumber = index + 2;
      const get = column => (cells[columns[COLUMNS.indexOf(column)]] || "").trim();
      const holidayDate = serialToDate(get("Holiday Date (YYYY-MM-DD)"));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) throw new Error(`Row ${rowNumber}: Holiday Date must be YYYY-MM-DD or an Excel date serial.`);
      const sourceApproval = get("Source / HR Approval");
      return {
        location: get("Location"),
        year: Number(get("Year")),
        holidayName: get("Holiday Name"),
        holidayDate,
        day: new Date(`${holidayDate}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
        holidayDescription: get("Holiday Description"),
        applicable: get("Applicable (Yes/No)"),
        sourceApproval,
        status: get("Status"),
        isSample: /sample|simulated/i.test(sourceApproval)
      };
    });
    return Store.validateHolidays(records);
  }

  return { COLUMNS, parseCsv, parseHolidayCsv, serialToDate };
}));
