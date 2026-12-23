/**
 * Decodes a Valhalla precision-6 encoded polyline into GeoJSON [lng, lat] coordinates.
 * @param {string} encoded
 * @returns {Array<[number, number]>}
 */
export function decodePolyline6(encoded) {
  if (typeof encoded !== "string" || encoded.length === 0) {
    return [];
  }

  const coordinates = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);

    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;

    do {
      if (index >= encoded.length) break;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);

    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    coordinates.push([Number((lng / 1e6).toFixed(6)), Number((lat / 1e6).toFixed(6))]);
  }

  return coordinates;
}

/**
 * Computes a bounding box for an array of GeoJSON [lng, lat] coordinates.
 * @param {Array<[number, number]>} coordinates
 */
export function computeBounds(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) {
    return null;
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const [lng, lat] of coordinates) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }

  return { minLat, minLng, maxLat, maxLng };
}

/**
 * Validates a GeoJSON LineString geometry with [lng, lat] coordinates.
 * @param {unknown} geometry
 * @returns {boolean}
 */
export function isValidGeoJsonLineString(geometry) {
  if (!geometry || typeof geometry !== "object" || geometry.type !== "LineString") {
    return false;
  }
  if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
    return false;
  }
  return geometry.coordinates.every(
    (coord) => Array.isArray(coord)
      && coord.length === 2
      && typeof coord[0] === "number"
      && typeof coord[1] === "number"
      && Number.isFinite(coord[0])
      && Number.isFinite(coord[1])
      && coord[0] >= -180
      && coord[0] <= 180
      && coord[1] >= -90
      && coord[1] <= 90
  );
}

