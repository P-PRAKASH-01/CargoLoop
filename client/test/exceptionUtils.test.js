import assert from "node:assert/strict";
import test from "node:test";
import {
  EXCEPTION_CATEGORIES,
  EXCEPTION_PRIORITIES,
  EXCEPTION_TRANSITIONS,
  formatExceptionCategory,
  formatExceptionStatus
} from "../src/exceptions/exceptionUtils.js";

test("exception options match the documented categories and priorities", () => {
  assert.deepEqual(EXCEPTION_CATEGORIES, [
    "delay",
    "damage",
    "failed_delivery",
    "incorrect_address",
    "customs_hold"
  ]);
  assert.deepEqual(EXCEPTION_PRIORITIES, ["low", "medium", "high", "critical"]);
});

test("exception labels and transitions match the API workflow", () => {
  assert.equal(formatExceptionCategory("failed_delivery"), "Failed delivery");
  assert.equal(formatExceptionStatus("investigating"), "Investigating");
  assert.deepEqual(EXCEPTION_TRANSITIONS.investigating, ["resolved"]);
  assert.deepEqual(EXCEPTION_TRANSITIONS.resolved, ["open", "closed"]);
  assert.deepEqual(EXCEPTION_TRANSITIONS.closed, []);
});
