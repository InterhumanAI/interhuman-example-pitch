"use client";

import {
  InterhumanClient,
  StreamModel,
  newClientRequestId,
  type StreamClient,
  type StreamErrorData,
} from "@interhumanai/sdk";

import { StreamAnalysisAccumulator } from "@/lib/interhuman/analysis";
import { fetchClientToken } from "@/lib/interhuman/browser-token";
import { STREAM_TIMESLICE_MS } from "@/lib/interhuman/limits";
import {
  containerOf,
  firstMediaUnitOffset,
  initSegmentLength,
} from "@/lib/interhuman/media-init";
import type { InterhumanAnalysisResponse } from "@/types";

/**
 * Streams a recording live from the browser straight to Inter-2
 * (`WS /v2/stream/analyze`) with the SDK's StreamClient. There is no proxy:
 * this app's server only mints the short-lived client token the socket
 * authenticates with.
 *
 *   start()      mint a token, connect, wait for session.ready, send config
 *   sendChunk()  each MediaRecorder chunk, in order, as one binary frame
 *   finish()     graceful close (session.close → session.ended), then the
 *                accumulated analysis
 *
 * If the socket drops mid-recording, the client opens a NEW session (there is
 * no resume): a fresh token, the recording's init segment prepended to the
 * next chunk, and event times shifted to where that session starts in the
 * recording. A session the API refuses for good (auth, budget, bad media)
 * is not retried; finish() then rejects and the caller falls back to an
 * upload job of the whole recording.
 */

const MAX_RECONNECTS = 2;
const CONNECT_TIMEOUT_MS = 15_000;
/** Used until session.closing says how long the drain may take. */
const DEFAULT_DRAIN_SECONDS = 60;

const ANALYSIS_INCLUDE = [
  "conversation_quality_overall",
  "conversation_quality_timeline",
] as const;

/**
 * `error` envelope codes that are notices: the session keeps going.
 * ih1002 here is one window the model couldn't analyze (it was restarting).
 */
const NOTICE_CODES = new Set(["ih1002", "ih5001", "ih6006", "ih6007", "ih6009"]);

/**
 * Codes after which a new session would only fail the same way, or would
 * spend budget the token was capped to refuse.
 */
const FATAL_CODES = new Set([
  "ih2001", "ih2002", "ih2003", "ih2011", "ih2013", "ih2014",
  "ih3003", "ih3005", "ih3006",
  "ih4005",
  "ih5002", "ih5003", "ih5007",
  "ih6001", "ih6002", "ih6004", "ih6008", "ih6010",
]);

export interface StreamResult {
  analysis: InterhumanAnalysisResponse;
  /** The `X-Client-Request-Id` this pitch's requests carried, for support. */
  clientRequestId: string;
}

interface QueuedChunk {
  blob: Blob;
  /** Index of the MediaRecorder chunk (0-based), i.e. its timeslice slot. */
  index: number;
}

type Phase = "idle" | "connecting" | "open" | "closing" | "done" | "failed";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class PitchStreamClient {
  readonly clientRequestId: string;

  private readonly acc = new StreamAnalysisAccumulator();
  private stream: StreamClient | null = null;
  private unsubscribe: (() => void)[] = [];
  private phase: Phase = "idle";
  private failure: Error | null = null;
  private reconnects = 0;
  private sessionCount = 0;
  private reconnecting: Promise<void> | null = null;

  private readonly queue: QueuedChunk[] = [];
  private nextIndex = 0;
  private initSegment: Blob | null = null;
  private container: "webm" | "mp4" = "webm";
  /** Whether the current session has received the init segment. */
  private sessionHasInit = false;
  private minChunkBytes = 0;

  private drainSeconds = DEFAULT_DRAIN_SECONDS;
  private ended: (() => void) | null = null;

  constructor(clientRequestId: string = `pitch-${newClientRequestId()}`) {
    this.clientRequestId = clientRequestId;
  }

  /** Open the first session; rejects if it can't be established. */
  async start(): Promise<void> {
    await this.openSession(0);
  }

  /**
   * Queue one MediaRecorder chunk. Chunks are sent in the order they arrive,
   * each as its own frame; while a reconnect is in flight they wait.
   */
  sendChunk(blob: Blob): void {
    if (this.phase === "failed" || this.phase === "done") return;
    const index = this.nextIndex++;
    if (index === 0) void this.captureInitSegment(blob);
    this.queue.push({ blob, index });
    this.flush(false);
  }

  /**
   * Send what's left, close the session gracefully and return the analysis.
   * Rejects when live analysis failed and couldn't be recovered.
   */
  async finish(durationSeconds: number): Promise<StreamResult> {
    if (this.reconnecting) await this.reconnecting.catch(() => undefined);
    if (this.failure) {
      this.teardown();
      throw this.failure;
    }

    this.flush(true);
    if (this.stream?.isOpen) {
      let isEnded = false;
      this.ended = () => {
        isEnded = true;
      };
      this.phase = "closing";
      this.stream.requestClose();
      // Wait for session.ended (or the close). session.closing names the
      // longest drain to expect, so the deadline follows it once it arrives.
      const startedAt = Date.now();
      while (!isEnded && Date.now() - startedAt < (this.drainSeconds + 5) * 1000) {
        await delay(250);
      }
    }
    if (this.failure) {
      this.teardown();
      throw this.failure;
    }
    this.phase = "done";
    this.teardown();

    return {
      analysis: this.acc.build(durationSeconds),
      clientRequestId: this.clientRequestId,
    };
  }

  /** Tear everything down without waiting (failed start, re-record). */
  abort(): void {
    this.phase = "done";
    this.teardown();
  }

  private async captureInitSegment(first: Blob): Promise<void> {
    try {
      const bytes = new Uint8Array(await first.arrayBuffer());
      const length = initSegmentLength(bytes);
      if (length > 0) {
        this.initSegment = first.slice(0, length, first.type);
        this.container = containerOf(bytes);
      }
    } catch {
      /* no init segment → no reconnect */
    }
  }

  private async openSession(offsetSeconds: number): Promise<void> {
    this.phase = "connecting";
    const sessionRequestId =
      this.sessionCount === 0
        ? this.clientRequestId
        : `${this.clientRequestId}-r${this.sessionCount}`;

    const accessToken = await fetchClientToken("stream", sessionRequestId);
    const client = new InterhumanClient({ accessToken });
    const stream = client.stream({
      apiVersion: "v2",
      model: StreamModel.Inter2,
      clientRequestId: sessionRequestId,
    });
    this.stream = stream;
    this.bind(stream);

    const ready = stream.waitForSessionReady();
    ready.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("Timed out connecting to live analysis")),
        CONNECT_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([
        (async () => {
          await stream.connect();
          const ev = await ready;
          this.minChunkBytes = ev.data.min_segment_size_bytes ?? 0;
        })(),
        timeout,
      ]);
    } catch (err) {
      this.unbind();
      stream.close();
      if (this.stream === stream) this.stream = null;
      throw err instanceof Error ? err : new Error(String(err));
    } finally {
      clearTimeout(timer);
    }

    // The socket can close between session.ready and here; handleClose
    // ignores closes while connecting, so treat that as a failed attempt.
    if (this.stream !== stream || !stream.isOpen) {
      this.unbind();
      if (this.stream === stream) this.stream = null;
      throw new Error("Live analysis connection closed while opening the session");
    }

    let offset = offsetSeconds;
    if (offset > 0) {
      await this.alignQueueToMediaUnit();
      // Whole chunks may have been dropped; start where the first one sent does.
      const first = this.queue[0]?.index ?? this.nextIndex;
      offset = (first * STREAM_TIMESLICE_MS) / 1000;
    }

    stream.updateConfig({ include: [...ANALYSIS_INCLUDE] });
    this.acc.beginSession(offset);
    this.sessionHasInit = offset === 0;
    this.sessionCount++;
    this.phase = "open";
    this.flush(false);
  }

  private bind(stream: StreamClient): void {
    const acc = this.acc;
    this.unsubscribe = [
      stream.on("signal.detected", (e) => acc.signalDetected(e.data)),
      stream.on("signal.updated", (e) => acc.signalUpdated(e.data)),
      stream.on("signal.ended", (e) => acc.signalEnded(e.data)),
      stream.on("engagement.updated", (e) => acc.engagementUpdated(e.data)),
      stream.on("conversation_quality.updated", (e) =>
        acc.conversationQualityUpdated(e.data),
      ),
      stream.on("coverage.dropped", (e) =>
        console.info("[interhuman] media skipped under load (not billed)", e.data.ranges),
      ),
      stream.on("session.closing", (e) => {
        this.drainSeconds = e.data.max_drain_seconds || DEFAULT_DRAIN_SECONDS;
      }),
      stream.on("session.ended", () => this.ended?.()),
      stream.on("error", (e) => this.handleError(e.data)),
      stream.on("close", (info) => this.handleClose(stream, info.code, info.reason)),
    ];
  }

  private unbind(): void {
    this.unsubscribe.forEach((off) => off());
    this.unsubscribe = [];
  }

  /** Errors are handled by their `ih` code, never by message text. */
  private handleError(data: StreamErrorData): void {
    const tag = `[interhuman] ${data.code}: ${data.message}`;
    if (NOTICE_CODES.has(data.code)) {
      console.warn(tag);
      return;
    }
    console.error(tag, { clientRequestId: this.stream?.clientRequestId });
    if (FATAL_CODES.has(data.code)) {
      this.fail(new Error(describeCode(data.code, data.message)));
    }
    // Anything else ends with a close; handleClose decides whether to reconnect.
  }

  private handleClose(stream: StreamClient, code: number, reason: string): void {
    if (stream !== this.stream) return;
    this.unbind();
    this.stream = null;

    if (this.phase === "closing" || this.phase === "done") {
      this.ended?.();
      return;
    }
    if (this.phase === "failed" || this.phase === "connecting") return;

    // An unexpected drop mid-recording: open a new session.
    if (this.reconnects >= MAX_RECONNECTS || !this.initSegment) {
      this.fail(
        new Error(`Live analysis connection closed (${code}${reason ? `: ${reason}` : ""})`),
      );
      return;
    }
    this.reconnects++;
    const attempt = this.reconnects;
    this.reconnecting = (async () => {
      await delay(1000 * 2 ** (attempt - 1) + Math.random() * 500);
      if (this.phase === "done" || this.phase === "failed") return;
      const firstQueued = this.queue[0]?.index ?? this.nextIndex;
      const offset = (firstQueued * STREAM_TIMESLICE_MS) / 1000;
      await this.openSession(offset);
    })()
      .catch((err) => this.fail(err instanceof Error ? err : new Error(String(err))))
      .finally(() => {
        this.reconnecting = null;
      });
  }

  /**
   * Before a reconnected session's first frame: drop queued bytes up to the
   * first WebM Cluster / MP4 `moof` that starts in them, so the new session
   * gets the init segment followed by whole media units, never the tail of a
   * unit that began in the dropped session.
   */
  private async alignQueueToMediaUnit(): Promise<void> {
    while (this.queue.length > 0) {
      const head = this.queue[0];
      const bytes = new Uint8Array(await head.blob.arrayBuffer());
      const at = firstMediaUnitOffset(bytes, this.container);
      if (at === 0) return;
      if (at > 0) {
        head.blob = head.blob.slice(at, head.blob.size, head.blob.type);
        return;
      }
      this.queue.shift();
    }
  }

  /**
   * Send queued chunks in order. A chunk under the session's minimum size is
   * held and joined with the next one (WebM and fMP4 chunks can be joined at
   * their boundaries); `final` sends whatever is left.
   */
  private flush(final: boolean): void {
    const stream = this.stream;
    if (this.phase !== "open" || !stream?.isOpen) return;

    while (this.queue.length > 0) {
      let take = 1;
      let size = this.queue[0].blob.size;
      while (size < this.minChunkBytes && take < this.queue.length) {
        size += this.queue[take].blob.size;
        take++;
      }
      if (size < this.minChunkBytes && !final) return;

      const parts = this.queue.splice(0, take).map((c) => c.blob);
      if (!this.sessionHasInit && this.initSegment) parts.unshift(this.initSegment);
      this.sessionHasInit = true;
      try {
        stream.sendVideo(parts.length === 1 ? parts[0] : new Blob(parts, { type: parts[0].type }));
      } catch (err) {
        console.warn("[interhuman] send failed; the close handler will reconnect", err);
        return;
      }
    }
  }

  private fail(err: Error): void {
    if (this.phase === "failed") return;
    this.failure = err;
    this.phase = "failed";
    this.queue.length = 0;
    this.ended?.();
    this.teardown();
  }

  private teardown(): void {
    this.unbind();
    if (this.stream) {
      try {
        this.stream.close();
      } catch {
        /* noop */
      }
      this.stream = null;
    }
  }
}

function describeCode(code: string, message: string): string {
  switch (code) {
    case "ih2010":
    case "ih2014":
    case "ih2001":
    case "ih2011":
      return "Live analysis rejected its credentials. Please try again.";
    case "ih2013":
      return "Live analysis isn't allowed from this site's address.";
    case "ih3006":
    case "ih6004":
    case "ih6008":
      return "The recording exceeded the analysis limit for one pitch.";
    case "ih3003":
    case "ih3005":
      return "The analysis quota for this demo is used up. Try again later.";
    default:
      return `Live analysis failed (${code}): ${message}`;
  }
}
