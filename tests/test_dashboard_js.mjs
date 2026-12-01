import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(
  new URL("../docs/index.html", import.meta.url),
  "utf8",
);

const marker = "function buildColumns()";
const functionStart = html.indexOf(marker);
assert.notEqual(functionStart, -1, "Dashboard must define buildColumns()");

const bodyStart = html.indexOf("{", functionStart);
assert.notEqual(bodyStart, -1, "buildColumns() must have a function body");

let depth = 0;
let functionEnd = -1;
for (let index = bodyStart; index < html.length; index += 1) {
  if (html[index] === "{") depth += 1;
  if (html[index] === "}") depth -= 1;
  if (depth === 0) {
    functionEnd = index + 1;
    break;
  }
}
assert.notEqual(functionEnd, -1, "buildColumns() body must be balanced");

const buildColumnsSource = html.slice(functionStart, functionEnd);
const makeFormatter = () => () => "";
const buildColumns = new Function(
  "numFmt",
  "pctFmt",
  "okFmt",
  "makeSignalFormatter",
  "escHtml",
  `"use strict"; ${buildColumnsSource}; return buildColumns();`,
);

const columns = buildColumns(
  makeFormatter,
  () => "",
  () => "",
  makeFormatter,
  (value) => String(value),
);

assert.ok(Array.isArray(columns), "buildColumns() must return an array");
assert.ok(columns.length >= 60, "Dashboard should expose the complete column set");

const fields = new Set(columns.map((column) => column.field));
for (const requiredField of [
  "Ticker",
  "Graham_VA",
  "Graham_VB",
  "Lynch_Category",
  "OverallScore",
  "Trap_Reasons",
  "DCF_Intrinsic_Value",
  "DCF_Data_Warning",
  "Valuation_Input_Warning",
]) {
  assert.ok(fields.has(requiredField), `Missing dashboard column: ${requiredField}`);
}

console.log(`Dashboard buildColumns() returned ${columns.length} columns`);

const app = fs.readFileSync(new URL("../docs/app.js", import.meta.url), "utf8");
const normalize = vm.runInNewContext(app + "\nnormalizeManagerColumns");
const snapshot = JSON.parse(fs.readFileSync(
  new URL("../docs/data/snapshots/2026-07-07.json", import.meta.url), "utf8",
));
const legacy = snapshot.rows.find((row) => row.Graham_Graham_VA != null);
const legacyDisplay = normalize(legacy);
assert.equal(legacyDisplay.Graham_VA, legacy.Graham_Graham_VA);
assert.equal(legacyDisplay.Graham_VB, legacy.Graham_Graham_VB);
assert.equal(legacyDisplay.Lynch_Category, legacy.Lynch_Lynch_Category);

const currentDisplay = normalize({
  ...legacy, Graham_VA: 45, Graham_VB: null, Lynch_Category: "Turnaround",
});
assert.equal(currentDisplay.Graham_VA, 45);
assert.equal(currentDisplay.Graham_VB, null);
assert.equal(currentDisplay.Lynch_Category, "Turnaround");
assert.equal(normalize({ Error: "No EPS" }).Graham_VA, undefined);
console.log("Dashboard manager columns accept current rows and legacy snapshots");

const live = JSON.parse(fs.readFileSync(
  new URL("../docs/data/results.json", import.meta.url), "utf8",
));
const liveDisplay = live.rows.map(normalize);
const hasValue = (value) => value != null && value !== "";
for (const liveKey of [
  "Graham_Status", "Graham_FV", "Graham_Discount_Pct",
  "Lynch_Status", "Lynch_Score", "Lynch_PEG_Band",
  "Lynch_Discount_Pct", "Lynch_BuyPrice",
]) {
  const field = `${liveKey.split("_")[0]}_${liveKey}`;
  assert.ok(fields.has(field), `Missing dashboard column: ${field}`);

  let expectedCount = 0;
  let displayedCount = 0;
  for (const [index, row] of live.rows.entries()) {
    const expected = Object.hasOwn(row, field) ? row[field] : row[liveKey];
    assert.equal(liveDisplay[index][field], expected, `${row.Ticker}: ${field}`);
    if (hasValue(expected)) expectedCount += 1;
    if (hasValue(liveDisplay[index][field])) displayedCount += 1;
  }
  assert.ok(expectedCount > 0, `Current results must populate ${field}`);
  assert.equal(displayedCount, expectedCount);

  assert.ok(Object.hasOwn(legacy, field), `Legacy snapshot must carry ${field}`);
  assert.equal(legacyDisplay[field], legacy[field]);
  assert.equal(normalize({ [field]: null, [liveKey]: 1 })[field], null);
  assert.equal(normalize({ [liveKey]: 0 })[field], 0);
  assert.equal(Object.hasOwn(normalize({}), field), false);
  console.log(`${field}: ${displayedCount}/${live.rows.length} populated`);
}

const summarySource = html.match(/const SUMMARY_COLS = new Set\(\[[\s\S]*?\]\);/);
assert.ok(summarySource, "Dashboard must define its Summary preset");
const summary = vm.runInNewContext(summarySource[0] + "\nSUMMARY_COLS");
const directFields = [
  "Stalwart_Gate", "Stalwart_Gate_Detail", "div_paid_years",
  "Shareholder_Yield_Pct", "Net_Buyback_Yield_Pct", "shareholder_yield_partial",
];
for (const field of directFields) {
  assert.ok(fields.has(field), `Missing dashboard column: ${field}`);
  assert.ok(summary.has(field), `Missing Summary column: ${field}`);
  for (const [index, row] of live.rows.entries()) {
    assert.equal(liveDisplay[index][field], row[field], `${row.Ticker}: ${field}`);
  }
}
const stalwarts = liveDisplay.filter((row) => row.Lynch_Category === "Stalwart");
assert.ok(stalwarts.length > 0, "Current results must include band Stalwarts");
for (const row of liveDisplay) {
  if (row.Lynch_Category === "Stalwart") {
    assert.match(row.Stalwart_Gate, /^(Pass|Fail)$/);
    assert.match(row.Stalwart_Gate_Detail, /Scale: .+, Dividend record: .+, Earnings stability: .+/);
  } else {
    assert.equal(row.Stalwart_Gate, "NA");
    assert.equal(row.Stalwart_Gate_Detail, "NA");
  }
  assert.ok(row.div_paid_years === null || Array.isArray(row.div_paid_years), row.Ticker);
  if (row.shareholder_yield_partial === true) {
    assert.equal(row.Net_Buyback_Yield_Pct, null);
    assert.ok(Math.abs(row.Shareholder_Yield_Pct - row.DivYield_Pct) <= 0.011);
  } else if (row.shareholder_yield_partial === false) {
    assert.equal(typeof row.Net_Buyback_Yield_Pct, "number");
    assert.ok(Math.abs(row.Shareholder_Yield_Pct - row.DivYield_Pct - row.Net_Buyback_Yield_Pct) <= 0.011);
  }
}
const format = (field, value) => columns.find((column) => column.field === field)
  .formatter({ getValue: () => value });
assert.equal(format("div_paid_years", [2005, 2006]), "2005, 2006");
assert.equal(format("div_paid_years", []), "None");
assert.equal(format("shareholder_yield_partial", true), "Dividend only");
assert.equal(format("shareholder_yield_partial", false), "Complete");
assert.equal(format("shareholder_yield_partial", null), "—");
console.log(`Queue columns are in Summary. Verified direct keys on ${live.rows.length} rows, including ${stalwarts.length} band Stalwarts.`);
