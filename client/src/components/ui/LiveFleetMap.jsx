import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../lib/api.js";
import {
  buildGeofencePopupLines,
  buildPopupElement,
  buildTooltipElement,
  buildVehiclePopupLines
} from "../../lib/mapPopups.js";

const DEFAULT_CENTER = [19.076, 72.8777];
const DEFAULT_ZOOM = 5;
const STALE_TELEMETRY_MS = 15 * 60 * 1000;

function isVehicleStale(vehicle) {
  if (typeof vehicle.isStale === "boolean") return vehicle.isStale;
  const lastMs = vehicle.lastTelemetryAt ? new Date(vehicle.lastTelemetryAt).valueOf() : 0;
  return !lastMs || Date.now() - lastMs > STALE_TELEMETRY_MS;
}

export default function LiveFleetMap({ vehicles = [], shipments = [], socketConnected = false }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markersLayerRef = useRef(null);
  const geofenceLayerRef = useRef(null);
  const breadcrumbLayerRef = useRef(null);
  const hasFittedBoundsRef = useRef(false);
  const [selectedVehicle, setSelectedVehicle] = useState(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19
    }).addTo(map);

    geofenceLayerRef.current = L.layerGroup().addTo(map);
    breadcrumbLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    const geofenceLayer = geofenceLayerRef.current;
    if (!map || !markersLayer || !geofenceLayer) return;

    markersLayer.clearLayers();
    geofenceLayer.clearLayers();
    const boundsPoints = [];

    for (const shipment of shipments) {
      const coords = shipment.destinationGeofence?.center?.coordinates;
      if (!Array.isArray(coords) || coords.length !== 2) continue;
      const [lng, lat] = coords;
      const radius = shipment.destinationGeofence.radiusMeters || 500;
      const entered = Boolean(shipment.destinationGeofence.enteredAt);

      const circle = L.circle([lat, lng], {
        radius,
        color: entered ? "#10b981" : "#f97316",
        fillColor: entered ? "#10b981" : "#f97316",
        fillOpacity: 0.14,
        weight: 2
      });
      circle.bindPopup(buildPopupElement(shipment.trackingNumber, buildGeofencePopupLines(shipment)));
      circle.addTo(geofenceLayer);

      boundsPoints.push([lat, lng]);
    }

    for (const v of vehicles) {
      const coords = v.lastLocation?.coordinates;
      if (!Array.isArray(coords) || coords.length !== 2) continue;
      const [lng, lat] = coords;
      const stale = isVehicleStale(v);

      const marker = L.circleMarker([lat, lng], {
        radius: 8,
        color: stale ? "#475569" : "#0f172a",
        fillColor: stale ? "#94a3b8" : v.ignition === false ? "#64748b" : "#f97316",
        fillOpacity: stale ? 0.7 : 0.95,
        dashArray: stale ? "3 3" : undefined,
        weight: 2
      });

      const tooltipLabel = stale ? `${v.unitCode} (stale)` : String(v.unitCode || "");
      marker
        .bindTooltip(buildTooltipElement(tooltipLabel), { permanent: true, direction: "top", offset: [0, -8] })
        .bindPopup(buildPopupElement(v.unitCode, buildVehiclePopupLines(v, { stale })));

      marker.on("click", async () => {
        setSelectedVehicle(v);
        if (!breadcrumbLayerRef.current) return;
        breadcrumbLayerRef.current.clearLayers();
        try {
          const data = await apiRequest(`/telemetry/vehicles/${v._id}/history?limit=100`);
          const latLngs = (data?.points || [])
            .map((p) => p.location?.coordinates)
            .filter((c) => Array.isArray(c) && c.length === 2)
            .map(([pLng, pLat]) => [pLat, pLng]);
          if (latLngs.length > 1) {
            L.polyline(latLngs, { color: "#0284c7", weight: 3, opacity: 0.75 }).addTo(
              breadcrumbLayerRef.current
            );
          }
        } catch {
          // Ignore breadcrumb fetch errors on click
        }
      });

      marker.addTo(markersLayer);
      boundsPoints.push([lat, lng]);
    }

    if (boundsPoints.length > 0 && !hasFittedBoundsRef.current) {
      map.fitBounds(boundsPoints, { padding: [32, 32], maxZoom: 13 });
      hasFittedBoundsRef.current = true;
    }
  }, [vehicles, shipments]);

  const staleCount = vehicles.filter((v) => isVehicleStale(v)).length;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Live GPS Fleet Map (Traccar Telemetry)</h2>
          <p className="text-xs text-slate-500">
            {vehicles.length} tracked vehicle(s) ({staleCount} stale &gt;15m) · Click a marker for route breadcrumbs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {selectedVehicle && (
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
              Selected: {selectedVehicle.unitCode}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
              socketConnected
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                socketConnected ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {socketConnected ? "Live" : "Reconnecting"}
          </span>
        </div>
      </div>
      <div ref={containerRef} className="h-80 w-full z-0" />
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 bg-slate-50 px-5 py-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Live GPS
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-600 bg-slate-400" /> Last Known GPS (Stale)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-orange-500 bg-orange-500/20" /> Geofence Pending
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-emerald-500 bg-emerald-500/20" /> Geofence Entered
        </span>
      </div>
    </section>
  );
}
