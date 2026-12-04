"use client";

import { useState } from "react";
import Link from "next/link";
import { VideoRecorder } from "@/components/video-recorder";
import { ConsentGate } from "@/components/consent-gate";
import { ResultsDisplay } from "@/components/results-display";
import { SavedVideos } from "@/components/saved-videos";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { InterhumanAnalysisResponse, PitchScore } from "@/types";
import { StoredVideo, updateVideoAnalyzed } from "@/lib/video-storage";
import { submitPitchAnalysis } from "@/lib/submit-pitch-analysis";
import { getConsentForSubmission } from "@/lib/consent";
import { transcribeTake } from "@/lib/content-scoring";
import type { PitchAnalyzeApiResponse } from "@/types/pitch-api";
import { ArrowLeft, Loader2 } from "lucide-react";

type PageState = "record" | "analyzing" | "results";

export default function RecordPitchPage() {
  const [pageState, setPageState] = useState<PageState>("record");
  const [analysis, setAnalysis] = useState<InterhumanAnalysisResponse | null>(null);
  const [pitchScore, setPitchScore] = useState<PitchScore | null>(null);
  // From the scoring response; undefined for results reopened from storage.
  const [contentScoringEnabled, setContentScoringEnabled] = useState<boolean | undefined>();
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [currentVideoBlob, setCurrentVideoBlob] = useState<Blob | null>(null);
  const [compressStatus, setCompressStatus] = useState<string | null>(null);

  // Live path: the recording already streamed to Inter-2 from the browser, so
  // the accumulated analysis is in hand. The server only scores it — no upload.
  const handleRecordingComplete = async (
    blob: Blob,
    recordedDuration: number,
    videoId?: string,
    analysisResult?: InterhumanAnalysisResponse,
    audioBlob?: Blob,
  ) => {
    setDuration(recordedDuration);
    setError(null);
    setCompressStatus("Scoring your pitch…");
    setCurrentVideoBlob(blob);
    setPageState("analyzing");

    if (!analysisResult) {
      // Live analysis couldn't run or failed for good (e.g. the API briefly
      // unavailable). Fall back to an Inter-2 upload job of the recording
      // instead of failing outright — the user already has a usable recording.
      setCompressStatus("Uploading your pitch…");
      try {
        const data = await submitPitchAnalysis({
          blob,
          audioBlob,
          duration: recordedDuration,
          mode: "free_pitch",
          videoId,
          onStreamCallbacks: {
            onStreaming: () => setCompressStatus("Uploading your pitch…"),
            onConnecting: () => setCompressStatus("Analyzing your pitch…"),
            onProcessing: () => setCompressStatus("Finalizing results…"),
          },
        });
        setAnalysis(data.analysis);
        setPitchScore(data.score);
        setContentScoringEnabled(data.contentScoringEnabled);
        setPageState("results");

        if (videoId && data.score) {
          try {
            await updateVideoAnalyzed(videoId, data.score.composite, {
              pitchScore: data.score,
              signals: data.analysis.signals || [],
            });
          } catch {
            // Non-critical
          }
        }
      } catch (err) {
        console.error("Fallback analysis error:", err);
        setError(
          err instanceof Error
            ? err.message
            : "We couldn't analyze your pitch. Please try again.",
        );
        setPageState("record");
      }
      return;
    }

    try {
      // Content scoring (when on): transcribe the take's audio first.
      const transcript = await transcribeTake(audioBlob);
      const res = await fetch("/api/pitch/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          analysis: analysisResult,
          transcript,
          duration: recordedDuration,
          mode: "free_pitch",
          consent: getConsentForSubmission(),
        }),
      });
      if (!res.ok) {
        let message = `Scoring failed (${res.status})`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body?.error) message = body.error;
        } catch {
          /* keep default */
        }
        throw new Error(message);
      }
      const data = (await res.json()) as PitchAnalyzeApiResponse;
      setAnalysis(data.analysis);
      setPitchScore(data.score);
      setContentScoringEnabled(data.contentScoringEnabled);
      setPageState("results");

      if (videoId && data.score) {
        try {
          await updateVideoAnalyzed(videoId, data.score.composite, {
            pitchScore: data.score,
            signals: data.analysis.signals || [],
          });
        } catch {
          // Non-critical
        }
      }
    } catch (err) {
      console.error("Scoring error:", err);
      setError(err instanceof Error ? err.message : "Failed to score your pitch. Please try again.");
      setPageState("record");
    }
  };

  // Saved videos have no live stream (they were recorded earlier), so
  // re-analysis submits the file as an Inter-2 upload job (up to 100 MB) and
  // the server scores the finished job.
  const reanalyzeSavedVideo = async (video: StoredVideo) => {
    setDuration(video.duration);
    setError(null);
    setCompressStatus("Uploading your pitch…");
    setCurrentVideoBlob(video.blob);
    setPageState("analyzing");

    try {
      const data = await submitPitchAnalysis({
        blob: video.blob,
        audioBlob: video.audioBlob,
        duration: video.duration,
        mode: "free_pitch",
        videoId: video.id,
        onStreamCallbacks: {
          onStreaming: () => setCompressStatus("Uploading your pitch…"),
          onConnecting: () => setCompressStatus("Analyzing your pitch…"),
          onProcessing: () => setCompressStatus("Finalizing results…"),
          onError: (msg) => setCompressStatus(`Error: ${msg}`),
        },
      });
      setAnalysis(data.analysis);
      setPitchScore(data.score);
      setContentScoringEnabled(data.contentScoringEnabled);
      setPageState("results");

      if (data.score) {
        try {
          await updateVideoAnalyzed(video.id, data.score.composite, {
            pitchScore: data.score,
            signals: data.analysis.signals || [],
          });
        } catch {
          // Non-critical
        }
      }
    } catch (err) {
      console.error("Analysis error:", err);
      setError(err instanceof Error ? err.message : "Failed to analyze your pitch. Please try again.");
      setPageState("record");
    }
  };

  const handleSavedVideoSelect = async (video: StoredVideo) => {
    if (video.analyzed && video.analysisResult) {
      setDuration(video.duration);
      setPitchScore(video.analysisResult.pitchScore as PitchScore);
      setContentScoringEnabled(undefined);
      setAnalysis({
        signals: video.analysisResult.signals,
        engagement_states: [],
      } as InterhumanAnalysisResponse);
      setCurrentVideoBlob(video.blob);
      setPageState("results");
    } else {
      await reanalyzeSavedVideo(video);
    }
  };

  const handleViewResults = (video: StoredVideo) => {
    if (video.analysisResult) {
      setDuration(video.duration);
      setPitchScore(video.analysisResult.pitchScore as PitchScore);
      setContentScoringEnabled(undefined);
      setAnalysis({
        signals: video.analysisResult.signals,
        engagement_states: [],
      } as InterhumanAnalysisResponse);
      setCurrentVideoBlob(video.blob);
      setPageState("results");
    }
  };

  const handleRetry = () => {
    setPageState("record");
    setAnalysis(null);
    setPitchScore(null);
    setCurrentVideoBlob(null);
  };

  return (
    <div className="min-h-screen">
      <header className="border-b bg-background/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container mx-auto px-4 h-16 flex items-center">
          <Button variant="ghost" size="sm" asChild>
            <Link href="/" className="gap-2">
              <ArrowLeft className="w-4 h-4" />
              Back
            </Link>
          </Button>
          <h1 className="ml-4 font-semibold">Record Your Pitch</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        {pageState === "record" && (
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Practice Your Pitch</h2>
              <p className="text-muted-foreground">
                Record a 1-3 minute pitch and get AI-powered feedback on your
                delivery.
              </p>
            </div>

            {error && (
              <div className="mb-6 p-4 bg-destructive/10 text-destructive rounded-lg text-center">
                {error}
              </div>
            )}

            <Tabs defaultValue="record" className="w-full">
              <TabsList className="grid w-full grid-cols-2 max-w-md mx-auto mb-6">
                <TabsTrigger value="record">Record New</TabsTrigger>
                <TabsTrigger value="saved">Saved Videos</TabsTrigger>
              </TabsList>

              <TabsContent value="record">
                <div className="max-w-3xl mx-auto">
                  <ConsentGate>
                    <VideoRecorder
                      maxDuration={180}
                      onRecordingComplete={handleRecordingComplete}
                      mode="free"
                      pitchMode="free_pitch"
                      autoSave={true}
                    />
                  </ConsentGate>

                  <div className="mt-8 p-6 bg-secondary/30 rounded-lg">
                    <h3 className="font-semibold mb-3">Tips for a great pitch:</h3>
                    <ul className="space-y-2 text-sm text-muted-foreground">
                      <li>• Start with a compelling hook that grabs attention</li>
                      <li>• Clearly state the problem you&apos;re solving</li>
                      <li>• Explain your solution and why it&apos;s unique</li>
                      <li>• Share traction or validation you&apos;ve achieved</li>
                      <li>• End with a clear ask</li>
                    </ul>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="saved">
                <ConsentGate>
                  <SavedVideos
                    onSelectVideo={handleSavedVideoSelect}
                    onViewResults={handleViewResults}
                  />
                </ConsentGate>
              </TabsContent>
            </Tabs>
          </div>
        )}

        {pageState === "analyzing" && (
          <div className="flex flex-col items-center justify-center py-20">
            <Loader2 className="w-12 h-12 text-primary animate-spin mb-4" />
            <h2 className="text-xl font-semibold mb-2">Analyzing your pitch...</h2>
            <p className="text-muted-foreground text-sm mt-1">
              {compressStatus || "Preparing…"}
            </p>
          </div>
        )}

        {pageState === "results" && analysis && pitchScore && (
          <div className="max-w-4xl mx-auto">
            <ResultsDisplay
              analysis={analysis}
              pitchScore={pitchScore}
              duration={duration}
              mode="free_pitch"
              videoBlob={currentVideoBlob || undefined}
              onRetry={handleRetry}
              contentScoringEnabled={contentScoringEnabled}
            />
          </div>
        )}
      </main>
    </div>
  );
}
