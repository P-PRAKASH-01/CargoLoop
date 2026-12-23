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
  classifyVehicleTelemetry,
  evaluateVehicleRouteProgress,
  extractShipmentEndpoints,
  formatDistanceMeters,
  formatRouteDistance,
  formatRouteDuration,
  isValidCoordinatePair,
  isValidGeoJsonLineString,
  requestRoutePreview
} from "../../lib/routeIntelligence.js";

const DEFAULT_CENTER = [20.5937, 78.9629];
const DEFAULT_ZOOM = 5;

function toLatLngs(geometry) {
  if (!isValidGeoJsonLineString(geometry)) {
    return [];
  }
  return geometry.coordinates.map(([lng, lat]) => [lat, lng]);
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
  const breadcrumbLayerRef = useRef(null);
  const deviationLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const lastFitKeyRef = useRef("");

  const endpoints = useMemo(() => extractShipmentEndpoints(shipment), [shipment]);
  const [manualPickup, setManualPickup] = useState(null);
  const [manualDestination, setManualDestination] = useState(null);
  const [recalcFromGps, setRecalcFromGps] = useState(false);
  const [pickingMode, setPickingMode] = useState(null); // "pickup" | "destination" | null
  const [savingCoords, setSavingCoords] = useState(false);

  const [layers, setLayers] = useState({
    plannedRoute: true,
    alternatives: true,
    breadcrumbs: true,
    endpoints: true,
    deviation: true
  });

  const [routeData, setRouteData] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState("primary");
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [breadcrumbs, setBreadcrumbs] = useState([]);

  const vehicle = liveVehicle || shipment?.dispatch?.vehicle || null;
  const telemetryState = useMemo(() => classifyVehicleTelemetry(vehicle), [vehicle]);
  const gpsOrigin = useMemo(() => {
    if (!telemetryState.hasValidLocation) return null;
    const [lng, lat] = vehicle.lastLocation.coordinates;
    return { latitude: lat, longitude: lng };
  }, [telemetryState.hasValidLocation, vehicle]);

  const activeOrigin = recalcFromGps && gpsOrigin ? gpsOrigin : (manualPickup || endpoints.origin);
  const activeDestination = manualDestination || endpoints.destination;

  useEffect(() => {
    setManualPickup(null);
    setManualDestination(null);
    setRecalcFromGps(false);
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
    breadcrumbLayerRef.current = L.layerGroup().addTo(map);
    deviationLayerRef.current = L.layerGroup().addTo(map);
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
        setRecalcFromGps(false);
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

  // Fetch historical GPS breadcrumbs for the assigned vehicle (strictly separate from planned route)
  useEffect(() => {
    const vehicleId = vehicle?._id;
    if (!vehicleId) {
      setBreadcrumbs([]);
      return undefined;
    }

    let active = true;
    const controller = new AbortController();
    apiRequest(`/telemetry/vehicles/${vehicleId}/history?limit=100`, { signal: controller.signal })
      .then((data) => {
        if (!active) return;
        const points = (data?.points || [])
          .map((p) => p.location?.coordinates)
          .filter(isValidCoordinatePair)
          .map(([lng, lat]) => [lat, lng]);
        setBreadcrumbs(points);
      })
      .catch(() => {
        if (active) setBreadcrumbs([]);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [vehicle?._id, vehicle?.lastTelemetryAt]);

  // Fetch road-network route preview whenever verified origin + destination exist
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
        if (!isValidGeoJsonLineString(data?.primaryRoute?.geometry)) {
          setRouteData(null);
          setRouteError("Routing provider returned an invalid route geometry.");
          return;
        }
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

  const allRoutes = useMemo(
    () => (routeData ? [routeData.primaryRoute, ...(routeData.alternatives || [])].filter(Boolean) : []),
    [routeData]
  );
  const selectedRoute = useMemo(
    () => allRoutes.find((r) => r.id === selectedRouteId) || routeData?.primaryRoute || null,
    [allRoutes, selectedRouteId, routeData]
  );

  const deviationInfo = useMemo(() => {
    if (!selectedRoute?.geometry || !gpsOrigin) return null;
    return evaluateVehicleRouteProgress({
      geometry: selectedRoute.geometry,
      vehicleLocation: gpsOrigin,
      accuracyMeters: vehicle?.accuracyMeters ?? null,
      thresholdMeters: 500
    });
  }, [selectedRoute?.geometry, gpsOrigin, vehicle?.accuracyMeters]);

  // Render independent layers
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const breadcrumbLayer = breadcrumbLayerRef.current;
    const deviationLayer = deviationLayerRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !routeLayer || !breadcrumbLayer || !deviationLayer || !markersLayer) return;

    routeLayer.clearLayers();
    breadcrumbLayer.clearLayers();
    deviationLayer.clearLayers();
    markersLayer.clearLayers();

    const boundsPoints = [];

    // 1. Planned & Alternative Routes (never straight-line fallback)
    if (layers.plannedRoute && routeData) {
      if (layers.alternatives) {
        for (const alt of routeData.alternatives || []) {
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
          if (isSelected) boundsPoints.push(...latLngs);
        }
      }

      if (routeData.primaryRoute) {
        const primaryLatLngs = toLatLngs(routeData.primaryRoute.geometry);
        if (primaryLatLngs.length >= 2) {
          const isSelected = selectedRouteId === "primary";
          const primaryLine = L.polyline(primaryLatLngs, {
            color: "#4f46e5",
            weight: isSelected ? 5 : 3.5,
            opacity: isSelected ? 0.95 : 0.55
          });
          primaryLine.bindPopup(
            buildPopupElement("Planned Route", [
              `Distance: ${formatRouteDistance(routeData.primaryRoute.distanceKm)}`,
              `Est. Duration: ${formatRouteDuration(routeData.primaryRoute.durationSeconds)}`,
              `Profile: ${routeData.provider?.profileMode || "standard"} (${routeData.provider?.compatibilityStatus || "not_verified"})`
            ])
          );
          primaryLine.on("click", () => setSelectedRouteId("primary"));
          primaryLine.addTo(routeLayer);
          if (isSelected) boundsPoints.push(...primaryLatLngs);
        }
      }
    }

    // 2. Actual GPS Breadcrumb History (strictly separate from planned route)
    if (layers.breadcrumbs && breadcrumbs.length > 1) {
      L.polyline(breadcrumbs, {
        color: "#0ea5e9",
        weight: 3.5,
        opacity: 0.85
      })
        .bindPopup(buildPopupElement("Actual GPS Breadcrumbs", [`${breadcrumbs.length} recorded GPS points`]))
        .addTo(breadcrumbLayer);
      boundsPoints.push(...breadcrumbs);
    }

    // 3. Pickup & Delivery Destination markers
    if (layers.endpoints) {
      const originToShow = manualPickup || endpoints.origin;
      if (originToShow) {
        const pickupLatLng = [originToShow.latitude, originToShow.longitude];
        L.circleMarker(pickupLatLng, {
          radius: 8,
          color: "#065f46",
          fillColor: "#10b981",
          fillOpacity: 0.95,
          weight: 2.5
        })
          .bindTooltip(buildTooltipElement(`Pickup: ${shipment?.origin || "Origin"}`), {
            permanent: true,
            direction: "top",
            offset: [0, -8]
          })
          .bindPopup(
            buildPopupElement("Pickup Location", [
              shipment?.origin || "Selected origin",
              `Coords: ${originToShow.latitude.toFixed(4)}, ${originToShow.longitude.toFixed(4)}`,
              manualPickup ? "Source: Map selection (unsaved)" : "Source: Verified shipment origin"
            ])
          )
          .addTo(markersLayer);
        boundsPoints.push(pickupLatLng);
      }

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

        L.circleMarker(destLatLng, {
          radius: 8,
          color: "#991b1b",
          fillColor: "#ef4444",
          fillOpacity: 0.95,
          weight: 2.5
        })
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
    }

    // 4. Current Vehicle GPS Position & Route Deviation Indicator
    if (gpsOrigin) {
      const gpsLatLng = [gpsOrigin.latitude, gpsOrigin.longitude];
      const status = telemetryState.status;
      const color = status === "live" ? "#0f172a" : "#475569";
      const fillColor = status === "live" ? "#f97316" : status === "stale" ? "#94a3b8" : "#cbd5e1";

      L.circleMarker(gpsLatLng, {
        radius: 9,
        color,
        fillColor,
        fillOpacity: 0.95,
        dashArray: status === "live" ? undefined : "3 3",
        weight: 2.5
      })
        .bindTooltip(
          buildTooltipElement(
            status === "live"
              ? `Live GPS: ${vehicle.unitCode}`
              : `${status === "offline" ? "Offline" : "Stale"} GPS: ${vehicle.unitCode}`
          ),
          { permanent: true, direction: "bottom", offset: [0, 8] }
        )
        .bindPopup(
          buildPopupElement(
            `Vehicle ${vehicle.unitCode}`,
            buildVehiclePopupLines(vehicle, { stale: telemetryState.isStale })
          )
        )
        .addTo(markersLayer);
      boundsPoints.push(gpsLatLng);

      if (layers.deviation && deviationInfo?.deviated && deviationInfo.nearestRoutePoint) {
        const nearestLatLng = [
          deviationInfo.nearestRoutePoint.latitude,
          deviationInfo.nearestRoutePoint.longitude
        ];
        L.polyline([gpsLatLng, nearestLatLng], {
          color: "#dc2626",
          weight: 2.5,
          dashArray: "5 5"
        })
          .bindPopup(
            buildPopupElement("Route Deviation", [
              `Off route by ${formatDistanceMeters(deviationInfo.distanceFromRouteMeters)}`,
              `Threshold: ${formatDistanceMeters(deviationInfo.thresholdMeters)}`
            ])
          )
          .addTo(deviationLayer);
      }
    }

    const fitKey = [
      shipment?._id || "",
      selectedRouteId,
      recalcFromGps ? "gps" : "origin",
      routeData?.primaryRoute?.geometry?.coordinates?.length || 0,
      activeOrigin ? `${activeOrigin.latitude},${activeOrigin.longitude}` : "",
      activeDestination ? `${activeDestination.latitude},${activeDestination.longitude}` : ""
    ].join("|");

    const activeRouteLatLngs = selectedRoute ? toLatLngs(selectedRoute.geometry) : [];
    const targetBounds = activeRouteLatLngs.length >= 2 ? activeRouteLatLngs : boundsPoints;

    if (targetBounds.length > 0 && lastFitKeyRef.current !== fitKey) {
      map.fitBounds(targetBounds, { padding: [40, 40], maxZoom: 14 });
      lastFitKeyRef.current = fitKey;
    }
  }, [
    layers,
    routeData,
    selectedRoute,
    selectedRouteId,
    breadcrumbs,
    endpoints.origin,
    manualPickup,
    manualDestination,
    activeOrigin,
    activeDestination,
    gpsOrigin,
    telemetryState,
    deviationInfo,
    vehicle,
    shipment,
    recalcFromGps
  ]);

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
                socketConnected && telemetryState.status === "live"
                  ? "bg-emerald-100 text-emerald-800"
                  : telemetryState.status === "offline"
                    ? "bg-slate-200 text-slate-700"
                    : "bg-amber-100 text-amber-800"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  socketConnected && telemetryState.status === "live"
                    ? "bg-emerald-500"
                    : telemetryState.status === "offline"
                      ? "bg-slate-500"
                      : "bg-amber-500"
                }`}
              />
              {!socketConnected
                ? "Live GPS Disconnected"
                : telemetryState.status === "live"
                  ? "Live GPS Connected"
                  : telemetryState.status === "stale"
                    ? "GPS Stale (>15m)"
                    : "GPS Offline"}
            </span>
          )}

          {gpsOrigin && activeDestination && (
            <button
              type="button"
              onClick={() => setRecalcFromGps((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                recalcFromGps
                  ? "border-indigo-600 bg-indigo-50 text-indigo-800"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {recalcFromGps ? "Using Live GPS Origin" : "Recalculate from Live GPS"}
            </button>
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

      {/* Independent layer toggles */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2 text-xs">
        <span className="font-semibold text-slate-500">Layers:</span>
        {[
          ["plannedRoute", "Planned Route"],
          ["alternatives", "Alternatives"],
          ["breadcrumbs", "GPS Breadcrumbs"],
          ["endpoints", "Pickup / Dest"],
          ["deviation", "Deviation"]
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              layers[key]
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
            }`}
          >
            {label}
          </button>
        ))}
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
            Calculating road route…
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
            <span className="inline-block h-1 w-4 rounded bg-sky-500" /> GPS History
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

        <div className="flex flex-wrap items-center gap-3 font-medium text-slate-800">
          {selectedRoute && (
            <>
              <span>
                Distance: <strong className="tabular-nums">{formatRouteDistance(selectedRoute.distanceKm)}</strong>
              </span>
              <span>
                ETA: <strong className="tabular-nums">{formatRouteDuration(selectedRoute.durationSeconds)}</strong>
              </span>
              <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Profile: {routeData?.provider?.profileMode} ({routeData?.provider?.compatibilityStatus})
              </span>
            </>
          )}

          {deviationInfo && (
            <>
              <span>
                GPS Progress: <strong className="tabular-nums">{Math.round(deviationInfo.progressRatio * 100)}%</strong>
              </span>
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                  deviationInfo.status === "deviated"
                    ? "bg-rose-100 text-rose-800"
                    : deviationInfo.status === "uncertain_gps"
                      ? "bg-amber-100 text-amber-800"
                      : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {deviationInfo.status === "deviated"
                  ? `Off Route (${formatDistanceMeters(deviationInfo.distanceFromRouteMeters)})`
                  : deviationInfo.status === "uncertain_gps"
                    ? `GPS Accuracy Low (${formatDistanceMeters(deviationInfo.distanceFromRouteMeters)})`
                    : `On Route (${formatDistanceMeters(deviationInfo.distanceFromRouteMeters)})`}
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
