import { randomUUID } from "node:crypto";

export function log(level, event, fields = {}) {
  process.stdout.write(`${JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields
  })}\n`);
}

export function requestObservability(req, res, next) {
  const suppliedId = req.get("x-request-id");
  const requestId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(suppliedId || "")
    ? suppliedId
    : randomUUID();
  const startedAt = Date.now();
  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  res.once("finish", () => {
    const fields = {
      requestId,
      method: req.method,
      path: req.originalUrl.split("?", 1)[0],
      status: res.statusCode,
      durationMs: Date.now() - startedAt
    };
    if (res.statusCode >= 500) {
      log("error", "request.failed", fields);
    } else if (res.statusCode === 401 || res.statusCode === 403) {
      log("warn", "request.auth_denied", fields);
    } else if (res.statusCode === 429) {
      log("warn", "request.rate_limited", fields);
    } else if (res.statusCode >= 400) {
      log("warn", "request.completed", fields);
    } else {
      log("info", "request.completed", fields);
    }
  });
  next();
}

export function logError(event, error, fields = {}) {
  log("error", event, {
    ...fields,
    errorName: error?.name || "Error",
    errorCode: typeof error?.code === "string" || typeof error?.code === "number"
      ? error.code
      : undefined
  });
}
