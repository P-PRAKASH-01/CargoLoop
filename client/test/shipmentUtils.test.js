import assert from "node:assert/strict";
import test from "node:test";
import {
  buildShipmentPayload,
  formatShipmentStatus,
  SHIPMENT_TRANSITIONS,
  toDateInputValue
} from "../src/shipments/shipmentUtils.js";

test("shipment form payload trims text and serializes an expected delivery date in UTC", () => {
  assert.deepEqual(buildShipmentPayload({
    origin: " Mumbai ",
    destination: " Delhi ",
    senderName: " Sender ",
    recipientName: " Recipient ",
    expectedDelivery: "2026-12-20"
  }), {
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient",
    expectedDelivery: "2026-12-20T00:00:00.000Z"
  });
});

test("shipment edit payload can clear an expected delivery date", () => {
  assert.deepEqual(buildShipmentPayload({
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient",
    expectedDelivery: ""
  }, { partial: true }), {
    origin: "Mumbai",
    destination: "Delhi",
    senderName: "Sender",
    recipientName: "Recipient",
    expectedDelivery: null
  });
});

test("shipment status labels and edit date display stay aligned with the API", () => {
  assert.equal(formatShipmentStatus("out_for_delivery"), "Out for delivery");
  assert.deepEqual(SHIPMENT_TRANSITIONS.created, ["picked_up", "cancelled"]);
  assert.deepEqual(SHIPMENT_TRANSITIONS.delivered, []);
  assert.equal(toDateInputValue("2026-12-20T00:00:00.000Z"), "2026-12-20");
  assert.equal(toDateInputValue("not-a-date"), "");
});
