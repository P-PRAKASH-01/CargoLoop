import { createValhallaAdapter } from "./valhalla.adapter.js";

/**
 * Instantiates the active routing provider adapter from environment configuration.
 */
export function createRoutingProviderFromEnv(env = process.env) {
  const rawTimeout = env.VALHALLA_TIMEOUT_MS === undefined || env.VALHALLA_TIMEOUT_MS === ""
    ? 5000
    : Number(env.VALHALLA_TIMEOUT_MS);
  const timeoutMs = Number.isInteger(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 30000
    ? rawTimeout
    : 5000;

  return createValhallaAdapter({
    baseUrl: env.VALHALLA_BASE_URL || "",
    apiKey: env.VALHALLA_API_KEY || "",
    timeoutMs
  });
}
