# GradeSense AI top-down data flow diagram

This is a top-down Level 1 overview: external users are above six business processes, with logical data stores below. It preserves separate arrows for data inputs and returned results. Vertical placement does not indicate execution order or introduce parent/child process data flows.

The six processes cover access, academic administration/assessment preparation, submission evaluation, quiz games, results/reporting, and student notifications. External email and AI service exchanges are shown below their relevant processes. Duplicate stores supply academic, grading, and game availability records used to determine notifications. Repeated symbols are the same logical store or service.

Outputs: `gradesense-ai-top-down-dfd.png` and editable `gradesense-ai-top-down-dfd.svg`.

Regenerate from the repository root:

```powershell
node output/top-down-dfd/generate-top-down-dfd.cjs
./output/architecture/render-png.ps1 -InputSvg output/top-down-dfd/gradesense-ai-top-down-dfd.svg -OutputPng output/top-down-dfd/gradesense-ai-top-down-dfd.png
```

Sources: active route modules in `backend/routes/`, corresponding controllers/models, and the existing authentication, email, quiz-generation, grading, report, and notification services in `backend/services/`. This is a major-flow overview, not a depiction of deployment infrastructure.
