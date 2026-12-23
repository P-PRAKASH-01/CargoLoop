import { httpError } from "../../../utils/httpError.js";
import { computeBounds, decodePolyline6, isValidGeoJsonLineString } from "../utils/polyline.js";

const TRUCK_VEHICLE_TYPES = new Set(["box_truck", "semi_trailer", "reefer"]);

/**
 * Maps CargoLoop vehicle profile metadata to Valhalla costing parameters without
 * conflating cargo weight or payload capacity with physical gross vehicle weight.
 */
export function resolveValhallaCosting(vehicleProfile = null) {
  const vehicleType = vehicleProfile?.type || null;
  const specs = vehicleProfile?._authoritativeVerifiedSpecs || null;

  if (!vehicleType || vehicleType === "van") {
    return {
      costing: "auto",
      profileMode: "standard",
      compatibilityStatus: specs ? "verified" : "not_verified",
      costingOptions: undefined
    };
  }

  if (TRUCK_VEHICLE_TYPES.has(vehicleType)) {
    const hasVerifiedPhysicalSpecs = Boolean(
      specs
      && Number.isFinite(specs.heightMeters)
      && Number.isFinite(specs.widthMeters)
      && Number.isFinite(specs.lengthMeters)
      && Number.isFinite(specs.grossWeightTons)
    );

    if (!hasVerifiedPhysicalSpecs) {
      return {
        costing: "truck",
        profileMode: "generic_truck",
        compatibilityStatus: "not_verified",
        costingOptions: undefined
      };
    }

    const truckOptions = {
      height: specs.heightMeters,
      width: specs.widthMeters,
      length: specs.lengthMeters,
      weight: specs.grossWeightTons
    };
    if (Number.isFinite(specs.axleLoadTons)) {
      truckOptions.axle_load = specs.axleLoadTons;
    }
    if (Number.isInteger(specs.axleCount)) {
      truckOptions.axle_count = specs.axleCount;
    }

    return {
      costing: "truck",
      profileMode: "verified_truck",
      compatibilityStatus: "verified",
      costingOptions: { truck: truckOptions }
    };
  }

  return {
    costing: "auto",
    profileMode: "standard",
    compatibilityStatus: "not_verified",
    costingOptions: undefined
  };
}

function normalizeValhallaTrip(trip, id) {
  const legs = Array.isArray(trip?.legs) ? trip.legs : [];
  const coordinates = [];

  for (const leg of legs) {
    const decoded = decodePolyline6(leg?.shape || "");
    if (!decoded.length) continue;
    if (coordinates.length > 0) {
      const prev = coordinates[coordinates.length - 1];
      const next = decoded[0];
      if (prev[0] === next[0] && prev[1] === next[1]) {
        coordinates.push(...decoded.slice(1));
        continue;
      }
    }
    coordinates.push(...decoded);
  }

  const distanceKm = Number(trip?.summary?.length ?? 0);
  const distanceMeters = Math.round(distanceKm * 1000);
  const durationSeconds = Math.round(Number(trip?.summary?.time ?? 0));

  return {
    id,
    distanceMeters,
    distanceKm: Number(distanceKm.toFixed(2)),
    durationSeconds,
    geometry: {
      type: "LineString",
      coordinates
    },
    bounds: computeBounds(coordinates)
  };
}

/**
 * Creates a configurable Valhalla HTTP routing adapter with bounded timeouts
 * and safe error mapping.
 */
export function createValhallaAdapter({
  baseUrl,
  apiKey = "",
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch
} = {}) {
  const normalizedBaseUrl = typeof baseUrl === "string" ? baseUrl.trim().replace(/\/+$/, "") : "";

  return {
    name: "valhalla",
    async getRoute({ origin, destination, vehicleProfile, includeAlternatives = true }) {
      if (!normalizedBaseUrl) {
        throw httpError(503, "ROUTING_NOT_CONFIGURED", "Routing provider is not configured");
      }

      const resolved = resolveValhallaCosting(vehicleProfile);
      const body = {
        locations: [
          { lat: origin.latitude, lon: origin.longitude },
          { lat: destination.latitude, lon: destination.longitude }
        ],
        costing: resolved.costing,
        units: "kilometers",
        directions_type: "none",
        alternates: includeAlternatives ? 2 : 0
      };
      if (resolved.costingOptions) {
        body.costing_options = resolved.costingOptions;
      }

      const headers = {
        "Content-Type": "application/json",
        Accept: "application/json"
      };
      if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      let response;
      let payload = null;
      try {
        response = await fetchImpl(`${normalizedBaseUrl}/route`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: controller.signal
        });

        try {
          payload = await response.json();
        } catch (parseError) {
          if (parseError?.name === "AbortError" || controller.signal.aborted) {
            throw httpError(504, "PROVIDER_TIMEOUT", "Routing provider request timed out");
          }
          payload = null;
        }
      } catch (error) {
        if (error?.status) {
          throw error;
        }
        if (error?.name === "AbortError" || controller.signal.aborted) {
          throw httpError(504, "PROVIDER_TIMEOUT", "Routing provider request timed out");
        }
        throw httpError(502, "PROVIDER_UNAVAILABLE", "Routing provider is currently unavailable");
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        if (response.status === 400 || response.status === 404 || response.status === 422) {
          throw httpError(422, "ROUTE_NOT_FOUND", "No drivable route found between the specified coordinates");
        }
        throw httpError(502, "PROVIDER_UNAVAILABLE", "Routing provider returned an error");
      }

      if (!payload?.trip || !Array.isArray(payload.trip.legs) || payload.trip.legs.length === 0) {
        throw httpError(502, "PROVIDER_UNAVAILABLE", "Routing provider returned an invalid route payload");
      }

      const primaryRoute = normalizeValhallaTrip(payload.trip, "primary");
      if (!isValidGeoJsonLineString(primaryRoute.geometry)) {
        throw httpError(422, "ROUTE_NOT_FOUND", "Routing provider returned an invalid or empty route geometry");
      }

      const rawAlternates = Array.isArray(payload.alternates) ? payload.alternates : [];
      const alternatives = rawAlternates
        .map((alt, index) => normalizeValhallaTrip(alt?.trip || alt, `alt-${index + 1}`))
        .filter((route) => isValidGeoJsonLineString(route.geometry));

      return {
        provider: {
          name: "valhalla",
          status: "ok",
          costing: resolved.costing,
          profileMode: resolved.profileMode,
          compatibilityStatus: resolved.compatibilityStatus
        },
        primaryRoute,
        alternatives
      };
    }
  };
}
