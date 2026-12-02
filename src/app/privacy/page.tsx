import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Sparkles } from "lucide-react";
import { APP_NAME, OPERATOR } from "@/lib/brand";

export const metadata = {
  title: `Privacy Policy - ${APP_NAME}`,
  description: `How ${APP_NAME} handles your data and protects your privacy.`,
};

export default function PrivacyPolicyPage() {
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
          <div className="ml-4 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            <span className="font-semibold">{APP_NAME}</span>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-12 max-w-3xl">
        <h1 className="text-3xl font-bold mb-2">Privacy Policy</h1>
        <p className="text-muted-foreground mb-8">Last updated: December 2026</p>

        <div className="prose prose-neutral dark:prose-invert max-w-none space-y-8">
          <section>
            <h2 className="text-xl font-semibold mb-3">Overview</h2>
            <p className="text-muted-foreground leading-relaxed">
              This Privacy Policy explains what data
              we collect, how it&apos;s processed, who we share it with, and your rights.
              It should be read together with the consent screen shown before you record.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Who Is Responsible</h2>
            <p className="text-muted-foreground leading-relaxed mb-3">
              {APP_NAME} is operated by{" "}
              <strong className="text-foreground">{OPERATOR.name}</strong> (
              {OPERATOR.registration}), {OPERATOR.address}. {OPERATOR.name} is the
              controller of all personal data described in this Privacy Policy. That
              covers two things:
            </p>
            <ul className="space-y-2 text-muted-foreground mb-3">
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Running the app:</strong> your scores, transcripts, leaderboard entries and consent records</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span>
                  <strong className="text-foreground">Analyzing your recording and the Model Improvement Program:</strong>{" "}
                  {OPERATOR.isAnalysisProvider
                    ? `the Interhuman AI analysis platform is run by the same company, so ${OPERATOR.name} also decides how your recording is analyzed and used to train models`
                    : "analysis by the Interhuman AI platform, and its use of your recording to train models under the Model Improvement Program"}
                </span>
              </li>
            </ul>
            <p className="text-muted-foreground leading-relaxed mb-3">
              Where this policy says <em>&ldquo;our servers&rdquo;</em> it means this
              app&apos;s own infrastructure (hosting and database), which is separate
              from the Interhuman AI analysis platform.
            </p>
            <p className="text-muted-foreground leading-relaxed">
              Contact us at{" "}
              <a href={`mailto:${OPERATOR.contactEmail}`} className="text-primary hover:underline">
                {OPERATOR.contactEmail}
              </a>
              .
              {OPERATOR.dpo && (
                <>
                  {" "}Our data protection officer is {OPERATOR.dpo.name}, reachable at{" "}
                  <a href={`mailto:${OPERATOR.dpo.email}`} className="text-primary hover:underline">
                    {OPERATOR.dpo.email}
                  </a>
                  .
                </>
              )}
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">How Your Recording Is Processed</h2>
            <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-4 mb-4">
              <p className="text-sm font-medium text-green-700 dark:text-green-400">
                This app&apos;s own servers never keep your video or audio after analysis.
                The Interhuman AI platform keeps a copy for model training for up to 18
                months — see Model Improvement Program below.
              </p>
            </div>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span>Your recording is always saved locally in your browser using IndexedDB, so you can review or delete it any time from the Saved Videos tab</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span>Your recording streams live to the Interhuman AI analysis platform — this app&apos;s own servers never receive a copy of it at all</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span>If live analysis isn&apos;t available (e.g. some browsers, or re-analyzing a saved video), your browser uploads the recording directly to Interhuman AI for analysis. This app&apos;s servers never receive it.</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span>When content scoring is turned on for this app, the audio of your pitch (not the video) passes through this app&apos;s server to OpenAI to be transcribed, and OpenAI scores the transcript. This app doesn&apos;t keep the audio: it is held only in memory for that request. This is the only time any part of your recording reaches this app&apos;s servers.</span>
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">What Is Stored</h2>
            <div className="bg-secondary/50 rounded-lg p-4 space-y-3">
              <div>
                <h4 className="font-medium text-sm mb-1">Stored Locally (Your Browser)</h4>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li>• Video recordings and thumbnails</li>
                  <li>• When content scoring is on, each take&apos;s audio-only recording, kept with its video</li>
                  <li>• Analysis scores and feedback</li>
                  <li>• Badges earned</li>
                  <li>• Your recording consent record (which version you agreed to, and when)</li>
                </ul>
              </div>
              <div>
                <h4 className="font-medium text-sm mb-1">Stored on Our Servers (If Configured)</h4>
                <ul className="text-sm text-muted-foreground space-y-1">
                  <li>• Pitch scores and metrics — no video or audio</li>
                  <li>• The text transcript of your pitch and the content analysis derived from it, when available</li>
                  <li>• Leaderboard entries (display name and score) for challenge mode</li>
                  <li>• A randomly generated identifier for each pitch (not linked across visits or to any account)</li>
                  <li>• A server-side record of your recording consent (version and timestamp), as proof consent was given</li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Retention</h2>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Video on your device:</strong> kept until you delete it or clear your browser data — entirely under your control</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Scores, transcripts, and analysis on our servers:</strong> retained until you request deletion (see Your Rights below)</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Interhuman&apos;s training corpus:</strong> up to 18 months — see Model Improvement Program below</span>
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Services We Use</h2>
            <p className="text-muted-foreground leading-relaxed mb-4">
              We use the following services to provide this app:
            </p>
            <ul className="space-y-3 text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-primary font-bold">•</span>
                <div>
                  <strong className="text-foreground">Interhuman AI</strong> — Analyzes
                  your video and audio for behavioral signals (confidence, clarity, energy,
                  and similar). {OPERATOR.isAnalysisProvider
                    ? `The platform is run by ${OPERATOR.name}, the same company that operates this app, so this is a separate system rather than a separate company. `
                    : ""}
                  It also trains its own models on your recording under the
                  Model Improvement Program described below.
                  See{" "}
                  <a
                    href="https://www.interhuman.ai/privacy-policy"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Interhuman&apos;s Privacy Policy
                  </a>.
                </div>
              </li>
              <li className="flex gap-2">
                <span className="text-primary font-bold">•</span>
                <div>
                  <strong className="text-foreground">Vercel</strong> — Hosts this app and
                  runs its server. It never receives your video. When content scoring is on,
                  your pitch&apos;s audio passes through it, in memory only, on its way to
                  OpenAI. See{" "}
                  <a
                    href="https://vercel.com/legal/privacy-policy"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Vercel&apos;s Privacy Policy
                  </a>.
                </div>
              </li>
              <li className="flex gap-2">
                <span className="text-primary font-bold">•</span>
                <div>
                  <strong className="text-foreground">Supabase</strong> — Stores pitch
                  scores, transcripts, leaderboard entries, and consent records. See{" "}
                  <a
                    href="https://supabase.com/privacy"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Supabase&apos;s Privacy Policy
                  </a>.
                </div>
              </li>
              <li className="flex gap-2">
                <span className="text-primary font-bold">•</span>
                <div>
                  <strong className="text-foreground">OpenAI</strong> — Only when content
                  scoring is turned on for this app: transcribes the audio of your pitch and
                  scores the transcript. How long OpenAI keeps API data is set by its{" "}
                  <a
                    href="https://openai.com/policies/business-terms/"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    business terms
                  </a>{" "}
                  and{" "}
                  <a
                    href="https://openai.com/enterprise-privacy/"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    API data commitments
                  </a>
                  . See{" "}
                  <a
                    href="https://openai.com/policies/privacy-policy/"
                    className="text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    OpenAI&apos;s Privacy Policy
                  </a>.
                </div>
              </li>
            </ul>
          </section>

  

          <section>
            <h2 className="text-xl font-semibold mb-3">Model Improvement Program</h2>
            <div className="bg-secondary/50 rounded-lg p-4 space-y-3">
              <p className="text-muted-foreground leading-relaxed">
                This app participates in Interhuman AI&apos;s{" "}
                <a
                  href="https://docs.interhuman.ai/explanations/model-improvement-program"
                  className="text-primary hover:underline"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Model Improvement Partnership Program (MIP)
                </a>
                . There is no per-recording or per-account opt-out available to you —
                every recording processed through this app is eligible to be used by
                Interhuman AI to train and evaluate its own models (e.g. to improve
                accuracy across accents, cultures, and interaction styles).
              </p>
              <p className="text-muted-foreground leading-relaxed">
                <strong className="text-foreground">Pseudonymized:</strong> Interhuman
                applies automated redaction to transcripts and metadata before training,
                but the recording itself still contains your face and voice — it is
                not pseudonymized. Interhuman does not sell this data or use it
                for advertising or marketing profiles. It may share it with vetted
                sub-processors and contractors who help operate or improve its service,
                under confidentiality and security obligations. This may include people
                who review or label recordings to improve the models.
                {OPERATOR.subprocessorsUrl && (
                  <>
                    {" "}See the{" "}
                    <a
                      href={OPERATOR.subprocessorsUrl}
                      className="text-primary hover:underline"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      list of sub-processors
                    </a>
                    .
                  </>
                )}
              </p>
              <p className="text-muted-foreground leading-relaxed">
                <strong className="text-foreground">Retention:</strong> your
                recording is retained by Interhuman for up to{" "}
                <strong className="text-foreground">18 months</strong> for
                this purpose, with source data minimized after preprocessing.
              </p>
              <p className="text-muted-foreground leading-relaxed">
                We ask for your explicit consent before recording, covering
                this use of your data. The legal basis for this processing is
                your explicit, informed consent (GDPR Art. 6(1)(a) and, where
                facial/voice signals are treated as biometric data, Art.
                9(2)(a)). You may withdraw consent at any time going forward
                — see <strong className="text-foreground">Your Rights</strong>{" "}
                below — though this cannot undo processing that already
                occurred under a prior, validly given consent.
              </p>
            </div>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Legal Bases for Processing</h2>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Recording, analysis, and Model Improvement Program use:</strong> your explicit, informed consent (Art. 6(1)(a), and Art. 9(2)(a) where facial/voice signals are treated as biometric data)</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Leaderboard and abuse prevention:</strong> our legitimate interest in operating the challenge feature and keeping the service secure</span>
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Automated Scoring</h2>
            <p className="text-muted-foreground leading-relaxed">
              The scores and feedback you receive are generated automatically from the
              Interhuman analysis described above. The Interhuman analysis detects
              behavioral and social signals, such as confidence, hesitation or
              engagement, from observable cues in your video and voice. It
              doesn&apos;t identify or infer emotions. These are probabilistic
              estimates, not facts about you. The results are informational only — intended to help you practice —
              and are not used to make any decision about you.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Recording Other People</h2>
            <p className="text-muted-foreground leading-relaxed">
              Please record only yourself. If anyone else is visible or audible in your
              recording, make sure you have their permission before recording — the
              consent you give us covers your own participation, not theirs.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Minors</h2>
            <p className="text-muted-foreground leading-relaxed">
              This app is not intended for use by anyone under 18, and we ask you to
              confirm you are 18 or older before recording. We set the bar at 18 rather
              than the lower digital-consent age some countries allow (13 in Denmark, for
              example) because recording a pitch involves explicit consent to processing
              your face and voice — treated as biometric data under Art. 9 — and use of
              that recording to train AI models. We are not willing to
              rely on a minor&apos;s consent for that, and we do not offer a parental or
              guardian consent route. Please don&apos;t record a pitch if you&apos;re
              under 18.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Leaderboard</h2>
            <p className="text-muted-foreground leading-relaxed">
              If you enter the 1-Minute Challenge, the display name you type and your
              score are shown publicly on the leaderboard. Use a pseudonym if you&apos;d
              rather not share your real name. Contact us if you&apos;d like a leaderboard
              entry removed.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Cookies & Local Storage</h2>
            <p className="text-muted-foreground leading-relaxed">
              We use browser local storage and IndexedDB to store your videos, preferences,
              and recording consent locally. We may use cookies for authentication if you
              create an account. We do not use tracking cookies or third-party analytics.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Your Rights</h2>
            <p className="text-muted-foreground leading-relaxed mb-3">
              Depending on your location, you may have the right to access, correct,
              delete, restrict, or object to our processing of your personal data, and to
              receive a copy of it in a portable format. In practice:
            </p>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Withdraw consent:</strong> Clear this site&apos;s data in your browser (or contact us) to withdraw your recording consent; you&apos;ll be asked to consent again before recording in the future. This doesn&apos;t undo processing that already happened under a prior, validly given consent</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Delete local data:</strong> Clear your browser data or use the delete button in Saved Videos</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Delete or access server-stored data:</strong> Contact us to request deletion of, or a copy of, any scores, transcripts, or leaderboard entries we hold about you</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Export data:</strong> Your local videos can be downloaded directly from your browser</span>
              </li>
              <li className="flex gap-2">
                <span className="text-primary">•</span>
                <span><strong className="text-foreground">Complain to a regulator:</strong> If you&apos;re in the EEA/UK, you have the right to lodge a complaint with your local data protection supervisory authority</span>
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Data Security</h2>
            <p className="text-muted-foreground leading-relaxed">
              Video and audio are transmitted over HTTPS/WSS. Server-stored data is
              protected by Supabase&apos;s security infrastructure including encryption at
              rest and in transit. Local data is stored in your browser&apos;s sandboxed
              storage.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Changes to This Privacy Policy</h2>
            <p className="text-muted-foreground leading-relaxed">
              If we materially change what we disclose here, we bump the version of the
              consent shown before recording, which re-prompts every user for fresh
              consent before their next recording — regardless of when they last agreed.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-3">Contact</h2>
            <p className="text-muted-foreground leading-relaxed">
              For privacy questions or data deletion requests, contact {OPERATOR.name},
              {" "}{OPERATOR.address}, at{" "}
              <a href={`mailto:${OPERATOR.contactEmail}`} className="text-primary hover:underline">
                {OPERATOR.contactEmail}
              </a>
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}
