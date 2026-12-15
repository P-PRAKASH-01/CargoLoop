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
  const status = err.status
    || (err.name === "ValidationError" ? 400 : undefined)
    || (err.code === 11000 || isConcurrencyConflict ? 409 : 500);
  res.status(status).json({
    success: false,
    error: {
      code: err.code === 11000
        ? "DUPLICATE_RESOURCE"
        : isConcurrencyConflict
          ? "CONCURRENT_MODIFICATION"
          : err.code || err.name || "INTERNAL_ERROR",
      message: isConcurrencyConflict
        ? "This record changed while you were editing it; reload and try again"
        : status === 500
          ? "An unexpected server error occurred"
          : err.message
    }
  });
}
