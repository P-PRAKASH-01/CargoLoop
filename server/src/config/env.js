import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

const rootEnvPath = fileURLToPath(new URL("../../../.env", import.meta.url));
const serverEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));

export function loadEnvironment() {
  dotenv.config({ path: [rootEnvPath, serverEnvPath] });
}

function parsePort(value) {
  if (value === undefined || value === "") {
    return 5000;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  return port;
}

function parseClientOrigin(value, isProduction) {
  const configuredOrigin = value || (isProduction ? "" : "http://localhost:5173");
  if (!configuredOrigin) {
    throw new Error("CLIENT_URL is required in production");
  }

  let url;
  try {
    url = new URL(configuredOrigin);
  } catch {
    throw new Error("CLIENT_URL must be a valid origin");
  }
  if (
    !["http:", "https:"].includes(url.protocol)
    || url.username
    || url.password
    || url.pathname !== "/"
    || url.search
    || url.hash
    || (isProduction && url.protocol !== "https:")
  ) {
    throw new Error("CLIENT_URL must be a single HTTP(S) origin (HTTPS in production)");
  }
  return url.origin;
}

export function validateEnvironment(env = process.env) {
  const isProduction = env.NODE_ENV === "production";
  const mongoUri = env.MONGODB_URI;
  if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
    throw new Error("MONGODB_URI must be a MongoDB connection string");
  }
  try {
    if (!new URL(mongoUri).hostname) {
      throw new Error();
    }
  } catch {
    throw new Error("MONGODB_URI must be a valid MongoDB connection string");
  }

  const secret = env.JWT_SECRET || "";
  const secretBytes = Buffer.byteLength(secret, "utf8");
  if (
    secretBytes < 32
    || /replace[-_ ]?with|change[-_ ]?me|changeme|example|your[-_ ]/i.test(secret)
  ) {
    throw new Error("JWT_SECRET must be a unique, random value of at least 32 bytes");
  }

  const trustProxy = env.TRUST_PROXY === undefined || env.TRUST_PROXY === ""
    ? 0
    : Number(env.TRUST_PROXY);
  if (!Number.isInteger(trustProxy) || trustProxy < 0 || trustProxy > 5) {
    throw new Error("TRUST_PROXY must be an integer between 0 and 5");
  }

  const traccarWebhookSecret = typeof env.TRACCAR_WEBHOOK_SECRET === "string"
    ? env.TRACCAR_WEBHOOK_SECRET.trim()
    : "";
  if (
    isProduction
    && (
      Buffer.byteLength(traccarWebhookSecret, "utf8") < 16
      || /replace[-_ ]?with|change[-_ ]?me|changeme|example/i.test(traccarWebhookSecret)
    )
  ) {
    throw new Error("TRACCAR_WEBHOOK_SECRET must be a random value of at least 16 bytes in production");
  }

  const valhallaBaseUrlRaw = typeof env.VALHALLA_BASE_URL === "string"
    ? env.VALHALLA_BASE_URL.trim()
    : "";
  let valhallaBaseUrl = "";
  if (valhallaBaseUrlRaw) {
    let parsed;
    try {
      parsed = new URL(valhallaBaseUrlRaw);
    } catch {
      throw new Error("VALHALLA_BASE_URL must be a valid HTTP(S) URL");
    }
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.search || parsed.hash) {
      throw new Error("VALHALLA_BASE_URL must be a valid HTTP(S) base URL without query or hash");
    }
    valhallaBaseUrl = valhallaBaseUrlRaw.replace(/\/+$/, "");
  }

  const valhallaTimeoutMs = env.VALHALLA_TIMEOUT_MS === undefined || env.VALHALLA_TIMEOUT_MS === ""
    ? 5000
    : Number(env.VALHALLA_TIMEOUT_MS);
  if (!Number.isInteger(valhallaTimeoutMs) || valhallaTimeoutMs < 1000 || valhallaTimeoutMs > 30000) {
    throw new Error("VALHALLA_TIMEOUT_MS must be an integer between 1000 and 30000");
  }

  const valhallaApiKey = typeof env.VALHALLA_API_KEY === "string"
    ? env.VALHALLA_API_KEY.trim()
    : "";

  return {
    port: parsePort(env.PORT),
    clientOrigin: parseClientOrigin(env.CLIENT_URL, isProduction),
    trustProxy,
    ...(traccarWebhookSecret ? { traccarWebhookSecret } : {}),
    ...(valhallaBaseUrl
      ? {
          valhalla: {
            baseUrl: valhallaBaseUrl,
            timeoutMs: valhallaTimeoutMs,
            hasApiKey: Boolean(valhallaApiKey)
          }
        }
      : {})
  };
}
