# The Pitch Practice - AI-Powered Investor Pitch Practice

An example application demonstrating how to build with [Interhuman AI's](https://interhuman.ai) social signal analysis API. This app helps founders practice their investor pitches with real-time feedback on confidence, clarity, energy, and more.

![The Pitch Practice Screenshot](screenshot.png)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FInterhumanAI%2Finterhuman-example-pitch&project-name=the-pitch-practice&repository-name=the-pitch-practice&env=INTERHUMAN_API_KEY&env=NEXT_PUBLIC_SUPABASE_URL&env=NEXT_PUBLIC_SUPABASE_ANON_KEY&env=SUPABASE_SERVICE_ROLE_KEY&envDescription=INTERHUMAN_API_KEY%20is%20required.%20On%20a%20custom%20domain%2C%20also%20set%20NEXT_PUBLIC_APP_URL%20to%20it%20(only%20this%20app's%20origins%20can%20get%20analysis%20tokens).%20For%20the%20leaderboard%2C%20set%20all%20three%20Supabase%20variables%20and%20apply%20supabase%2Fschema.sql%20in%20the%20Supabase%20SQL%20Editor%2C%20then%20redeploy%20Production.&envLink=https%3A%2F%2Fdocs.interhuman.ai%2Fhow-to%2Fget-api-key)

## Features

- **Pitch Recording & Analysis**: Record your pitch and get AI-powered feedback on delivery
- **1-Minute Pitch Challenge**: Timed challenge with leaderboard and badges
- **Q&A Practice Mode**: Interactive learning to identify and reframe investor questions
- **Prevention vs. Promotion Training**: Learn to reframe defensive answers into growth-focused responses
- **Social Share Cards**: Generate PNG images of your pitch scores for sharing on LinkedIn/X
- **Real-time Leaderboard**: Compete with other founders and track your ranking
- **Local Video Storage**: Videos are stored in your browser (IndexedDB), never uploaded to this app's servers
- **Direct to Interhuman**: The browser streams the recording live to Inter-2 with the [Interhuman SDK](https://www.npmjs.com/package/@interhumanai/sdk); the server only mints short-lived client tokens (and, with optional content scoring on, passes the take's audio to OpenAI for transcription without keeping it)

## Data Storage

| Data | Where | Notes |
|------|-------|-------|
| Video recordings | Browser (IndexedDB) | Cached locally; sent from the browser straight to Interhuman for analysis |
| Analysis results | Browser (IndexedDB) | Cached locally for "View Results" |
| Pitch scores | Supabase (optional) | For leaderboard and percentile calculations |


## Tech Stack

- **Framework**: Next.js 14 (App Router)
- **Styling**: Tailwind CSS + shadcn/ui
- **Database**: Supabase (PostgreSQL) - optional, for leaderboard
- **Video**: MediaRecorder API
- **Charts**: Recharts
- **AI Analysis**: Interhuman AI API (Inter-2) via [`@interhumanai/sdk`](https://www.npmjs.com/package/@interhumanai/sdk)
- **Image Generation**: @vercel/og (Open Graph images)

## Getting Started

### Prerequisites

- Node.js 18.17+ (`npm test` needs Node.js 22.6+)
- [Interhuman AI](https://interhuman.ai) API key ([get one](https://docs.interhuman.ai/how-to/get-api-key))
- [Supabase](https://supabase.com) account (optional, for leaderboard)

### Installation

1. Install dependencies:
```bash
cd the-pitch-practice
npm install
```

2. Set up environment variables:
```bash
cp .env.example .env
```

3. Edit `.env` with your values (see Environment Variables section below)

4. Start the development server:
```bash
npm run dev
```

5. Check your changes:
```bash
npm run typecheck
npm test
npm run build
```

Open [http://localhost:3000](http://localhost:3000) to see the app.

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `INTERHUMAN_API_KEY` | Yes | Your Interhuman API key (server-side only; [get one](https://docs.interhuman.ai/how-to/get-api-key)) |
| `NEXT_PUBLIC_SUPABASE_URL` | No | Supabase project URL (for leaderboard; required together with the next two) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | Supabase publishable key (`sb_publishable_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Supabase secret key (`sb_secret_...`; server-side only; omitting it disables the leaderboard) |
| `NEXT_PUBLIC_APP_URL` | On a custom domain | Public site URL, used for share links and metadata. The token route mints Interhuman client tokens only for this origin, Vercel's own deployment URLs (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`) and, under `npm run dev`, `http://localhost` or `http://127.0.0.1` on any port |
| `OPENAI_API_KEY` | No | Turns on content scoring (server-side only). See [Content scoring](#content-scoring-optional) |
| `OPENAI_BASE_URL` | No | OpenAI endpoint, e.g. `https://eu.api.openai.com/v1` for EU data residency (needs a key from an EU-residency OpenAI project) |
| `UPSTASH_REDIS_REST_URL` | Recommended in production | Upstash Redis REST URL. Shares the [rate limits](#rate-limits) across serverless instances. Vercel's Upstash integration sets `KV_REST_API_URL` instead, which also works |
| `UPSTASH_REDIS_REST_TOKEN` | With the URL | Upstash Redis REST token (server-side only; or `KV_REST_API_TOKEN`) |

Example `.env`:
```env
INTERHUMAN_API_KEY=your_api_key
NEXT_PUBLIC_APP_URL=https://thepitchpractice.com

# Optional - for leaderboard persistence
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_your_publishable_key_here
SUPABASE_SERVICE_ROLE_KEY=sb_secret_your_secret_key_here
```

For production variable names only, see [`.env.production.example`](.env.production.example).

## Content scoring (optional)

Inter-2 scores **how** you pitch. Content scoring adds **what** you said, scored by OpenAI. It's off until you set `OPENAI_API_KEY`: in `.env` for local development, or in your host's environment variables (Vercel → **Settings** → **Environment Variables**) for a deployment. Set `OPENAI_BASE_URL=https://eu.api.openai.com/v1` as well to keep OpenAI processing in the EU.

When it's on:

1. While recording, the browser also records the take's audio on its own (a small audio-only track, about 32 kbps).
2. After the take, the browser sends that audio to `POST /api/pitch/transcribe`. The server transcribes it with OpenAI (`src/lib/transcribe-pitch.ts`). The audio is held in memory for that one request: it's never stored or logged.
3. The browser passes the transcript to `/api/pitch/score` (live takes) or `/api/pitch/analyze` (upload jobs). There, OpenAI scores it, and the content score is blended with the delivery score. The transcript is saved with the score when Supabase is configured.

When it's off, pitches score on delivery only, and the results page says content scoring is off. If you turn it on for a public deployment, say so in your privacy policy: OpenAI then receives your users' audio. This app's own policy (`src/app/privacy/page.tsx`) already covers both cases.

## Rate limits

The routes that spend your credentials are rate-limited per IP and globally (`src/lib/rate-limit.ts`):

| Route | Per IP | All clients |
|-------|--------|-------------|
| `POST /api/interhuman/token` | 30 per 10 min | 2,000 per day |
| `POST /api/pitch/transcribe` | 20 per 10 min | 500 per day |
| Content scoring in `POST /api/pitch/score` and `POST /api/pitch/analyze` | 20 per 10 min | 1,000 per day |

A refused token or transcription request gets `429` with `Retry-After`. A pitch past the scoring limit isn't refused: it's scored on delivery alone. These routes also check that `Origin` is one of this app's, and refuse other origins before counting them, so other websites can't use up the global limits from their visitors' browsers. That check doesn't stop a script, which can send any `Origin`: the rate limits are what bound scripted use of your Interhuman quota and OpenAI key.

- **Shared counts:** for the limits to hold on a serverless host, connect an Upstash Redis database (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`; on Vercel, add **Upstash for Redis** from the Marketplace and connect it to the project, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`). Without it, or if Redis errors or doesn't answer within 2 s, each instance counts in its own memory, so the limits are only per instance. `/api/health` reports `hasRateLimitStore` (whether the variables are set, not whether Redis answers).
- **Client IPs:** the per-IP limits trust the platform's client-IP headers, which Vercel sets itself. Behind another proxy, a client may be able to set them, so only the global limits hold. With a bare `next start` and no proxy, there are no such headers, so every client shares one per-IP bucket. IPv6 clients are counted by their /64, and IPv4-mapped addresses as IPv4.
- **Shared networks:** a room on one IP (an office, an event) shares the per-IP limits. Raise them in `RATE_LIMITS` for a demo day.

## Supabase Setup (Optional)

The app works without Supabase - you just won't have a persistent leaderboard.

### 1. Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a free project
2. Go to **Project Settings → API**
3. Copy the **Project URL** and **publishable** key (`sb_publishable_...`) to your `.env`
4. Copy the **secret** key (`sb_secret_...`) to `SUPABASE_SERVICE_ROLE_KEY` (keep this server-side only)
5. Copy the **database password** from **Project Settings → Database** to `SUPABASE_DB_PASSWORD` for local setup

### 2. Create Database Tables

Run the schema locally:

```bash
npm run db:setup
```

Or apply it manually in the Supabase SQL Editor by running `supabase/schema.sql`.

### 3. Production deployments (Vercel and others)

The deploy button above prompts for **Interhuman** and the three **Supabase** variables. Complete the following on your live project so the leaderboard works:

1. **Environment variables**: In the host (for example Vercel → **Settings** → **Environment Variables** → **Production**), set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. All three are required; if any is missing, the leaderboard API returns *Database not configured. Connect Supabase to enable the leaderboard.*
2. **Database schema**: Run [`supabase/schema.sql`](supabase/schema.sql) once in the Supabase **SQL Editor**, or from your machine with `npm run db:setup` and a configured `.env` (see *Create Database Tables* above).
3. **Redeploy**: After adding or changing `NEXT_PUBLIC_*` variables, trigger a **Production** redeploy so Next.js embeds the updated public env values.

## Project Structure

```
src/
├── app/
│   ├── page.tsx                    # Landing page
│   ├── pitch/record/page.tsx       # Free pitch recording
│   ├── challenge/page.tsx          # 1-minute challenge
│   ├── qa-practice/page.tsx        # Q&A practice mode
│   ├── leaderboard/page.tsx        # Leaderboard
│   ├── my-videos/page.tsx          # Saved videos management
│   ├── privacy/page.tsx            # Privacy policy
│   ├── terms/page.tsx              # Terms of service
│   ├── share/[id]/page.tsx         # Shareable results page
│   └── api/
│       ├── interhuman/token/route.ts # Mints short-lived Interhuman client tokens
│       ├── pitch/score/route.ts    # Scores a live-streamed analysis
│       ├── pitch/transcribe/route.ts # Transcribes a take's audio (content scoring)
│       ├── pitch/analyze/route.ts  # Reads a finished upload job and scores it
│       ├── leaderboard/route.ts    # Leaderboard API
│       └── share/image/route.tsx   # Share card image generation
├── components/
│   ├── video-recorder.tsx          # Webcam recording
│   ├── results-display.tsx         # Analysis results
│   ├── signal-timeline.tsx         # Engagement timeline
│   ├── badge-display.tsx           # Share cards and social sharing
│   └── header.tsx                  # Navigation header
├── lib/
│   ├── interhuman.ts               # Server-side API key helper
│   ├── interhuman/
│   │   ├── client-token.ts         # Client-token minting (server)
│   │   ├── live-stream.ts          # Live Inter-2 stream (browser)
│   │   ├── upload-job.ts           # Inter-2 upload job (browser)
│   │   ├── upload-retry.ts         # When to retry an upload submit
│   │   └── analysis.ts             # Stream events / job result → analysis
│   ├── rate-limit.ts               # Per-IP and global rate limits (Upstash Redis)
│   ├── request-guards.ts           # Origin check, transcription request checks
│   ├── scoring.ts                  # Score calculations
│   ├── db.ts                       # Supabase client
│   ├── video-storage.ts            # IndexedDB local video storage
│   ├── video-compression.ts        # Client-side video compression
│   └── utils.ts                    # Utilities
└── types/
    └── index.ts                    # TypeScript types

supabase/
└── schema.sql                      # Database schema
```

## Interhuman API Integration

The app uses Interhuman's Inter-2 model through the official TypeScript SDK,
[`@interhumanai/sdk`](https://www.npmjs.com/package/@interhumanai/sdk). The
browser talks to the Interhuman API directly. There is no proxy, and the API key
never leaves the server: the server's only Interhuman job is to mint
short-lived **client tokens** (`POST /v2/client_tokens`).

### 1. Mint a client token (server)

`POST /api/interhuman/token` (`src/lib/interhuman/client-token.ts`) mints a
token with the SDK's `AuthClient`. Each token is scoped to one surface, locked to
the app's origin, and capped to one pitch's worth of video:

```ts
import { AuthClient, Scope } from "@interhumanai/sdk";

const token = await new AuthClient().createClientToken({
  apiKey: process.env.INTERHUMAN_API_KEY!,
  scopes: [Scope.Stream],          // or [Scope.Upload] for an upload job
  expiresIn: 300,                  // upload tokens: 900, to outlive polling
  maxConcurrent: 1,
  maxVideoSeconds: 180 + 20,       // one pitch
  allowedOrigins: [origin],        // the requesting origin, if it's this app's
  clientRequestId,
});
// hand only token.access_token to the browser
```

### 2. Live analysis (browser)

While recording, `src/lib/interhuman/live-stream.ts` streams each
MediaRecorder chunk (3 s, sent in order, never re-sliced) to
`WS /v2/stream/analyze` with the SDK's `StreamClient`:

```ts
import { InterhumanClient } from "@interhumanai/sdk";

const stream = new InterhumanClient({ accessToken }).stream({
  apiVersion: "v2",
  model: "inter-2",
  clientRequestId,
});
stream.on("signal.detected", (e) => acc.signalDetected(e.data));
stream.on("signal.ended", (e) => acc.signalEnded(e.data));
stream.on("error", (e) => handleByCode(e.data.code)); // ih… codes, not messages
await stream.connect();
await stream.waitForSessionReady();
stream.updateConfig({ include: ["conversation_quality_overall", "conversation_quality_timeline"] });

recorder.ondataavailable = (e) => stream.sendVideo(e.data);
// on stop: drain gracefully, then read the accumulated analysis
stream.requestClose(); // → session.closing … session.ended
```

If the socket drops mid-recording, the client **reconnects** with a new token
and a new session (sessions are never resumed), prepends the recording's init
segment to the next chunk, and shifts that session's event times by where it
starts in the recording. Codes that a new session can't fix (credentials,
origin, budget, bad media) aren't retried. The recording then goes through the
upload path below instead. When recording stops, the browser posts the
accumulated analysis to `/api/pitch/score`.

### 3. Saved recordings (browser, then server)

Saved videos, and takes whose live stream failed, are analyzed as an
**upload job** (`POST /v2/upload/analyze`, `src/lib/interhuman/upload-job.ts`)
with an upload-scoped token:

```ts
const client = new InterhumanClient({ accessToken, clientRequestId });
const idempotencyKey = newIdempotencyKey(); // one per file, reused on every retry
let job = await client.upload.submit({
  file: blob,
  model: "inter-2",
  include: ["signals", "conversation_quality_overall", "conversation_quality_timeline"],
  idempotencyKey,
});
// Retried on 503 ih1002 / 409 ih4024 / 429 after Retry-After + jitter, each wait
// clamped to 30 s. A used-up quota (ih3003, ih3005) isn't retried.
job = await client.upload.waitForJob(job, { timeoutMs: 10 * 60_000 });
```

The browser sends only the `job_id` to `/api/pitch/analyze`. The server reads the
job back with the API key (`GET /v2/upload/jobs/{job_id}`) and scores that
result, so a score never rests on analysis the browser could have changed.

With content scoring on, the take's audio also goes to `/api/pitch/transcribe` (OpenAI), and the transcript rides along to the scoring route. See [Content scoring](#content-scoring-optional).

Every request carries a client request ID (`X-Client-Request-Id`, or
`ih_request_id` on the WebSocket handshake), shared across one pitch's token,
stream and upload requests. Use it to find the pitch in Interhuman's records.

The API returns:

- **Engagement**: engaged, disengaged, neutral (with timestamps)
- **Social Signals**: confidence, hesitation, uncertainty, agreement, etc., each with a probability (only `high` and `medium` count toward the score)
- **Conversation Quality**: clarity, authority, energy, rapport, learning (0-100 scores)

See the [Interhuman API documentation](https://docs.interhuman.ai) for more details.

## Prevention vs. Promotion Questions

This app includes training based on research by Kanze et al. showing that investors ask different question types based on unconscious bias:

- **Promotion questions** focus on gains, growth, and opportunity
- **Prevention questions** focus on losses, risks, and defense

Founders who reframe prevention questions with promotion-focused answers raise 7x more money. The Q&A Practice mode helps founders develop this skill.

## Deployment

### Vercel (Recommended)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FInterhumanAI%2Finterhuman-example-pitch&project-name=the-pitch-practice&repository-name=the-pitch-practice&env=INTERHUMAN_API_KEY&env=NEXT_PUBLIC_SUPABASE_URL&env=NEXT_PUBLIC_SUPABASE_ANON_KEY&env=SUPABASE_SERVICE_ROLE_KEY&envDescription=INTERHUMAN_API_KEY%20is%20required.%20On%20a%20custom%20domain%2C%20also%20set%20NEXT_PUBLIC_APP_URL%20to%20it%20(only%20this%20app's%20origins%20can%20get%20analysis%20tokens).%20For%20the%20leaderboard%2C%20set%20all%20three%20Supabase%20variables%20and%20apply%20supabase%2Fschema.sql%20in%20the%20Supabase%20SQL%20Editor%2C%20then%20redeploy%20Production.&envLink=https%3A%2F%2Fdocs.interhuman.ai%2Fhow-to%2Fget-api-key)

The deploy flow prompts for `INTERHUMAN_API_KEY`, which is required for pitch analysis. Analysis tokens are issued only to this app's origins: Vercel's deployment URLs work as-is, and on a custom domain you also set `NEXT_PUBLIC_APP_URL` to it. Add the optional Supabase variables later if you want persistent leaderboard data. For a public deployment, also connect Upstash Redis so the [rate limits](#rate-limits) hold across serverless instances.

#### Manual import

1. Push your code to GitHub
2. Import the repo in [Vercel](https://vercel.com)
3. Add your environment variables in Vercel's dashboard
4. Set `NEXT_PUBLIC_APP_URL` to your production URL (for example, `https://thepitchpractice.com`)
5. Connect Upstash Redis (Vercel Marketplace → **Upstash for Redis**), or set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, so the [rate limits](#rate-limits) are shared across instances

## License

MIT - See [LICENSE](LICENSE) for details.

---

## About Interhuman AI

[Interhuman AI](https://interhuman.ai) provides APIs for understanding human behavior in video. Use it to build applications that analyze presentations, interviews, customer calls, and more.

- [API Documentation](https://docs.interhuman.ai)
- [Get API Keys](https://interhuman.ai)

---

## Future Improvements

Here are ideas for extending this example application:

### Advanced Q&A Practice
- **AI-Generated Questions**: Use LLMs to generate contextual follow-up questions based on founders words and behavioral cures
- **Mock Interview Mode**: Full simulated investor Q&A with AI-generated questions
- **Industry-Specific Questions**: Question banks tailored to SaaS, hardware, biotech, etc.
- **Difficulty Progression**: Adaptive difficulty based on user performance

### Gamification & Engagement
- **Daily Challenges**: Rotating prompts like "Pitch your product in 30 seconds"
- **Streak Tracking**: Reward consistent practice with badges
- **Achievement System**: Unlock badges for milestones (10 pitches, first 80+ score, etc.)
- **Team Leaderboards**: Allow companies to create private leaderboards for their team
- **Brag Rights**: Allow teams to share when they got their funding

### Collaboration Features
- **Pitch Sharing**: Let users share specific pitches with mentors for feedback
- **Comment System**: Allow mentors to leave timestamped feedback on recordings
- **A/B Testing**: Record multiple versions and compare scores side-by-side
- **Peer Review**: Anonymous pitch review system with community feedback

### Analytics & Insights
- **Progress Dashboard**: Track improvement over time with charts and trends
- **Weakness Identification**: Automatically identify areas needing the most work
- **Benchmark Comparisons**: Compare against successful pitches (with permission)
- **Export Reports**: Generate PDF reports for accelerator applications

### Technical Enhancements
- **User Authentication**: Add login to track progress across devices
- **Mobile App**: Native iOS/Android apps for practice on-the-go
- **Video Editing**: Trim and edit recordings before analysis
- **Background Blur**: Privacy-focused recording with background removal
- **API keys management**: Allow users to add their own config for AI services
- **Add payments**: Integrate a payment service like Stripe or similar to ask for signups after a few free practice tests

### Integration Ideas
- **Calendar Integration**: Schedule practice sessions with reminders
- **Slack/Discord Bots**: Share scores and achievements in team channels
- **CRM Integration**: Track pitch practice alongside investor outreach
- **Accelerator Dashboards**: White-label version for Y Combinator, Techstars, Antler etc.
