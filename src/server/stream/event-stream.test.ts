import { describe, expect, it } from "vitest";
import { eventStream, TIMING, type StreamEvent, type StreamTiming } from "./event-stream";

/** A fake clock: each sleep moves time forward, so a 50 s stream reads in microseconds. */
function fakeTiming(over: Partial<StreamTiming> = {}): StreamTiming & { sleeps: () => number } {
  let now = 0;
  let sleeps = 0;
  return {
    ...TIMING,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      sleeps += 1;
    },
    sleeps: () => sleeps,
    ...over,
  };
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const reader = stream.getReader();
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
    text += decoder.decode(chunk.value);
  return text;
}

const event = (seq: number): StreamEvent => ({ seq, type: "run.step.finished" });

describe("eventStream", () => {
  it("tells the browser to reconnect after a second, then sends events with their ids", async () => {
    let sent = false;
    const text = await readAll(
      eventStream(
        {
          after: async () => {
            if (sent) return [];
            sent = true;
            return [event(1), event(2)];
          },
          finished: async () => sent,
          signal: new AbortController().signal,
        },
        -1,
        fakeTiming(),
      ),
    );
    expect(text.startsWith("retry: 1000\n\n")).toBe(true);
    expect(text).toContain('id: 1\nevent: run.step.finished\ndata: {"seq":1,"type":"run.step.finished"}\n\n');
    expect(text).toContain("id: 2\n");
  });

  it("resumes after the given sequence number and asks only for newer events", async () => {
    const asked: number[] = [];
    let first = true;
    await readAll(
      eventStream(
        {
          after: async (after) => {
            asked.push(after);
            if (!first) return [];
            first = false;
            return [event(8)];
          },
          finished: async () => true,
          signal: new AbortController().signal,
        },
        7,
        fakeTiming(),
      ),
    );
    expect(asked).toEqual([7, 8]);
  });

  it("closes on its own after about 50 s, before the 60 s function limit, with heartbeats while idle", async () => {
    const timing = fakeTiming();
    const text = await readAll(
      eventStream(
        { after: async () => [], finished: async () => false, signal: new AbortController().signal },
        -1,
        timing,
      ),
    );
    expect(timing.now()).toBe(50_000);
    expect(timing.sleeps()).toBe(50);
    expect(text.match(/: ping\n\n/g)).toHaveLength(3);
  });

  it("does not send a heartbeat while events keep arriving", async () => {
    let seq = 0;
    const text = await readAll(
      eventStream(
        {
          after: async () => [event((seq += 1))],
          finished: async () => false,
          signal: new AbortController().signal,
        },
        -1,
        fakeTiming(),
      ),
    );
    expect(text).not.toContain(": ping");
  });

  it("stops when the request is aborted", async () => {
    const abort = new AbortController();
    abort.abort();
    const timing = fakeTiming();
    await readAll(
      eventStream({ after: async () => [], finished: async () => false, signal: abort.signal }, -1, timing),
    );
    expect(timing.sleeps()).toBe(0);
  });
});
