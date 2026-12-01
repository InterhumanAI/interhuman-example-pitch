/**
 * Turns Inter-2 output into the InterhumanAnalysisResponse shape the scoring
 * code and results UI consume. Two sources feed it:
 *
 *   - a live `WS /v2/stream/analyze` session (StreamAnalysisAccumulator), and
 *   - a completed `POST /v2/upload/analyze` job (analysisFromUploadJob).
 *
 * Signal probabilities are kept as the API reports them: the scoring code
 * filters on them (only `high` and `medium` count).
 *
 * This module has no runtime imports, so it runs in the browser, on the
 * server and under `node --test` alike.
 */

import type {
  ConversationQualityUpdatedData,
  EngagementUpdatedData,
  Probability,
  SignalDetectedData,
  SignalEndedData,
  SignalUpdatedData,
  UploadJobResult,
} from "@interhumanai/sdk";

import type {
  ConversationQualityValues,
  EngagementState,
  EngagementStateEntry,
  InterhumanAnalysisResponse,
  SignalEntry,
  SignalProbability,
  SignalType,
  TimelineEntry,
} from "@/types";

const PROBABILITY_RANK: Record<SignalProbability, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/**
 * The API sends `null` when it has no probability for a signal. Earlier
 * versions of this app treated a missing probability as `medium`; keep that so
 * scores stay comparable.
 */
function toProbability(p: Probability | null | undefined): SignalProbability {
  return p ?? "medium";
}

function higher(a: SignalProbability, b: SignalProbability): boolean {
  return PROBABILITY_RANK[a] > PROBABILITY_RANK[b];
}

interface OpenSignal {
  start: number;
  probability: SignalProbability;
  rationale: string;
}

/**
 * Accumulates the events of one or more consecutive stream sessions into a
 * single analysis.
 *
 * Event times are session-cumulative: a session opened after a reconnect
 * counts from 0 again. Call {@link beginSession} with the recording time the
 * new session starts at, and every later event is shifted by that offset.
 */
export class StreamAnalysisAccumulator {
  private readonly signals: SignalEntry[] = [];
  private readonly open = new Map<SignalType, OpenSignal>();
  private readonly engagement: { state: EngagementState; start: number }[] = [];
  private overall: ConversationQualityValues | null = null;
  private readonly timeline: TimelineEntry[] = [];
  private offset = 0;
  private lastTime = 0;

  /**
   * Start accounting for a new session that begins `offsetSeconds` into the
   * recording. Signals still open from a session that dropped are closed at
   * the last time that session reported, as the API docs advise for an
   * abrupt disconnect.
   */
  beginSession(offsetSeconds: number): void {
    this.closeOpenSignals(this.lastTime);
    this.offset = offsetSeconds;
  }

  /** The latest recording time any event reported, in seconds. */
  get lastEventTime(): number {
    return this.lastTime;
  }

  private at(t: number | null | undefined): number {
    const value = (Number.isFinite(t) ? (t as number) : 0) + this.offset;
    if (value > this.lastTime) this.lastTime = value;
    return value;
  }

  signalDetected(data: SignalDetectedData): void {
    this.open.set(data.signal_type as SignalType, {
      start: this.at(data.start),
      probability: toProbability(data.probability),
      rationale: data.rationale ?? "",
    });
  }

  /**
   * A still-active signal's details changed. Keep its highest probability and
   * that probability's rationale, which is how upload jobs merge a signal too.
   */
  signalUpdated(data: SignalUpdatedData): void {
    const type = data.signal_type as SignalType;
    const current = this.open.get(type);
    if (!current) {
      this.open.set(type, {
        start: this.at(data.start),
        probability: toProbability(data.probability),
        rationale: data.rationale ?? "",
      });
      return;
    }
    // An update without a probability says nothing about it; don't let the
    // `medium` default upgrade a `low` signal.
    if (data.probability && higher(data.probability, current.probability)) {
      current.probability = data.probability;
      current.rationale = data.rationale ?? current.rationale;
    }
  }

  signalEnded(data: SignalEndedData): void {
    const type = data.signal_type as SignalType;
    const current = this.open.get(type);
    if (!current) return;
    this.open.delete(type);
    const end = this.at(data.end);
    this.signals.push({
      type,
      start: current.start,
      end: Math.max(end, current.start),
      probability: current.probability,
      rationale: current.rationale,
    });
  }

  engagementUpdated(data: EngagementUpdatedData): void {
    this.engagement.push({ state: data.state, start: this.at(data.start) });
  }

  conversationQualityUpdated(data: ConversationQualityUpdatedData): void {
    if (data.overall) this.overall = data.overall;
    for (const entry of data.timeline ?? []) {
      this.timeline.push({
        start: this.at(entry.start),
        end: this.at(entry.end),
        values: entry.values,
      });
    }
  }

  private closeOpenSignals(end: number): void {
    this.open.forEach((open, type) => {
      this.signals.push({
        type,
        start: open.start,
        end: Math.max(end, open.start),
        probability: open.probability,
        rationale: open.rationale,
      });
    });
    this.open.clear();
  }

  /**
   * The analysis so far. Signals still open (the session ended without a
   * graceful close) end at the recording's duration.
   */
  build(durationSeconds: number): InterhumanAnalysisResponse {
    const end = Math.max(durationSeconds || 0, this.lastTime);
    this.closeOpenSignals(end);

    const signals = [...this.signals].sort((a, b) => a.start - b.start);
    const engagement = [...this.engagement].sort((a, b) => a.start - b.start);
    const engagementStates: EngagementStateEntry[] = engagement.map((e, i) => ({
      state: e.state,
      start: e.start,
      end: i + 1 < engagement.length ? engagement[i + 1].start : end,
    }));

    return {
      signals,
      engagement_state: engagementStates,
      conversation_quality: conversationQuality(this.overall, [...this.timeline]),
    };
  }
}

/**
 * Neutral overall scores, used when the API sent a timeline but no overall
 * values (as earlier versions of this app did), so the timeline isn't lost.
 */
const NEUTRAL_OVERALL: ConversationQualityValues = {
  quality_index: 50,
  energy: 50,
  rapport: 50,
  authority: 50,
  learning: 50,
  clarity: 50,
};

function conversationQuality(
  overall: ConversationQualityValues | null | undefined,
  timeline: TimelineEntry[],
): InterhumanAnalysisResponse["conversation_quality"] {
  if (!overall && timeline.length === 0) return undefined;
  return { overall: overall ?? NEUTRAL_OVERALL, timeline };
}

/**
 * Convert a completed upload job's result. The job must have been submitted
 * with the `signals` include flag (the merged whole-file signal list); the
 * conversation-quality flags add `conversation_quality`.
 */
export function analysisFromUploadJob(
  result: UploadJobResult,
): InterhumanAnalysisResponse {
  const signals: SignalEntry[] = (result.signals ?? []).map((s) => ({
    type: s.type as SignalType,
    start: s.start,
    end: s.end,
    probability: toProbability(s.probability),
    rationale: s.rationale ?? "",
  }));

  // Merge adjacent windows with the same engagement status into one span.
  const engagementStates: EngagementStateEntry[] = [];
  for (const w of [...result.windows].sort((a, b) => a.start_seconds - b.start_seconds)) {
    const last = engagementStates[engagementStates.length - 1];
    if (last && last.state === w.engagement_status && last.end >= w.start_seconds) {
      last.end = w.end_seconds;
    } else {
      engagementStates.push({
        state: w.engagement_status,
        start: w.start_seconds,
        end: w.end_seconds,
      });
    }
  }

  const cq = result.conversation_quality;
  return {
    signals,
    engagement_state: engagementStates,
    conversation_quality: conversationQuality(cq?.overall, cq?.timeline ?? []),
  };
}
