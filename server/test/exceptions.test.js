import assert from "node:assert/strict";
import test from "node:test";
import {
  assertExceptionTransition,
  parseAssignmentInput,
  parseExceptionCreateInput,
  parseInvestigationNoteInput,
  parseResolutionInput
} from "../src/validation/exceptions.js";

const shipmentId = "507f1f77bcf86cd799439011";
const agentId = "507f1f77bcf86cd799439012";

test("exception creation validates shipment, category, priority, description, and optional assignment", () => {
  assert.deepEqual(
    parseExceptionCreateInput({
      shipmentId,
      category: "delay",
      priority: "high",
      description: "  Delivery is delayed ",
      assignedTo: agentId
    }),
    {
      shipmentId,
      category: "delay",
      priority: "high",
      description: "Delivery is delayed",
      assignedTo: agentId
    }
  );
  assert.equal(parseExceptionCreateInput({
    shipmentId,
    category: "damage",
    priority: "critical",
    description: "Damaged parcel"
  }).assignedTo, undefined);
});

test("exception creation rejects invalid categories, priorities, IDs, empty descriptions, and client-owned fields", () => {
  const valid = {
    shipmentId,
    category: "delay",
    priority: "medium",
    description: "Delayed"
  };
  for (const invalid of [
    { ...valid, category: "lost" },
    { ...valid, priority: "urgent" },
    { ...valid, shipmentId: "bad-id" },
    { ...valid, description: " " },
    { ...valid, status: "resolved" }
  ]) {
    assert.throws(() => parseExceptionCreateInput(invalid), {
      status: 400,
      code: "INVALID_INPUT"
    });
  }
});

test("exception creation accepts every supported category and priority at the description limit", () => {
  for (const category of ["delay", "damage", "failed_delivery", "incorrect_address", "customs_hold"]) {
    for (const priority of ["low", "medium", "high", "critical"]) {
      assert.equal(parseExceptionCreateInput({
        shipmentId,
        category,
        priority,
        description: "x".repeat(2000)
      }).category, category);
    }
  }
  assert.throws(() => parseExceptionCreateInput({
    shipmentId,
    category: "delay",
    priority: "low",
    description: "x".repeat(2001)
  }), { status: 400, code: "INVALID_INPUT" });
});

test("assignment requires a valid user ID and rejects additional mutable fields", () => {
  assert.deepEqual(parseAssignmentInput({ assignedTo: agentId }), { assignedTo: agentId });
  assert.throws(() => parseAssignmentInput({ assignedTo: "not-an-id" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.throws(() => parseAssignmentInput({ assignedTo: agentId, assignedBy: agentId }), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("investigation notes are required and bounded", () => {
  assert.deepEqual(parseInvestigationNoteInput({ note: "  Contacted carrier " }), {
    note: "Contacted carrier"
  });
  assert.throws(() => parseInvestigationNoteInput({ note: "" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.equal(parseInvestigationNoteInput({ note: "n".repeat(2000) }).note.length, 2000);
  assert.throws(() => parseInvestigationNoteInput({ note: "n".repeat(2001) }), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("resolution requires a corrective action and supports append-only reopen notes", () => {
  assert.deepEqual(parseResolutionInput({
    status: "resolved",
    note: "Carrier rerouted parcel",
    correctiveAction: "Deliver to corrected address"
  }), {
    status: "resolved",
    note: "Carrier rerouted parcel",
    correctiveAction: "Deliver to corrected address"
  });
  assert.deepEqual(parseResolutionInput({
    status: "open",
    note: "Customer reported the issue recurred"
  }), {
    status: "open",
    note: "Customer reported the issue recurred",
    correctiveAction: undefined
  });
  assert.throws(() => parseResolutionInput({
    status: "resolved",
    note: "Fixed"
  }), { status: 400, code: "INVALID_INPUT" });
  assert.equal(parseResolutionInput({
    status: "resolved",
    note: "n".repeat(2000),
    correctiveAction: "a".repeat(2000)
  }).correctiveAction.length, 2000);
  assert.throws(() => parseResolutionInput({
    status: "resolved",
    note: "Fixed",
    correctiveAction: "a".repeat(2001)
  }), { status: 400, code: "INVALID_INPUT" });
});

test("exception status transitions cover investigation, resolution, reopen, and closed terminal state", () => {
  assert.doesNotThrow(() => assertExceptionTransition("open", "investigating"));
  assert.doesNotThrow(() => assertExceptionTransition("investigating", "resolved"));
  assert.doesNotThrow(() => assertExceptionTransition("resolved", "open"));
  assert.doesNotThrow(() => assertExceptionTransition("resolved", "closed"));
  assert.throws(() => assertExceptionTransition("open", "resolved"), {
    status: 409,
    code: "INVALID_STATUS_TRANSITION"
  });
  assert.throws(() => assertExceptionTransition("closed", "open"), {
    status: 409,
    code: "INVALID_STATUS_TRANSITION"
  });
});
