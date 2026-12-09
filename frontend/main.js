import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { QueueModel, bytes, duration, canonicalLinks } from "./model.js";
import harborIcon from "./assets/harbor.svg";
import "./style.css";
import "./layout.css";

const icons = {
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  folder: '<path d="M3 7V4h6l2 3h10v13H3z"/>',
  import: '<path d="M14 2H5v20h14V7zm0 0v5h5M8 14h8m-4-4v8m-3-3 3 3 3-3"/>',
  arrow: '<path d="M7 17 17 7M7 7h10v10"/>',
};
const icon = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
document.querySelector("#app").innerHTML = `
  <header class="topbar"><div class="brand"><img class="brand-icon" src="${harborIcon}" alt=""><div><h1>Bunkr Harbor</h1><p>Album & video downloader</p></div></div><div class="header-actions"><span class="local-label">Your files. Your computer.</span><button id="source" class="quiet">Source code ${icon("arrow")}</button></div></header>
  <main><section class="setup" aria-label="Download settings"><div class="link-entry"><label for="links">Add Bunkr links <span id="link-count">0 links</span></label><textarea id="links" spellcheck="false" placeholder="Paste album or individual file links, one per line.&#10;https://bunkr.cr/a/album-id"></textarea><div class="input-bottom"><span>Albums are counted before downloading.</span><button class="quiet import" id="import">${icon("import")} Import .txt</button></div></div>
    <div class="options"><label for="destination">Download folder</label><div class="folder-input"><input id="destination" readonly placeholder="Choose a folder"><button id="browse" title="Choose destination folder" aria-label="Choose destination folder">${icon("folder")}</button></div>
    <fieldset><legend>Include</legend><label class="check"><input type="checkbox" id="videos" checked> Videos</label><label class="check"><input type="checkbox" id="images" checked> Images</label><label class="check"><input type="checkbox" id="other" checked> Other files</label></fieldset>
    <div class="start-actions"><span>Missing files download again.<br>Complete files stay untouched.</span><button id="start" class="primary">${icon("download")} Scan & download</button><button id="stop" class="stop" hidden>Stop downloading</button></div></div>
  </section>
  <section class="workspace" aria-label="Download queue"><div class="section-head"><h2>Your downloads</h2><span id="state" class="state">Ready</span></div>
    <div id="notice" role="alert" hidden></div>
    <div id="empty" class="empty"><div class="empty-icon">${icon("folder")}</div><h3>A home for your downloads.</h3><p>Add a few links and choose where to save them.<br>File counts, progress and a finish estimate appear here.</p></div>
    <div id="progress-area" hidden><div class="queue-head"><h3 id="queue-title">Counting your files…</h3><span id="queue-percent"></span></div><progress id="overall" max="100" value="0" aria-label="Whole queue progress"></progress><p id="counts" class="counts" aria-live="polite"></p><p id="excluded" class="muted"></p>
      <div class="estimate"><span id="eta-label">Estimated finish</span><strong id="eta">Available after scanning</strong><span id="eta-remaining"></span></div>
      <div class="current"><div class="file-heading"><span>Current file</span><span id="file-percent"></span></div><strong id="filename">Resolving album…</strong><progress id="file-progress" max="100" aria-label="Current file progress"></progress><div class="transfer"><span id="file-size">Waiting for download data</span><span id="speed"></span></div></div>
      <div class="links-panel"><div class="list-head"><h3>Links</h3><button id="retry" class="quiet" hidden>Retry unfinished links</button></div><ul id="queue" class="queue"></ul></div>
    </div>
    <details id="activity"><summary>Activity <span id="activity-count">0 events</span></summary><ol id="messages" aria-label="Download activity"></ol></details>
  </section></main><footer><span>Files stay on your computer. No account needed.</span><button id="open-folder" class="quiet">${icon("folder")} Open download folder</button></footer>`;

const $ = (id) => document.getElementById(id);
let model = null;
let busy = false;
let stopping = false;
function notice(message = "") {
  $("notice").textContent = message;
  $("notice").hidden = !message;
}
function settings() {
  return {
    links: $("links").value,
    destination: $("destination").value,
    selection: {
      videos: $("videos").checked,
      images: $("images").checked,
      other: $("other").checked,
    },
  };
}
function saveSettings() {
  try {
    localStorage.setItem("harbor-settings", JSON.stringify(settings()));
  } catch {
    /* Storage may be disabled. */
  }
}
function updateLinkCount() {
  const count = $("links").value.trim().split(/\s+/).filter(Boolean).length;
  $("link-count").textContent = `${count} link${count === 1 ? "" : "s"}`;
  saveSettings();
}
function setBusy(value) {
  busy = value;
  for (const id of [
    "links",
    "import",
    "browse",
    "videos",
    "images",
    "other",
    "start",
  ])
    $(id).disabled = value;
  $("start").hidden = value;
  $("stop").hidden = !value;
  $("stop").disabled = false;
}
function makeRows() {
  $("queue").replaceChildren();
  for (const row of model.rows) {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.className = "url";
    name.textContent = row.url;
    name.title = row.url;
    const count = document.createElement("span");
    count.className = "row-count";
    const state = document.createElement("span");
    state.className = "row-state";
    li.append(name, count, state);
    $("queue").append(li);
  }
}
function render() {
  if (!model) return;
  $("empty").hidden = true;
  $("progress-area").hidden = false;
  const names = {
    scanning: "Scanning",
    downloading: "Downloading",
    stopped: "Stopped",
    error: "Needs attention",
    complete: "Complete",
  };
  $("state").textContent = stopping ? "Stopping…" : names[model.phase];
  $("state").dataset.phase = model.phase;
  $("queue-title").textContent =
    model.total === null
      ? "Counting your files…"
      : `${model.total} files in this queue`;
  $("queue-percent").textContent =
    model.total === null ? "" : `${Math.floor(model.percent)}%`;
  if (model.total === null && busy) $("overall").removeAttribute("value");
  else $("overall").value = model.percent;
  $("counts").textContent =
    model.total === null
      ? "All links are scanned before any file downloads."
      : `${model.saved} saved · ${model.existing} already on disk · ${model.failed} failed · ${model.left} left`;
  const excluded = Object.entries(model.excluded)
    .filter(([, n]) => n)
    .map(([kind, n]) => `${n} ${kind === "other" ? "other files" : kind}`);
  $("excluded").textContent = excluded.length
    ? `Excluded by your file-type choices: ${excluded.join(", ")} (skipped)`
    : "All selected file types are included.";
  const eta = model.eta();
  $("eta-label").textContent = busy ? "Estimated finish" : "Queue status";
  $("eta").textContent =
    model.phase === "scanning"
      ? "Scanning albums first"
      : !busy
        ? names[model.phase]
        : eta === null
          ? "Learning your download speed…"
          : new Date(
              Date.now() + Math.min(eta, 315360000) * 1000,
            ).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            });
  $("eta-remaining").textContent =
    busy && eta !== null
      ? `About ${duration(eta)} remaining · estimate updates as files download`
      : !busy
        ? "Click Scan & download to run this queue again."
        : "An estimate appears once download data is available.";
  $("filename").textContent =
    model.filename ||
    (model.phase === "scanning"
      ? "Reading album information…"
      : "Waiting for the next file…");
  $("filename").title = model.filename;
  $("file-percent").textContent = model.currentTotal
    ? `${(model.fraction * 100).toFixed(1)}%`
    : "";
  if (model.currentTotal) $("file-progress").value = model.fraction * 100;
  else if (busy) $("file-progress").removeAttribute("value");
  else $("file-progress").value = 0;
  $("file-size").textContent = model.currentTotal
    ? `${bytes(model.currentBytes)} of ${bytes(model.currentTotal)}`
    : model.currentBytes
      ? `${bytes(model.currentBytes)} · size unknown`
      : busy
        ? "Waiting for download data"
        : "No active transfer";
  $("speed").textContent =
    model.speed && model.phase === "downloading"
      ? `${bytes(model.speed)}/s`
      : "";
  [...$("queue").children].forEach((li, i) => {
    const row = model.rows[i];
    li.children[1].textContent = row.count === null ? "" : `${row.count} files`;
    li.children[2].textContent = row.state;
    li.dataset.state = row.state;
  });
  $("retry").hidden = busy || !model.rows.some((r) => r.state !== "Complete");
  $("activity-count").textContent = `${model.messages.length} events`;
  const wasAtBottom =
    $("messages").scrollTop + $("messages").clientHeight >=
    $("messages").scrollHeight - 30;
  $("messages").replaceChildren(
    ...model.messages.map((item) => {
      const li = document.createElement("li");
      const time = document.createElement("time");
      time.textContent = item.time;
      const text = document.createElement("span");
      text.textContent = item.message;
      li.className = item.error ? "error" : "";
      li.append(time, text);
      return li;
    }),
  );
  if (wasAtBottom) $("messages").scrollTop = $("messages").scrollHeight;
}
async function start(text = $("links").value) {
  notice();
  stopping = false;
  let links;
  try {
    links = canonicalLinks(text);
  } catch (error) {
    return notice(error.message);
  }
  const args = { ...settings(), links: links.join("\n") };
  if (!Object.values(args.selection).some(Boolean))
    return notice("Choose at least one file type to download.");
  saveSettings();
  model = new QueueModel(links);
  makeRows();
  setBusy(true);
  render();
  try {
    await invoke("start_queue", args);
  } catch (error) {
    model.apply({ event: "done", error: String(error) });
    setBusy(false);
    notice(String(error));
    render();
  }
}
async function action(command, args = {}) {
  try {
    return await invoke(command, args);
  } catch (error) {
    notice(String(error));
  }
}
$("start").addEventListener("click", () => start());
$("stop").addEventListener("click", async () => {
  stopping = true;
  $("stop").disabled = true;
  render();
  await action("stop_queue");
});
$("browse").addEventListener("click", async () => {
  const folder = await action("choose_folder");
  if (folder) {
    $("destination").value = folder;
    saveSettings();
  }
});
$("import").addEventListener("click", async () => {
  const text = await action("import_links");
  if (text) {
    $("links").value = text;
    updateLinkCount();
  }
});
$("open-folder").addEventListener("click", () =>
  action("open_folder", { destination: $("destination").value }),
);
$("source").addEventListener("click", () => action("source_code"));
$("retry").addEventListener("click", () =>
  start(
    model.rows
      .filter((r) => r.state !== "Complete")
      .map((r) => r.url)
      .join("\n"),
  ),
);
$("links").addEventListener("input", updateLinkCount);
for (const id of ["videos", "images", "other"])
  $(id).addEventListener("change", saveSettings);
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.key === "Enter" && !busy) start();
});

try {
  const stored = JSON.parse(localStorage.getItem("harbor-settings") || "{}");
  $("links").value = stored.links || "";
  $("destination").value = stored.destination || "";
  for (const id of ["videos", "images", "other"])
    $(id).checked = stored.selection?.[id] ?? true;
} catch {
  /* Ignore an invalid stored preference. */
}
updateLinkCount();
try {
  await listen("download-event", ({ payload }) => {
    if (!model) return;
    model.apply(payload);
    if (payload.event === "done") {
      stopping = false;
      setBusy(false);
      if (model.error) {
        notice(model.error);
        $("activity").open = true;
      }
    }
    render();
  });
  if (!$("destination").value) {
    $("destination").value = await invoke("default_folder");
    saveSettings();
  }
} catch {
  notice(
    "Open the desktop app to download. This browser view only displays the interface.",
  );
  $("start").disabled = true;
}
setInterval(() => {
  if (busy) render();
}, 1000);
