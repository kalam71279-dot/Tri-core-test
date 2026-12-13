const THEME_STORAGE_KEY = "tri-core-theme-v1";
const DRAFT_STORAGE_KEY = "tri-core-notebook-draft-v1";
const LOCAL_IMPORT_OWNER_KEY = "tri-core-notebook-import-owner-v1";
const LANGUAGES = ["c", "cpp", "java"];
const EXTENSIONS = { c: ".c", cpp: ".cpp", java: ".java" };
const themeSelect = document.getElementById("dashboard-theme");
const searchInput = document.getElementById("notebook-search");
const recentList = document.getElementById("recent-list");
const searchEmpty = document.getElementById("search-empty");
const recentCaption = document.getElementById("recent-caption");
const featureCards = [...document.querySelectorAll("[data-example]")];
const allFeatureCards = [...document.querySelectorAll(".feature-card")];
let cloudDrafts = null;
let cloudMode = false;

function setTheme(theme, persist = true) {
  const selectedTheme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selectedTheme;
  themeSelect.value = selectedTheme;
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, selectedTheme);
    } catch (error) {
      // Theme selection still applies to this page when browser storage is unavailable.
    }
  }
}

let savedTheme = "dark";
try {
  savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || "dark";
} catch (error) {
  // Use the dashboard's dark default when storage is disabled.
}
setTheme(savedTheme, false);
themeSelect.addEventListener("change", () => setTheme(themeSelect.value));

function readDrafts() {
  // Keep account notebooks private until an authenticated cloud query completes.
  if (!window.TRI_CORE_AUTH_USER) return [];
  if (cloudMode) return [...(cloudDrafts || [])].sort((a, b) => b.modifiedAt - a.modifiedAt);
  const drafts = [];
  const seenLanguages = new Set();
  const seenNotebooks = new Set();
  for (const language of LANGUAGES) {
    try {
      const stored = localStorage.getItem(`${DRAFT_STORAGE_KEY}-${language}`);
      if (!stored) continue;
      const draft = JSON.parse(stored);
      if (!draft || (!Array.isArray(draft.sources) && typeof draft.source !== "string")) continue;
      seenLanguages.add(language);
      drafts.push(normalizeDraft(draft, language));
      seenNotebooks.add(`${language}:${draft.projectName || "untitled_project"}`);
    } catch (error) {
      // Ignore a malformed draft and keep showing the other saved projects.
    }
  }

  const notebookPrefix = `${DRAFT_STORAGE_KEY}-notebook-`;
  const notebookDrafts = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(notebookPrefix)) continue;
    try {
      const draft = JSON.parse(localStorage.getItem(key) || "null");
      if (!draft || (!Array.isArray(draft.sources) && typeof draft.source !== "string")) continue;
      const language = LANGUAGES.includes(draft.language) ? draft.language : "c";
      const notebookId = String(draft.notebookId || key.slice(notebookPrefix.length));
      const languageScoped = key === `${notebookPrefix}${notebookId}-${language}`;
      notebookDrafts.push({ draft, language, notebookId, languageScoped });
    } catch (error) {
      // Ignore malformed per-notebook storage and keep rendering other drafts.
    }
  }

  notebookDrafts.sort((a, b) => Number(b.languageScoped) - Number(a.languageScoped));
  for (const { draft, language, notebookId } of notebookDrafts) {
    const uniqueKey = `${notebookId}:${language}`;
    if (seenNotebooks.has(uniqueKey)) continue;
    seenNotebooks.add(uniqueKey);
    drafts.push(normalizeDraft(draft, language, notebookId));
  }

  try {
    const legacy = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || "null");
    const legacyLanguage = LANGUAGES.includes(legacy?.language) ? legacy.language : "c";
    if (legacy && !seenLanguages.has(legacyLanguage) && (Array.isArray(legacy.sources) || typeof legacy.source === "string")) {
      drafts.push(normalizeDraft(legacy, legacyLanguage));
    }
  } catch (error) {
    // Legacy storage is optional and may contain invalid JSON.
  }

  return drafts.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

function normalizeDraft(draft, language, notebookId = draft.notebookId || "") {
  const sources = Array.isArray(draft.sources) ? draft.sources : [draft.source || ""];
  const filenames = Array.isArray(draft.fileNames) ? draft.fileNames : [draft.filename || `main${EXTENSIONS[language]}`];
  return {
    language,
    notebookId,
    projectName: String(draft.projectName || "untitled_project"),
    filename: String(filenames[0] || `main${EXTENSIONS[language]}`),
    fileCount: Math.max(sources.length, 1),
    modifiedAt: Number(draft.modifiedAt) || 0,
    hasCode: sources.some((source) => typeof source === "string" && source.trim().length > 0),
  };
}

function formatDate(timestamp) {
  if (!timestamp) return "On this device";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "On this device";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
}

function createEmptyState(title, message) {
  const wrapper = document.createElement("div");
  wrapper.className = "empty-state";
  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = "▤";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const detail = document.createElement("p");
  detail.textContent = message;
  wrapper.append(icon, heading, detail);
  return wrapper;
}

function renderRecent() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const allDrafts = readDrafts();
  const drafts = allDrafts.filter((draft) => {
    const searchable = `${draft.projectName} ${draft.filename} ${draft.language} ${draft.fileCount} files`.toLocaleLowerCase();
    return searchable.includes(query);
  });
  let visibleExamples = 0;

  recentList.replaceChildren();
  drafts.forEach((draft) => {
    const row = document.createElement("div");
    row.className = "recent-row";

    const icon = document.createElement("span");
    icon.className = `file-icon ${draft.language}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = draft.language === "cpp" ? "C++" : draft.language.toUpperCase();

    const open = document.createElement("a");
    open.className = "recent-open";
    open.href = buildNotebookUrl(draft.language, draft.notebookId);
    open.setAttribute("aria-label", `Open ${draft.projectName}`);
    const title = document.createElement("span");
    title.className = "recent-name";
    title.textContent = draft.filename;
    const project = document.createElement("small");
    project.className = "recent-project";
    project.textContent = `${draft.projectName} · ${draft.fileCount} ${draft.fileCount === 1 ? "file" : "files"}`;
    open.append(title, project);

    const date = document.createElement("span");
    date.className = "recent-date";
    date.textContent = formatDate(draft.modifiedAt);

    const action = document.createElement("a");
    action.className = "recent-action";
    action.href = open.href;
    action.title = "Open notebook";
    action.setAttribute("aria-label", `Open ${draft.projectName}`);
    action.textContent = "↗";

    row.append(icon, open, date, action);
    recentList.appendChild(row);
  });

  if (!query && drafts.length === 0) {
    recentList.appendChild(window.TRI_CORE_AUTH_USER
      ? createEmptyState("No notebooks yet", "Create a notebook and it will appear here for quick access.")
      : createEmptyState("Sign in to view your notebooks", "Your saved work is private to your account and will appear here after you sign in."));
  }
  recentCaption.textContent = query
    ? `${drafts.length} ${drafts.length === 1 ? "result" : "results"}`
    : window.TRI_CORE_AUTH_USER
      ? allDrafts.length ? "Continue where you left off." : "Your saved work will show up here."
      : "Sign in to access your saved notebooks.";

  allFeatureCards.forEach((card) => {
    const searchable = (card.dataset.search || card.textContent).toLocaleLowerCase();
    card.hidden = Boolean(query) && !searchable.includes(query);
    if (!card.hidden) visibleExamples += 1;
  });
  searchEmpty.hidden = !(query && drafts.length === 0 && visibleExamples === 0);
}

async function persistDraft(language, projectName, filename, source) {
  const client = window.TRI_CORE_SUPABASE_CLIENT;
  const user = window.TRI_CORE_AUTH_USER;
  if (!client || !user) {
    window.TRI_CORE_REQUIRE_AUTH?.("Sign in to create and save notebooks to your account.");
    throw new Error("Sign in is required to save a notebook.");
  }
  const notebookId = createNotebookId();
  const draft = {
    language,
    notebookId,
    projectName,
    sources: [source],
    fileNames: [filename],
    modifiedAt: Date.now(),
  };
  try {
    localStorage.setItem(`${DRAFT_STORAGE_KEY}-notebook-${notebookId}-${language}`, JSON.stringify(draft));
  } catch (error) {
    // The account row is authoritative; browser caching is only a recovery aid.
  }
  const { error } = await client.from("notebooks").insert({
    id: notebookId,
    user_id: user.id,
    document: draft,
    modified_at: new Date(draft.modifiedAt).toISOString(),
  });
  if (error) throw new Error(`Notebook could not be saved to your account: ${error.message}`);
  return notebookId;
}

function collectLocalDraftDocuments() {
  const documents = [];
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(DRAFT_STORAGE_KEY)) continue;
      try {
        const document = JSON.parse(localStorage.getItem(key) || "null");
        if (!document || (!Array.isArray(document.sources) && typeof document.source !== "string")) continue;
        const language = LANGUAGES.includes(document.language) ? document.language : "c";
        const notebookId = String(document.notebookId || `legacy-${key.slice(DRAFT_STORAGE_KEY.length)}-${language}`);
        const sources = Array.isArray(document.sources) ? document.sources : [document.source || ""];
        const fileNames = Array.isArray(document.fileNames) ? document.fileNames : [document.filename || `main${EXTENSIONS[language]}`];
        documents.push({
          id: notebookId,
          document: {
            ...document,
            notebookId,
            language,
            projectName: String(document.projectName || "untitled_project"),
            sources,
            fileNames,
            modifiedAt: Number(document.modifiedAt) || Date.now(),
          },
        });
      } catch (error) {
        // Ignore malformed browser drafts and import other valid notebooks.
      }
    }
  } catch (error) {
    // Browser storage is optional; the cloud account remains the source of truth.
  }
  return documents;
}

async function loadCloudDrafts(client, user) {
  cloudMode = true;
  cloudDrafts = null;
  renderRecent();
  const { data, error } = await client.from("notebooks")
    .select("id, document, modified_at")
    .eq("user_id", user.id)
    .order("modified_at", { ascending: false });
  if (error) {
    recentCaption.textContent = `Cloud notebooks unavailable: ${error.message}`;
    return;
  }

  if (window.TRI_CORE_AUTH_USER?.id !== user.id) return;
  const rows = data || [];
  const savedIds = new Set(rows.map((row) => row.id));
  let importOwner = "";
  try { importOwner = localStorage.getItem(LOCAL_IMPORT_OWNER_KEY) || ""; } catch (error) { /* local storage can be disabled */ }
  const mayImportLocalDrafts = !importOwner || importOwner === user.id;
  const imports = mayImportLocalDrafts ? collectLocalDraftDocuments().filter((item) => !savedIds.has(item.id)) : [];
  for (const item of imports) {
    const { error: importError } = await client.from("notebooks").insert({
      id: item.id,
      user_id: user.id,
      document: item.document,
      modified_at: new Date(item.document.modifiedAt).toISOString(),
    });
    if (!importError) rows.push({ id: item.id, document: item.document, modified_at: new Date(item.document.modifiedAt).toISOString() });
  }
  cloudDrafts = rows.map((row) => {
    const document = row.document || {};
    const language = LANGUAGES.includes(document.language) ? document.language : "c";
    return normalizeDraft({ ...document, modifiedAt: document.modifiedAt || Date.parse(row.modified_at) }, language, row.id);
  });
  if (!importOwner) {
    try { localStorage.setItem(LOCAL_IMPORT_OWNER_KEY, user.id); } catch (error) { /* Cloud notebooks remain usable without local storage */ }
  }
  renderRecent();
}

function createNotebookId() {
  return globalThis.crypto?.randomUUID?.() || `nb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function buildNotebookUrl(language, notebookId) {
  const params = new URLSearchParams({ language });
  if (notebookId) params.set("notebookId", notebookId);
  return `index.html?${params.toString()}`;
}

function openNewNotebook(language) {
  if (!window.TRI_CORE_AUTH_USER) {
    window.TRI_CORE_REQUIRE_AUTH?.("Sign in to create and save notebooks to your account.");
    return;
  }
  const notebookId = createNotebookId();
  window.location.href = `index.html?new=1&language=${encodeURIComponent(language)}&notebookId=${encodeURIComponent(notebookId)}`;
}

document.querySelectorAll('a[href*="new=1"]').forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const url = new URL(link.href);
    openNewNotebook(LANGUAGES.includes(url.searchParams.get("language")) ? url.searchParams.get("language") : "c");
  });
});

document.getElementById("new-notebook").addEventListener("click", () => {
  openNewNotebook(document.getElementById("new-language").value);
});

document.getElementById("upload-notebook").addEventListener("click", () => {
  if (!window.TRI_CORE_AUTH_USER) {
    window.TRI_CORE_REQUIRE_AUTH?.("Sign in to upload and save notebooks to your account.");
    return;
  }
  document.getElementById("source-upload").click();
});

document.getElementById("source-upload").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const extension = file.name.toLowerCase().match(/\.(c|cpp|java|h|hpp|txt)$/)?.[1];
  const language = extension === "java" ? "java" : ["cpp", "hpp"].includes(extension) ? "cpp" : "c";
  const source = await file.text();
  const stem = file.name.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").trim() || "untitled";
  try {
    const notebookId = await persistDraft(language, stem, `${stem}${EXTENSIONS[language]}`, source);
    window.location.href = buildNotebookUrl(language, notebookId);
  } catch (error) {
    recentCaption.textContent = error.message;
  }
});

const EXAMPLES = {
  welcome: {
    language: "c",
    title: "Welcome to Tri-Core",
    filename: "welcome.c",
    source: `#include <stdio.h>\n\nint main() {\n    printf("Hello, Tri-Core!\\n");\n    return 0;\n}\n`,
  },
  cpp: {
    language: "cpp",
    title: "C++ essentials",
    filename: "essentials.cpp",
    source: `#include <iostream>\nusing namespace std;\n\nint main() {\n    int total = 0;\n    for (int i = 1; i <= 5; i++) {\n        total = total + i;\n    }\n    cout << "Sum: " << total << endl;\n    return 0;\n}\n`,
  },
  java: {
    language: "java",
    title: "Java quick start",
    filename: "Main.java",
    source: `public class Main {\n    public static void main() {\n        int answer = 6 * 7;\n        System.out.println("The answer is " + answer);\n    }\n}\n`,
  },
};

featureCards.forEach((card) => {
  card.addEventListener("click", async () => {
    const example = EXAMPLES[card.dataset.example];
    if (!example) return;
    try {
      const notebookId = await persistDraft(example.language, example.title, example.filename, example.source);
      window.location.href = buildNotebookUrl(example.language, notebookId);
    } catch (error) {
      recentCaption.textContent = error.message;
    }
  });
});

searchInput.addEventListener("input", renderRecent);
document.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
});

renderRecent();

function refreshAuthenticatedNotebooks() {
  if (window.TRI_CORE_AUTH_USER && window.TRI_CORE_SUPABASE_CLIENT) {
    loadCloudDrafts(window.TRI_CORE_SUPABASE_CLIENT, window.TRI_CORE_AUTH_USER);
  }
}

document.addEventListener("tri-core-auth-state", (event) => {
  if (event.detail?.user && event.detail?.client) loadCloudDrafts(event.detail.client, event.detail.user);
});

try {
  const notebookChannel = new BroadcastChannel("tri-core-notebooks");
  notebookChannel.addEventListener("message", (event) => {
    if (event.data?.type === "notebook-saved") refreshAuthenticatedNotebooks();
  });
} catch (error) {
  // BroadcastChannel is optional for browsers where it is unavailable.
}

window.addEventListener("focus", refreshAuthenticatedNotebooks);
window.addEventListener("pageshow", refreshAuthenticatedNotebooks);

refreshAuthenticatedNotebooks();
