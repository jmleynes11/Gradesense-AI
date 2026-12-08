const path = require("path");
const multer = require("multer");

const allowedExtensions = new Set([".pdf", ".docx", ".pptx", ".txt"]);

const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, path.join(__dirname, "../uploads"));
  },
  filename(req, file, cb) {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");
    cb(null, `${Date.now()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  // Preserve the existing exclusive 10 MiB boundary with Multer's inclusive limit.
  limits: { fileSize: 10 * 1024 * 1024 - 1 },
  fileFilter(req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.has(ext)) {
      return cb(Object.assign(new Error("Unsupported upload type."), {
        status: 400,
        code: "UNSUPPORTED_FILE_TYPE",
      }));
    }
    return cb(null, true);
  },
});

module.exports = upload;
