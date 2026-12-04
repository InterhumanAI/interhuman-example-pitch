import assert from "node:assert/strict";
import { test } from "node:test";

import {
  StreamAnalysisAccumulator,
  analysisFromUploadJob,
} from "../src/lib/interhuman/analysis.ts";
import { containerOf, firstMediaUnitOffset, initSegmentLength } from "../src/lib/interhuman/media-init.ts";

const CQ = { quality_index: 70, energy: 60, rapport: 65, authority: 72, learning: 50, clarity: 80 };

test("stream: a signal keeps its highest probability and that rationale", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.beginSession(0);
  acc.signalDetected({ signal_type: "confidence", start: 2, probability: "low", rationale: "a" });
  acc.signalUpdated({ signal_type: "confidence", start: 2, probability: "high", rationale: "b" });
  acc.signalUpdated({ signal_type: "confidence", start: 2, probability: "medium", rationale: "c" });
  acc.signalEnded({ signal_type: "confidence", end: 9 });
  const { signals } = acc.build(30);
  assert.deepEqual(signals, [
    { type: "confidence", start: 2, end: 9, probability: "high", rationale: "b" },
  ]);
});

test("stream: a missing probability is treated as medium, as before", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.signalDetected({ signal_type: "interest", start: 0, probability: null, rationale: null });
  acc.signalEnded({ signal_type: "interest", end: 3 });
  assert.equal(acc.build(10).signals[0].probability, "medium");
});

test("stream: signals still open at the end close at the recording's duration", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.signalDetected({ signal_type: "stress", start: 4, probability: "high", rationale: "r" });
  assert.equal(acc.build(20).signals[0].end, 20);
});

test("stream: a reconnected session's times are shifted, and the dropped session's open signals close", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.beginSession(0);
  acc.signalDetected({ signal_type: "hesitation", start: 3, probability: "medium", rationale: "" });
  acc.engagementUpdated({ state: "engaged", start: 0 });
  acc.conversationQualityUpdated({ overall: null, timeline: [{ start: 0, end: 6, values: CQ }] });
  // the socket drops at ~6s; a new session starts 12s into the recording
  acc.beginSession(12);
  acc.engagementUpdated({ state: "neutral", start: 1 });
  acc.signalDetected({ signal_type: "confidence", start: 2, probability: "high", rationale: "" });
  acc.signalEnded({ signal_type: "confidence", end: 5 });
  acc.conversationQualityUpdated({ overall: CQ, timeline: [{ start: 0, end: 6, values: CQ }] });
  const a = acc.build(30);
  assert.deepEqual(
    a.signals.map((s) => [s.type, s.start, s.end]),
    [["hesitation", 3, 6], ["confidence", 14, 17]],
  );
  assert.deepEqual(a.engagement_state, [
    { state: "engaged", start: 0, end: 13 },
    { state: "neutral", start: 13, end: 30 },
  ]);
  assert.deepEqual(a.conversation_quality?.timeline.map((t) => [t.start, t.end]), [[0, 6], [12, 18]]);
  assert.equal(a.conversation_quality?.overall, CQ);
});

test("upload job: merged signals and engagement spans", () => {
  const a = analysisFromUploadJob({
    duration_seconds: 20,
    window_seconds: 5,
    windows: [
      { index: 0, start_seconds: 0, end_seconds: 5, engagement_status: "engaged", signals: [] },
      { index: 1, start_seconds: 5, end_seconds: 10, engagement_status: "engaged", signals: [] },
      { index: 2, start_seconds: 10, end_seconds: 15, engagement_status: "neutral", signals: [] },
    ],
    signals: [{ type: "confidence", start: 0, end: 10, probability: "high", rationale: "x" }],
    conversation_quality: { overall: CQ, timeline: null },
  });
  assert.deepEqual(a.signals, [
    { type: "confidence", start: 0, end: 10, probability: "high", rationale: "x" },
  ]);
  assert.deepEqual(a.engagement_state, [
    { state: "engaged", start: 0, end: 10 },
    { state: "neutral", start: 10, end: 15 },
  ]);
  assert.deepEqual(a.conversation_quality, { overall: CQ, timeline: [] });
});

test("init segment: WebM header ends at the first Cluster", () => {
  const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 0x1f, 0x43, 0xb6, 0x75, 9]);
  assert.equal(initSegmentLength(bytes), 7);
  assert.equal(initSegmentLength(bytes.slice(0, 7)), -1);
});

function box(type: string, payload = 0): number[] {
  const size = 8 + payload;
  return [size >>> 24, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...Buffer.from(type), ...new Array(payload).fill(0)];
}

test("init segment: fragmented MP4 init ends at the first moof", () => {
  const bytes = new Uint8Array([...box("ftyp", 4), ...box("moov", 16), ...box("moof", 2), ...box("mdat", 2)]);
  assert.equal(initSegmentLength(bytes), 12 + 24);
  assert.equal(initSegmentLength(new Uint8Array([...box("ftyp"), ...box("moof")])), -1);
  assert.equal(initSegmentLength(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9])), -1);
});

test("stream: an update without a probability doesn't upgrade a low signal", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.signalDetected({ signal_type: "confidence", start: 0, probability: "low", rationale: "a" });
  acc.signalUpdated({ signal_type: "confidence", start: 0, probability: null, rationale: null });
  acc.signalEnded({ signal_type: "confidence", end: 4 });
  assert.equal(acc.build(10).signals[0].probability, "low");
});

test("conversation quality: a timeline without overall values is kept", () => {
  const acc = new StreamAnalysisAccumulator();
  acc.conversationQualityUpdated({ overall: null, timeline: [{ start: 0, end: 6, values: CQ }] });
  const cq = acc.build(10).conversation_quality;
  assert.equal(cq?.timeline.length, 1);
  assert.equal(cq?.overall.quality_index, 50);
  assert.equal(acc.build(10).conversation_quality?.timeline.length, 1);
});

test("media units: first Cluster / moof inside a chunk", () => {
  assert.equal(firstMediaUnitOffset(new Uint8Array([9, 9, 0x1f, 0x43, 0xb6, 0x75, 1]), "webm"), 2);
  assert.equal(firstMediaUnitOffset(new Uint8Array([9, 9, 9]), "webm"), -1);
  const mp4 = new Uint8Array([7, 7, ...box("moof", 2), ...box("mdat", 1)]);
  assert.equal(firstMediaUnitOffset(mp4, "mp4"), 2);
  assert.equal(containerOf(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])), "webm");
  assert.equal(containerOf(new Uint8Array(box("ftyp"))), "mp4");
});
