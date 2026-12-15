import assert from "node:assert/strict";
import test from "node:test";
import { formatReportLabel, getBarWidth } from "../src/reports/reportUtils.js";

test("report labels are human-readable and bar widths stay within chart bounds", () => {
  assert.equal(formatReportLabel("out_for_delivery"), "Out For Delivery");
  assert.equal(formatReportLabel(""), "Unknown");
  assert.equal(getBarWidth(5, 10), 50);
  assert.equal(getBarWidth(0, 10), 0);
  assert.equal(getBarWidth(1, 0), 0);
  assert.equal(getBarWidth(20, 10), 100);
  assert.equal(getBarWidth(Number.POSITIVE_INFINITY, 10), 0);
  assert.equal(getBarWidth(-1, 10), 0);
});
