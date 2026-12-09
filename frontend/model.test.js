import test from "node:test";
import assert from "node:assert/strict";
import { QueueModel, canonicalLinks } from "./model.js";

test("more files than scanned is never reported as complete", () => {
  const m = new QueueModel(["a"]);
  m.apply({ event: "scanned", index: 0, count: 1 });
  m.apply({
    event: "queue_ready",
    total: 1,
    bytes_total: 0,
    sizes_known: false,
  });
  m.apply({ event: "success", index: 0, path: "first", size: 5 });
  m.apply({ event: "success", index: 0, path: "second", size: 5 });
  m.apply({ event: "link_done", index: 0, ok: true });
  m.apply({ event: "done", stopped: false, error: null });
  assert.equal(m.phase, "error");
  assert.equal(m.rows[0].state, "Needs retry");
});

test("canonical duplicates use the same queue rows as Rust", () => {
  assert.deepEqual(
    canonicalLinks(
      "https://bunkr.cr/a/a?x=1 https://app.bunkr.cr/a/a#x https://bunkr.cr/v/b",
    ),
    ["https://bunkr.cr/a/a", "https://bunkr.cr/v/b"],
  );
  assert.throws(() => canonicalLinks("https://bunkr.cr.evil.com/a/a"));
});

test("link count mismatch stays retryable", () => {
  const m = new QueueModel(["a"]);
  m.apply({ event: "scanned", index: 0, count: 2 });
  m.apply({
    event: "queue_ready",
    total: 2,
    bytes_total: 0,
    sizes_known: false,
  });
  m.apply({ event: "success", index: 0, path: "a", size: 5 });
  m.apply({ event: "link_done", index: 0, ok: true });
  m.apply({ event: "done", stopped: false, error: null });
  assert.equal(m.rows[0].state, "Needs retry");
  assert.equal(m.phase, "error");
});

test("queue ETA uses total bytes and accounts for current file", () => {
  const m = new QueueModel(["https://bunkr.cr/a/a"], 0);
  m.apply(
    { event: "queue_ready", total: 10, bytes_total: 10000, sizes_known: true },
    0,
  );
  m.apply({ event: "success", path: "one.mp4", size: 1000 });
  m.apply({ event: "skip", path: "two.mp4", size: 1000 });
  m.apply({ event: "progress", downloaded: 500, total: 1000, speed: 100 });
  assert.equal(m.eta(20000), 75);
  assert.equal(m.left, 8);
  assert.equal(m.percent, 25);
});
test("unknown sizes fall back to observed time per file", () => {
  const m = new QueueModel([], 0);
  m.apply(
    { event: "queue_ready", total: 10, bytes_total: 0, sizes_known: false },
    0,
  );
  assert.equal(m.eta(0), null);
  m.apply({ event: "success", path: "a", size: 100 });
  assert.equal(m.eta(10000), 90);
});
test("excluded images and other files are separate from verified existing files", () => {
  const m = new QueueModel(["a"]);
  m.apply({
    event: "queue_ready",
    total: 2,
    bytes_total: 20,
    sizes_known: true,
    excluded: { images: 3, other: 4, videos: 0 },
  });
  m.apply({ event: "skip", path: "a", size: 10, reason: "existing_verified" });
  assert.equal(m.left, 1);
  assert.equal(m.excluded.images, 3);
  assert.equal(m.existing, 1);
  assert.match(m.messages.at(-1).message, /size verified/);
});
test("stop retains remaining counts and failed links can be retried", () => {
  const m = new QueueModel(["a"]);
  m.apply({
    event: "queue_ready",
    total: 4,
    bytes_total: 0,
    sizes_known: false,
  });
  m.apply({ event: "link", index: 0 });
  m.apply({ event: "failed", path: "a", size: 0 });
  m.apply({ event: "done", stopped: true, error: null });
  assert.equal(m.left, 3);
  assert.equal(m.phase, "stopped");
  assert.equal(m.rows[0].state, "Stopped");
  assert.equal(m.eta(), null);
});
test("failures and unresolved files are never presented as complete", () => {
  const m = new QueueModel(["a"]);
  m.apply({
    event: "queue_ready",
    total: 2,
    bytes_total: 0,
    sizes_known: false,
  });
  m.apply({ event: "success", path: "a", size: 5 });
  m.apply({ event: "done", stopped: false, error: null });
  assert.equal(m.phase, "error");
});
