import "server-only";

/**
 * A time-boxed Server-Sent Events stream of a run's events. It polls for events after the last one sent,
 * closes when the run has finished and nothing is left, and also closes on its own before the platform's
 * function limit, so a long run is served by several short requests: the browser's EventSource reconnects
 * after `retry` ms and sends Last-Event-ID, and the next request resumes from there. A comment line keeps
 * an idle connection from being dropped by proxies.
 */
export interface StreamEvent {
  seq: number;
  type: string;
}

export interface StreamSource<E extends StreamEvent> {
  /** Events with a sequence number above `after`, in order. */
  after: (after: number) => Promise<E[]>;
  finished: () => Promise<boolean>;
  signal: AbortSignal;
}

export interface StreamTiming {
  pollMs: number;
  closeAfterMs: number;
  heartbeatMs: number;
  retryMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export const TIMING: StreamTiming = {
  pollMs: 1000,
  closeAfterMs: 50_000,
  heartbeatMs: 15_000,
  retryMs: 1000,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const frame = (event: StreamEvent) =>
  `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

/**
 * The events up to the first missing sequence number. A run's step rows are written without waiting for one
 * another, so a later event can be readable before an earlier one; sending it first would skip the earlier one.
 */
export function inOrder<E extends StreamEvent>(events: E[], after: number): E[] {
  const out: E[] = [];
  let next = Math.max(after, 0) + 1;
  for (const event of events) {
    if (event.seq !== next) break;
    out.push(event);
    next += 1;
  }
  return out;
}

/** In order while the run writes; once it has finished, everything left (a failed write leaves a gap for good). */
async function readable<E extends StreamEvent>(source: StreamSource<E>, after: number): Promise<E[]> {
  const listed = await source.after(after);
  const ordered = inOrder(listed, after);
  if (ordered.length === listed.length) return ordered;
  return (await source.finished()) ? listed : ordered;
}

export function eventStream<E extends StreamEvent>(
  source: StreamSource<E>,
  startAfter: number,
  timing: StreamTiming = TIMING,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const started = timing.now();
  let after = startAfter;
  let lastWrite = started;
  /** One poll: "closed", "wrote" (events or a heartbeat) or "idle". */
  const poll = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
    const events = await readable(source, after);
    for (const event of events) {
      after = event.seq;
      controller.enqueue(encoder.encode(frame(event)));
    }
    const now = timing.now();
    const done = events.length === 0 && (await source.finished());
    if (done || source.signal.aborted || now - started >= timing.closeAfterMs) {
      controller.close();
      return "closed";
    }
    if (events.length === 0 && now - lastWrite < timing.heartbeatMs) return "idle";
    if (events.length === 0) controller.enqueue(encoder.encode(": ping\n\n"));
    lastWrite = now;
    return "wrote";
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`retry: ${timing.retryMs}\n\n`));
    },
    // A pull that enqueues nothing is never called again (the stream waits for a new read), so each pull
    // polls until it has written something or closed the stream.
    async pull(controller) {
      for (;;) {
        const result = await poll(controller);
        if (result === "closed") return;
        await timing.sleep(timing.pollMs);
        if (result === "wrote") return;
      }
    },
  });
}
