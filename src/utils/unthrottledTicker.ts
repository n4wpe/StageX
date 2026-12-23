type TickerCallback = () => void;

interface WorkerOutboundMessage {
  type: 'timeout' | 'interval';
  id: number;
}

const WORKER_SOURCE = `
const timeouts = new Map();
const intervals = new Map();

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg.type !== 'string') return;
  if (msg.type === 'setTimeout') {
    if (timeouts.has(msg.id)) {
      clearTimeout(timeouts.get(msg.id));
    }
    const handle = setTimeout(() => {
      timeouts.delete(msg.id);
      self.postMessage({ type: 'timeout', id: msg.id });
    }, Math.max(0, Number(msg.ms) || 0));
    timeouts.set(msg.id, handle);
  } else if (msg.type === 'clearTimeout') {
    if (timeouts.has(msg.id)) {
      clearTimeout(timeouts.get(msg.id));
      timeouts.delete(msg.id);
    }
  } else if (msg.type === 'setInterval') {
    if (intervals.has(msg.id)) {
      clearInterval(intervals.get(msg.id));
    }
    const ms = Math.max(16, Number(msg.ms) || 16);
    const handle = setInterval(() => {
      self.postMessage({ type: 'interval', id: msg.id });
    }, ms);
    intervals.set(msg.id, handle);
  } else if (msg.type === 'clearInterval') {
    if (intervals.has(msg.id)) {
      clearInterval(intervals.get(msg.id));
      intervals.delete(msg.id);
    }
  }
};
`;

let nextTimerId = 1;
let sharedWorker: Worker | null = null;
let workerInitFailed = false;
const timeoutHandlers = new Map<number, TickerCallback>();
const intervalHandlers = new Map<number, TickerCallback>();

function getUnthrottledWorker(): Worker | null {
  if (workerInitFailed) return null;
  if (typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  if (sharedWorker) return sharedWorker;

  try {
    const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);
    URL.revokeObjectURL(url);

    worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
      const data = event.data;
      if (!data) return;
      if (data.type === 'timeout') {
        const cb = timeoutHandlers.get(data.id);
        if (cb) {
          timeoutHandlers.delete(data.id);
          cb();
        }
      } else if (data.type === 'interval') {
        const cb = intervalHandlers.get(data.id);
        if (cb) {
          cb();
        }
      }
    };

    worker.onerror = () => {
      workerInitFailed = true;
      sharedWorker = null;
    };

    sharedWorker = worker;
    return sharedWorker;
  } catch {
    workerInitFailed = true;
    sharedWorker = null;
    return null;
  }
}

/**
 * Schedules a one-shot callback driven by a Dedicated Web Worker so it is NOT
 * clamped to >=1000ms when OBS Browser Source or Chrome is occluded/behind CS2.
 */
export function scheduleUnthrottledTimeout(callback: TickerCallback, delayMs: number): () => void {
  const safeDelay = Math.max(0, Number.isFinite(delayMs) ? delayMs : 0);
  const worker = getUnthrottledWorker();
  if (!worker) {
    const timer = globalThis.setTimeout(callback, safeDelay);
    return () => globalThis.clearTimeout(timer);
  }

  const id = nextTimerId++;
  timeoutHandlers.set(id, callback);
  worker.postMessage({ type: 'setTimeout', id, ms: safeDelay });

  return () => {
    if (timeoutHandlers.delete(id)) {
      worker.postMessage({ type: 'clearTimeout', id });
    }
  };
}

/**
 * Subscribes to a fixed-cadence Worker interval that keeps ticking smoothly even
 * when the OBS window is occluded or minimized.
 */
export function subscribeUnthrottledInterval(callback: TickerCallback, intervalMs: number): () => void {
  const safeInterval = Math.max(16, Number.isFinite(intervalMs) ? Math.round(intervalMs) : 50);
  const worker = getUnthrottledWorker();
  if (!worker) {
    const timer = globalThis.setInterval(callback, safeInterval);
    return () => globalThis.clearInterval(timer);
  }

  const id = nextTimerId++;
  intervalHandlers.set(id, callback);
  worker.postMessage({ type: 'setInterval', id, ms: safeInterval });

  return () => {
    if (intervalHandlers.delete(id)) {
      worker.postMessage({ type: 'clearInterval', id });
    }
  };
}

/**
 * Replaces double-requestAnimationFrame CSS reveal patterns (`rAF -> rAF -> setRevealed(true)`).
 * When OBS is not on top, rAF stops firing and elements freeze invisible at opacity 0.
 * This schedules a short Worker tick (plus an optional immediate frame check when visible)
 * so transitions always start promptly regardless of window occlusion.
 */
export function triggerUnthrottledReveal(callback: TickerCallback, delayMs = 24): () => void {
  let cancelled = false;
  let rafId: number | null = null;
  let cancelWorker: (() => void) | null = null;

  const fire = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (cancelWorker) {
      cancelWorker();
      cancelWorker = null;
    }
    callback();
  };

  cancelWorker = scheduleUnthrottledTimeout(fire, delayMs);

  // When foregrounded, allow rAF -> rAF to commit right away on VSync if it finishes before delayMs
  if (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    typeof requestAnimationFrame === 'function'
  ) {
    let raf2Id: number | null = null;
    rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      raf2Id = requestAnimationFrame(() => {
        fire();
      });
    });
    const origCancelWorker = cancelWorker;
    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (raf2Id !== null) cancelAnimationFrame(raf2Id);
      origCancelWorker();
    };
  }

  return () => {
    cancelled = true;
    if (cancelWorker) {
      cancelWorker();
      cancelWorker = null;
    }
  };
}
