import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import app from "../src/app.js";
import { errorHandler } from "../src/middleware/errorHandler.js";
import {
  assertShipmentTransition,
  parseMilestoneInput,
  parseShipmentCreateInput,
  parseShipmentUpdateInput
} from "../src/validation/shipments.js";
import { buildShipmentFilter } from "../src/controllers/shipmentController.js";

test("shipment creation trims required metadata and accepts an optional delivery date", () => {
  const expectedDelivery = "2026-12-20T12:00:00.000Z";
  const result = parseShipmentCreateInput({
    origin: "  Mumbai ",
    destination: " Delhi ",
    senderName: " Sender ",
    recipientName: " Recipient ",
    expectedDelivery
  });

  assert.deepEqual(result, {
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient",
    expectedDelivery: new Date(expectedDelivery)
  });
  assert.equal(parseShipmentCreateInput({
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient"
  }).expectedDelivery, undefined);
});

test("shipment creation rejects missing fields, server-owned fields, and invalid dates", () => {
  const payload = {
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient"
  };
  assert.throws(() => parseShipmentCreateInput({ ...payload, status: "delivered" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.throws(() => parseShipmentCreateInput({ ...payload, trackingNumber: "CUSTOM" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.throws(() => parseShipmentCreateInput({ ...payload, origin: "" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.throws(() => parseShipmentCreateInput({ ...payload, expectedDelivery: "not-a-date" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
  assert.throws(() => parseShipmentCreateInput({ ...payload, expectedDelivery: "2026-02-30" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("shipment updates require at least one valid metadata field and cannot edit status", () => {
  assert.deepEqual(parseShipmentUpdateInput({ destination: " Pune " }), { destination: "Pune" });
  assert.deepEqual(parseShipmentUpdateInput({ expectedDelivery: null }), { expectedDelivery: null });
  assert.throws(() => parseShipmentUpdateInput({}), { status: 400, code: "INVALID_INPUT" });
  assert.throws(() => parseShipmentUpdateInput({ status: "delivered" }), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("shipment status transitions enforce allowed steps and terminal states", () => {
  assert.doesNotThrow(() => assertShipmentTransition("created", "picked_up"));
  assert.doesNotThrow(() => assertShipmentTransition("in_transit", "delayed"));
  assert.doesNotThrow(() => assertShipmentTransition("delayed", "delivered"));
  assert.throws(() => assertShipmentTransition("created", "delivered"), {
    status: 409,
    code: "INVALID_STATUS_TRANSITION"
  });
  assert.throws(() => assertShipmentTransition("in_transit", "in_transit"), {
    status: 409,
    code: "INVALID_STATUS_TRANSITION"
  });
  assert.throws(() => assertShipmentTransition("delivered", "in_transit"), {
    status: 409,
    code: "INVALID_STATUS_TRANSITION"
  });
  assert.throws(() => assertShipmentTransition("created", "unknown"), {
    status: 400,
    code: "INVALID_INPUT"
  });
});

test("milestones require valid descriptions, statuses and nonfuture timestamps", () => {
  const input = parseMilestoneInput({
    status: "picked_up",
    description: "  Collected from sender ",
    location: " Mumbai "
  });
  assert.equal(input.status, "picked_up");
  assert.equal(input.description, "Collected from sender");
  assert.equal(input.location, "Mumbai");
  assert.ok(input.occurredAt instanceof Date);

  assert.throws(() => parseMilestoneInput({
    status: "picked_up",
    description: "Collected",
    occurredAt: "2099-01-01T00:00:00.000Z"
  }), { status: 400, code: "INVALID_INPUT" });
});

test("shipment endpoints are mounted behind authentication", async () => {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    for (const path of [
      "/api/shipments",
      "/api/exceptions",
      "/api/dashboard",
      "/api/reports",
      "/api/reports/exceptions.csv",
      "/api/users/agents"
    ]) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(response.status, 401, `${path} should require authentication`);
    }
    const logoutResponse = await fetch(`http://127.0.0.1:${port}/api/auth/logout`, { method: "POST" });
    assert.equal(logoutResponse.status, 401, "Logout should require authentication");
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("shipment search uses indexed text search and an indexed tracking prefix", () => {
  assert.deepEqual(buildShipmentFilter({ q: "Mumbai address" }), {
    $text: { $search: "Mumbai address" }
  });
  const trackingFilter = buildShipmentFilter({ q: "cl-ab12.*" });
  assert.equal(trackingFilter.trackingNumber.source, "^CL-AB12\\.\\*");
  assert.equal(trackingFilter.trackingNumber.ignoreCase, false);
  assert.deepEqual(buildShipmentFilter({ q: ".*" }), { _id: { $exists: false } });
});

test("shipment search rejects repeated query parameters instead of producing server errors", () => {
  assert.throws(() => buildShipmentFilter({ status: ["created", "delayed"] }), {
    status: 400,
    code: "INVALID_FILTER"
  });
  assert.throws(() => buildShipmentFilter({ q: ["one", "two"] }), {
    status: 400,
    code: "INVALID_FILTER"
  });
});

test("optimistic concurrency conflicts return a safe conflict response", () => {
  let responseStatus;
  let responseBody;
  errorHandler(
    { name: "VersionError", message: "internal mongoose version details" },
    {},
    {
      status(status) {
        responseStatus = status;
        return this;
      },
      json(body) {
        responseBody = body;
      }
    },
    () => assert.fail("next should not be called")
  );

  assert.equal(responseStatus, 409);
  assert.deepEqual(responseBody, {
    success: false,
    error: {
      code: "CONCURRENT_MODIFICATION",
      message: "This record changed while you were editing it; reload and try again"
    }
  });
});
