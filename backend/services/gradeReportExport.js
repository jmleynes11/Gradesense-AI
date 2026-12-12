const ExcelJS = require("exceljs");
const PDFDocument = require("pdfkit");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { finished } = require("node:stream/promises");
const { gradeStatuses, gradeStudentName: studentName } = require("./gradeReportData");
const { reportDir, reportDate } = require("./reportService");

const gradeLabel = (status) => gradeStatuses[status];
const percentLabels = new Set(["Overall Subject Grade", "Percentage"]);

function resultStatus(result) {
  const label = gradeLabel(result.status);
  return result.contribution && result.latest._id !== result.contribution._id
    ? `${label} (attempt ${result.contribution.attemptNumber} used)` : label;
}

function assessmentValues(result, timeZone) {
  return [result.title, result.contribution?.earned, result.possible,
    result.contribution?.percentage, reportDate(result.latest?.submittedAt, timeZone), resultStatus(result)];
}

function gradeWorkbookData(data, { timeZone, individual, section }) {
  const breakdownOnly = section === "assessments";
  const subjectTitle = data.subjectReport ? "Subject Overall Grade Summary" : "Subject Gradebook";
  const title = breakdownOnly ? "Assessment Breakdown" : data.subject ? (individual ? "Student Subject Report" : subjectTitle) : "Grade Reports";
  const details = [`Teacher: ${data.teacher || "Teacher"}`, `Completion dates: ${timeZone}`];
  const resultHeaders = ["Assessment", "Earned Points", "Possible Points", "Percentage", "Completed", "Grading Status"];
  if (!data.subject) {
    const central = { name: "Grade Reports", headers: ["Student Name", "Subject", ...resultHeaders],
      rows: data.rows.map(({ student, subject, assessment }) => [studentName(student), subject.name, ...assessmentValues(assessment, timeZone)]) };
    return { title, details, excel: [central], pdf: [central] };
  }

  details.unshift(`Subject: ${data.subject.name}`);
  const totalHeaders = ["Total Earned Points", "Total Possible Points", "Overall Subject Grade", "Included", "Pending", "Unsubmitted", "Grading Status"];
  const totals = (row) => [row.totals.earned, row.totals.possible, row.totals.percentage,
    row.totals.graded, row.totals.pending, row.totals.unsubmitted, gradeLabel(row.totals.status)];
  const summary = { name: "Subject Grades", headers: ["Student Name", ...totalHeaders],
    rows: data.rows.map((row) => [studentName(row.student), ...totals(row)]) };
  if (individual) {
    const row = data.rows[0];
    details.push(`Student: ${studentName(row.student)}${row.student.studentNumber ? ` (${row.student.studentNumber})` : ""}`);
    const results = { name: "Assessment Results", headers: resultHeaders, rows: row.results.map((result) => assessmentValues(result, timeZone)) };
    const history = { name: "Attempt History", headers: ["Assessment", "Attempt", ...resultHeaders.slice(1), "Included"],
      rows: row.results.flatMap((result) => result.history.map((attempt) => [result.title, attempt.attemptNumber,
        attempt.earned, attempt.possible, attempt.percentage, reportDate(attempt.submittedAt, timeZone),
        gradeLabel(attempt.status), attempt._id === result.contribution?._id ? "Yes" : "No"])) };
    const tables = breakdownOnly ? [results, history] : [summary, results, history];
    return { title, details, excel: tables, pdf: tables };
  }

  const matrix = { name: "Subject Gradebook", headers: ["Student Name", ...data.assessments.map((assessment) => assessment.title), ...totalHeaders],
    percentColumn: data.assessments.length + 3,
    rows: data.rows.map((row) => [studentName(row.student), ...row.results.map((result) => {
      const score = result.contribution;
      return score ? `${score.earned}/${score.possible} · ${resultStatus(result)}` : resultStatus(result);
    }), ...totals(row)]) };
  const results = { name: "Assessment Results", headers: ["Student Name", ...resultHeaders],
    rows: data.rows.flatMap((row) => row.results.map((result) => [studentName(row.student), ...assessmentValues(result, timeZone)])) };
  if (breakdownOnly) return { title, details, excel: [results], pdf: [results] };
  const metrics = data.subjectReport ? [
    ["Total Enrolled Students", data.summary.students], ["Total Assessments", data.summary.assessments],
    ["Students with Completed Grading", data.summary.studentsWithCompletedGrading],
    ["Overall Subject Average", data.summary.average == null ? "No graded results" : `${data.summary.average.toFixed(2)}%`],
  ] : [];
  return { title, details, metrics, excel: [matrix, results], pdf: [summary, results] };
}

const isPercent = (table, index) => table.percentColumn === undefined ? percentLabels.has(table.headers[index]) : index === table.percentColumn;

function reportFile(extension) {
  const fileName = `grades-${randomUUID()}.${extension}`;
  return { fileName, filePath: path.join(reportDir(), fileName) };
}

async function buildGradeExcel(data) {
  const file = reportFile("xlsx");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "GradeSense AI";
  const info = workbook.addWorksheet("Report Information");
  info.getColumn(1).width = 80;
  info.getColumn(2).width = 24;
  info.addRow([data.title]).font = { bold: true, size: 16, color: { argb: "FFC94D00" } };
  data.details.forEach((detail) => info.addRow([detail]));
  data.metrics?.forEach((metric) => info.addRow(metric));
  for (const table of data.excel) {
    const sheet = workbook.addWorksheet(table.name, { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
    sheet.columns = table.headers.map((header) => ({ header, width: Math.min(40, Math.max(19, header.length + 5)) }));
    const header = sheet.getRow(1);
    header.height = 30;
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC94D00" } };
    header.alignment = { wrapText: true, vertical: "middle" };
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.headers.length } };
    for (const values of table.rows) {
      const row = sheet.addRow(values.map((value, index) => value == null ? "—" : isPercent(table, index) ? value / 100 : value));
      row.height = 32;
      row.alignment = { wrapText: true, vertical: "middle" };
      values.forEach((value, index) => {
        if (value != null && isPercent(table, index)) row.getCell(index + 1).numFmt = "0.00%";
      });
    }
  }
  try {
    await workbook.xlsx.writeFile(file.filePath);
    return file;
  } catch (error) {
    await fs.promises.rm(file.filePath, { force: true }).catch(() => {});
    throw error;
  }
}

async function buildGradePdf(data) {
  const file = reportFile("pdf");
  const margin = 30;
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin, info: { Title: data.title, Author: "GradeSense AI" } });
  const output = fs.createWriteStream(file.filePath);
  const complete = finished(output);
  doc.on("error", (error) => output.destroy(error));
  doc.pipe(output);
  try {
    const width = doc.page.width - 2 * margin;
    const fontPath = (file, fallback) => {
      const filename = path.join(process.env.WINDIR || "C:/Windows", "Fonts", file);
      return fs.existsSync(filename) ? filename : fallback;
    };
    const regular = fontPath("arial.ttf", "Helvetica");
    const boldFont = fontPath("arialbd.ttf", "Helvetica-Bold");
    for (const [tableIndex, table] of data.pdf.entries()) {
      const cellWidth = width / table.headers.length;
      let y = margin;
      function drawRow(values, height, color, bold = false) {
        doc.rect(margin, y, width, height).fill(color);
        doc.font(bold ? boldFont : regular).fontSize(9).fillColor(bold ? "#FFFFFF" : "#172033");
        values.forEach((value, index) => doc.text(value, margin + index * cellWidth + 5, y + 6,
          { width: cellWidth - 10, height: height - 11, ellipsis: true }));
        y += height;
      }
      function heading() {
        doc.font(boldFont).fontSize(18).fillColor("#172033").text(data.title, margin, margin);
        doc.font(regular).fontSize(9).text(data.details.join("  |  "), { width, height: 28, ellipsis: true });
        if (data.metrics?.length) doc.text(data.metrics.map(([label, value]) => `${label}: ${value}`).join("  |  "), { width });
        doc.moveDown().font(boldFont).fontSize(11).text(table.name, margin);
        y = doc.y + 8;
        drawRow(table.headers, 34, "#C94D00", true);
      }
      if (tableIndex) doc.addPage();
      heading();
      for (const [index, row] of table.rows.entries()) {
        const values = row.map((value, column) => value == null ? "—" : isPercent(table, column) ? `${value.toFixed(2)}%` : String(value));
        doc.font(regular).fontSize(9);
        const height = Math.min(260, Math.max(32, ...values.map((value) => doc.heightOfString(value, { width: cellWidth - 10 }) + 13)));
        if (y + height > doc.page.height - margin) { doc.addPage(); heading(); }
        drawRow(values, height, index % 2 ? "#F4F6F8" : "#FFFFFF");
      }
      if (!table.rows.length) doc.font(regular).fillColor("#526074").text("No records match this report.", margin, y + 12);
    }
    doc.end();
    await complete;
    return file;
  } catch (error) {
    output.destroy();
    await complete.catch(() => {});
    await fs.promises.rm(file.filePath, { force: true }).catch(() => {});
    throw error;
  }
}

module.exports = { gradeWorkbookData, buildGradePdf, buildGradeExcel };
