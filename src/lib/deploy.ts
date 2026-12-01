const repositoryUrl = encodeURIComponent(
  "https://github.com/InterhumanAI/interhuman-example-pitch"
);
const envDescription = encodeURIComponent(
  "Your Interhuman API key is required for pitch analysis. On a custom domain, also set NEXT_PUBLIC_APP_URL to it (only this app's origins can get analysis tokens). Supabase vars are optional for the leaderboard."
);
const envLink = encodeURIComponent(
  "https://docs.interhuman.ai/how-to/get-api-key"
);

export const VERCEL_DEPLOY_URL = `https://vercel.com/new/clone?repository-url=${repositoryUrl}&project-name=the-pitch-practice&repository-name=the-pitch-practice&env=INTERHUMAN_API_KEY&envDescription=${envDescription}&envLink=${envLink}`;
