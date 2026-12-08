const express = require("express");
const { pdfReport, excelReport, downloadReport } = require("../controllers/reportController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect, authorize("teacher"));
router.get("/pdf", pdfReport);
router.get("/excel", excelReport);
router.get("/:id/download", downloadReport);

module.exports = router;
