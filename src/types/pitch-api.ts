import { InterhumanAnalysisResponse, PitchScore } from "@/types";

export type PitchAnalyzeApiResponse = {
  analysis: InterhumanAnalysisResponse;
  score: PitchScore;
  mode: string;
  duration: number;
  pitchId: string | null;
  scoreId: string | null;
  savedToLeaderboard?: boolean;
  /** Whether the developer turned content scoring on (OPENAI_API_KEY). */
  contentScoringEnabled?: boolean;
};
