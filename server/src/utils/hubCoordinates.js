const KNOWN_HUBS = [
  { match: /chicago/i, label: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
  { match: /detroit/i, label: "Detroit, MI", lat: 42.3314, lng: -83.0458 },
  { match: /milwaukee/i, label: "Milwaukee, WI", lat: 43.0389, lng: -87.9065 },
  { match: /dallas/i, label: "Dallas, TX", lat: 32.7767, lng: -96.797 },
  { match: /austin/i, label: "Austin, TX", lat: 30.2672, lng: -97.7431 },
  { match: /houston/i, label: "Houston, TX", lat: 29.7604, lng: -95.3698 },
  { match: /seattle/i, label: "Seattle, WA", lat: 47.6062, lng: -122.3321 },
  { match: /portland/i, label: "Portland, OR", lat: 45.5152, lng: -122.6784 },
  { match: /tacoma/i, label: "Tacoma, WA", lat: 47.2529, lng: -122.4443 },
  { match: /los angeles|la\b/i, label: "Los Angeles, CA", lat: 34.0522, lng: -118.2437 },
  { match: /san francisco|oakland/i, label: "San Francisco, CA", lat: 37.7749, lng: -122.4194 },
  { match: /new york|newark|nyc/i, label: "New York, NY", lat: 40.7128, lng: -74.006 },
  { match: /atlanta/i, label: "Atlanta, GA", lat: 33.749, lng: -84.388 },
  { match: /miami/i, label: "Miami, FL", lat: 25.7617, lng: -80.1918 },
  { match: /denver/i, label: "Denver, CO", lat: 39.7392, lng: -104.9903 },
  { match: /mumbai/i, label: "Mumbai, IN", lat: 19.076, lng: 72.8777 },
  { match: /delhi/i, label: "Delhi, IN", lat: 28.6139, lng: 77.209 },
  { match: /pune/i, label: "Pune, IN", lat: 18.5204, lng: 73.8567 },
  { match: /bengaluru|bangalore/i, label: "Bengaluru, IN", lat: 12.9716, lng: 77.5946 },
  { match: /chennai/i, label: "Chennai, IN", lat: 13.0827, lng: 80.2707 }
];

function hashString(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function resolveHubLocation(name) {
  const raw = String(name || "").trim();
  if (!raw) {
    return {
      name: "Unknown Hub",
      lat: 39.5,
      lng: -98.35,
      exact: false,
      precision: "hashed_fallback",
      isVerifiedFacility: false
    };
  }
  const found = KNOWN_HUBS.find((hub) => hub.match.test(raw));
  if (found) {
    return {
      name: raw,
      lat: found.lat,
      lng: found.lng,
      exact: true,
      precision: "city_centroid",
      isVerifiedFacility: false
    };
  }
  const h = hashString(raw.toLowerCase());
  const lat = 26 + (h % 21) + ((h % 100) / 100);
  const lng = -120 + (h % 45) + (((h >> 4) % 100) / 100);
  return {
    name: raw,
    lat: Number(lat.toFixed(4)),
    lng: Number(lng.toFixed(4)),
    exact: false,
    precision: "hashed_fallback",
    isVerifiedFacility: false
  };
}

const STATUS_PROGRESS = {
  created: 0.08,
  picked_up: 0.25,
  in_transit: 0.58,
  delayed: 0.52,
  out_for_delivery: 0.86,
  delivered: 1,
  cancelled: 0
};

export function estimateMilestoneProgress(status) {
  return STATUS_PROGRESS[status] ?? 0.1;
}
