// The browser, loader and frame sampler all use the page performance clock.
// Never retain a raw URL, referrer, query string, stack or task attribution.
const LIMIT = 768, BUFFER = 1024;
const ms = t => Math.round(t * 10) / 10;
const files = /^(?:(?:ambience|anims|audio|hdr|models|nav|textures|pvs)\/[\w./-]+\.(?:json|webp|glb|bin|hdr|ogg|png|jpg|gltf)|[\w.-]+\.(?:woff2?|js|wasm|css))$/i;

function gamePath(url, root) {
  if (!root || typeof url !== 'string') return;
  try {
    const u = new URL(url, root);
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return;
    const path = u.pathname.slice(root.pathname.length);
    if (path.length <= 180 && files.test(path)) return path;
  } catch { /* malformed or unavailable browser metadata */ }
}

// A zero-byte transfer alone is inconclusive. A validated response can
// reuse its cached body but still requires a network round trip.
function delivery(entry) {
  if (entry.responseStatus === 304) return 'revalidated';
  if (entry.deliveryType === 'cache') return 'cache';
  if (entry.transferSize > 0) return 'network';
  return entry.transferSize === 0 && entry.decodedBodySize > 0 ? 'likelyCache' : 'unknown';
}

export class AssetTiming {
  constructor() {
    this.operations = [];
    this.tasks = [];
    this.trimmed = false;
    try {
      this.root = new URL('./assets/', document.baseURI);
      performance.setResourceTimingBufferSize?.(BUFFER);
    } catch { /* Loader timings still work without Resource Timing. */ }
    try {
      if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
        this.observer = new PerformanceObserver(entries => this.addTasks(entries.getEntries()));
        this.observer.observe({ type: 'longtask' });
      }
    } catch { this.observer = null; }
  }

  addTasks(entries) {
    for (const e of entries) {
      if (this.tasks.length >= 128) { this.tasks.shift(); this.trimmed = true; }
      this.tasks.push({ startMs: ms(e.startTime), endMs: ms(e.startTime + e.duration) });
    }
  }

  begin(kind, url) {
    const path = url == null ? undefined : gamePath(url, this.root);
    if (url != null && !path) return;
    if (this.operations.length >= LIMIT) { this.operations.shift(); this.trimmed = true; }
    const op = { kind, path, startMs: ms(performance.now()), endMs: null };
    this.operations.push(op);
    return (ok = true) => {
      if (op.endMs != null) return;
      op.endMs = ms(performance.now());
      if (!ok) op.failed = true;
    };
  }

  // Only scan Resource Timing on explicit export. Keep a two-second lead-in
  // and operations in flight at launch, including those still pending at save.
  report(start, end, stalls) {
    const from = start - 2000;
    const relevant = e => e.startMs <= end && (e.endMs == null || e.endMs >= from);
    const requests = [];
    const earlierDelivery = { network: 0, revalidated: 0, cache: 0, likelyCache: 0, unknown: 0 };
    let available = false, bufferFull = false, earlierRequests = 0, lastEarlierEndMs = null;
    try {
      const entries = performance.getEntriesByType('resource');
      available = !!this.root;
      bufferFull = entries.length >= BUFFER;
      for (const e of entries) {
        const path = gamePath(e.name, this.root);
        if (!path || e.startTime > end) continue;
        if (e.responseEnd < from) {
          earlierRequests++;
          earlierDelivery[delivery(e)]++;
          lastEarlierEndMs = Math.max(lastEarlierEndMs ?? 0, ms(e.responseEnd));
          continue;
        }
        requests.push({ path, startMs: ms(e.startTime), endMs: ms(e.responseEnd), delivery: delivery(e) });
      }
    } catch { /* A restricted browser must still be able to save reports. */ }
    if (this.observer) {
      try { this.addTasks(this.observer.takeRecords()); }
      catch { this.trimmed = true; }
    }
    // Retain the page's LOD cache history even after a long wait in the
    // lobby. This lets a report distinguish an early flush from no writes.
    const operations = this.operations.filter(e => relevant(e) ||
      (e.kind.startsWith('lod') && e.startMs <= end)).map(e => ({ ...e }));
    const longTasks = this.tasks.filter(relevant);
    const relevantRequests = requests.slice(-LIMIT);
    // Use indices so an operation spanning multiple gaps is only stored once.
    // Overlap is temporal evidence only. Async time is not CPU time.
    const matches = stalls.map(s => {
      const until = ms(s.atMs + s.frameMs), since = ms(until - s.gapMs);
      const overlaps = list => list.flatMap((e, i) =>
        e.startMs < until && (e.endMs == null || e.endMs > since) ? [i] : []);
      return { frame: s.frame, gapStartMs: since, gapEndMs: until,
        requests: overlaps(relevantRequests), operations: overlaps(operations), longTasks: overlaps(longTasks) };
    });
    return {
      matchStartMs: ms(start), lastFrameEndMs: ms(end), leadInMs: 2000,
      resourceTimingAvailable: available, longTasksAvailable: !!this.observer,
      possiblyTruncated: bufferFull || this.trimmed || requests.length > LIMIT,
      earlierRequests, earlierDelivery, lastEarlierEndMs,
      requests: relevantRequests, operations, longTasks, matches,
    };
  }
}
