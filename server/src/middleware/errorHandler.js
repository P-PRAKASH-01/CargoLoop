import { logError } from "../utils/logger.js";

export function notFound(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} not found`
    }
  });
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const isConcurrencyConflict = err.name === "VersionError";
  const isDuplicateKey = err.code === 11000;
  const isMalformedJson = err.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400);
  const isCastError = err.name === "CastError";
  const status = err.status
    || (err.name === "ValidationError" || isCastError ? 400 : undefined)
    || (isDuplicateKey || isConcurrencyConflict ? 409 : 500);
  if (status >= 500) {
    logError("request.unhandled_error", err, { requestId: req.requestId });
  }
  res.status(status).json({
    success: false,
    error: {
      code: isDuplicateKey
        ? "DUPLICATE_RESOURCE"
        : isConcurrencyConflict
          ? "CONCURRENT_MODIFICATION"
          : isMalformedJson
            ? "INVALID_JSON"
            : isCastError
              ? "INVALID_ID"
              : err.code || err.name || "INTERNAL_ERROR",
      message: isConcurrencyConflict
        ? "This record changed while you were editing it; reload and try again"
        : isDuplicateKey
          ? "A record with that unique value already exists"
          : isMalformedJson
            ? "Request body contains malformed JSON"
            : isCastError
              ? "Invalid identifier"
              : status === 500
                ? "An unexpected server error occurred"
                : err.message
    }
  });
}
