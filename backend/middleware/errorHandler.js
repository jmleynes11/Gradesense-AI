function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error.name === "CastError") {
    return res.status(400).json({
      message: "An invalid record identifier was provided.",
      code: "INVALID_ID",
    });
  }

  if (error.name === "ValidationError") return res.status(400).json({
    message: "Invalid record data. Check the required fields and allowed values.", code: "VALIDATION_ERROR",
  });
  if (error.code === 11000) return res.status(409).json({
    message: "A record with these unique details already exists.", code: "DUPLICATE_RECORD",
  });
  if (error.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON request body.", code: "INVALID_JSON" });

  const status = error.status || (error.name === "MulterError" ? (error.code === "LIMIT_FILE_SIZE" ? 413 : 400) : 500);
  if (status >= 500 && !error.status) return res.status(500).json({ message: "Internal server error.", code: "INTERNAL_ERROR" });
  return res.status(status).json({
    message:
      error.code === "LIMIT_FILE_SIZE"
        ? "Uploaded file is too large."
        : error.message || "Request failed",
    code: error.code,
  });
}

module.exports = errorHandler;
