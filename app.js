import * as pdfjsLib from "./vendor/pdf.mjs";
import { PDFDocument } from "./vendor/pdf-lib.esm.min.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = "./vendor/pdf.worker.mjs";

const STORAGE_THEME_KEY = "mia_opentoolkit_sanitize_theme";

const dom = {
  themeSelect: document.getElementById("themeSelect"),
  btnMetadata: document.getElementById("btnMetadata"),
  btnAudit: document.getElementById("btnAudit"),
  fileInput: document.getElementById("fileInput"),
  btnChooseFile: document.getElementById("btnChooseFile"),
  dropzone: document.getElementById("dropzone"),
  fileInfo: document.getElementById("fileInfo"),
  modeBtns: Array.from(document.querySelectorAll(".mode-btn")),
  blurStrengthField: document.getElementById("blurStrengthField"),
  blurInput: document.getElementById("blurInput"),
  blurValue: document.getElementById("blurValue"),
  btnUndo: document.getElementById("btnUndo"),
  btnClearPage: document.getElementById("btnClearPage"),
  btnApplyAllPages: document.getElementById("btnApplyAllPages"),
  baseNameInput: document.getElementById("baseNameInput"),
  formatSelect: document.getElementById("formatSelect"),
  scaleField: document.getElementById("scaleField"),
  scaleSelect: document.getElementById("scaleSelect"),
  btnExport: document.getElementById("btnExport"),
  statusText: document.getElementById("statusText"),
  progressBar: document.getElementById("progressBar"),
  btnPrevPage: document.getElementById("btnPrevPage"),
  metaPage: document.getElementById("metaPage"),
  btnNextPage: document.getElementById("btnNextPage"),
  emptyBox: document.getElementById("emptyBox"),
  editorCanvas: document.getElementById("editorCanvas"),
  btnClearLog: document.getElementById("btnClearLog"),
  logOutput: document.getElementById("logOutput"),
  metaDialog: document.getElementById("metaDialog"),
  metaList: document.getElementById("metaList"),
  btnCloseMeta: document.getElementById("btnCloseMeta"),
  auditDialog: document.getElementById("auditDialog"),
  btnCloseAudit: document.getElementById("btnCloseAudit"),
  resourceList: document.getElementById("resourceList")
};

const state = {
  theme: "auto",
  file: null,
  sourceType: null,
  pdfDoc: null,
  imageBitmap: null,
  totalPages: 0,
  currentPage: 1,
  brushMode: "black",
  blurSize: 16,
  redactions: new Map(),
  basePreviewCanvas: document.createElement("canvas"),
  isDrawing: false,
  dragStart: null,
  dragCurrent: null,
  detectedMetadata: [],
  isExporting: false
};

function setStatus(msg) {
  dom.statusText.textContent = msg;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function appendLog(message, level = "info") {
  const row = document.createElement("div");
  row.className = `log-row log-${level}`;

  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = new Date().toLocaleTimeString([], { hour12: false });

  const text = document.createElement("span");
  text.textContent = message;

  row.append(time, text);
  dom.logOutput.appendChild(row);
}

function sanitizeBaseName(name) {
  const cleaned = (name || "")
    .replace(/\.(pdf|png|jpe?g|webp)$/i, "")
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, "_")
    .trim();
  return cleaned ? `${cleaned}-sanitized` : "document-sanitized";
}

function isSupportedFile(file) {
  if (!file) return false;
  return (
    file.type === "application/pdf" ||
    /^image\/(png|jpeg|webp)$/.test(file.type) ||
    /\.(pdf|png|jpe?g|webp)$/i.test(file.name)
  );
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function canvasToBlob(canvas, mimeType, quality = 0.92) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Canvas image encoding failed."))),
      mimeType,
      mimeType !== "image/png" ? quality : undefined
    );
  });
}

function yieldFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function applyTheme(theme) {
  const valid = ["auto", "dark", "light"].includes(theme) ? theme : "auto";
  state.theme = valid;
  document.documentElement.dataset.theme = valid;
  dom.themeSelect.value = valid;
  try {
    localStorage.setItem(STORAGE_THEME_KEY, valid);
  } catch (_) {
    // Optional storage
  }
}

function applyPixelation(ctx, sourceCanvas, rx, ry, rw, rh, blockSize) {
  const x = Math.max(0, Math.floor(rx));
  const y = Math.max(0, Math.floor(ry));
  const w = Math.min(sourceCanvas.width - x, Math.ceil(rw));
  const h = Math.min(sourceCanvas.height - y, Math.ceil(rh));
  if (w <= 0 || h <= 0) return;

  const scaleFactor = Math.max(2, blockSize);
  const tinyW = Math.max(1, Math.floor(w / scaleFactor));
  const tinyH = Math.max(1, Math.floor(h / scaleFactor));

  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = tinyW;
  tempCanvas.height = tinyH;
  const tCtx = tempCanvas.getContext("2d");
  tCtx.imageSmoothingEnabled = false;
  tCtx.drawImage(sourceCanvas, x, y, w, h, 0, 0, tinyW, tinyH);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tempCanvas, 0, 0, tinyW, tinyH, x, y, w, h);
  ctx.restore();

  tempCanvas.width = 0;
  tempCanvas.height = 0;
}

function drawRedactionRect(ctx, sourceCanvas, rect, targetW, targetH, showGuide = false) {
  const rx = rect.x * targetW;
  const ry = rect.y * targetH;
  const rw = rect.w * targetW;
  const rh = rect.h * targetH;

  if (rect.mode === "blur") {
    const scaledBlock = Math.max(6, Math.round((rect.blurSize / 800) * Math.max(targetW, targetH)));
    applyPixelation(ctx, sourceCanvas, rx, ry, rw, rh, scaledBlock);
  } else {
    ctx.fillStyle = rect.mode === "white" ? "#ffffff" : "#000000";
    ctx.fillRect(rx, ry, rw, rh);
  }

  if (showGuide) {
    ctx.save();
    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }
}

function renderEditorView() {
  const canvas = dom.editorCanvas;
  const base = state.basePreviewCanvas;
  if (!base.width || !base.height) return;

  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0);

  const pageRects = state.redactions.get(state.currentPage) || [];
  for (const rect of pageRects) {
    drawRedactionRect(ctx, base, rect, canvas.width, canvas.height, true);
  }

  if (state.isDrawing && state.dragStart && state.dragCurrent) {
    const x = Math.min(state.dragStart.x, state.dragCurrent.x);
    const y = Math.min(state.dragStart.y, state.dragCurrent.y);
    const w = Math.abs(state.dragCurrent.x - state.dragStart.x);
    const h = Math.abs(state.dragCurrent.y - state.dragStart.y);
    drawRedactionRect(
      ctx,
      base,
      { x, y, w, h, mode: state.brushMode, blurSize: state.blurSize },
      canvas.width,
      canvas.height,
      true
    );
  }

  updateToolbarState();
}

function updateToolbarState() {
  const hasDoc = Boolean(state.sourceType);
  const pageRects = state.redactions.get(state.currentPage) || [];
  const totalBoxes = Array.from(state.redactions.values()).reduce((sum, arr) => sum + arr.length, 0);

  dom.btnUndo.disabled = !hasDoc || pageRects.length === 0 || state.isExporting;
  dom.btnClearPage.disabled = !hasDoc || pageRects.length === 0 || state.isExporting;
  dom.btnApplyAllPages.classList.toggle("hidden", state.totalPages <= 1);
  dom.btnApplyAllPages.disabled = !hasDoc || pageRects.length === 0 || state.isExporting;

  dom.btnPrevPage.disabled = !hasDoc || state.currentPage <= 1 || state.isExporting;
  dom.btnNextPage.disabled = !hasDoc || state.currentPage >= state.totalPages || state.isExporting;
  dom.metaPage.textContent = hasDoc
    ? `Page ${state.currentPage}/${state.totalPages} · ${totalBoxes} ${totalBoxes === 1 ? "box" : "boxes"}`
    : "No File";

  dom.btnExport.disabled = !hasDoc || state.isExporting;
  dom.btnMetadata.disabled = !hasDoc;
  dom.scaleField.classList.toggle("hidden", state.sourceType === "image");
}

async function renderPageToBasePreview(pageNum) {
  const base = state.basePreviewCanvas;
  const ctx = base.getContext("2d", { alpha: false });

  if (state.sourceType === "pdf" && state.pdfDoc) {
    const page = await state.pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.5 });
    base.width = Math.ceil(viewport.width);
    base.height = Math.ceil(viewport.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, base.width, base.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();
  } else if (state.sourceType === "image" && state.imageBitmap) {
    base.width = state.imageBitmap.width;
    base.height = state.imageBitmap.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, base.width, base.height);
    ctx.drawImage(state.imageBitmap, 0, 0);
  }

  dom.emptyBox.classList.add("hidden");
  dom.editorCanvas.classList.remove("hidden");
  renderEditorView();
}

async function extractPdfMetadata(pdfDoc) {
  const items = [];
  try {
    const meta = await pdfDoc.getMetadata();
    if (meta?.info) {
      for (const [key, val] of Object.entries(meta.info)) {
        if (val !== null && val !== undefined && String(val).trim() !== "") {
          items.push(`${key}: ${val}`);
        }
      }
    }
    if (meta?.metadata) {
      const rawXmp = meta.metadata.getAll();
      for (const [key, val] of Object.entries(rawXmp)) {
        items.push(`XMP.${key}: ${val}`);
      }
    }
  } catch (_) {
    // Ignore metadata parsing edge cases
  }
  return items;
}

async function cleanupDocument() {
  if (state.pdfDoc) {
    try {
      await state.pdfDoc.destroy();
    } catch (_) {
      // Ignore cleanup error
    }
    state.pdfDoc = null;
  }
  if (state.imageBitmap) {
    state.imageBitmap.close();
    state.imageBitmap = null;
  }
  state.basePreviewCanvas.width = 0;
  state.basePreviewCanvas.height = 0;
  dom.editorCanvas.width = 0;
  dom.editorCanvas.height = 0;
  dom.editorCanvas.classList.add("hidden");
  dom.emptyBox.classList.remove("hidden");

  state.sourceType = null;
  state.totalPages = 0;
  state.currentPage = 1;
  state.redactions.clear();
  state.detectedMetadata = [];
}

async function handleFileSelected(file) {
  await cleanupDocument();
  dom.progressBar.style.width = "0%";
  state.file = file;

  if (!file) {
    dom.fileInfo.textContent = "Local memory only · Zero server upload";
    updateToolbarState();
    setStatus("Waiting for a PDF or image...");
    return;
  }

  dom.fileInfo.textContent = `${file.name} (${formatBytes(file.size)})`;
  setStatus("Loading into local memory...");
  appendLog(`Loaded "${file.name}" (${formatBytes(file.size)}).`, "info");

  try {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);

    if (isPdf) {
      const buffer = await file.arrayBuffer();
      const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
      state.pdfDoc = await task.promise;
      state.sourceType = "pdf";
      state.totalPages = state.pdfDoc.numPages;
      state.currentPage = 1;
      state.detectedMetadata = await extractPdfMetadata(state.pdfDoc);
      dom.formatSelect.value = "application/pdf";

      appendLog(
        `PDF loaded (${state.totalPages} ${state.totalPages === 1 ? "page" : "pages"}). Found ${state.detectedMetadata.length} metadata fields to strip.`,
        "ok"
      );
    } else {
      state.imageBitmap = await createImageBitmap(file);
      state.sourceType = "image";
      state.totalPages = 1;
      state.currentPage = 1;
      state.detectedMetadata = [
        `Original MIME: ${file.type || "image"}`,
        `Dimensions: ${state.imageBitmap.width}x${state.imageBitmap.height} px`,
        "Embedded EXIF / GPS / Camera tags: Will be stripped via Canvas pixel re-encoding"
      ];
      dom.formatSelect.value = "image/png";
      appendLog(
        `Image loaded (${state.imageBitmap.width}x${state.imageBitmap.height} px). Ready for destructive pixel redaction.`,
        "ok"
      );
    }

    await renderPageToBasePreview(1);
    setStatus("Draw boxes over sensitive areas, then click Sanitize & Download.");
  } catch (err) {
    const isPwd = err?.name === "PasswordException";
    const msg = isPwd ? "This PDF is password-protected." : err?.message || "Failed to open file.";
    setStatus(`Error: ${msg}`);
    appendLog(`Load error: ${msg}`, "error");
    await cleanupDocument();
    updateToolbarState();
  }
}

async function renderSanitizedHighResCanvas(pageNum, scale) {
  const outCanvas = document.createElement("canvas");
  const ctx = outCanvas.getContext("2d", { alpha: false });

  if (state.sourceType === "pdf" && state.pdfDoc) {
    const page = await state.pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale });
    outCanvas.width = Math.ceil(viewport.width);
    outCanvas.height = Math.ceil(viewport.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    page.cleanup();
  } else if (state.sourceType === "image" && state.imageBitmap) {
    outCanvas.width = state.imageBitmap.width;
    outCanvas.height = state.imageBitmap.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    ctx.drawImage(state.imageBitmap, 0, 0);
  }

  const cleanSource = document.createElement("canvas");
  cleanSource.width = outCanvas.width;
  cleanSource.height = outCanvas.height;
  cleanSource.getContext("2d").drawImage(outCanvas, 0, 0);

  const pageRects = state.redactions.get(pageNum) || [];
  for (const rect of pageRects) {
    drawRedactionRect(ctx, cleanSource, rect, outCanvas.width, outCanvas.height, false);
  }

  cleanSource.width = 0;
  cleanSource.height = 0;
  return outCanvas;
}

async function runSanitizeExport() {
  if (!state.sourceType || state.isExporting) return;

  state.isExporting = true;
  updateToolbarState();
  dom.progressBar.style.width = "0%";

  const mimeType = dom.formatSelect.value;
  const ext = dom.formatSelect.selectedOptions[0].dataset.ext;
  const scale = Number.parseFloat(dom.scaleSelect.value) || 2;
  const baseName = sanitizeBaseName(dom.baseNameInput.value.trim() || state.file.name);
  const startTime = performance.now();

  try {
    appendLog(`Starting destructive sanitization -> ${ext.toUpperCase()}...`, "info");

    if (mimeType === "application/pdf") {
      const cleanPdf = await PDFDocument.create();
      cleanPdf.setTitle("");
      cleanPdf.setAuthor("");
      cleanPdf.setSubject("");
      cleanPdf.setKeywords([]);
      cleanPdf.setProducer("MIA OpenToolkit DOC-SANITIZE");
      cleanPdf.setCreator("");

      for (let p = 1; p <= state.totalPages; p++) {
        setStatus(`Flattening & sanitizing page ${p} of ${state.totalPages}...`);
        await yieldFrame();

        const pageCanvas = await renderSanitizedHighResCanvas(p, scale);
        const pngBlob = await canvasToBlob(pageCanvas, "image/png");
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const embeddedImg = await cleanPdf.embedPng(pngBytes);

        const pdfPage = cleanPdf.addPage([pageCanvas.width, pageCanvas.height]);
        pdfPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: pageCanvas.width,
          height: pageCanvas.height
        });

        pageCanvas.width = 0;
        pageCanvas.height = 0;
        dom.progressBar.style.width = `${Math.round((p / state.totalPages) * 100)}%`;
      }

      const pdfBytes = await cleanPdf.save();
      const outBlob = new Blob([pdfBytes], { type: "application/pdf" });
      const outName = `${baseName}.pdf`;
      triggerDownload(outBlob, outName);

      const sec = ((performance.now() - startTime) / 1000).toFixed(2);
      setStatus(`Done: ${outName} downloaded (${formatBytes(outBlob.size)}).`);
      appendLog(`Exported clean flattened PDF "${outName}" in ${sec}s. Text layer & metadata destroyed.`, "ok");
    } else {
      const padWidth = String(state.totalPages).length;
      for (let p = 1; p <= state.totalPages; p++) {
        setStatus(`Sanitizing page ${p} of ${state.totalPages}...`);
        await yieldFrame();

        const pageCanvas = await renderSanitizedHighResCanvas(p, scale);
        const imgBlob = await canvasToBlob(pageCanvas, mimeType, 0.92);
        const suffix = state.totalPages > 1 ? `-pag-${String(p).padStart(padWidth, "0")}` : "";
        const outName = `${baseName}${suffix}.${ext}`;
        triggerDownload(imgBlob, outName);

        pageCanvas.width = 0;
        pageCanvas.height = 0;
        dom.progressBar.style.width = `${Math.round((p / state.totalPages) * 100)}%`;
      }

      const sec = ((performance.now() - startTime) / 1000).toFixed(2);
      setStatus("Done: Clean image(s) downloaded without EXIF metadata.");
      appendLog(`Completed clean image export in ${sec}s.`, "ok");
    }
  } catch (err) {
    const msg = err?.message || "Sanitization failed.";
    setStatus(`Error: ${msg}`);
    appendLog(`Export error: ${msg}`, "error");
  } finally {
    state.isExporting = false;
    updateToolbarState();
  }
}

function getNormalizedCoords(e) {
  const rect = dom.editorCanvas.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
  return { x, y };
}

function bindEvents() {
  dom.themeSelect.addEventListener("change", () => applyTheme(dom.themeSelect.value));

  dom.modeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      dom.modeBtns.forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      state.brushMode = btn.dataset.mode;
      dom.blurStrengthField.classList.toggle("hidden", state.brushMode !== "blur");
    });
  });

  dom.blurInput.addEventListener("input", () => {
    state.blurSize = Number(dom.blurInput.value);
    dom.blurValue.textContent = String(state.blurSize);
  });

  dom.btnChooseFile.addEventListener("click", () => {
    if (!state.isExporting) dom.fileInput.click();
  });

  dom.fileInput.addEventListener("change", () => {
    handleFileSelected(dom.fileInput.files?.[0] || null);
  });

  const blockDefault = (e) => e.preventDefault();
  window.addEventListener("dragover", blockDefault);
  window.addEventListener("drop", blockDefault);

  ["dragenter", "dragover"].forEach((ev) => {
    dom.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!state.isExporting) dom.dropzone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((ev) => {
    dom.dropzone.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.dropzone.classList.remove("is-dragover");
    });
  });

  dom.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dom.dropzone.classList.remove("is-dragover");
    if (state.isExporting) return;

    const file = e.dataTransfer?.files?.[0];
    if (isSupportedFile(file)) {
      const dt = new DataTransfer();
      dt.items.add(file);
      dom.fileInput.files = dt.files;
      handleFileSelected(file);
    } else {
      setStatus("Unsupported file: choose PDF, PNG, JPG, or WebP.");
      appendLog("Rejected file: unsupported format.", "error");
    }
  });

  dom.editorCanvas.addEventListener("pointerdown", (e) => {
    if (!state.sourceType || state.isExporting) return;
    dom.editorCanvas.setPointerCapture(e.pointerId);
    state.isDrawing = true;
    const coords = getNormalizedCoords(e);
    state.dragStart = coords;
    state.dragCurrent = coords;
  });

  dom.editorCanvas.addEventListener("pointermove", (e) => {
    if (!state.isDrawing) return;
    state.dragCurrent = getNormalizedCoords(e);
    renderEditorView();
  });

  const finishDrawing = (e) => {
    if (!state.isDrawing) return;
    state.isDrawing = false;
    if (dom.editorCanvas.hasPointerCapture(e.pointerId)) {
      dom.editorCanvas.releasePointerCapture(e.pointerId);
    }

    const x = Math.min(state.dragStart.x, state.dragCurrent.x);
    const y = Math.min(state.dragStart.y, state.dragCurrent.y);
    const w = Math.abs(state.dragCurrent.x - state.dragStart.x);
    const h = Math.abs(state.dragCurrent.y - state.dragStart.y);

    state.dragStart = null;
    state.dragCurrent = null;

    if (w > 0.008 && h > 0.008) {
      const list = state.redactions.get(state.currentPage) || [];
      list.push({ x, y, w, h, mode: state.brushMode, blurSize: state.blurSize });
      state.redactions.set(state.currentPage, list);
      appendLog(`Added ${state.brushMode} redaction on page ${state.currentPage}.`, "info");
    }

    renderEditorView();
  };

  dom.editorCanvas.addEventListener("pointerup", finishDrawing);
  dom.editorCanvas.addEventListener("pointercancel", finishDrawing);

  dom.btnUndo.addEventListener("click", () => {
    const list = state.redactions.get(state.currentPage);
    if (list && list.length > 0) {
      list.pop();
      renderEditorView();
    }
  });

  dom.btnClearPage.addEventListener("click", () => {
    state.redactions.delete(state.currentPage);
    renderEditorView();
    appendLog(`Cleared redactions on page ${state.currentPage}.`, "warn");
  });

  dom.btnApplyAllPages.addEventListener("click", () => {
    const currentList = state.redactions.get(state.currentPage) || [];
    if (!currentList.length || state.totalPages <= 1) return;
    for (let p = 1; p <= state.totalPages; p++) {
      state.redactions.set(p, currentList.map((r) => ({ ...r })));
    }
    updateToolbarState();
    appendLog(`Copied ${currentList.length} redaction box(es) to all ${state.totalPages} pages.`, "ok");
  });

  dom.btnPrevPage.addEventListener("click", async () => {
    if (state.currentPage > 1) {
      state.currentPage -= 1;
      await renderPageToBasePreview(state.currentPage);
    }
  });

  dom.btnNextPage.addEventListener("click", async () => {
    if (state.currentPage < state.totalPages) {
      state.currentPage += 1;
      await renderPageToBasePreview(state.currentPage);
    }
  });

  dom.btnExport.addEventListener("click", runSanitizeExport);

  dom.btnClearLog.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dom.logOutput.textContent = "";
    appendLog("Log cleared.", "info");
  });

  dom.btnMetadata.addEventListener("click", () => {
    dom.metaList.textContent = "";
    if (!state.detectedMetadata.length) {
      const row = document.createElement("div");
      row.className = "audit-row";
      row.textContent = "No readable metadata tags found (output will still be freshly encoded).";
      dom.metaList.appendChild(row);
    } else {
      state.detectedMetadata.forEach((item) => {
        const row = document.createElement("div");
        row.className = "audit-row";
        row.textContent = item;
        dom.metaList.appendChild(row);
      });
    }
    dom.metaDialog.showModal();
  });

  dom.btnCloseMeta.addEventListener("click", () => dom.metaDialog.close());

  dom.btnAudit.addEventListener("click", () => {
    dom.resourceList.textContent = "";
    const entries = performance.getEntriesByType("resource");
    if (!entries.length) {
      const row = document.createElement("div");
      row.className = "audit-row";
      row.textContent = "No resource entries recorded yet.";
      dom.resourceList.appendChild(row);
    } else {
      entries.forEach((entry) => {
        const row = document.createElement("div");
        row.className = "audit-row";
        const tag = entry.name.startsWith(location.origin) ? "[SAME-ORIGIN]" : "[EXTERNAL]";
        row.textContent = `${tag} ${entry.name}`;
        dom.resourceList.appendChild(row);
      });
    }
    dom.auditDialog.showModal();
  });

  dom.btnCloseAudit.addEventListener("click", () => dom.auditDialog.close());
}

function init() {
  let savedTheme = "auto";
  try {
    savedTheme = localStorage.getItem(STORAGE_THEME_KEY) || "auto";
  } catch (_) {
    // Ignore storage restriction
  }

  applyTheme(savedTheme);
  updateToolbarState();
  bindEvents();
  appendLog("MIA · OpenToolkit / DOC-SANITIZE ready. Waiting for a PDF or image.", "info");
}

init();
