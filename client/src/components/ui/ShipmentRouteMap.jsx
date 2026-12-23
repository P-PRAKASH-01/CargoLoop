import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiRequest } from "../../lib/api.js";
import {
  buildGeofencePopupLines,
  buildPopupElement,
  buildTooltipElement,
  buildVehiclePopupLines
} from "../../lib/mapPopups.js";
import {
  extractShipmentEndpoints,
  formatRouteDistance,
  formatRouteDuration,
  requestRoutePreview
} from "../../lib/routeIntelligence.js";

const DEFAULT_CENTER = [20.5937, 78.9629];
const DEFAULT_ZOOM = 5;
const STALE_TELEMETRY_MS = 15 * 60 * 1000;

function isVehicleStale(vehicle) {
  if (!vehicle) return true;
  if (typeof vehicle.isStale === "boolean") return vehicle.isStale;
  const lastMs = vehicle.lastTelemetryAt ? new Date(vehicle.lastTelemetryAt).valueOf() : 0;
  return !lastMs || Date.now() - lastMs > STALE_TELEMETRY_MS;
}

function toLatLngs(geometry) {
  if (!geometry || geometry.type !== "LineString" || !Array.isArray(geometry.coordinates)) {
    return [];
  }
  return geometry.coordinates
    .filter((c) => Array.isArray(c) && c.length === 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]))
    .map(([lng, lat]) => [lat, lng]);
}

export default function ShipmentRouteMap({
  shipment,
  liveVehicle = null,
  socketConnected = false,
  canEditShipment = false,
  onShipmentUpdated = null
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const routeLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const lastFitKeyRef = useRef("");

  const endpoints = useMemo(() => extractShipmentEndpoints(shipment), [shipment]);
  const [manualPickup, setManualPickup] = useState(null);
  const [manualDestination, setManualDestination] = useState(null);
  const [pickingMode, setPickingMode] = useState(null); // "pickup" | "destination" | null
  const [savingCoords, setSavingCoords] = useState(false);

  const [routeData, setRouteData] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState("primary");
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");

  const activeOrigin = manualPickup || endpoints.origin;
  const activeDestination = manualDestination || endpoints.destination;
  const vehicle = liveVehicle || shipment?.dispatch?.vehicle || null;

  useEffect(() => {
    setManualPickup(null);
    setManualDestination(null);
    setPickingMode(null);
    lastFitKeyRef.current = "";
  }, [shipment?._id]);

  // Initialize Leaflet map once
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

    routeLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Map click handler for selecting pickup or destination coordinates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;

    const handleMapClick = (event) => {
      if (!pickingMode) return;
      const lat = Number(event.latlng.lat.toFixed(6));
      const lng = Number(event.latlng.lng.toFixed(6));
      if (pickingMode === "pickup") {
        setManualPickup({ latitude: lat, longitude: lng });
      } else if (pickingMode === "destination") {
        setManualDestination({ latitude: lat, longitude: lng });
      }
      setPickingMode(null);
    };

    map.on("click", handleMapClick);
    return () => {
      map.off("click", handleMapClick);
    };
  }, [pickingMode]);

  // Fetch route preview whenever verified origin + destination exist
  useEffect(() => {
    if (!activeOrigin || !activeDestination) {
      setRouteData(null);
      setRouteError("");
      setRouteLoading(false);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();
    setRouteLoading(true);
    setRouteError("");

    const vehicleProfile = vehicle?._id
      ? { vehicleId: vehicle._id, ...(vehicle.type ? { type: vehicle.type } : {}) }
      : undefined;

    requestRoutePreview(
      {
        origin: activeOrigin,
        destination: activeDestination,
        vehicleProfile,
        includeAlternatives: true
      },
      { signal: controller.signal }
    )
      .then((data) => {
        if (!active) return;
        setRouteData(data);
        setSelectedRouteId("primary");
      })
      .catch((err) => {
        if (!active || err.name === "AbortError") return;
        setRouteData(null);
        setRouteError(err.message || "Route preview is currently unavailable.");
      })
      .finally(() => {
        if (active) setRouteLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    activeOrigin?.latitude,
    activeOrigin?.longitude,
    activeDestination?.latitude,
    activeDestination?.longitude,
    vehicle?._id,
    vehicle?.type
  ]);

  // Render routes, pickup, destination geofence, and live GPS vehicle
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !routeLayer || !markersLayer) return;

    routeLayer.clearLayers();
    markersLayer.clearLayers();
    const boundsPoints = [];

    // 1. Alternative routes (dashed slate)
    const alternatives = routeData?.alternatives || [];
    for (const alt of alternatives) {
      const latLngs = toLatLngs(alt.geometry);
      if (latLngs.length < 2) continue;
      const isSelected = selectedRouteId === alt.id;
      const line = L.polyline(latLngs, {
        color: isSelected ? "#0284c7" : "#64748b",
        weight: isSelected ? 4.5 : 3,
        opacity: isSelected ? 0.9 : 0.65,
        dashArray: "7 6"
      });
      line.bindPopup(
        buildPopupElement(`Alternative Route (${alt.id})`, [
          `Distance: ${formatRouteDistance(alt.distanceKm)}`,
          `Est. Duration: ${formatRouteDuration(alt.durationSeconds)}`
        ])
      );
      line.on("click", () => setSelectedRouteId(alt.id));
      line.addTo(routeLayer);
      boundsPoints.push(...latLngs);
    }

    // 2. Primary planned route (solid indigo)
    if (routeData?.primaryRoute) {
      const primaryLatLngs = toLatLngs(routeData.primaryRoute.geometry);
      if (primaryLatLngs.length >= 2) {
        const isSelected = selectedRouteId === "primary";
        const primaryLine = L.polyline(primaryLatLngs, {
          color: "#4f46e5",
          weight: isSelected ? 5 : 3.5,
          opacity: isSelected ? 0.95 : 0.65
        });
        primaryLine.bindPopup(
          buildPopupElement("Planned Route", [
            `Distance: ${formatRouteDistance(routeData.primaryRoute.distanceKm)}`,
            `Est. Duration: ${formatRouteDuration(routeData.primaryRoute.durationSeconds)}`,
            `Profile: ${routeData.provider?.profileMode || "standard"}`
          ])
        );
        primaryLine.on("click", () => setSelectedRouteId("primary"));
        primaryLine.addTo(routeLayer);
        boundsPoints.push(...primaryLatLngs);
      }
    }

    // 3. Pickup location marker (emerald)
    if (activeOrigin) {
      const pickupLatLng = [activeOrigin.latitude, activeOrigin.longitude];
      const pickupMarker = L.circleMarker(pickupLatLng, {
        radius: 8,
        color: "#065f46",
        fillColor: "#10b981",
        fillOpacity: 0.95,
        weight: 2.5
      });
      pickupMarker
        .bindTooltip(buildTooltipElement(`Pickup: ${shipment?.origin || "Origin"}`), {
          permanent: true,
          direction: "top",
          offset: [0, -8]
        })
        .bindPopup(
          buildPopupElement("Pickup Location", [
            shipment?.origin || "Selected origin",
            `Coords: ${activeOrigin.latitude.toFixed(4)}, ${activeOrigin.longitude.toFixed(4)}`,
            manualPickup ? "Source: Map selection (unsaved)" : "Source: Verified shipment origin"
          ])
        )
        .addTo(markersLayer);
      boundsPoints.push(pickupLatLng);
    }

    // 4. Delivery destination marker & geofence (orange/red)
    if (activeDestination) {
      const destLatLng = [activeDestination.latitude, activeDestination.longitude];
      const radius = shipment?.destinationGeofence?.radiusMeters || 500;
      const entered = manualDestination ? false : Boolean(shipment?.destinationGeofence?.enteredAt);

      L.circle(destLatLng, {
        radius,
        color: entered ? "#10b981" : "#f97316",
        fillColor: entered ? "#10b981" : "#f97316",
        fillOpacity: 0.12,
        weight: 1.5
      })
        .bindPopup(buildPopupElement(shipment?.trackingNumber || "Destination", buildGeofencePopupLines(shipment)))
        .addTo(markersLayer);

      const destMarker = L.circleMarker(destLatLng, {
        radius: 8,
        color: "#991b1b",
        fillColor: "#ef4444",
        fillOpacity: 0.95,
        weight: 2.5
      });
      destMarker
        .bindTooltip(buildTooltipElement(`Delivery: ${shipment?.destination || "Destination"}`), {
          permanent: true,
          direction: "top",
          offset: [0, -8]
        })
        .bindPopup(
          buildPopupElement("Delivery Destination", [
            shipment?.destination || "Destination",
            `Coords: ${activeDestination.latitude.toFixed(4)}, ${activeDestination.longitude.toFixed(4)}`
          ])
        )
        .addTo(markersLayer);
      boundsPoints.push(destLatLng);
    }

    // 5. Live GPS vehicle position (from Traccar/Socket.IO)
    const vehicleCoords = vehicle?.lastLocation?.coordinates;
    if (Array.isArray(vehicleCoords) && vehicleCoords.length === 2) {
      const [vLng, vLat] = vehicleCoords;
      const stale = isVehicleStale(vehicle);
      const gpsLatLng = [vLat, vLng];
      const gpsMarker = L.circleMarker(gpsLatLng, {
        radius: 9,
        color: stale ? "#475569" : "#0f172a",
        fillColor: stale ? "#94a3b8" : "#f97316",
        fillOpacity: 0.95,
        dashArray: stale ? "3 3" : undefined,
        weight: 2.5
      });
      gpsMarker
        .bindTooltip(
          buildTooltipElement(stale ? `GPS: ${vehicle.unitCode} (stale)` : `Live GPS: ${vehicle.unitCode}`),
          { permanent: true, direction: "bottom", offset: [0, 8] }
        )
        .bindPopup(buildPopupElement(`Vehicle ${vehicle.unitCode}`, buildVehiclePopupLines(vehicle, { stale })))
        .addTo(markersLayer);
      boundsPoints.push(gpsLatLng);
    }

    const fitKey = [
      shipment?._id || "",
      selectedRouteId,
      routeData?.primaryRoute?.geometry?.coordinates?.length || 0,
      routeData?.alternatives?.length || 0,
      activeOrigin ? `${activeOrigin.latitude},${activeOrigin.longitude}` : "",
      activeDestination ? `${activeDestination.latitude},${activeDestination.longitude}` : ""
    ].join("|");

    const activeRoute = [routeData?.primaryRoute, ...(routeData?.alternatives || [])]
      .filter(Boolean)
      .find((r) => r.id === selectedRouteId) || routeData?.primaryRoute;
    const activeRouteLatLngs = activeRoute ? toLatLngs(activeRoute.geometry) : [];
    const targetBounds = activeRouteLatLngs.length >= 2 ? activeRouteLatLngs : boundsPoints;

    if (targetBounds.length > 0 && lastFitKeyRef.current !== fitKey) {
      map.fitBounds(targetBounds, { padding: [40, 40], maxZoom: 14 });
      lastFitKeyRef.current = fitKey;
    }
  }, [routeData, selectedRouteId, activeOrigin, activeDestination, vehicle, shipment, manualPickup]);

  async function handleSaveCoordinates() {
    if ((!manualPickup && !manualDestination) || !shipment?._id) return;
    setSavingCoords(true);
    try {
      const body = {};
      if (manualPickup) {
        body.pickupLocation = manualPickup;
      }
      if (manualDestination) {
        body.destinationGeofence = {
          ...manualDestination,
          radiusMeters: shipment?.destinationGeofence?.radiusMeters || 500
        };
      }
      await apiRequest(`/shipments/${shipment._id}`, {
        method: "PATCH",
        body
      });
      setManualPickup(null);
      setManualDestination(null);
      if (onShipmentUpdated) {
        await onShipmentUpdated();
      }
    } catch (err) {
      setRouteError(err.message || "Unable to save coordinates.");
    } finally {
      setSavingCoords(false);
    }
  }

  const allRoutes = routeData
    ? [routeData.primaryRoute, ...(routeData.alternatives || [])]
    : [];
  const selectedRoute = allRoutes.find((r) => r.id === selectedRouteId) || routeData?.primaryRoute || null;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-indigo-700">
            Route Intelligence & Live Tracking
          </p>
          <h2 className="mt-0.5 text-base font-semibold text-slate-900">
            Planned Route vs. Live GPS Position
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {vehicle && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                socketConnected ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${socketConnected ? "bg-emerald-500" : "bg-amber-500"}`}
              />
              {socketConnected ? "Live GPS Connected" : "Live GPS Disconnected"}
            </span>
          )}

          <button
            type="button"
            onClick={() => setPickingMode((m) => (m === "pickup" ? null : "pickup"))}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              pickingMode === "pickup"
                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {pickingMode === "pickup" ? "Click map to set pickup…" : activeOrigin ? "Change pickup pin" : "Select pickup on map"}
          </button>

          <button
            type="button"
            onClick={() => setPickingMode((m) => (m === "destination" ? null : "destination"))}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              pickingMode === "destination"
                ? "border-rose-600 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {pickingMode === "destination" ? "Click map to set destination…" : activeDestination ? "Change destination pin" : "Select destination on map"}
          </button>

          {(manualPickup || manualDestination) && canEditShipment && (
            <button
              type="button"
              disabled={savingCoords}
              onClick={handleSaveCoordinates}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingCoords ? "Saving…" : "Save Coordinates"}
            </button>
          )}
        </div>
      </div>

      {!activeDestination && (
        <div className="border-b border-amber-100 bg-amber-50 px-5 py-2.5 text-xs text-amber-800">
          {endpoints.hasUnverifiedDestination
            ? "Existing destination coordinates lack verified facility provenance and are not used for routing. Select a verified destination on the map."
            : "Verified destination coordinates are not set for this shipment, so route preview is unavailable."}
        </div>
      )}

      {activeDestination && !activeOrigin && (
        <div className="border-b border-sky-100 bg-sky-50 px-5 py-2.5 text-xs text-sky-900">
          {endpoints.hasUnverifiedOrigin
            ? "Existing pickup coordinates lack verified facility provenance and are not used for routing. Click "
            : <>Verified pickup coordinates are not set for <span className="font-semibold">{shipment?.origin}</span>. Click </>}
          <span className="font-semibold">Select pickup on map</span> to choose an exact pickup point and preview the route.
        </div>
      )}

      {routeError && (
        <div className="border-b border-rose-100 bg-rose-50 px-5 py-2.5 text-xs text-rose-700" role="status">
          Route preview unavailable: {routeError}
        </div>
      )}

      <div className="relative">
        <div
          ref={containerRef}
          className={`h-[380px] w-full ${pickingMode ? "cursor-crosshair" : ""}`}
        />
        {routeLoading && (
          <div className="pointer-events-none absolute right-3 top-3 z-[400] rounded-lg bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-700 shadow">
            Calculating route preview…
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded bg-indigo-600" /> Planned Route
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-slate-500" /> Alternative
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-800" /> Pickup
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-rose-900" /> Destination
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-orange-500 ring-2 ring-slate-900" /> Live GPS
          </span>
        </div>

        {selectedRoute && (
          <div className="flex flex-wrap items-center gap-3 font-medium text-slate-800">
            <span>
              Distance: <strong className="tabular-nums">{formatRouteDistance(selectedRoute.distanceKm)}</strong>
            </span>
            <span>
              ETA: <strong className="tabular-nums">{formatRouteDuration(selectedRoute.durationSeconds)}</strong>
            </span>
            <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
              Profile: {routeData?.provider?.profileMode} ({routeData?.provider?.compatibilityStatus})
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
