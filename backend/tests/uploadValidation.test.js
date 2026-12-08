const { test, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");
const upload = require("../middleware/uploadMiddleware");
const errorHandler = require("../middleware/errorHandler");

// Real HTTP, multipart parsing, route authorization and error serialization.
// Only database identity lookups are stubbed; no database or AI provider is used.
test("BUG-004 upload API and frontend regression", async (t) => {
  const teacher = { _id: "507f1f77bcf86cd799439011", role: "teacher", isActive: true };
  const userLookup = mock.method(User, "findById", async () => teacher);
  const revocationLookup = mock.method(RevokedToken, "exists", async () => null);
  const token = jwt.sign({ id: teacher._id, role: teacher.role, stage: "authenticated" }, process.env.JWT_SECRET || "dev_secret");
  const app = express();
  app.use("/api/ai", require("../routes/aiRoutes"));
  // Observe acceptance at the upload boundary without generating assessments.
  app.post("/upload-probe", upload.single("lessonFile"), async (req, res, next) => {
    try {
      const result = { name: req.file.originalname, size: req.file.size };
      await fs.unlink(req.file.path);
      res.json(result);
    } catch (error) { next(error); }
  });
  app.use(errorHandler);
  const uploadsDirectory = path.join(__dirname, "../uploads");
  const before = (await fs.readdir(uploadsDirectory)).sort();
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  function body(name, content = "Harmless lesson text") {
    const form = new FormData();
    form.append("lessonFile", new Blob([content], { type: "text/plain" }), name);
    return form;
  }
  async function post(url, form, authenticated = true) {
    const response = await fetch(base + url, { method: "POST", body: form,
      headers: authenticated ? { Authorization: `Bearer ${token}` } : {} });
    return { status: response.status, data: await response.json() };
  }
  try {
    await t.test("unsupported extensions return 400 validation JSON before generation", async () => {
      for (const name of ["lesson.exe", "lesson.pdf.exe", "lesson"]) {
        assert.deepEqual(await post("/api/ai/generate-quiz", body(name)), {
          status: 400, data: { message: "Unsupported upload type.", code: "UNSUPPORTED_FILE_TYPE" },
        });
      }
    });
    await t.test("authorization still precedes upload validation", async () => {
      assert.equal((await post("/api/ai/generate-quiz", body("lesson.exe"), false)).status, 401);
    });
    await t.test("PDF, DOCX, PPTX and TXT remain accepted, including uppercase extensions", async () => {
      for (const extension of ["pdf", "docx", "pptx", "txt", "PDF", "DOCX", "PPTX", "TXT"]) {
        const name = `bug-004-lesson.${extension}`;
        assert.deepEqual(await post("/upload-probe", body(name)), {
          status: 200, data: { name, size: 20 },
        });
      }
    });
    await t.test("10 MiB upload limit and 413 response remain unchanged", async () => {
      const limit = 10 * 1024 * 1024;
      const accepted = await post("/upload-probe", body("bug-004-limit.txt", Buffer.alloc(limit - 1, "a")));
      assert.equal(accepted.status, 200);
      assert.equal(accepted.data.size, limit - 1);
      for (const size of [limit, limit + 1]) {
        assert.deepEqual(await post("/upload-probe", body("bug-004-limit.txt", Buffer.alloc(size, "a"))), {
          status: 413, data: { message: "Uploaded file is too large.", code: "LIMIT_FILE_SIZE" },
        });
      }
    });
    await t.test("real client API renders the server error and allows file removal and retry", async () => {
      const apiSource = (await fs.readFile(path.join(__dirname, "../../client/src/services/api.js"), "utf8"))
        .replace(/import\.meta\.env/g, JSON.stringify({ VITE_API_URL: `${base}/api` }));
      const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => token } });
      const errors = mock.method(console, "error", () => {});
      try {
        const { api } = await import(`data:text/javascript;base64,${Buffer.from(apiSource).toString("base64")}`);
        const { transformWithOxc } = await import("../../client/node_modules/vite/dist/node/index.js");
        const source = (await fs.readFile(path.join(__dirname, "../../client/src/pages/teacher/AIGenerator.jsx"), "utf8"))
          .replace(/^import .*;\r?\n/gm, "").replace("export default function", "function");
        const compiled = (await transformWithOxc(source, "AIGenerator.jsx", { jsx: { runtime: "classic", pragma: "h" } })).code;
        const state = [];
        let index = 0, tree;
        const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
        const dependencies = {
          h, api, useAsyncData: () => ({ data: [{ _id: "subject", name: "Regression subject" }] }),
          useState(initial) {
            const id = index++;
            if (!(id in state)) state[id] = initial;
            return [state[id], (next) => { state[id] = typeof next === "function" ? next(state[id]) : next; }];
          },
          useRef(initial) { const id = index++; return state[id] || (state[id] = { current: initial }); },
        };
        for (const name of ["LoadingState", "Panel", "PageHeader", "StatusBadge", "Bot", "CheckCircle2", "FileText", "Loader2", "Sparkles", "Trash2", "UploadCloud"]) dependencies[name] = name;
        const AIGenerator = new Function(...Object.keys(dependencies), `${compiled}; return AIGenerator;`)(...Object.values(dependencies));
        const render = () => { index = 0; tree = AIGenerator(); };
        const nodes = (node = tree) => !node || typeof node !== "object" ? [] : [node, ...node.children.flatMap(nodes)];
        const find = (predicate) => nodes().find(predicate);
        const text = (node) => node && typeof node === "object" ? node.children.map(text).join("") : String(node ?? "");
        const button = () => find((node) => node.props.type === "submit");
        const selectFile = (file) => {
          find((node) => node.props.name === "lessonFile").props.onChange({ target: { files: [file] } }); render();
        };
        render();
        assert.equal(find((node) => node.props.name === "lessonFile").props.accept, ".pdf,.docx,.pptx,.txt");
        selectFile(new File(["Harmless lesson"], "lesson.exe", { type: "text/plain" }));
        const pending = find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
        render();
        assert.equal(button().props.disabled, true);
        await pending; render();
        assert.equal(text(find((node) => node.props.role === "alert")), "Unsupported upload type.");
        assert.match(find((node) => node.props.role === "alert").props.className, /text-red-700/);
        assert.equal(button().props.disabled, false);
        assert.equal(button().props["aria-busy"], false);
        assert.ok(!text(tree).includes("Uploaded Successfully"));
        assert.equal(errors.mock.calls[0].arguments[1].status, 400);
        assert.equal(errors.mock.calls[0].arguments[1].code, "UNSUPPORTED_FILE_TYPE");
        find((node) => node.type === "button" && text(node).includes("Remove")).props.onClick(); render();
        assert.ok(!text(tree).includes("lesson.exe"));
        selectFile(new File([""], "lesson.txt", { type: "text/plain" }));
        const retry = find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
        render();
        assert.equal(find((node) => node.props.role === "alert"), undefined);
        await retry; render();
        assert.equal(errors.mock.calls.at(-1).arguments[1].status, 422);
        assert.equal(text(find((node) => node.props.role === "alert")), "The uploaded TXT does not contain enough readable lesson text.");
        assert.equal(button().props.disabled, false);
      } finally {
        if (storage) Object.defineProperty(globalThis, "localStorage", storage);
        else delete globalThis.localStorage;
        errors.mock.restore();
      }
    });
    await t.test("rejected and oversized uploads leave no files behind", async () => {
      assert.deepEqual((await fs.readdir(uploadsDirectory)).sort(), before);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    userLookup.mock.restore();
    revocationLookup.mock.restore();
  }
});
