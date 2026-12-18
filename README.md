# Sonyx

**Architecture maps for engineering teams: understand a codebase before you change it, and see what a pull request really touches.**

Paste a GitHub repository and Sonyx draws it as an interactive 3D map: folders are districts, files are buildings, imports are cables. Complex and widely imported files stand out at a glance.

Paste a **pull request** link and the same map lights up what the PR changes, which files depend on those changes (the blast radius), and which changes deserve the closest look.

## Who it's for

- **Reviewers:** see the shape of a change before reading the diff. Which modules does it reach? What imports the files it edits? Which edits land on hotspots?
- **New teammates:** the guided tour walks from an overview through each part of the codebase to its most connected modules. Click any file to see what it's for.
- **Tech leads:** watch how the architecture grows over time, and share a live map in the README, wiki or onboarding docs.

## What you get

- **Pull request review.** Paste `github.com/owner/repo/pull/123` (or open `/?pr=owner/repo/pull/123`).
  - The map is read at the PR's head commit, and every changed file is put on it, however small.
  - Changed files glow by status (added, modified, renamed). Unchanged files that import a changed file glow lavender: that's the blast radius. Everything else goes quiet.
  - **Review brief:** a risk level (low, medium, high) with the reasons, and a rough review time. Lockfiles and generated files are left out of the count.
  - **Reading order:** changed files ordered so the code others build on comes first, like reading a stack of PRs from the bottom. Switch to *Riskiest first* to see hotspots first. A **hotspot** is a changed file that is branch-heavy or imported by several others.
  - **Split suggestion:** when a PR is large and its changes fall into groups that don't import each other, Sonyx lists the groups as candidate smaller PRs.
  - **Who should review:** owners from the repo's `CODEOWNERS`. Sonyx also names owners of the *unchanged* files that import the changes. CODEOWNERS never asks them, but their code is the most likely to break.
  - Click a file to fly to it. The inspector says how the PR affects it.
  - **Copy brief** copies all of this as Markdown to paste as a PR comment. **Copy link** gives a link to the review map.
- **Three views of the same repo.** *Code City* (districts and buildings), *Galaxy* (folders as suns, files as planets) and *Code Tree* (folders as branches, files as leaves).
- **Shapes by file role.** Modules are landmark towers, tests are labs, docs are libraries, config files are utility houses. A source file's building grows with its complexity; files that use concurrency get a rooftop beacon.
- **Metric overlay.** Colour by complexity, file size, dependencies or concurrency.
- **Guided tour.** The camera moves from an overview through each folder to the most connected hub. Use `←` `→` to move between stops.
- **File inspector.** What a file is for (from naming conventions, its folder and its connections, or from Gemini on the Team plan), its stats, and what it imports and what imports it.
- **Code DNA.** Complexity, connectivity, modularity, concurrency and size, shown as a radar chart, with notes on what was sampled. The score is the average of the five; it describes the codebase rather than grading it.
- **Architecture time-lapse.** Replay how the city grew through the repo's history.
- **Sharing.** Link previews, a README badge and an embeddable live map for docs.
- **Works on phones.** The map fills the screen, and the review, view, Code DNA and sound panels open as sheets.
- **Shortcuts.** `Ctrl/Cmd+K` find a file · `1` `2` `3` switch views · `T` start or pause the tour · `←` `→` move between tour stops · `Esc` deselect · `?` help.

### Why these features: what the research says

Code review is now the main bottleneck for many teams, and the brief is built around the specific problems reported:

- **Review capacity.** In LeadDev's AI Code Review Report 2026 (377 engineers and leaders, sponsored by CodeRabbit), 45% call review capacity their biggest delivery bottleneck. 38% say reviews got slower since adopting AI tools, and 67% say PRs got bigger.
- **Knowing where to look.** The same report finds 68% don't always know which changes need deeper scrutiny. That's what the risk level, hotspots and reading order are for.
- **Knowing what could break.** Only 18% say reviewers consistently have the context to judge what an AI-generated change could break. The blast radius and the "owns files that could break" reviewers answer exactly that. CODEOWNERS routes reviews by who owns the changed files, not by who owns the code that depends on them.
- **PR size.** SmartBear's study of 2,500 reviews at Cisco found defect detection falls off past ~400 changed lines, and Google's engineering guide calls ~100 lines reasonable and 1,000 usually too large. Effective review runs at roughly 300–500 lines an hour, for at most 60–90 minutes. Sonyx uses these numbers for the size bands, risk and time estimate.
- **Splitting.** GitHub (`gh stack`, in preview) and Graphite both push stacked PRs because large PRs get skimmed. Sonyx shows where a PR naturally splits before the author reaches for those tools.
- **Onboarding.** Cortex's 2024 survey found 72% of developers take more than a month to land their first three meaningful PRs in a new codebase. The map and guided tour target that ramp-up.

**The market:** CodeSee, the best-known codebase-map startup (Codebase Maps, Review Maps, code tours), was acquired by GitKraken in 2024 and shut down as a standalone product. That leaves a gap for a focused, visual review tool. AI reviewers such as CodeRabbit comment on code line by line; Sonyx is complementary. It shows reviewers the shape and reach of a change, which an AI reviewer's comments don't.

**Pricing benchmark:** CodeRabbit charged $24–72 per developer per month (annual billing) until December 2026, when it moved to usage credits. CodeScene sells PR risk analysis and hotspots to enterprises. A Team plan priced per PR author, below AI-review tools, fits Sonyx's narrower scope. Set the price shown in the app with `STRIPE_PRICE_LABEL`.

### Play: battles, leaderboard and Wrapped

The same maps also work as a game, under **Play** in the header:

- **Battles** (`/battle.html`): two repos head to head, round by round across the five Code DNA axes, with a vote and a QR code for the result.
- **Leaderboard** (`/ranking.html`): every public repo opened on Sonyx, ranked by Code DNA score.
- **Wrapped** (`/wrapped.html`): your GitHub year as a one-minute music story and a share card. Its links turn the sound on.

These came back from `main`. The paid shop and city skins did not: they made the work tools look like a toy.

### QR codes

Every shareable map has a **QR code** button: a repo (in the share bar), a pull request review (in the review panel) and a battle result. Scanning opens the 3D map on a phone. The dialog downloads the bare code as PNG or SVG, or a **printable card** (1200×1500 PNG) with the code, the repo or PR name and the address, for an office wall, a booth or the last slide of a talk. Codes are generated in the browser (`qrcode` package), dark on white with a quiet zone so any phone camera reads them. Private repos have no public link, so no QR code.

### Optional: sound

Sonyx started as a DurHack project that turns code into music, and that layer is still there, off by default. Press **Sound on** in the bottom bar to hear the structure: each folder plays as an instrument, imports become melodies, and the camera tour follows the music. Seven styles are available once sound is on.

### How the sound is made

| Code characteristic | Musical influence | Visual |
| --- | --- | --- |
| File size (LOC) | Note length (eighths → held notes) | Building height |
| Complexity | Melodic leap size and brightness | Colour / glow (complexity overlay) |
| Imports | Melody moves by step between linked files, and a light travels the cable | Arcs / trails |
| Concurrency | Arpeggio activity (off → quarters → eighths → 16ths) | Ring spin speed |
| Directory | Which lead voice plays it (e.g. glass, pluck, mallet) | Neighbourhood / solar system |
| Repo size | Note density | — |
| Stars | Default energy (capped) | — |
| Code DNA connectivity | Richer chord extensions (9ths, 6/9s) | Cable density |
| Code DNA modularity | — | Spacing between clusters |

The piece is deterministic: the same repo always composes the same music, because the random generator is seeded from the repo name. The arrangement builds up over time: pad → lead (bar 2) → bass (bar 4) → arpeggio (bar 6) → drums (bar 8).

## Design

The look is meant to be Sonyx's own rather than the default look of generated interfaces. Designers' lists of those defaults agree on the same handful: Inter, purple-to-blue gradients, frosted glass cards, neon accents on near-black, all-caps labels above every heading, identical rounded cards, and copy full of dot-separated meta lines. Sonyx had most of them.

The fix is a theme taken from the subject. Sonyx draws code as a city, so the interface borrows from a **city planning office**:

| | Choice | Why |
|---|---|---|
| Ground | Blueprint blue `#12345a`, ink-blue sheets `#0c2340` | Cyanotype site plans, not a black void |
| Linework | Chalk `#8fb3d9` hairlines, square corners | Drawing sheets have square corners |
| Accent | Survey orange `#ff8a3d`, actions only | One colour that means "do this" |
| Data | Heat scale: pale cyan, yellow, orange, red | Hotter means more complex; no purple |
| Review | Green added, yellow modified, rose "could break" | Rose reads as a warning without being an error |
| Type | Overpass and Overpass Mono, self-hosted | Overpass descends from Highway Gothic, the US road-sign face; mono only for paths and figures |
| Signature | The drawing **title block** (landing page, review panel, QR card) | Engineering drawings summarise a sheet in its corner; Sonyx summarises a PR the same way |

The 3D scene follows: the default world is a matte blueprint site plan (no stars, no glow), districts are quiet blue tints, and buildings take the heat scale. Copy is plain sentences in sentence case: no eyebrows, no "·" meta strings, no arrows on buttons, no sparkle icons for AI features.

## Architecture

```
frontend (Vite + React 19 + R3F + Tone.js)  ──ws://localhost:8080/ws/compose──▶  backend (Spring Boot 4.1, Java 21)
                                                                                     │
        ◀── REPO_TREE → NODE_METRICS* → EDGE_FOUND* → COMPOSITION_READY | ERROR ──   ├─ GitHub API: repo meta + recursive tree
                                                                                     └─ raw.githubusercontent.com: files, 12 at a time on virtual threads
```

The backend samples the 48 largest source and test files, plus up to 8 config files and 6 docs. For each one it streams its role, size, complexity, concurrency markers and import count. It resolves imports to other sampled files by exact base name (`./router` → `router.js` or `router/index.js`, `com.a.UserService` → `UserService.java`). `REPO_TREE` also reports how many source files exist in total, so the UI can say how much was sampled.

Event shapes: `backend/.../compose/ComposeEvent.java` ⇄ `frontend/src/types.ts`. Keep them in sync.

### Pull request review

1. The browser recognises a PR link and calls `GET /api/review?repo=owner/name&pr=123`. The backend reads the PR and up to 300 of its changed files from the GitHub API (`review/PullRequestService.java`). Public PRs are cached for two minutes; private ones use the signed-in user's token and are never cached.
2. The browser then opens the usual WebSocket with `{repoUrl, ref, focus}`: `ref` is the PR's head commit and `focus` lists the changed paths. The analyser reads that commit and puts up to 80 focused files on the map before the usual sample, so small edits aren't lost among large files.
3. `frontend/src/model/review.ts` lays the PR over the map: change status per file, the blast radius (unchanged files that import a changed one), folders touched, and a riskiest-first order. A hotspot is a changed file with high complexity or at least three dependents.

4. `frontend/src/model/reviewBrief.ts` turns that into the brief: size band, time estimate, risk and reasons, reading order (dependencies inside the PR first) and independent parts (changes linked by imports, shared folders or a test and its subject). `model/codeowners.ts` reads the `CODEOWNERS` file the backend fetched from the base branch (`.github/`, root or `docs/`, as GitHub does) and suggests reviewers.

PR analyses don't update the repo's README badge, because a PR's head commit isn't the repo's own state.

## Gemini explanations (optional)

The file inspector can ask Google Gemini to explain a file. Click a building, then press **✨ Explain with Gemini**. Once Stripe billing is configured this becomes a Team plan feature (see below).

How it works:
- The browser calls our backend (`POST /api/explain`).
- The backend downloads the file from GitHub and sends it to Gemini with the API key.
- The answer replaces the built-in explanation. If Gemini isn't configured, is over quota or fails, the built-in explanation stays.
- **The key never reaches the browser.**

Setup (locally):
1. Create a free API key at [Google AI Studio](https://aistudio.google.com) → API keys. Use a project **without billing** so it stays on the free tier.
2. Copy `backend/.env.example` to `backend/.env` and paste your key after `GEMINI_API_KEY=`. That file is git-ignored, and the backend reads it on every start, so there's nothing to export in each terminal.
3. Optional: `GEMINI_MODEL=...` in the same file (default `gemini-3.5-flash-lite`). Use any model listed in AI Studio, ideally a Flash or Lite one with a generous free limit.
4. Start the backend. It logs `Gemini explanations enabled (model …)` or tells you the key is missing.

Setup (server): add `GEMINI_API_KEY=...` (and optionally `GEMINI_MODEL=...`) to `/opt/sonyx/.env`, next to the compose file, then run `docker compose up -d`.

Protecting the free quota:
- Gemini is only called when you press the button.
- Answers are cached per file on the server and in the browser.
- The server allows at most `GEMINI_MAX_PER_MINUTE` (default 15) requests per minute.

`GET /api/explain/status` shows whether Gemini is enabled and which model is used.

## Accounts and the Team plan (optional)

Sonyx works with no accounts at all. Two optional features turn it into a product you can sell:

- **Sign in with GitHub.** Accounts are stored in Postgres (`app_users` table, created automatically).
- **Sonyx Team**, a monthly subscription paid through **Stripe Checkout**. Stripe hosts the card form, so card details never touch our server. In code the plan is still called "Pro" (`me.pro`, `canUsePro`); only the name shown to users changed.

| | Free | Team |
|---|---|---|
| Any public repository or pull request: map, blast radius, tour, built-in explanations | ✓ | ✓ |
| 🔒 Private repositories and pull requests | | ✓ |
| ✨ AI (Gemini) file explanations | | ✓ |
| Source files mapped per repo | 48 | 120 |

Each feature switches on only when its keys are set:

- **No GitHub OAuth keys:** there is no sign-in button.
- **No Stripe keys:** billing is off and every Team feature is free for everyone. That's how local dev and the DurHack demo behave.

How it fits together:
- Spring Security handles the GitHub login (`/oauth2/authorization/github`) and keeps a session cookie.
- `GET /api/me` tells the frontend who is signed in and on which plan.
- `POST /api/billing/checkout` creates a Stripe Checkout session.
- `POST /api/billing/portal` opens the Stripe Customer Portal, where users can change their card, see invoices or cancel.
- Stripe tells us about subscription changes through a signed webhook (`POST /api/stripe/webhook`). The plan is never trusted from the browser.
- All state-changing API calls are CSRF-protected (cookie `XSRF-TOKEN` → header `X-XSRF-TOKEN`). The Stripe webhook is exempt but signature-checked.

### Private repositories (Team)

Team users can pick **🔒 Connect private repos** in the account menu:
- This re-runs GitHub sign-in with the extra `repo` scope, through `/oauth2/authorization/github?private=1`. Normal sign-in only asks for the public profile. GitHub OAuth apps have no read-only scope for private repos, so the consent screen says read and write. Sonyx only reads.
- The token is kept in the user's HTTP session, and never in the database or logs. Signing out, a restart or **Disconnect** forgets it, and users can also revoke it on GitHub (Settings → Applications).
- The token is only used for that user's own analyses, pull request reviews and Gemini explanations.
- Private repos never get a public badge or score. Share links, badges and embeds are hidden for them, and their Gemini answers are never cached for other users.
- No extra setup is needed: the same OAuth app and callback URL work.

### 1. GitHub OAuth app

Create one at GitHub → Settings → Developer settings → **OAuth Apps** → New OAuth App. Make two apps, because each app has a single callback URL:

| | Homepage URL | Authorization callback URL |
|---|---|---|
| Local dev | `http://localhost:5173` | `http://localhost:5173/login/oauth2/code/github` |
| Production | `https://<your-domain>` | `https://<your-domain>/login/oauth2/code/github` |

Put the client ID and a generated client secret in `backend/.env` (local) or `/opt/sonyx/.env` (server):

```
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

### 2. Stripe

1. In the [Stripe dashboard](https://dashboard.stripe.com), stay in **Test mode** at first.
2. **Product catalogue → Add product:** "Sonyx Team" with a **recurring** monthly price (per seat, if you bill that way). Copy the price ID (`price_...`).
3. **Settings → Billing → Customer portal:** activate it, and allow customers to cancel and update payment methods.
4. **Developers → API keys:** copy the secret key (`sk_test_...`).
5. Set up the webhook:
   - **Locally**, with the [Stripe CLI](https://docs.stripe.com/stripe-cli), run:

     ```bash
     stripe listen --forward-to localhost:8080/api/stripe/webhook --events customer.subscription.created,customer.subscription.updated,customer.subscription.deleted
     ```

     It prints a `whsec_...` signing secret.
   - **In production**, go to Developers → Webhooks → Add endpoint and enter `https://<your-domain>/api/stripe/webhook` with these events: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Copy its signing secret.
6. Add to the env file:

   ```
   STRIPE_SECRET_KEY=sk_test_...
   STRIPE_PRICE_ID=price_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_PRICE_LABEL=£4.99/month
   APP_BASE_URL=https://<your-domain>
   ```

7. To test, sign in, open **Upgrade to Team** and pay with the card `4242 4242 4242 4242` (any future date, any CVC). You return to Sonyx and the account menu shows **Team** once the webhook arrives, which takes a few seconds.

Going live means switching the dashboard to live mode, creating the product, price and webhook again there, and replacing the three keys with live ones.

Before charging real customers:
- Publish terms of service and a privacy policy, and link them from Stripe's public business details.
- Fill in the Stripe account's business details.
- Decide on tax: Stripe Tax can calculate VAT.

Notes:
- Sessions are kept in server memory, so a restart signs everyone out. Subscriptions are safe in the database and Stripe.
- `ALLOWED_ORIGINS` (comma-separated) is only needed if another site must open the WebSocket. Same-origin always works.

## Sharing: README badges and link previews

Every repo gets a README badge and a share link, so the map is one click away from the code:

```markdown
[![Architecture map on Sonyx](https://<your-domain>/badge/facebook/react.svg)](https://<your-domain>/r/facebook/react)
```

- `/badge/{owner}/{repo}.svg` shows the repo's Code DNA score, or "view map" before its first analysis. It is cached for an hour. Scores are stored in Postgres (`repo_analyses`); the old public leaderboard API still exists but nothing in the UI links to it.
- `/r/{owner}/{repo}` is a share link (it's also what the repo's QR code opens). Chat apps and social sites read its Open Graph and Twitter tags (title, description, a 1200×630 preview image from `/og/...png`). People who click go straight to the map.
- Pull request reviews have their own link: **Copy review link** in the review panel gives `/?pr=owner/repo/pull/123`.
- In the app, the Code DNA panel has **↗ Share** (it uses the phone's share sheet, or copies the link) and **🏷️ README badge** (copy-paste Markdown).
- Preview images are drawn on the server with Java2D. The Docker image installs DejaVu fonts for that.

## History time-lapse

**⏳ Time-lapse** (under Guided tour) replays how the city grew:
- Sonyx samples 12 commits evenly across the default branch's whole history.
- Each building appears when its file was created and grows to its size at each moment. The panel shows the date, the file count and that moment's commit message, with play/pause and a scrubber.
- `POST /api/history` takes `{repo, paths, points}`. It only reports sizes for the files currently drawn, so the response stays small even for huge repos. It costs about 26 GitHub requests, and public results are cached for six hours.
- Private repos use the user's own token and are not cached.

## Embeddable player

Any repo's map can be embedded in a README site, wiki or onboarding docs. Use **</> Embed** next to Share to copy the code:

```html
<iframe src="https://<your-domain>/?repo=facebook/react&embed=1" width="720" height="420"
        style="border:0;border-radius:12px" allow="autoplay; fullscreen" loading="lazy"></iframe>
```

- With `?embed=1` the app shows only the 3D scene and a compact player bar: play/pause, City/Galaxy/Tree, and **Open ↗**.
- No account or payment controls appear in embeds.
- Only embed URLs may be framed by other sites. Every other page sends `X-Frame-Options: DENY`, which protects against clickjacking.

## Running locally

Quickest — everything in Docker (TimescaleDB + app; no Java or Postgres install needed):

```bash
docker compose -f docker-compose.dev.yml up --build
```

App: http://localhost:8080. For frontend hot reload, keep that running and also run `cd frontend && npm install && npm run dev`, then open http://localhost:5173 (Vite proxies `/ws` and `/api` to port 8080).

Without Docker for the backend:

Prerequisites: **Java 21+** and **Node 20+** (Maven not needed — the wrapper downloads it), plus a PostgreSQL on `localhost:5432` (database `codefugue`, user/password `postgres`) for accounts and badge scores.

Backend (set a GitHub token for 5,000 req/hr instead of 60):

```bash
cd backend
export GITHUB_TOKEN=ghp_your_token_here   # Windows PowerShell: $env:GITHUB_TOKEN="ghp_..."
./mvnw spring-boot:run                     # Windows: mvnw.cmd spring-boot:run
```

Frontend, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173, then click **Compose** or a preset. Audio starts on that click (browsers block autoplay).


The frontend connects to `/ws/compose` on its own host; in dev, Vite proxies that to `localhost:8080`. Set `VITE_WS_URL` to override.

## Deploying on Vultr

One Docker image (Vite build bundled into the Spring Boot jar) behind Caddy, which gets a Let's Encrypt cert for a free `nip.io` hostname — so the demo is served over `https://` / `wss://`.

> `sslip.io` is blocked by the Durham University network's DNS; `nip.io` resolves fine there.

1. Create a Vultr Cloud Compute instance (Ubuntu 24.04 LTS, `vc2-1c-1gb` is plenty) with your SSH key.
2. Prepare it once:

   ```bash
   ssh root@<ip> 'curl -fsSL https://get.docker.com | sh && ufw allow 80/tcp && ufw allow 443/tcp && mkdir -p /opt/sonyx'
   ```

3. Build an amd64 image locally and ship it (the box is too small to build on):

   ```bash
   docker buildx build --platform linux/amd64 -t sonyx-app:amd64 --load .
   docker save sonyx-app:amd64 | gzip | ssh root@<ip> 'gunzip | docker load'
   scp deploy/docker-compose.server.yml root@<ip>:/opt/sonyx/docker-compose.yml
   scp deploy/Caddyfile root@<ip>:/opt/sonyx/Caddyfile
   ```

4. On the server, create `/opt/sonyx/.env` (mode 600) and start:

   ```bash
   DOMAIN=<ip-with-dashes>.nip.io
   GITHUB_TOKEN=ghp_your_token_here
   # Database for accounts and badge scores (Tiger Data service)
   DATABASE_URL=postgres://tsdbadmin:<password>@<host>:<port>/tsdb?sslmode=require
   # Optional: Gemini file explanations (free key from aistudio.google.com)
   GEMINI_API_KEY=your_key_here
   # Optional: accounts and payments, see "Accounts and the Team plan"
   GITHUB_CLIENT_ID=...
   GITHUB_CLIENT_SECRET=...
   STRIPE_SECRET_KEY=sk_live_...
   STRIPE_PRICE_ID=price_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   STRIPE_PRICE_LABEL=£4.99/month
   APP_BASE_URL=https://<ip-with-dashes>.nip.io
   ```

   `cd /opt/sonyx && docker compose up -d`, then open `https://<ip-with-dashes>.nip.io`. To update, repeat step 3 and run `docker compose up -d` again.

Local smoke test of the same stack: `DOMAIN=http://localhost docker compose up --build`, then open http://localhost.

## Project layout

```
backend/src/main/java/com/sonyx/backend/compose/
  ComposeEvent.java           sealed event types streamed to the client
  FileNode.java               per-file metrics + role
  GitHubAnalyzerService.java  fetch, sample, classify, metrics, import resolution
  WebSocketConfig.java        /ws/compose handler (repoUrl, optional PR ref + focus paths)
backend/src/main/java/com/codefugue/backend/review/
  PullRequestService.java     a PR and its changed files, from the GitHub API
  ReviewController.java       GET /api/review
frontend/src/
  App.tsx                     wires stream → model → views/engine
  types.ts                    shared event/data types
  state/                      WebSocket hook, tiny store
  model/                      repoModel (groups, roles, degrees), codeDna, review (PR impact), reviewBrief (risk,
                              effort, reading order, split), codeowners, reviewSummary (Markdown); all unit tested
  audio/
    theory.ts                 D Dorian, chords, voice leading, seeded RNG
    presets.ts                Ambient / Lo-fi / Cinematic / Electronic
    composer.ts               pure: sections, melody, arps, mappings (unit tested)
    instruments.ts            Tone.js synths per preset
    AudioEngine.ts            Transport scheduling, mixing, live controls, visual sync
  visualization/
    CodeSculpture.tsx         the <Canvas>, lights, bloom
    layouts.ts                Code City + Dependency Galaxy positions
    CameraRig.tsx             orbit controls + guided tour
    pulseBus.ts               audio → visual pulses (no React re-renders)
    shapes/                   FileShape, DirectoryHub, DependencyCable
  components/                 RepoInput, ReviewPanel, PlaybackControls, ViewControls, FileInspector, MetricsPanel
```

Tests: `cd backend && ./mvnw test` · `cd frontend && npm test` (composer/model) · `npm run lint` · `npm run build`

## Ideas / next steps
- **GitHub App:** post the review brief as a comment on every new pull request (the Markdown already exists: `model/reviewSummary.ts`), so reviewers don't have to paste anything.
- **Change coupling:** files that usually change together (from git history) but are missing from this PR, as CodeScene does.
- **Map notes:** let teams pin explanations to folders and files so onboarding knowledge lives on the map.
- **Architecture drift:** a weekly digest of how coupling and hotspots changed, built on the time-lapse data.
- **Full-repo analysis:** parse imports properly (tree-sitter, tsconfig paths, Java packages) instead of sampling and matching by file name, so the blast radius is complete on large repos.
- **CLI / VS Code panel** for local and private code without OAuth.
- Cache analyses per commit so opening a review is instant.
