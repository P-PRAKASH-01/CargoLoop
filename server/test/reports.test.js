import assert from "node:assert/strict";
import test from "node:test";
import { escapeCsvCell, toCsvRow } from "../src/utils/csv.js";

test("CSV cells quote quotes and neutralize spreadsheet formulas", () => {
  assert.equal(escapeCsvCell('Name "A"'), '"Name ""A"""');
  assert.equal(escapeCsvCell("=HYPERLINK(\"https://example.invalid\")"), '"\'=HYPERLINK(""https://example.invalid"")"');
  assert.equal(escapeCsvCell("  +1+1"), '"\'  +1+1"');
  assert.equal(toCsvRow(["Tracking", "Description"]), '"Tracking","Description"\r\n');
});
