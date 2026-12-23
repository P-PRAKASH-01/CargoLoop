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
  buildRouteGeometryFingerprint,
  buildVerifiedShipmentsRouteKey,
  classifyVehicleTelemetry,
  createLatestRequestController,
  evaluateVehicleRouteProgress,
  formatDistanceMeters,
  formatRouteDistance,
  formatRouteDuration,
  isValidCoordinatePair,
  isValidGeoJsonLineString,
  MAX_CONCURRENT_FLEET_ROUTES,
  pruneStalePlannedRoutes,
  requestRoutePreview,
  selectShipmentsForRouteLoading
} from "../../lib/routeIntelligence.js";

const DEFAULT_CENTER = [19.076, 72.8777];
const DEFAULT_ZOOM = 5;

export default function LiveFleetMap({ vehicles = [], shipments = [], socketConnected = false }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const routeLayerRef = useRef(null);
  const geofenceLayerRef = useRef(null);
  const breadcrumbLayerRef = useRef(null);
  const deviationLayerRef = useRef(null);
  const markersLayerRef = useRef(null);
  const lastFitKeyRef = useRef("");
  const userInteractedRef = useRef(false);
  const programmaticFitRef = useRef(false);
  const breadcrumbReqCtrlRef = useRef(null);

  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [selectedBreadcrumbs, setSelectedBreadcrumbs] = useState({ vehicleId: null, points: [] });
  const [plannedRoutesByShipment, setPlannedRoutesByShipment] = useState({});
  const [routeNotice, setRouteNotice] = useState("");
  const [layers, setLayers] = useState({
    plannedRoutes: true,
    breadcrumbs: true,
    vehicles: true,
    geofences: true,
    deviation: true
  });

  // Initialize Leaflet map once and track manual user pan/zoom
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

    const markUserInteraction = () => {
      if (!programmaticFitRef.current) {
        userInteractedRef.current = true;
      }
    };
    map.on("dragstart", markUserInteraction);
    map.on("zoomstart", markUserInteraction);

    geofenceLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    breadcrumbLayerRef.current = L.layerGroup().addTo(map);
    deviationLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    breadcrumbReqCtrlRef.current = createLatestRequestController();

    return () => {
      breadcrumbReqCtrlRef.current?.abort();
      map.off("dragstart", markUserInteraction);
      map.off("zoomstart", markUserInteraction);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Intentional, priority-based route loading capped at MAX_CONCURRENT_FLEET_ROUTES
  const routeSelection = useMemo(
    () => selectShipmentsForRouteLoading(shipments, {
      maxRoutes: MAX_CONCURRENT_FLEET_ROUTES,
      priorityVehicleId: selectedVehicle?._id || null
    }),
    [shipments, selectedVehicle?._id]
  );

  const verifiedShipments = routeSelection.selected;
  const verifiedRouteKey = useMemo(
    () => buildVerifiedShipmentsRouteKey(verifiedShipments),
    [verifiedShipments]
  );

  useEffect(() => {
    // Immediately prune stale routes whose endpoints changed while preserving unaffected ones
    setPlannedRoutesByShipment((prev) => pruneStalePlannedRoutes(prev, verifiedShipments));

    if (!verifiedShipments.length) {
      setRouteNotice("");
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    Promise.allSettled(
      verifiedShipments.map(async ({ shipment, endpoints }) => {
        const endpointKey = `${endpoints.origin.latitude},${endpoints.origin.longitude}->${endpoints.destination.latitude},${endpoints.destination.longitude}`;
        const data = await requestRoutePreview(
          {
            origin: endpoints.origin,
            destination: endpoints.destination,
            includeAlternatives: false
          },
          { signal: controller.signal }
        );
        return { shipmentId: shipment._id, endpointKey, route: data?.primaryRoute || null };
      })
    ).then((results) => {
      if (!active) return;
      const next = {};
      let failedCount = 0;
      for (const res of results) {
        if (res.status === "fulfilled" && isValidGeoJsonLineString(res.value.route?.geometry)) {
          next[res.value.shipmentId] = {
            endpointKey: res.value.endpointKey,
            route: res.value.route
          };
        } else if (res.status === "rejected" && res.reason?.name !== "AbortError") {
          failedCount += 1;
        }
      }
      setPlannedRoutesByShipment(next);
      setRouteNotice(
        failedCount > 0 && Object.keys(next).length === 0
          ? "Road routing service unavailable; planned routes hidden (no straight-line fallback)."
          : ""
      );
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [verifiedRouteKey]);

  // Classify ALL vehicles so offline/missing/invalid GPS vehicles are accurately counted
  const classifiedVehicles = useMemo(
    () => vehicles.map((v) => ({ vehicle: v, telemetry: classifyVehicleTelemetry(v) })),
    [vehicles]
  );
  const plottedVehicles = useMemo(
    () => classifiedVehicles.filter((item) => item.telemetry.hasValidLocation),
    [classifiedVehicles]
  );

  // Render persisted GPS breadcrumb history whenever selectedBreadcrumbs or layer visibility changes
  useEffect(() => {
    const breadcrumbLayer = breadcrumbLayerRef.current;
    if (!breadcrumbLayer) return;
    breadcrumbLayer.clearLayers();
    if (layers.breadcrumbs && selectedBreadcrumbs.points.length > 1) {
      L.polyline(selectedBreadcrumbs.points, {
        color: "#0284c7",
        weight: 3.5,
        opacity: 0.85
      })
        .bindPopup(
          buildPopupElement("Actual GPS Breadcrumbs", [
            `${selectedBreadcrumbs.points.length} recorded GPS points`
          ])
        )
        .addTo(breadcrumbLayer);
    }
  }, [layers.breadcrumbs, selectedBreadcrumbs]);

  // Render planned routes, geofences, vehicles, and deviation indicators
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    const markersLayer = markersLayerRef.current;
    const geofenceLayer = geofenceLayerRef.current;
    const deviationLayer = deviationLayerRef.current;
    if (!map || !routeLayer || !markersLayer || !geofenceLayer || !deviationLayer) return;

    routeLayer.clearLayers();
    markersLayer.clearLayers();
    geofenceLayer.clearLayers();
    deviationLayer.clearLayers();

    const boundsPoints = [];
    const routeFingerprints = [];

    // 1. Planned road routes (only valid GeoJSON LineStrings)
    if (layers.plannedRoutes) {
      for (const { shipment, endpoints } of verifiedShipments) {
        const entry = plannedRoutesByShipment[shipment._id];
        const route = entry?.route;
        if (!route || !isValidGeoJsonLineString(route.geometry)) continue;
        routeFingerprints.push(`${shipment._id}=${buildRouteGeometryFingerprint(route)}`);
        const latLngs = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        L.polyline(latLngs, {
          color: "#4f46e5",
          weight: 3.5,
          opacity: 0.75
        })
          .bindPopup(
            buildPopupElement(`Planned Route: ${shipment.trackingNumber}`, [
              `${shipment.origin} → ${shipment.destination}`,
              `Distance: ${formatRouteDistance(route.distanceKm)}`,
              `ETA: ${formatRouteDuration(route.durationSeconds)}`
            ])
          )
          .addTo(routeLayer);

        const pickupLatLng = [endpoints.origin.latitude, endpoints.origin.longitude];
        L.circleMarker(pickupLatLng, {
          radius: 5.5,
          color: "#065f46",
          fillColor: "#10b981",
          fillOpacity: 0.9,
          weight: 2
        })
          .bindPopup(buildPopupElement(`Pickup: ${shipment.trackingNumber}`, [shipment.origin]))
          .addTo(routeLayer);
        boundsPoints.push(...latLngs, pickupLatLng);
      }
    }

    // 2. Destination geofences
    if (layers.geofences) {
      for (const shipment of shipments) {
        const coords = shipment.destinationGeofence?.center?.coordinates;
        if (!isValidCoordinatePair(coords)) continue;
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
    }

    // 3. Multiple simultaneous vehicles (live / stale / offline) + optional deviation check
    if (layers.vehicles) {
      for (const { vehicle: v, telemetry } of plottedVehicles) {
        const [lng, lat] = v.lastLocation.coordinates;
        const isLive = telemetry.status === "live";
        const isOffline = telemetry.status === "offline";

        const marker = L.circleMarker([lat, lng], {
          radius: 8,
          color: isLive ? "#0f172a" : "#475569",
          fillColor: isOffline
            ? "#cbd5e1"
            : !isLive
              ? "#94a3b8"
              : v.ignition === false
                ? "#64748b"
                : "#f97316",
          fillOpacity: isLive ? 0.95 : 0.75,
          dashArray: isLive ? undefined : "3 3",
          weight: 2
        });

        const tooltipLabel = isLive
          ? String(v.unitCode || "")
          : `${v.unitCode} (${telemetry.status})`;

        marker
          .bindTooltip(buildTooltipElement(tooltipLabel), { permanent: true, direction: "top", offset: [0, -8] })
          .bindPopup(buildPopupElement(v.unitCode, buildVehiclePopupLines(v, { stale: telemetry.isStale })));

        marker.on("click", async () => {
          setSelectedVehicle(v);
          const req = breadcrumbReqCtrlRef.current?.begin();
          if (!req) return;
          try {
            const data = await apiRequest(`/telemetry/vehicles/${v._id}/history?limit=100`, {
              signal: req.signal
            });
            if (!req.isCurrent()) return;
            const latLngs = (data?.points || [])
              .map((p) => p.location?.coordinates)
              .filter(isValidCoordinatePair)
              .map(([pLng, pLat]) => [pLat, pLng]);
            setSelectedBreadcrumbs({ vehicleId: v._id, points: latLngs });
          } catch (err) {
            if (err?.name === "AbortError" || !req.isCurrent()) return;
            setSelectedBreadcrumbs({ vehicleId: v._id, points: [] });
          }
        });

        marker.addTo(markersLayer);
        boundsPoints.push([lat, lng]);

        // Evaluate route deviation against any matching planned route
        if (layers.deviation) {
          const matchingShipment = verifiedShipments.find(
            ({ shipment }) => String(shipment.dispatch?.vehicle?._id || shipment.dispatch?.vehicle || "") === String(v._id)
          );
          const planned = matchingShipment ? plannedRoutesByShipment[matchingShipment.shipment._id]?.route : null;
          if (planned?.geometry) {
            const evalRes = evaluateVehicleRouteProgress({
              geometry: planned.geometry,
              vehicleLocation: { latitude: lat, longitude: lng },
              thresholdMeters: 500
            });
            if (evalRes?.deviated && evalRes.nearestRoutePoint) {
              L.polyline(
                [
                  [lat, lng],
                  [evalRes.nearestRoutePoint.latitude, evalRes.nearestRoutePoint.longitude]
                ],
                { color: "#dc2626", weight: 2.5, dashArray: "5 5" }
              )
                .bindPopup(
                  buildPopupElement(`Deviation: ${v.unitCode}`, [
                    `Off route by ${formatDistanceMeters(evalRes.distanceFromRouteMeters)}`
                  ])
                )
                .addTo(deviationLayer);
            }
          }
        }
      }
    }

    // Deterministic geometry-fingerprinted viewport fit; never interrupts manual pan/zoom
    const fitKey = [
      plottedVehicles.length > 0 ? "hasV" : "noV",
      shipments.length > 0 ? "hasS" : "noS",
      routeFingerprints.join(";")
    ].join("|");

    if (boundsPoints.length > 0 && !userInteractedRef.current && lastFitKeyRef.current !== fitKey) {
      programmaticFitRef.current = true;
      try {
        map.fitBounds(boundsPoints, { padding: [32, 32], maxZoom: 13 });
      } finally {
        programmaticFitRef.current = false;
      }
      lastFitKeyRef.current = fitKey;
    }
  }, [plottedVehicles, shipments, verifiedShipments, plannedRoutesByShipment, layers]);

  const totalVehicles = classifiedVehicles.length;
  const staleCount = classifiedVehicles.filter((i) => i.telemetry.status === "stale").length;
  const offlineCount = classifiedVehicles.filter((i) => i.telemetry.status === "offline").length;
  const unmappedCount = totalVehicles - plottedVehicles.length;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Live GPS Fleet Map (Traccar Telemetry)</h2>
          <p className="text-xs text-slate-500">
            {plottedVehicles.length} of {totalVehicles} vehicle(s) mapped ({staleCount} stale &gt;15m, {offlineCount} offline
            {unmappedCount > 0 ? `, ${unmappedCount} without valid GPS` : ""}) · Click a marker for GPS breadcrumbs.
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
            {socketConnected ? "Live" : "Disconnected"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2 text-xs">
        <span className="font-semibold text-slate-500">Layers:</span>
        {[
          ["plannedRoutes", "Planned Routes"],
          ["breadcrumbs", "GPS Breadcrumbs"],
          ["vehicles", "Vehicles"],
          ["geofences", "Geofences"],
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

      {routeSelection.omittedCount > 0 && (
        <div className="border-b border-sky-100 bg-sky-50 px-5 py-2 text-xs text-sky-900">
          Showing road routes for {verifiedShipments.length} of {routeSelection.totalVerifiedCount} shipments with verified coordinates (prioritizing selected and urgent dispatches; {routeSelection.omittedCount} omitted to protect routing capacity).
        </div>
      )}

      {routeNotice && (
        <div className="border-b border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-800">
          {routeNotice}
        </div>
      )}

      <div ref={containerRef} className="h-80 w-full z-0 md:h-96" />
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 bg-slate-50 px-5 py-2 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-4 rounded bg-indigo-600" /> Planned Route
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-4 rounded bg-sky-500" /> GPS Breadcrumbs
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-orange-500" /> Live GPS
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-600 bg-slate-400" /> Stale (&gt;15m)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-slate-500 bg-slate-300" /> Offline (&gt;60m)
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
