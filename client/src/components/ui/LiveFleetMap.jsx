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
  const hasFittedBoundsRef = useRef(false);

  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [plannedRoutesByShipment, setPlannedRoutesByShipment] = useState({});
  const [routeNotice, setRouteNotice] = useState("");
  const [layers, setLayers] = useState({
    plannedRoutes: true,
    breadcrumbs: true,
    vehicles: true,
    geofences: true,
    deviation: true
  });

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

    geofenceLayerRef.current = L.layerGroup().addTo(map);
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

  // Fetch road-network planned routes for shipments with verified endpoints (no straight-line fallback)
  const verifiedShipments = useMemo(
    () => shipments
      .map((s) => ({ shipment: s, endpoints: extractShipmentEndpoints(s) }))
      .filter((item) => item.endpoints.hasVerifiedEndpoints)
      .slice(0, 10),
    [shipments]
  );

  const verifiedKey = verifiedShipments.map((i) => i.shipment._id).join(",");

  useEffect(() => {
    if (!verifiedShipments.length) {
      setPlannedRoutesByShipment({});
      setRouteNotice("");
      return undefined;
    }

    let active = true;
    const controller = new AbortController();

    Promise.allSettled(
      verifiedShipments.map(async ({ shipment, endpoints }) => {
        const data = await requestRoutePreview(
          {
            origin: endpoints.origin,
            destination: endpoints.destination,
            includeAlternatives: false
          },
          { signal: controller.signal }
        );
        return { shipmentId: shipment._id, route: data?.primaryRoute || null };
      })
    ).then((results) => {
      if (!active) return;
      const next = {};
      let failedCount = 0;
      for (const res of results) {
        if (res.status === "fulfilled" && isValidGeoJsonLineString(res.value.route?.geometry)) {
          next[res.value.shipmentId] = res.value.route;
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
  }, [verifiedKey]);

  const classifiedVehicles = useMemo(
    () => vehicles
      .map((v) => ({ vehicle: v, telemetry: classifyVehicleTelemetry(v) }))
      .filter((item) => item.telemetry.hasValidLocation),
    [vehicles]
  );

  // Render independent layers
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

    // 1. Planned road routes (only valid GeoJSON LineStrings)
    if (layers.plannedRoutes) {
      for (const { shipment, endpoints } of verifiedShipments) {
        const route = plannedRoutesByShipment[shipment._id];
        if (!route || !isValidGeoJsonLineString(route.geometry)) continue;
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
      for (const { vehicle: v, telemetry } of classifiedVehicles) {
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
          if (!breadcrumbLayerRef.current || !layers.breadcrumbs) return;
          breadcrumbLayerRef.current.clearLayers();
          try {
            const data = await apiRequest(`/telemetry/vehicles/${v._id}/history?limit=100`);
            const latLngs = (data?.points || [])
              .map((p) => p.location?.coordinates)
              .filter(isValidCoordinatePair)
              .map(([pLng, pLat]) => [pLat, pLng]);
            if (latLngs.length > 1) {
              L.polyline(latLngs, { color: "#0284c7", weight: 3.5, opacity: 0.85 }).addTo(
                breadcrumbLayerRef.current
              );
            }
          } catch {
            // Ignore breadcrumb fetch errors on click
          }
        });

        marker.addTo(markersLayer);
        boundsPoints.push([lat, lng]);

        // Evaluate route deviation against any matching planned route
        if (layers.deviation) {
          const matchingShipment = verifiedShipments.find(
            ({ shipment }) => String(shipment.dispatch?.vehicle?._id || shipment.dispatch?.vehicle || "") === String(v._id)
          );
          const planned = matchingShipment ? plannedRoutesByShipment[matchingShipment.shipment._id] : null;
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

    if (boundsPoints.length > 0 && !hasFittedBoundsRef.current) {
      map.fitBounds(boundsPoints, { padding: [32, 32], maxZoom: 13 });
      hasFittedBoundsRef.current = true;
    }
  }, [classifiedVehicles, shipments, verifiedShipments, plannedRoutesByShipment, layers]);

  const staleCount = classifiedVehicles.filter((i) => i.telemetry.status === "stale").length;
  const offlineCount = classifiedVehicles.filter((i) => i.telemetry.status === "offline").length;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Live GPS Fleet Map (Traccar Telemetry)</h2>
          <p className="text-xs text-slate-500">
            {classifiedVehicles.length} tracked vehicle(s) ({staleCount} stale &gt;15m, {offlineCount} offline &gt;60m) · Click a marker for GPS breadcrumbs.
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
            onClick={() => {
              if (key === "breadcrumbs" && layers.breadcrumbs && breadcrumbLayerRef.current) {
                breadcrumbLayerRef.current.clearLayers();
              }
              setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
            }}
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
