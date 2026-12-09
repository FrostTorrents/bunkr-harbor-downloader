export function canonicalLinks(text) {
  const links = [];
  for (const value of text.trim().split(/\s+/).filter(Boolean)) {
    let url;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`Invalid link: ${value}`);
    }
    const host = url.hostname.replace(/^app\./, "");
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port ||
      !/^bunkr+\.[a-z]+$/.test(host) ||
      !/^(a|f|v|i|d)\/[^/]+$/.test(path)
    )
      throw new Error(`Use a Bunkr album or file link: ${value}`);
    const canonical = `https://${host}/${path}`;
    if (!links.includes(canonical)) links.push(canonical);
  }
  if (!links.length)
    throw new Error("Paste at least one Bunkr album or file link.");
  if (links.length > 1000)
    throw new Error("Please use at most 1,000 links per queue.");
  return links;
}

export function bytes(value = 0) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(i ? 1 : 0)} ${units[i]}`;
}

export function duration(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
}

export class QueueModel {
  constructor(links = [], now = Date.now()) {
    this.rows = links.map((url) => ({
      url,
      state: "Waiting",
      count: null,
      processed: 0,
    }));
    this.phase = "scanning";
    this.total = null;
    this.saved = this.existing = this.failed = this.finishedBytes = 0;
    this.currentBytes = this.currentTotal = this.speed = 0;
    this.totalBytes = 0;
    this.sizesKnown = false;
    this.started = now;
    this.excluded = { videos: 0, images: 0, other: 0 };
    this.filename = "";
    this.error = "";
    this.messages = [];
  }
  get processed() {
    return this.saved + this.existing + this.failed;
  }
  get left() {
    return this.total === null
      ? null
      : Math.max(0, this.total - this.processed);
  }
  get fraction() {
    return this.currentTotal
      ? Math.min(1, this.currentBytes / this.currentTotal)
      : 0;
  }
  get percent() {
    return this.total
      ? Math.min(100, ((this.processed + this.fraction) / this.total) * 100)
      : 0;
  }
  log(message, error = false) {
    if (!message) return;
    this.messages.push({
      message,
      error,
      time: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    });
    if (this.messages.length > 150) this.messages.shift();
  }
  eta(now = Date.now()) {
    if (this.phase !== "downloading" || this.left === null) return null;
    if (!this.left) return 0;
    if (this.sizesKnown && this.speed > 0)
      return (
        Math.max(0, this.totalBytes - this.finishedBytes - this.currentBytes) /
        this.speed
      );
    const observed = this.saved + this.fraction;
    return observed > 0
      ? ((now - this.started) / 1000 / observed) *
          Math.max(0, this.left - this.fraction)
      : null;
  }
  apply(e, now = Date.now()) {
    const row = this.rows[e.index];
    switch (e.event) {
      case "scan_link":
        if (row) row.state = "Scanning";
        break;
      case "scanning":
        if (row) row.count = e.count;
        break;
      case "scanned":
        if (row) {
          row.state = "Ready";
          row.count = e.count;
        }
        break;
      case "queue_ready":
        this.total = e.total;
        this.totalBytes = e.bytes_total;
        this.sizesKnown = e.sizes_known;
        this.excluded = e.excluded || this.excluded;
        this.started = now;
        this.phase = "downloading";
        this.log(`Scan complete. ${e.total} matching files found.`);
        break;
      case "link":
        if (row) row.state = "Downloading";
        break;
      case "start":
        this.filename = e.path.split(/[\\/]/).pop();
        this.currentBytes = this.currentTotal = 0;
        break;
      case "progress":
        this.currentBytes = e.downloaded;
        this.currentTotal = e.total || 0;
        this.speed = this.speed ? this.speed * 0.75 + e.speed * 0.25 : e.speed;
        break;
      case "success":
      case "skip":
      case "failed":
        if (row) row.processed++;
        if (e.event === "success") this.saved++;
        else if (e.event === "skip") this.existing++;
        else this.failed++;
        this.finishedBytes += e.size || 0;
        this.currentBytes = this.currentTotal = 0;
        this.log(
          `${e.event === "success" ? "Saved" : e.event === "skip" ? "Already on disk (size verified)" : "Failed"}: ${e.path.split(/[\\/]/).pop()}`,
          e.event === "failed",
        );
        break;
      case "link_done":
        if (row) {
          const mismatch = row.count !== null && row.count !== row.processed;
          row.state = e.ok && !mismatch ? "Complete" : "Needs retry";
          if (mismatch)
            this.log(
              `Album changed or extraction was incomplete: ${row.processed} of ${row.count} files processed. Retry this link.`,
              true,
            );
        }
        break;
      case "log":
        this.log(e.message, /\[error\]/i.test(e.message));
        break;
      case "error":
        this.error = e.message;
        this.log(e.message, true);
        break;
      case "done":
        this.error = e.error || this.error;
        for (const item of this.rows) {
          if (["Scanning", "Downloading"].includes(item.state))
            item.state = e.stopped ? "Stopped" : "Needs retry";
        }
        this.phase = e.stopped
          ? "stopped"
          : this.error ||
              this.failed ||
              this.left > 0 ||
              this.rows.some((item) => item.state !== "Complete")
            ? "error"
            : "complete";
        if (this.error) this.log(this.error, true);
        this.currentBytes = this.currentTotal = this.speed = 0;
        break;
    }
  }
}
