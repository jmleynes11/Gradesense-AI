const express = require("express");
const { pdfReport, excelReport, downloadReport, gradebook, grades, gradeSubmission, gradeExport } = require("../controllers/reportController");
const { protect, authorize } = require("../middleware/authMiddleware");

const router = express.Router();

router.use(protect, authorize("teacher"));
router.get("/pdf", pdfReport);
router.get("/excel", excelReport);
router.get("/grades", grades);
router.get("/grades/submissions/:id", gradeSubmission);
router.get("/grades/:format", gradeExport);
router.get("/subjects/:subjectId/gradebook", gradebook);
router.get("/subjects/:subjectId/gradebook/export/:format", gradeExport);
router.get("/subjects/:subjectId/gradebook/students/:studentId", gradebook);
router.get("/subjects/:subjectId/gradebook/students/:studentId/export/:format", gradeExport);
router.get("/:id/download", downloadReport);

module.exports = router;
