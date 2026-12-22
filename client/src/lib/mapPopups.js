/**
 * Builds a DOM element for Leaflet popups using textContent exclusively
 * so untrusted database strings can never be interpreted as HTML.
 */
export function buildPopupElement(title, lines = [], doc = globalThis.document) {
  const container = doc.createElement("div");
  container.style.fontSize = "12px";
  container.style.lineHeight = "1.45";

  const heading = doc.createElement("strong");
  heading.textContent = String(title ?? "");
  container.appendChild(heading);

  for (const line of lines) {
    if (line === undefined || line === null || line === "") continue;
    const row = doc.createElement("div");
    row.textContent = String(line);
    container.appendChild(row);
  }

  return container;
}

/**
 * Builds a DOM span element for Leaflet tooltips using textContent exclusively
 * so untrusted vehicle/shipment strings can never be parsed as HTML.
 */
export function buildTooltipElement(text, doc = globalThis.document) {
  const span = doc.createElement("span");
  span.textContent = String(text ?? "");
  return span;
}

export function buildVehiclePopupLines(vehicle, { stale = false } = {}) {
  const speedText = vehicle.lastSpeedKmh !== undefined && vehicle.lastSpeedKmh !== null
    ? `${vehicle.lastSpeedKmh} km/h`
    : "—";
  const ignitionText = vehicle.ignition === true ? "ON" : vehicle.ignition === false ? "OFF" : "—";
  const timeText = vehicle.lastTelemetryAt
    ? new Date(vehicle.lastTelemetryAt).toLocaleTimeString()
    : "—";
  const sourceLabel = stale ? "Last known GPS (Stale)" : "Live GPS";

  return [
    vehicle.licensePlate ? `Plate: ${vehicle.licensePlate}` : null,
    `Source: ${sourceLabel}`,
    `Speed: ${speedText}`,
    `Ignition: ${ignitionText}`,
    `Last ping: ${timeText}`
  ];
}

export function buildGeofencePopupLines(shipment) {
  const radius = shipment.destinationGeofence?.radiusMeters || 500;
  const entered = Boolean(shipment.destinationGeofence?.enteredAt);
  return [
    `Destination: ${shipment.destination || "—"}`,
    `Radius: ${radius}m (${entered ? "Entered" : "Pending"})`
  ];
}
