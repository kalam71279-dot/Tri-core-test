const API_BASE = "";

const langSelect = document.getElementById("language-select");
const themeSelect = document.getElementById("theme-select");
const cellsContainer = document.getElementById("cells-container");
const cellTemplate = document.getElementById("code-cell-template");
const compilerDetailsTemplate = document.getElementById("compiler-details-template");
const firstCell = cellsContainer.querySelector(".notebook-cell");
const editor = firstCell.querySelector(".code-editor");
const highlightLayer = firstCell.querySelector(".highlight-layer");
const highlightCode = firstCell.querySelector(".highlight-code");
const acPopup = firstCell.querySelector(".autocomplete-popup");
const lineNumbers = firstCell.querySelector(".line-numbers");
const cursorPos = firstCell.querySelector(".cursor-pos");
const draftStatus = document.getElementById("draft-status");
const projectNameInput = document.getElementById("project-name");
const projectFileList = document.getElementById("project-file-list");
const fileManager = document.querySelector(".file-manager");
const fileManagerPanel = document.getElementById("file-manager-panel");
const fileActivityRail = document.querySelector(".file-activity-rail");
const filesActivityButton = document.querySelector('[data-activity-action="files"]');
const LANGUAGE_OPTIONS = new Set(["c", "cpp", "java"]);
const LANGUAGE_EXTENSIONS = { c: ".c", cpp: ".cpp", java: ".java" };
const requestedLanguage = new URLSearchParams(window.location.search).get("language");
const notebookUrlParams = new URLSearchParams(window.location.search);
let requestedNotebookId = notebookUrlParams.get("notebookId");
const isNewNotebook = notebookUrlParams.get("new") === "1";
const THEME_STORAGE_KEY = "tri-core-theme-v1";

function setTheme(theme, persist = true) {
  const selectedTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = selectedTheme;
  themeSelect.value = selectedTheme;
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, selectedTheme);
    } catch (error) {
      // Keep the selected theme for this page even when storage is unavailable.
    }
  }
}

let savedTheme = "dark";
try {
  savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || "dark";
} catch (error) {
  // Storage may be disabled by browser policy; use the default dark theme.
}
setTheme(savedTheme, false);
themeSelect.addEventListener("change", () => setTheme(themeSelect.value));

let acMatches = [];
let acIndex = 0;
const DRAFT_STORAGE_KEY = "tri-core-notebook-draft-v1";
const ACTIVE_LANGUAGE_KEY = "tri-core-active-language-v1";
const languageDraftKey = (language) => requestedNotebookId
  ? `${DRAFT_STORAGE_KEY}-notebook-${requestedNotebookId}-${language}`
  : `${DRAFT_STORAGE_KEY}-${language}`;
let saveDraftTimer = null;
let cellCounter = 1;
let activeLanguage = langSelect.value;
let activeEditor = editor;
const cellRuntime = new WeakMap();
let cloudSaveQueue = Promise.resolve();

function setFileManagerExpanded(expanded) {
  fileManager.classList.toggle("is-expanded", expanded);
  document.querySelector(".workspace").classList.toggle("file-manager-expanded", expanded);
  fileManagerPanel.inert = !expanded;
  filesActivityButton.setAttribute("aria-expanded", String(expanded));
}

setFileManagerExpanded(false);
fileManager.addEventListener("pointerenter", (event) => {
  if (event.pointerType !== "touch") setFileManagerExpanded(true);
});
fileManager.addEventListener("pointerleave", (event) => {
  if (event.pointerType === "touch") return;
  if (!fileManagerPanel.contains(document.activeElement)) setFileManagerExpanded(false);
});
document.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch" && !fileManager.contains(event.target)) {
    setFileManagerExpanded(false);
  }
});
fileManager.addEventListener("focusin", (event) => {
  if (fileManagerPanel.contains(event.target)) setFileManagerExpanded(true);
});
fileManager.addEventListener("focusout", () => {
  window.setTimeout(() => {
    if (!fileManager.contains(document.activeElement) && !fileManager.matches(":hover")) {
      setFileManagerExpanded(false);
    }
  }, 0);
});

fileActivityRail.addEventListener("click", (event) => {
  const button = event.target.closest("[data-activity-action]");
  if (!button) return;
  const action = button.dataset.activityAction;
  if (action === "files") {
    setFileManagerExpanded(true);
  } else if (action === "new-file") {
    addCodeCell();
  } else if (action === "editor") {
    activeEditor.focus();
    activeEditor.closest(".notebook-cell")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (action === "project") {
    setFileManagerExpanded(true);
    projectNameInput.focus();
    projectNameInput.select();
  } else if (action === "download") {
    downloadProjectFolder();
  }
});

fileManager.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && fileManager.classList.contains("is-expanded")) {
    setFileManagerExpanded(false);
    filesActivityButton.focus();
  }
});

function activeFileNameLabel() {
  return activeEditor.closest(".notebook-cell")?.querySelector(".cell-file-name");
}

function normalizedFilename(value = activeFileNameLabel()?.textContent) {
  const extension = LANGUAGE_EXTENSIONS[langSelect.value] || ".txt";
  let name = String(value).trim();
  name = name.replace(/\.(c|cpp|java)$/i, "");
  name = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/[. ]+$/g, "").trim();
  return { name: name || "untitled", extension };
}

function normalizedProjectName(value = projectNameInput.value) {
  const name = String(value).trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/[. ]+$/g, "");
  return name || "untitled_project";
}

function defaultSourceFilename(index = 1) {
  const base = langSelect.value === "java" ? (index === 1 ? "Main" : `File${index}`) : (index === 1 ? "main" : `file${index}`);
  return `${base}${LANGUAGE_EXTENSIONS[langSelect.value] || ".txt"}`;
}

function normalizeSourceFilename(value, index = 1) {
  const extension = LANGUAGE_EXTENSIONS[langSelect.value] || ".txt";
  let stem = String(value || "").trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/[. ]+$/g, "");
  stem = stem.replace(/\.(c|cpp|java)$/i, "").replace(/\.[^.]+$/, "");
  const fallback = langSelect.value === "java" ? (index === 1 ? "Main" : `File${index}`) : (index === 1 ? "main" : `file${index}`);
  return `${stem || fallback}${extension}`;
}

function updateCellFilename(cell, value, shouldSave = true) {
  const cellIndex = [...cellsContainer.querySelectorAll(".notebook-cell")].indexOf(cell) + 1;
  const safeName = normalizeSourceFilename(value, Math.max(cellIndex, 1));
  cell.dataset.fileName = safeName;
  const title = cell.querySelector(".cell-file-name");
  if (title) title.textContent = safeName;
  renderFileList();
  if (shouldSave) saveDraft(activeLanguage);
}

function renderFileList() {
  if (!projectFileList) return;
  const cells = [...cellsContainer.querySelectorAll(".notebook-cell")];
  projectFileList.replaceChildren();
  cells.forEach((cell, index) => {
    const row = document.createElement("div");
    row.className = "project-file-row";
    row.dataset.cellId = cell.dataset.cellId;
    row.setAttribute("role", "listitem");
    row.classList.toggle("active", cell === activeEditor.closest(".notebook-cell"));

    const fileName = cell.dataset.fileName || defaultSourceFilename(index + 1);
    const openButton = document.createElement("button");
    openButton.className = "project-file-open";
    openButton.type = "button";
    openButton.dataset.fileAction = "open";
    openButton.title = `Open ${fileName}`;
    openButton.textContent = fileName;

    const renameButton = document.createElement("button");
    renameButton.className = "project-file-action";
    renameButton.type = "button";
    renameButton.dataset.fileAction = "rename";
    renameButton.title = "Rename file";
    renameButton.setAttribute("aria-label", `Rename ${fileName}`);
    renameButton.textContent = "✎";

    const downloadButton = document.createElement("button");
    downloadButton.className = "project-file-action";
    downloadButton.type = "button";
    downloadButton.dataset.fileAction = "download";
    downloadButton.title = "Download file";
    downloadButton.setAttribute("aria-label", `Download ${fileName}`);
    downloadButton.textContent = "↓";

    const removeButton = document.createElement("button");
    removeButton.className = "project-file-action remove";
    removeButton.type = "button";
    removeButton.dataset.fileAction = "delete";
    removeButton.title = "Delete file";
    removeButton.setAttribute("aria-label", `Delete ${fileName}`);
    removeButton.textContent = "×";

    row.append(openButton, renameButton, downloadButton, removeButton);
    projectFileList.appendChild(row);
  });
}

function getCellRuntime(cell) {
  if (!cellRuntime.has(cell)) {
    cellRuntime.set(cell, { stdinBuffer: "", currentProgramOutput: "", inputEchoes: [], executions: 0, compilerData: null });
  }
  return cellRuntime.get(cell);
}

async function persistDraft(language = langSelect.value) {
  const cells = [...cellsContainer.querySelectorAll(".notebook-cell")];
  const sources = cells.map((cell) => cell.querySelector(".code-editor").value);
  const fileNames = cells.map((cell, index) => cell.dataset.fileName || defaultSourceFilename(index + 1));
  const projectName = normalizedProjectName();
  const activeCell = activeEditor?.closest(".notebook-cell");
  const activeCellIndex = Math.max(0, cells.indexOf(activeCell));
  const results = cells.map((cell) => {
    const runtime = getCellRuntime(cell);
    return {
      executions: runtime.executions,
      output: runtime.currentProgramOutput,
      compilerData: runtime.compilerData,
      stdinBuffer: runtime.stdinBuffer,
      inputEchoes: runtime.inputEchoes,
    };
  });
  const document = {
    language,
    sources,
    fileNames,
    projectName,
    activeCellIndex,
    results,
    modifiedAt: Date.now(),
    notebookId: requestedNotebookId,
  };
  try {
    localStorage.setItem(languageDraftKey(language), JSON.stringify(document));
    if (!requestedNotebookId) {
      localStorage.setItem(ACTIVE_LANGUAGE_KEY, language);
    }
    draftStatus.textContent = "Saving to your account…";
  } catch (err) {
    draftStatus.textContent = "Local notebook cache is unavailable";
  }
  if (!requestedNotebookId || !window.TRI_CORE_USER || !window.TRI_CORE_SUPABASE_CLIENT) return;
  const client = window.TRI_CORE_SUPABASE_CLIENT;
  const userId = window.TRI_CORE_USER.id;
  cloudSaveQueue = cloudSaveQueue.then(async () => {
    const { error } = await client.from("notebooks").upsert({
      id: requestedNotebookId,
      user_id: userId,
      document,
      modified_at: new Date(document.modifiedAt).toISOString(),
    }, { onConflict: "id" });
    if (error) throw error;
    draftStatus.textContent = "Saved to your account";
    try {
      const notebookChannel = new BroadcastChannel("tri-core-notebooks");
      notebookChannel.postMessage({ type: "notebook-saved", notebookId: requestedNotebookId, modifiedAt: document.modifiedAt });
      notebookChannel.close();
    } catch (error) {
      // BroadcastChannel is optional; normal dashboard loading still reads Supabase.
    }
  }).catch((error) => {
    draftStatus.textContent = `Cloud save failed: ${error.message}`;
  });
  await cloudSaveQueue;
}

async function flushPendingDraft() {
  window.clearTimeout(saveDraftTimer);
  saveDraftTimer = null;
  await persistDraft(activeLanguage);
}

function saveDraft(language = langSelect.value) {
  window.clearTimeout(saveDraftTimer);
  saveDraftTimer = window.setTimeout(() => {
    saveDraftTimer = null;
    persistDraft(language);
  }, 150);
}

window.addEventListener("pagehide", () => { flushPendingDraft(); });
window.addEventListener("beforeunload", () => { flushPendingDraft(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushPendingDraft();
});

// Wait for the final debounced edit to reach Supabase before returning to the dashboard.
document.addEventListener("click", (event) => {
  const link = event.target.closest('a[href="dashboard.html"]');
  if (!link) return;
  event.preventDefault();
  flushPendingDraft().finally(() => {
    window.location.href = "dashboard.html";
  });
});


function restoreDraft(documentOverride = null) {
  try {
    const launchLanguage = LANGUAGE_OPTIONS.has(requestedLanguage) ? requestedLanguage : null;
    if (launchLanguage) {
      langSelect.value = launchLanguage;
    } else if (!requestedNotebookId) {
      const lastLanguage = localStorage.getItem(ACTIVE_LANGUAGE_KEY);
      if (LANGUAGE_OPTIONS.has(lastLanguage)) {
        langSelect.value = lastLanguage;
      }
    }
    if (isNewNotebook) return false;
    const draftLanguage = launchLanguage || langSelect.value;
    let saved = documentOverride;
    if (!saved) {
      const scopedDraft = localStorage.getItem(languageDraftKey(draftLanguage));
      let savedText = scopedDraft;
      if (!savedText && requestedNotebookId) {
        const legacyNotebookText = localStorage.getItem(`${DRAFT_STORAGE_KEY}-notebook-${requestedNotebookId}`);
        const legacyNotebook = JSON.parse(legacyNotebookText || "null");
        if (!launchLanguage || legacyNotebook?.language === draftLanguage) savedText = legacyNotebookText;
      }
      if (!savedText && !requestedNotebookId && !launchLanguage) {
        savedText = localStorage.getItem(DRAFT_STORAGE_KEY);
      }
      saved = JSON.parse(savedText || "null");
    }
    if (!saved || (!Array.isArray(saved.sources) && typeof saved.source !== "string")) return false;
    if (!launchLanguage && LANGUAGE_OPTIONS.has(saved.language)) langSelect.value = saved.language;
    projectNameInput.value = saved.projectName || "untitled_project";
    const sources = Array.isArray(saved.sources) ? saved.sources : [saved.source];
    editor.value = sources[0] || "";
    updateCellFilename(firstCell, saved.fileNames?.[0] || saved.filename || defaultSourceFilename(1), false);
    updateEditorViews(editor, false);
    updateCursorPos(editor);
    sources.slice(1).forEach((source, offset) => {
      addCodeCell(source, saved.fileNames?.[offset + 1] || defaultSourceFilename(offset + 2), false);
    });
    const cells = [...cellsContainer.querySelectorAll(".notebook-cell")];
    const targetIdx = Number.isInteger(saved.activeCellIndex) ? saved.activeCellIndex : 0;
    const targetCell = cells[targetIdx] || firstCell;
    const targetEd = targetCell?.querySelector(".code-editor");
    if (targetEd) {
      activeEditor = targetEd;
    }
    renderFileList();
    restoreCompilerResults(saved.results, cells);
    return true;
  } catch (err) {
    return false;
  }
}

function restoreCompilerResults(results, cells) {
  if (!Array.isArray(results)) return;
  results.forEach((savedResult, index) => {
    const cell = cells[index];
    if (!cell || !savedResult) return;
    const runtime = getCellRuntime(cell);
    runtime.executions = Number(savedResult.executions) || 0;
    runtime.currentProgramOutput = savedResult.output || "";
    runtime.compilerData = savedResult.compilerData || null;
    runtime.stdinBuffer = savedResult.stdinBuffer || "";
    runtime.inputEchoes = Array.isArray(savedResult.inputEchoes) ? savedResult.inputEchoes : [];
    if (!runtime.compilerData && !runtime.currentProgramOutput) return;

    const outputCell = cell.querySelector(".output-cell");
    const details = cell.querySelector(".cell-inspector");
    const execStats = cell.querySelector(".exec-stats");
    outputCell.classList.remove("hidden");
    cell.querySelector(".execution-count").textContent = `Run ${runtime.executions}`;
    if (runtime.compilerData) {
      renderCompilerDetails(details, runtime.compilerData);
      if (runtime.compilerData.success) {
        renderConsoleTranscript(cell, runtime.currentProgramOutput || "(program produced no output)", runtime);
        const stats = runtime.compilerData.execution_stats || {};
        execStats.innerHTML = `<div class="stat-chip">VM Instructions Executed: <strong>${stats.instructions_executed ?? 0}</strong></div><div class="stat-chip">Assembly Size: <strong>${stats.assembly_size ?? 0} ops</strong></div>`;
      } else {
        const errors = (runtime.compilerData.errors || []).map((item) => `[${String(item.phase || "compiler").toUpperCase()}] Line ${item.line}:${item.column} - ${item.message}`);
        cell.querySelector(".console-text").textContent = errors.join("\n") || runtime.currentProgramOutput;
      }
    } else {
      cell.querySelector(".console-text").textContent = runtime.currentProgramOutput;
    }
  });
}

// --- Syntax Highlighting ---
const HL_TYPES = new Set([
  "int", "float", "double", "char", "void", "bool", "boolean", "String", "string", "Scanner",
]);
const HL_KEYWORDS = new Set([
  "if", "else", "while", "for", "return", "break", "continue", "true", "false",
  "public", "private", "protected", "static", "class", "new", "using", "namespace",
  "std", "import", "package", "const", "final", "struct", "sizeof", "endl",
]);
const HL_BUILTINS = new Set([
  "printf", "scanf", "cout", "cin", "System", "out", "println", "print",
  "nextInt", "nextDouble", "nextFloat", "next", "nextLine", "main",
]);

const HL_TOKEN_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(\#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0[xX][0-9a-fA-F]+|\d+\.\d+|\d+)\b|\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g;

function highlightSource(text) {
  let out = "";
  let lastIdx = 0;
  HL_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = HL_TOKEN_RE.exec(text)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(text.slice(lastIdx, m.index));
    }
    const [full, cmt, prep, str, num, ident] = m;
    if (cmt) {
      out += `<span class="hl-cmt">${escapeHtml(full)}</span>`;
    } else if (prep) {
      out += `<span class="hl-prep">${escapeHtml(full)}</span>`;
    } else if (str) {
      out += `<span class="hl-str">${escapeHtml(full)}</span>`;
    } else if (num) {
      out += `<span class="hl-num">${escapeHtml(full)}</span>`;
    } else if (ident) {
      if (HL_TYPES.has(ident)) {
        out += `<span class="hl-type">${escapeHtml(full)}</span>`;
      } else if (HL_KEYWORDS.has(ident)) {
        out += `<span class="hl-kw">${escapeHtml(full)}</span>`;
      } else if (HL_BUILTINS.has(ident)) {
        out += `<span class="hl-fn">${escapeHtml(full)}</span>`;
      } else {
        out += escapeHtml(full);
      }
    }
    lastIdx = HL_TOKEN_RE.lastIndex;
  }
  if (lastIdx < text.length) {
    out += escapeHtml(text.slice(lastIdx));
  }
  // Trailing newline ensures scroll height matches textarea when last line is empty
  if (text.endsWith("\n")) {
    out += "\n";
  }
  return out;
}

function updateEditorViews(targetEditor = editor, shouldSave = true) {
  const val = targetEditor.value;
  const lines = val.split("\n").length;
  const cell = targetEditor.closest(".notebook-cell");
  const targetLineNumbers = cell.querySelector(".line-numbers");
  const targetHighlightCode = cell.querySelector(".highlight-code");
  targetLineNumbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
  targetHighlightCode.innerHTML = highlightSource(val);
  syncScroll(targetEditor);
  if (shouldSave) saveDraft();
}

function syncScroll(targetEditor = editor) {
  const cell = targetEditor.closest(".notebook-cell");
  const targetLineNumbers = cell.querySelector(".line-numbers");
  const targetHighlightLayer = cell.querySelector(".highlight-layer");
  targetLineNumbers.scrollTop = targetEditor.scrollTop;
  targetHighlightLayer.scrollTop = targetEditor.scrollTop;
  targetHighlightLayer.scrollLeft = targetEditor.scrollLeft;
}

function updateCursorPos(targetEditor = editor) {
  const pos = targetEditor.selectionStart;
  const textUntil = targetEditor.value.slice(0, pos);
  const lines = textUntil.split("\n");
  const label = targetEditor.closest(".notebook-cell")?.querySelector(".cursor-pos");
  if (label) label.textContent = `Ln ${lines.length}, Col ${lines[lines.length - 1].length + 1}`;
}

// --- Auto-closing pairs, smart Enter, smart Backspace, Ctrl/+ ---
const PAIRS = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
};
const CLOSING_CHARS = new Set(Object.values(PAIRS));

function insertTextAt(start, end, text, cursorOffset, targetEditor = editor) {
  targetEditor.value = targetEditor.value.slice(0, start) + text + targetEditor.value.slice(end);
  targetEditor.selectionStart = targetEditor.selectionEnd = start + cursorOffset;
  updateEditorViews(targetEditor);
  updateCursorPos(targetEditor);
}

function handleEditorKeydown(e, targetEditor, targetPopup) {
  // Autocomplete navigation takes priority when popup is open
  if (!targetPopup.classList.contains("hidden")) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      acIndex = (acIndex + 1) % acMatches.length;
      renderAutocompleteSelection(targetPopup);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      acIndex = (acIndex - 1 + acMatches.length) % acMatches.length;
      renderAutocompleteSelection(targetPopup);
      return;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      applyAutocomplete(acMatches[acIndex], targetEditor, targetPopup);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      hideAutocomplete(targetPopup);
      return;
    }
  }

  // Ctrl+Space -> open autocomplete manually
  if ((e.ctrlKey || e.metaKey) && e.code === "Space") {
    e.preventDefault();
    triggerAutocomplete(true, targetEditor, targetPopup);
    return;
  }

  // Ctrl+Enter -> Compile & Run
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    hideAutocomplete(targetPopup);
    compileAndRun(targetEditor.closest(".notebook-cell"));
    return;
  }

  // Ctrl+/ -> Toggle // line comment
  if ((e.ctrlKey || e.metaKey) && e.key === "/") {
    e.preventDefault();
    toggleLineComment(targetEditor);
    return;
  }

  const start = targetEditor.selectionStart;
  const end = targetEditor.selectionEnd;
  const val = targetEditor.value;

  // Tab indentation
  if (e.key === "Tab") {
    e.preventDefault();
    insertTextAt(start, end, "    ", 4, targetEditor);
    return;
  }

  // Auto-close opening brackets & quotes
  if (PAIRS[e.key]) {
    e.preventDefault();
    const close = PAIRS[e.key];
    if (start !== end) {
      const selected = val.slice(start, end);
      insertTextAt(start, end, e.key + selected + close, selected.length + 2, targetEditor);
    } else {
      // Avoid doubling quote if already before same quote
      if ((e.key === '"' || e.key === "'") && val[start] === e.key) {
        targetEditor.selectionStart = targetEditor.selectionEnd = start + 1;
        updateCursorPos(targetEditor);
      } else {
        insertTextAt(start, end, e.key + close, 1, targetEditor);
        if (e.key === "{") triggerAutocomplete(true, targetEditor, targetPopup);
      }
    }
    return;
  }

  // Skip over closing char if already typed
  if (CLOSING_CHARS.has(e.key) && start === end && val[start] === e.key) {
    e.preventDefault();
    targetEditor.selectionStart = targetEditor.selectionEnd = start + 1;
    updateCursorPos(targetEditor);
    return;
  }

  // Smart Backspace for empty pairs: () [] {} "" ''
  if (e.key === "Backspace" && start === end && start > 0) {
    const prev = val[start - 1];
    const next = val[start];
    if (PAIRS[prev] && PAIRS[prev] === next) {
      e.preventDefault();
      targetEditor.value = val.slice(0, start - 1) + val.slice(start + 1);
      targetEditor.selectionStart = targetEditor.selectionEnd = start - 1;
      updateEditorViews(targetEditor);
      updateCursorPos(targetEditor);
      return;
    }
  }

  // Smart Enter & Auto-Indent
  if (e.key === "Enter" && start === end) {
    e.preventDefault();
    const lineStart = val.lastIndexOf("\n", start - 1) + 1;
    const currentLine = val.slice(lineStart, start);
    const indentMatch = currentLine.match(/^[ \t]*/);
    const baseIndent = indentMatch ? indentMatch[0] : "";
    const prevChar = val[start - 1];
    const nextChar = val[start];

    if (prevChar === "{" && nextChar === "}") {
      const insertion = "\n" + baseIndent + "    \n" + baseIndent;
      insertTextAt(start, end, insertion, baseIndent.length + 5, targetEditor);
    } else if (currentLine.trimEnd().endsWith("{")) {
      const insertion = "\n" + baseIndent + "    ";
      insertTextAt(start, end, insertion, insertion.length, targetEditor);
    } else {
      const insertion = "\n" + baseIndent;
      insertTextAt(start, end, insertion, insertion.length, targetEditor);
    }
  }
}

function toggleLineComment(targetEditor = editor) {
  const start = targetEditor.selectionStart;
  const val = targetEditor.value;
  const lineStart = val.lastIndexOf("\n", start - 1) + 1;
  let lineEnd = val.indexOf("\n", start);
  if (lineEnd === -1) lineEnd = val.length;
  const line = val.slice(lineStart, lineEnd);

  if (line.trimStart().startsWith("//")) {
    const updated = line.replace(/^([ \t]*)\/\/ ?/, "$1");
    targetEditor.value = val.slice(0, lineStart) + updated + val.slice(lineEnd);
    targetEditor.selectionStart = targetEditor.selectionEnd = Math.max(lineStart, start - (line.length - updated.length));
  } else {
    const updated = "// " + line;
    targetEditor.value = val.slice(0, lineStart) + updated + val.slice(lineEnd);
    targetEditor.selectionStart = targetEditor.selectionEnd = start + 3;
  }
  updateEditorViews(targetEditor);
  updateCursorPos(targetEditor);
}

// --- IntelliSense / Autocomplete ---
const SNIPPETS = {
  c: [
    { label: "main", insert: "int main() {\n    \n    return 0;\n}", cursorBack: 16, kind: "template" },
    { label: "#include <stdio.h>", insert: "#include <stdio.h>\n", cursorBack: 0, kind: "prep" },
    { label: "printf", insert: 'printf("")', cursorBack: 2, kind: "snippet" },
    { label: "scanf", insert: 'scanf("%d", &)', cursorBack: 1, kind: "snippet" },
    { label: "if", insert: "if () {\n    \n}", cursorBack: 9, kind: "keyword" },
    { label: "for", insert: "for (int i = 0; i < n; i++) {\n    \n}", cursorBack: 2, kind: "keyword" },
    { label: "while", insert: "while () {\n    \n}", cursorBack: 9, kind: "keyword" },
    { label: "return", insert: "return ", cursorBack: 0, kind: "keyword" },
  ],
  cpp: [
    { label: "main", insert: "int main() {\n    \n    return 0;\n}", cursorBack: 16, kind: "template" },
    { label: "#include <iostream>", insert: "#include <iostream>\n", cursorBack: 0, kind: "prep" },
    { label: "using namespace std;", insert: "using namespace std;\n", cursorBack: 0, kind: "keyword" },
    { label: "cout", insert: "cout <<  << endl;", cursorBack: 9, kind: "snippet" },
    { label: "cin", insert: "cin >> ;", cursorBack: 1, kind: "snippet" },
    { label: "if", insert: "if () {\n    \n}", cursorBack: 9, kind: "keyword" },
    { label: "for", insert: "for (int i = 0; i < n; i++) {\n    \n}", cursorBack: 2, kind: "keyword" },
    { label: "while", insert: "while () {\n    \n}", cursorBack: 9, kind: "keyword" },
  ],
  java: [
    { label: "class Main", insert: "public class Main {\n    public static void main(String[] args) {\n        \n    }\n}", cursorBack: 7, kind: "template" },
    { label: "main", insert: "public static void main(String[] args) {\n    \n}", cursorBack: 2, kind: "template" },
    { label: "System.out.println", insert: "System.out.println()", cursorBack: 1, kind: "snippet" },
    { label: "System.out.print", insert: "System.out.print()", cursorBack: 1, kind: "snippet" },
    { label: "Scanner", insert: "Scanner sc = new Scanner(System.in);", cursorBack: 0, kind: "snippet" },
    { label: "if", insert: "if () {\n    \n}", cursorBack: 9, kind: "keyword" },
    { label: "for", insert: "for (int i = 0; i < n; i++) {\n    \n}", cursorBack: 2, kind: "keyword" },
    { label: "while", insert: "while () {\n    \n}", cursorBack: 9, kind: "keyword" },
  ],
};

const BLOCK_SNIPPETS = {
  c: ["if", "for", "while", "printf", "scanf", "return"],
  cpp: ["if", "for", "while", "cout", "cin", "return"],
  java: ["if", "for", "while", "System.out.println", "System.out.print", "return"],
};

const COMMON_WORDS = [
  "int", "float", "double", "char", "void", "bool", "boolean", "String", "string",
  "else", "break", "continue", "true", "false", "public", "static", "class", "main",
];

function getAutocompleteWord(targetEditor = editor) {
  const pos = targetEditor.selectionStart;
  const before = targetEditor.value.slice(0, pos);
  const match = before.match(/[a-zA-Z_#][a-zA-Z0-9_]*$/);
  return match ? { word: match[0], start: pos - match[0].length, end: pos } : null;
}

function triggerAutocomplete(force = false, targetEditor = editor, targetPopup = acPopup) {
  const info = getAutocompleteWord(targetEditor);
  if (!info && !force) {
    hideAutocomplete(targetPopup);
    return;
  }
  const query = info ? info.word.toLowerCase() : "";
  if (!force && query.length < 2) {
    hideAutocomplete(targetPopup);
    return;
  }

  const lang = langSelect.value;
  const caret = targetEditor.selectionStart;
  const isFreshBlock = !info && force && targetEditor.value[caret - 1] === "{" && targetEditor.value[caret] === "}";
  const items = [];
  const seen = new Set();

  const languageSnippets = SNIPPETS[lang] || [];
  const snippetsToShow = isFreshBlock
    ? languageSnippets.filter((snippet) => BLOCK_SNIPPETS[lang]?.includes(snippet.label))
    : languageSnippets;
  for (const s of snippetsToShow) {
    if (!seen.has(s.label)) {
      seen.add(s.label);
      items.push(s);
    }
  }
  for (const w of isFreshBlock ? [] : COMMON_WORDS) {
    if (!seen.has(w)) {
      seen.add(w);
      items.push({ label: w, insert: w, cursorBack: 0, kind: HL_TYPES.has(w) ? "type" : "keyword" });
    }
  }
  // Also suggest identifiers already in the file
  const ids = isFreshBlock ? [] : (targetEditor.value.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || []);
  for (const id of ids) {
    if (id !== (info?.word || "") && !seen.has(id)) {
      seen.add(id);
      items.push({ label: id, insert: id, cursorBack: 0, kind: "symbol" });
    }
  }

  acMatches = items
    .filter((it) => it.label.toLowerCase().startsWith(query))
    .slice(0, 8);

  if (acMatches.length === 0) {
    hideAutocomplete(targetPopup);
    return;
  }

  acIndex = 0;
  renderAutocompletePopup(targetEditor, targetPopup);
}

function renderAutocompletePopup(targetEditor = editor, targetPopup = acPopup) {
  const pos = targetEditor.selectionStart;
  const before = targetEditor.value.slice(0, pos);
  const lines = before.split("\n");
  const row = lines.length;
  const col = lines[lines.length - 1].length;

  const lineHeight = 13 * 1.55;
  const charWidth = 7.8;
  const top = Math.min(targetEditor.clientHeight - 120, row * lineHeight + 16 - targetEditor.scrollTop);
  const left = Math.min(targetEditor.clientWidth - 250, col * charWidth + 14 - targetEditor.scrollLeft);

  targetPopup.style.top = `${Math.max(8, top)}px`;
  targetPopup.style.left = `${Math.max(8, left)}px`;
  targetPopup.innerHTML = acMatches
    .map(
      (item, i) => `
      <div class="ac-item ${i === acIndex ? "active" : ""}" data-idx="${i}">
        <span>${escapeHtml(item.label)}</span>
        <span class="ac-kind">${escapeHtml(item.kind)}</span>
      </div>`
    )
    .join("");

  targetPopup.querySelectorAll(".ac-item").forEach((el) => {
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      applyAutocomplete(acMatches[Number(el.dataset.idx)], targetEditor, targetPopup);
    });
  });
  targetPopup.classList.remove("hidden");
}

function renderAutocompleteSelection(targetPopup = acPopup) {
  targetPopup.querySelectorAll(".ac-item").forEach((el, i) => {
    el.classList.toggle("active", i === acIndex);
  });
}

function applyAutocomplete(item, targetEditor = editor, targetPopup = acPopup) {
  if (!item) return;
  const info = getAutocompleteWord(targetEditor);
  const start = info ? info.start : targetEditor.selectionStart;
  const end = info ? info.end : targetEditor.selectionEnd;
  const cursorPosAfter = item.insert.length - (item.cursorBack || 0);
  insertTextAt(start, end, item.insert, cursorPosAfter, targetEditor);
  hideAutocomplete(targetPopup);
}

function hideAutocomplete(targetPopup = acPopup) {
  targetPopup.classList.add("hidden");
}

function handleAutocompleteKeydown(event, targetEditor, targetPopup) {
  if (!targetPopup.classList.contains("hidden")) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      acIndex = (acIndex + (event.key === "ArrowDown" ? 1 : -1) + acMatches.length) % acMatches.length;
      renderAutocompleteSelection(targetPopup);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      applyAutocomplete(acMatches[acIndex], targetEditor, targetPopup);
    } else if (event.key === "Escape") {
      event.preventDefault();
      hideAutocomplete(targetPopup);
    }
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.code === "Space") {
    event.preventDefault();
    triggerAutocomplete(true, targetEditor, targetPopup);
  }
}

// --- Examples ---
langSelect.addEventListener("change", () => {
  const selectedLanguage = langSelect.value;
  if (!LANGUAGE_OPTIONS.has(selectedLanguage) || selectedLanguage === activeLanguage) return;

  saveDraft(activeLanguage);
  const targetUrl = new URL(window.location.href);
  targetUrl.searchParams.set("language", selectedLanguage);
  window.open(targetUrl.href, "_blank", "noopener,noreferrer");

  // Keep the current notebook and its language unchanged; the requested language opens separately.
  langSelect.value = activeLanguage;
});

function downloadActiveSource() {
  const { name, extension } = normalizedFilename();
  const activeCell = activeEditor.closest(".notebook-cell");
  if (activeCell) updateCellFilename(activeCell, `${name}${extension}`, false);
  const blob = new Blob([activeEditor.value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  saveDraft(activeLanguage);
  draftStatus.textContent = `Downloaded ${name}${extension}`;
}

function downloadSourceFile(cell) {
  const fileName = cell.dataset.fileName || defaultSourceFilename(1);
  const editor = cell.querySelector(".code-editor");
  const blob = new Blob([editor.value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  draftStatus.textContent = `Downloaded ${fileName}`;
}

async function downloadProjectFolder() {
  const cells = [...cellsContainer.querySelectorAll(".notebook-cell")];
  const projectName = normalizedProjectName();
  try {
    const response = await fetch(`${API_BASE}/api/download-project`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${window.TRI_CORE_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({
        language: activeLanguage,
        project_name: projectName,
        files: cells.map((cell, index) => ({
          name: cell.dataset.fileName || defaultSourceFilename(index + 1),
          source: cell.querySelector(".code-editor").value,
        })),
      }),
    });
    if (!response.ok) throw new Error("Project folder could not be prepared for download.");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${projectName}.zip`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    draftStatus.textContent = `Downloaded ${projectName}.zip`;
  } catch (error) {
    draftStatus.textContent = error.message || "Project download failed";
  }
  saveDraft(activeLanguage);
}

function closeMenus() {
  document.querySelectorAll(".menu-dropdown").forEach((menu) => menu.classList.add("hidden"));
  document.querySelectorAll(".menu-trigger").forEach((trigger) => trigger.setAttribute("aria-expanded", "false"));
}

async function runAllCells() {
  for (const cell of cellsContainer.querySelectorAll(".notebook-cell")) {
    await compileAndRun(cell);
  }
}

document.querySelectorAll(".menu-trigger").forEach((trigger) => {
  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const targetMenu = document.querySelector(`[data-menu="${trigger.dataset.menuTrigger}"]`);
    const wasOpen = !targetMenu.classList.contains("hidden");
    closeMenus();
    if (!wasOpen) {
      targetMenu.classList.remove("hidden");
      trigger.setAttribute("aria-expanded", "true");
    }
  });
});

document.querySelectorAll(".menu-dropdown").forEach((menu) => {
  menu.addEventListener("click", (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!action) return;
    if (action === "download") downloadActiveSource();
    if (action === "download-project") downloadProjectFolder();
    if (action === "rename") {
      const fileNameLabel = activeFileNameLabel();
      fileNameLabel?.focus();
      if (fileNameLabel) {
        const range = document.createRange();
        range.selectNodeContents(fileNameLabel);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
    if (action === "select-all") {
      activeEditor.focus();
      activeEditor.select();
    }
    if (action === "undo" || action === "redo") {
      activeEditor.focus();
      document.execCommand(action);
    }
    if (action === "toggle-line-numbers") {
      document.body.classList.toggle("hide-line-numbers");
    }
    if (action === "add-cell") {
      addCodeCell();
    }
    if (action === "run-cell") {
      compileAndRun(activeEditor.closest(".notebook-cell"));
    }
    if (action === "run-all") {
      runAllCells();
    }
    if (action === "syntax-suggestions") {
      const activeCell = activeEditor.closest(".notebook-cell");
      triggerAutocomplete(true, activeEditor, activeCell.querySelector(".autocomplete-popup"));
      activeEditor.focus();
    }
    if (action === "shortcuts") {
      window.alert("Keyboard shortcuts\n\nCtrl+Enter: Run active cell\nCtrl+Shift+S: Download source\nCtrl+Space: Show syntax suggestions\nTab: Indent code");
    }
    closeMenus();
  });
});

document.addEventListener("click", closeMenus);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const maximizedCell = cellsContainer.querySelector(".notebook-cell.is-maximized");
    if (maximizedCell) {
      setCellMaximized(maximizedCell, false);
      maximizedCell.querySelector(".btn-cell-maximize").focus();
    }
    closeMenus();
  }
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "s") {
    event.preventDefault();
    downloadActiveSource();
  }
});

document.getElementById("download-project-btn").addEventListener("click", downloadProjectFolder);
document.getElementById("new-file-btn").addEventListener("click", () => addCodeCell());
document.getElementById("add-cell-btn").addEventListener("click", () => addCodeCell());
projectNameInput.addEventListener("input", () => saveDraft(activeLanguage));
projectNameInput.addEventListener("blur", () => {
  projectNameInput.value = normalizedProjectName();
  saveDraft(activeLanguage);
});

projectFileList.addEventListener("click", (event) => {
  const actionButton = event.target.closest("[data-file-action]");
  if (!actionButton) return;
  const row = actionButton.closest(".project-file-row");
  const cell = [...cellsContainer.querySelectorAll(".notebook-cell")]
    .find((item) => item.dataset.cellId === row.dataset.cellId);
  if (!cell) return;

  if (actionButton.dataset.fileAction === "open") {
    activeEditor = cell.querySelector(".code-editor");
    renderFileList();
    cell.scrollIntoView({ behavior: "smooth", block: "start" });
    activeEditor.focus();
  } else if (actionButton.dataset.fileAction === "rename") {
    const currentStem = cell.dataset.fileName.replace(/\.(c|cpp|java)$/i, "");
    const requestedName = window.prompt("Rename source file", currentStem);
    if (requestedName === null) return;
    const safeName = normalizeSourceFilename(requestedName, 1);
    const collision = [...cellsContainer.querySelectorAll(".notebook-cell")]
      .some((item) => item !== cell && item.dataset.fileName.toLowerCase() === safeName.toLowerCase());
    if (collision) {
      draftStatus.textContent = `A file named ${safeName} already exists`;
      return;
    }
    updateCellFilename(cell, safeName);
  } else if (actionButton.dataset.fileAction === "download") {
    downloadSourceFile(cell);
  } else if (actionButton.dataset.fileAction === "delete") {
    if (cellsContainer.querySelectorAll(".notebook-cell").length === 1) {
      draftStatus.textContent = "A project must contain at least one source file";
      return;
    }
    const wasActive = activeEditor.closest(".notebook-cell") === cell;
    if (cell.classList.contains("is-maximized")) setCellMaximized(cell, false);
    cell.remove();
    if (wasActive) {
      activeEditor = cellsContainer.querySelector(".code-editor");
    }
    renderFileList();
    saveDraft(activeLanguage);
  }
});

// --- Per-cell compiler detail renderers ---
function renderTokens(details, tokens, query = "") {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? tokens.filter(
        (t) =>
          t.type.toLowerCase().includes(q) ||
          String(t.value).toLowerCase().includes(q)
      )
    : tokens;

  details.querySelector(".badge-tokens").textContent = tokens.length;
  details.querySelector(".tokens-tbody").innerHTML = filtered.length ? filtered
    .map(
      (t, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><span class="tok-badge tok-${escapeHtml(t.type)}">${escapeHtml(t.type)}</span></td>
        <td>${escapeHtml(t.value)}</td>
        <td>${t.line}</td>
        <td>${t.column}</td>
      </tr>`
    )
    .join("") : `<tr><td colspan="5" class="muted">${tokens.length ? "No tokens match this filter." : "No tokens were produced."}</td></tr>`;
}

function renderASTNode(node, label = "") {
  if (node === null || node === undefined) return "";
  if (Array.isArray(node)) {
    return node.map((item, idx) => renderASTNode(item, `[${idx}]`)).join("");
  }
  if (typeof node === "object" && node.node) {
    const childKeys = Object.keys(node).filter((k) => k !== "node" && k !== "line");
    const prefix = label ? `<span class="muted">${escapeHtml(label)}:</span> ` : "";
    const lineTag = node.line ? ` <span class="muted">(ln ${node.line})</span>` : "";
    const childrenHtml = childKeys
      .map((k) => {
        const val = node[k];
        if (val && typeof val === "object") {
          if (Array.isArray(val) && val.length === 0) {
            return `<div class="ast-leaf">${escapeHtml(k)}: <span>[]</span></div>`;
          }
          return renderASTNode(val, k);
        }
        return `<div class="ast-leaf">${escapeHtml(k)}: <span>${escapeHtml(JSON.stringify(val))}</span></div>`;
      })
      .join("");
    return `<details open><summary>${prefix}${escapeHtml(node.node)}${lineTag}</summary>${childrenHtml}</details>`;
  }
  return `<div class="ast-leaf">${escapeHtml(label)}: <span>${escapeHtml(JSON.stringify(node))}</span></div>`;
}

function renderSymbols(details, symbols) {
  details.querySelector(".badge-symbols").textContent = symbols.length;
  details.querySelector(".symbols-tbody").innerHTML = symbols.length ? symbols
    .map(
      (s) => `
      <tr>
        <td>${escapeHtml(s.name)}</td>
        <td>${escapeHtml(s.kind)}</td>
        <td>${escapeHtml(s.data_type)}${s.params ? `(${escapeHtml(s.params.join(", "))})` : ""}</td>
        <td>${escapeHtml(s.scope)}</td>
        <td>${s.line}</td>
      </tr>`
    )
    .join("") : `<tr><td colspan="5" class="muted">No symbols were produced.</td></tr>`;
}

const compilerPhases = [
  ["lexical", "Lexical analysis"],
  ["syntax", "Syntax analysis"],
  ["semantic", "Semantic analysis"],
  ["ir", "Intermediate representation"],
  ["optimize", "Optimization"],
  ["codegen", "Code generation"],
];

function renderPipeline(details, data) {
  const statuses = data.phase_status || {};
  const failedPhase = ({ lexer: "lexical", parser: "syntax", semantic: "semantic", ir: "ir", optimizer: "optimize", codegen: "codegen" })[data.phase_failed];
  const failedIndex = compilerPhases.findIndex(([phase]) => phase === failedPhase);
  const inferred = (phase, index) => {
    if (statuses[phase]) return statuses[phase];
    if (failedPhase === phase) return "failed";
    if (data.success || (failedIndex !== -1 && index < failedIndex)) return "completed";
    return "not-run";
  };
  details.querySelector(".phase-status-grid").innerHTML = compilerPhases.map(([phase, label], index) => {
    const status = inferred(phase, index);
    return `<div class="phase-status-card phase-${escapeHtml(status)}"><span>${escapeHtml(label)}</span><strong>${escapeHtml(status.replace("-", " "))}</strong></div>`;
  }).join("");

  const diagnosticBox = details.querySelector(".phase-diagnostics");
  const errors = data.errors || [];
  diagnosticBox.classList.toggle("hidden", errors.length === 0);
  diagnosticBox.innerHTML = errors.map((error) =>
    `<div><strong>${escapeHtml(error.phase || "Compiler")} error</strong> · Line ${Number(error.line) || 1}:${Number(error.column) || 1} — ${escapeHtml(error.message || "Unknown error")}</div>`
  ).join("");
}

function renderIR(details, data) {
  details.querySelector(".ir-unoptimized").textContent = (data.ir_unoptimized || []).join("\n") || "(empty)";
  details.querySelector(".ir-optimized").textContent = (data.ir_optimized || []).join("\n") || "(empty)";
  const s = data.optimization_stats || {};
  details.querySelector(".opt-stats").innerHTML = `
    <div class="stat-chip">Instructions: <strong>${s.before_count ?? 0} &rarr; ${s.after_count ?? 0}</strong></div>
    <div class="stat-chip">Constants Folded: <strong>${s.constants_folded ?? 0}</strong></div>
    <div class="stat-chip">Propagated: <strong>${s.constants_propagated ?? 0}</strong></div>
    <div class="stat-chip">Algebraic Simplified: <strong>${s.algebraic_simplified ?? 0}</strong></div>
    <div class="stat-chip">Dead Code Removed: <strong>${s.dead_code_removed ?? 0}</strong></div>
  `;
}

function renderCompilerDetails(details, data) {
  renderPipeline(details, data);
  renderTokens(details, data.tokens || [], details.querySelector(".token-filter").value);
  details.querySelector(".ast-tree").innerHTML = data.ast
    ? renderASTNode(data.ast)
    : `<span class="muted">No AST generated.</span>`;
  renderSymbols(details, data.symbol_table || []);
  renderIR(details, data);
  details.querySelector(".assembly-output").textContent = (data.assembly || []).join("\n") || "(no assembly generated)";
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

// --- Notebook cells and per-cell output ---
function renderConsoleTranscript(cell, output, runtime) {
  const consoleText = cell.querySelector(".console-text");
  let transcript = "";
  let cursor = 0;
  for (const echo of runtime.inputEchoes) {
    const position = Math.max(cursor, Math.min(output.length, echo.outputLength));
    transcript += output.slice(cursor, position) + echo.text;
    cursor = position;
  }
  consoleText.textContent = transcript + output.slice(cursor);
}

function submitInteractiveInput(cell) {
  const runtime = getCellRuntime(cell);
  const interactiveStdin = cell.querySelector(".interactive-stdin");
  const extra = interactiveStdin.value;
  if (!extra.trim()) return;
  runtime.inputEchoes.push({ outputLength: runtime.currentProgramOutput.length, text: `${extra}\n` });
  runtime.stdinBuffer = runtime.stdinBuffer ? `${runtime.stdinBuffer} ${extra}` : extra;
  interactiveStdin.value = "";
  renderConsoleTranscript(cell, runtime.currentProgramOutput, runtime);
  compileAndRun(cell, { resumeInput: true });
}

function registerCell(cell) {
  const editor = cell.querySelector(".code-editor");
  if (!cell.dataset.fileName) {
    cell.dataset.fileName = defaultSourceFilename([...cellsContainer.querySelectorAll(".notebook-cell")].indexOf(cell) + 1);
  }
  const fileNameLabel = cell.querySelector(".cell-file-name");
  fileNameLabel.textContent = cell.dataset.fileName;
  fileNameLabel.addEventListener("focus", () => {
    activeEditor = editor;
    renderFileList();
  });
  fileNameLabel.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      fileNameLabel.blur();
    } else if (event.key === "Escape") {
      event.preventDefault();
      fileNameLabel.textContent = cell.dataset.fileName;
      fileNameLabel.blur();
    }
  });
  fileNameLabel.addEventListener("blur", () => {
    const newName = normalizeSourceFilename(fileNameLabel.textContent, 1);
    const duplicate = [...cellsContainer.querySelectorAll(".notebook-cell")]
      .some((item) => item !== cell && item.dataset.fileName.toLowerCase() === newName.toLowerCase());
    if (duplicate) {
      draftStatus.textContent = `A file named ${newName} already exists`;
      fileNameLabel.textContent = cell.dataset.fileName;
      return;
    }
    updateCellFilename(cell, newName);
  });
  const details = compilerDetailsTemplate.content.firstElementChild.cloneNode(true);
  cell.querySelector(".cell-details-mount").appendChild(details);

  details.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      details.querySelectorAll(".tab").forEach((item) => item.classList.toggle("active", item === tab));
      details.querySelectorAll(".tab-content").forEach((panel) => {
        panel.classList.toggle("active", panel.dataset.panel === tab.dataset.tab);
      });
    });
  });
  details.querySelector(".token-filter").addEventListener("input", (event) => {
    const data = getCellRuntime(cell).compilerData;
    if (data) renderTokens(details, data.tokens || [], event.target.value);
  });
  details.querySelector(".ast-expand-all").addEventListener("click", () => {
    details.querySelectorAll(".ast-tree details").forEach((item) => (item.open = true));
  });
  details.querySelector(".ast-collapse-all").addEventListener("click", () => {
    details.querySelectorAll(".ast-tree details").forEach((item, index) => (item.open = index === 0));
  });

  cell.querySelector(".btn-cell-run").addEventListener("click", () => compileAndRun(cell));
  cell.querySelector(".btn-cell-maximize").addEventListener("click", () => {
    setCellMaximized(cell, !cell.classList.contains("is-maximized"));
  });
  cell.querySelector(".inline-send-btn").addEventListener("click", () => submitInteractiveInput(cell));
  cell.querySelector(".interactive-stdin").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submitInteractiveInput(cell);
    }
  });
  cell.querySelector(".btn-cell-remove")?.addEventListener("click", () => {
    projectFileList.querySelector(`[data-cell-id="${cell.dataset.cellId}"] [data-file-action="delete"]`)?.click();
  });

  const autocompletePopup = cell.querySelector(".autocomplete-popup");
  editor.addEventListener("focus", () => {
    activeEditor = editor;
    renderFileList();
  });
  editor.addEventListener("input", () => {
    updateEditorViews(editor);
    updateCursorPos(editor);
    triggerAutocomplete(false, editor, autocompletePopup);
  });
  editor.addEventListener("scroll", () => syncScroll(editor));
  editor.addEventListener("click", () => {
    updateCursorPos(editor);
    hideAutocomplete(autocompletePopup);
  });
  editor.addEventListener("keyup", () => updateCursorPos(editor));
  editor.addEventListener("select", () => updateCursorPos(editor));
  editor.addEventListener("keydown", (event) => handleEditorKeydown(event, editor, autocompletePopup));
  renderFileList();
}

function addCodeCell(source = "", fileName = "", shouldSave = true) {
  const cell = cellTemplate.content.firstElementChild.cloneNode(true);
  cellCounter += 1;
  const cellId = String(cellCounter);
  cell.dataset.cellId = cellId;
  cell.querySelector(".cell-number").textContent = cellId;
  const fileIndex = cellsContainer.querySelectorAll(".notebook-cell").length + 1;
  let newName = normalizeSourceFilename(fileName || defaultSourceFilename(fileIndex), fileIndex);
  let suffix = 2;
  while ([...cellsContainer.querySelectorAll(".notebook-cell")].some((item) => item.dataset.fileName?.toLowerCase() === newName.toLowerCase())) {
    const stem = newName.replace(/\.(c|cpp|java)$/i, "");
    newName = normalizeSourceFilename(`${stem}_${suffix}`, fileIndex);
    suffix += 1;
  }
  cell.dataset.fileName = newName;
  const editor = cell.querySelector(".code-editor");
  editor.setAttribute("aria-label", `Source code cell ${cellId}`);
  editor.value = source;
  cellsContainer.insertBefore(cell, cellsContainer.querySelector(".notebook-actions"));
  registerCell(cell);
  const lineNumbers = cell.querySelector(".line-numbers");
  const highlightCode = cell.querySelector(".highlight-code");
  lineNumbers.textContent = Array.from({ length: source.split("\n").length }, (_, i) => i + 1).join("\n");
  highlightCode.innerHTML = highlightSource(source);
  if (shouldSave) {
    persistDraft(activeLanguage);
    editor.focus();
  }
  return cell;
}

function setCellMaximized(cell, maximized) {
  if (maximized) {
    cellsContainer.querySelectorAll(".notebook-cell.is-maximized").forEach((otherCell) => {
      if (otherCell !== cell) setCellMaximized(otherCell, false);
    });
  }
  cell.classList.toggle("is-maximized", maximized);
  document.body.classList.toggle("cell-maximized", maximized);
  const button = cell.querySelector(".btn-cell-maximize");
  button.textContent = maximized ? "↙" : "⛶";
  button.title = maximized ? "Restore cell" : "Maximize cell";
  button.setAttribute("aria-label", maximized ? "Restore cell" : "Maximize cell");
  button.setAttribute("aria-pressed", String(maximized));
}

registerCell(firstCell);

async function compileAndRun(cell, { resumeInput = false } = {}) {
  const runtime = getCellRuntime(cell);
  const outputCell = cell.querySelector(".output-cell");
  const details = cell.querySelector(".cell-inspector");
  const consoleText = cell.querySelector(".console-text");
  const interactiveBox = cell.querySelector(".interactive-input-box");
  const executionCount = cell.querySelector(".execution-count");
  const execStats = cell.querySelector(".exec-stats");
  const runButton = cell.querySelector(".btn-cell-run");

  if (!resumeInput) {
    runtime.stdinBuffer = "";
    runtime.currentProgramOutput = "";
    runtime.inputEchoes = [];
  }
  runtime.executions += 1;
  runButton.disabled = true;
  outputCell.classList.remove("hidden");
  details.open = true;
  executionCount.textContent = `Run ${runtime.executions}`;
  interactiveBox.classList.add("hidden");

  try {
    const res = await fetch(`${API_BASE}/api/compile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${window.TRI_CORE_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({
        language: langSelect.value,
        source: cell.querySelector(".code-editor").value,
        optimize: true,
        stdin: runtime.stdinBuffer,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      const detail = Array.isArray(data.detail)
        ? data.detail.map((item) => `${item.loc?.join(".") || "request"}: ${item.msg}`).join("; ")
        : (data.detail || `Backend returned HTTP ${res.status}`);
      throw new Error(detail);
    }
    runtime.currentProgramOutput = data.output || "";
    runtime.compilerData = data;
    renderCompilerDetails(details, data);

    if (data.success) {
      renderConsoleTranscript(cell, runtime.currentProgramOutput || "(program produced no output)", runtime);
      const es = data.execution_stats || {};
      execStats.innerHTML = `
        <div class="stat-chip">VM Instructions Executed: <strong>${es.instructions_executed ?? 0}</strong></div>
        <div class="stat-chip">Assembly Size: <strong>${es.assembly_size ?? 0} ops</strong></div>
      `;
    } else if (data.needs_input) {
      renderConsoleTranscript(cell, runtime.currentProgramOutput, runtime);
      interactiveBox.classList.remove("hidden");
      cell.querySelector(".interactive-stdin").focus();
      execStats.innerHTML = "";
    } else {
      const errLines = (data.errors || []).map(
        (e) => `[${e.phase.toUpperCase()}] Line ${e.line}:${e.column} - ${e.message}`
      );
      consoleText.textContent = errLines.join("\n") || "Unknown error";
      execStats.innerHTML = "";
    }
  } catch (err) {
    consoleText.textContent = err.message || "The compiler request could not be completed.";
  } finally {
    runButton.disabled = false;
    saveDraft(activeLanguage);
  }
}

async function initializeWorkbench() {
  const client = window.TRI_CORE_SUPABASE_CLIENT;
  if (!client || !window.TRI_CORE_USER) throw new Error("Sign in is required to open the compiler.");
  if (!requestedNotebookId) {
    requestedNotebookId = globalThis.crypto?.randomUUID?.() || `nb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    notebookUrlParams.set("notebookId", requestedNotebookId);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${notebookUrlParams.toString()}`);
  }

  let cloudDocument = null;
  if (!isNewNotebook) {
    const { data, error } = await client.from("notebooks").select("document").eq("id", requestedNotebookId).maybeSingle();
    if (error) throw new Error(`Cloud notebook storage is unavailable: ${error.message}`);
    if (data?.document) {
      cloudDocument = { ...data.document, notebookId: requestedNotebookId };
      const storageLanguage = LANGUAGE_OPTIONS.has(cloudDocument.language) ? cloudDocument.language : (requestedLanguage || "c");
      try {
        localStorage.setItem(languageDraftKey(storageLanguage), JSON.stringify(cloudDocument));
      } catch (error) {
        // Restore from the cloud document directly when browser storage is unavailable.
      }
    }
  }

  // Restore account data only from the cloud row confirmed by Supabase RLS.
  // Browser storage is shared across accounts on the same device.
  const hasRestoredDraft = cloudDocument ? restoreDraft(cloudDocument) : false;
  activeLanguage = langSelect.value;
  if (!hasRestoredDraft) {
    activeEditor = editor;
    editor.value = "";
    projectNameInput.value = "untitled_project";
    updateCellFilename(firstCell, defaultSourceFilename(1), false);
    updateEditorViews(editor, !isNewNotebook);
    updateCursorPos(editor);
  }
  renderFileList();
  activeEditor.focus();
  if (!cloudDocument) await persistDraft(activeLanguage);
  if (isNewNotebook) {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("new");
    window.history.replaceState(window.history.state, "", cleanUrl);
  }
  window.TRI_CORE_WORKBENCH_READY?.();
}

initializeWorkbench().catch((error) => {
  const gateMessage = document.getElementById("auth-gate-message");
  if (gateMessage) gateMessage.textContent = error.message || "Cloud notebook initialization failed.";
});
