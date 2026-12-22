import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGeofencePopupLines,
  buildPopupElement,
  buildTooltipElement,
  buildVehiclePopupLines
} from "../src/lib/mapPopups.js";

function createMockDocument() {
  return {
    createElement(tag) {
      const node = {
        tagName: tag.toUpperCase(),
        style: {},
        children: [],
        _textContent: "",
        set textContent(value) {
          this._textContent = String(value);
        },
        get textContent() {
          return this._textContent;
        },
        appendChild(child) {
          this.children.push(child);
          return child;
        }
      };
      return node;
    }
  };
}

test("buildPopupElement renders untrusted XSS payloads strictly via textContent without HTML parsing", () => {
  const doc = createMockDocument();
  const xssTitle = '<img src=x onerror="alert(1)">';
  const xssLine = '<script>alert("xss")</script>';

  const el = buildPopupElement(xssTitle, [xssLine], doc);
  assert.equal(el.tagName, "DIV");
  assert.equal(el.children.length, 2);
  assert.equal(el.children[0].tagName, "STRONG");
  assert.equal(el.children[0].textContent, xssTitle);
  assert.equal(el.children[1].tagName, "DIV");
  assert.equal(el.children[1].textContent, xssLine);

  const tooltip = buildTooltipElement(xssTitle, doc);
  assert.equal(tooltip.tagName, "SPAN");
  assert.equal(tooltip.textContent, xssTitle);
  assert.equal(tooltip.children.length, 0);
});

test("buildVehiclePopupLines and buildGeofencePopupLines distinguish live vs stale GPS", () => {
  const liveLines = buildVehiclePopupLines(
    { licensePlate: "MH01AB1234", lastSpeedKmh: 45, ignition: true, lastTelemetryAt: "2026-12-22T10:00:00Z" },
    { stale: false }
  );
  assert.ok(liveLines.includes("Source: Live GPS"));

  const staleLines = buildVehiclePopupLines({ licensePlate: "MH01AB1234" }, { stale: true });
  assert.ok(staleLines.includes("Source: Last known GPS (Stale)"));

  const geoLines = buildGeofencePopupLines({
    destination: "Mumbai",
    destinationGeofence: { radiusMeters: 500, enteredAt: null }
  });
  assert.deepEqual(geoLines, ["Destination: Mumbai", "Radius: 500m (Pending)"]);
});
