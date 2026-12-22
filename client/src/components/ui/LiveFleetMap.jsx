import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { apiRequest } from "../../lib/api.js";

const DEFAULT_CENTER = [19.076, 72.8777];
const DEFAULT_ZOOM = 5;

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

      L.circle([lat, lng], {
        radius,
        color: entered ? "#10b981" : "#f97316",
        fillColor: entered ? "#10b981" : "#f97316",
        fillOpacity: 0.14,
        weight: 2
      })
        .bindPopup(
          `<div style="font-size:12px">
            <strong>${shipment.trackingNumber}</strong><br/>
            Destination: ${shipment.destination}<br/>
            Radius: ${radius}m (${entered ? "Entered" : "Pending"})
          </div>`
        )
        .addTo(geofenceLayer);

      boundsPoints.push([lat, lng]);
    }

    for (const v of vehicles) {
      const coords = v.lastLocation?.coordinates;
      if (!Array.isArray(coords) || coords.length !== 2) continue;
      const [lng, lat] = coords;

      const marker = L.circleMarker([lat, lng], {
        radius: 8,
        color: "#0f172a",
        fillColor: v.ignition === false ? "#64748b" : "#f97316",
        fillOpacity: 0.95,
        weight: 2
      });

      const speedText = v.lastSpeedKmh !== undefined ? `${v.lastSpeedKmh} km/h` : "—";
      const timeText = v.lastTelemetryAt ? new Date(v.lastTelemetryAt).toLocaleTimeString() : "—";

      marker
        .bindTooltip(v.unitCode, { permanent: true, direction: "top", offset: [0, -8] })
        .bindPopup(
          `<div style="font-size:12px">
            <strong>${v.unitCode}</strong> (${v.licensePlate || ""})<br/>
            Speed: ${speedText}<br/>
            Ignition: ${v.ignition === true ? "ON" : v.ignition === false ? "OFF" : "—"}<br/>
            Last ping: ${timeText}
          </div>`
        );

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

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Live GPS Fleet Map</h2>
          <p className="text-xs text-slate-500">
            {vehicles.length} tracked vehicle(s) · Click a truck marker to view recent route breadcrumbs.
          </p>
        </div>
        <div className="flex items-center gap-3">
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
    </section>
  );
}
