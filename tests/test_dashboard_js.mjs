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
