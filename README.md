# Jina AI Classifier

A standalone, self-contained TypeScript studio for zero-shot text classification, intent routing, and probability distribution analytics powered by [Jina AI](https://jina.ai/) (`https://api.jina.ai/v1/classify` and `https://api.jina.ai/v1/embeddings`).

It supports two execution modes:
- **Direct browser mode** — supply a personal Jina API key in the UI; requests go straight from the browser to `api.jina.ai` with the key stored only in `localStorage`.
- **Shared proxy mode** — configure a server-side `JINA_API_KEY` to enable `/api/classify` and `/api/embeddings` with HMAC-hashed, per-IP hourly rate limiting for public demos.

---

## Architecture

```mermaid
flowchart LR
  UI["Browser Studio (src/app.ts)"]
  LS["localStorage\n(API key, session, history)"]
  Proxy["API Proxy\n/api/classify & /api/embeddings\n(netlify/lib/classifier-proxy.ts)"]
  JinaC["Jina Classifier API\nPOST /v1/classify"]
  JinaE["Jina Embeddings API\nPOST /v1/embeddings"]

  UI <--> LS
  UI -->|"Personal key (direct HTTPS)"| JinaC
  UI -->|"Personal key (direct HTTPS)"| JinaE
  UI -->|"Demo mode (no key)"| Proxy
  Proxy -->|"Bearer JINA_API_KEY"| JinaC
  Proxy -->|"Bearer JINA_API_KEY"| JinaE
```

### Runtime Targets
The same proxy handler module ([`netlify/lib/classifier-proxy.ts`](netlify/lib/classifier-proxy.ts)) powers all three environments using standard Web `Request` / `Response` objects:
1. **Local dev & preview** — Vite middleware plugin in [`vite.config.ts`](vite.config.ts) intercepts `/api/classify` and `/api/embeddings`.
2. **Netlify** — Zero-config serverless functions in [`netlify/functions/classify.mts`](netlify/functions/classify.mts) and [`netlify/functions/embeddings.mts`](netlify/functions/embeddings.mts) bundled with `esbuild`.
3. **Standalone Node.js** — [`server.mjs`](server.mjs) serves static assets from `dist/` and mounts the proxy routes via `tsx/esm/api`.

---

## Features & Capabilities

### Dual Scoring Engines & Model Matrix
The studio supports both Jina's managed classification endpoint and client-side embedding similarity scoring with softmax normalization:

| Model | Classifier API (`/v1/classify`) | Embeddings + Cosine Softmax (`/v1/embeddings`) | Task Adapter |
| --- | :---: | :---: | --- |
| `jina-embeddings-v3` | Yes | Yes | `classification` |
| `jina-embeddings-v4` | Yes | No | — |
| `jina-embeddings-v5-text-small` | No | Yes | `classification` |
| `jina-embeddings-v5-text-nano` | No | Yes | `classification` |

When scoring from embeddings in the browser (`SCORING.cosine` / `SCORING.score` in [`src/app.ts`](src/app.ts)), each input vector is compared against every label vector via cosine similarity, scaled by temperature (`T = 1` to match Jina's classifier output scale), and converted into a probability distribution via numerically stable softmax.

### Immutable Run Model & Workspaces
- **Immutable Runs**: The editor (inputs and candidate labels) is only read when a run starts. Each run produces an immutable record; every tab, chart, colour assignment, and export reads from that run snapshot. Changes to the editor display a stale-run banner until re-run.
- **Responsive Split View**: Resizable split panel (`Split View`, `Input`, `Results`) with keyboard-accessible drag divider (arrow keys to resize, `Enter` or double-click to reset).
- **Batched Execution**: Inputs are split into chunks of `64` items per request with a `30s` per-batch timeout (`AbortController` + `Esc` / Cancel support).
- **Bundled Presets**: Five built-in scenarios ship with pre-computed sample results so the UI is immediately explorable without consuming API quota:
  - Customer Support: Ticket Triage
  - Product Feedback: Sentiment Analysis
  - AI Agents: Intent Routing
  - Trust & Safety: Content Moderation
  - Knowledge Base: Domain Tagging

### Label Engineering & Sharing
- **Custom Label Descriptions**: Optionally supply descriptive text per label. The model classifies against the description while results display the concise label name.
- **URL Hash Share Links**: Copy a link carrying labels and descriptions in the URL fragment (`#...`), which browsers never transmit to servers.

### Data Import & Export
- **Import**: CSV, TSV, JSON, JSONL/NDJSON, plain text, and Markdown files (up to `5,000` rows) with header detection, column mapping for text and optional expected labels, and live preview.
- **Export**: Formatted clipboard text, JSON response, CSV spreadsheet, and original-columns enriched CSV when importing tabular datasets.
- **Code Generator**: Modal generating ready-to-run `cURL`, Python, and JavaScript snippets for either the Classifier API or Embeddings + cosine scoring matching your current inputs and labels.

### Analytics, Review & Evaluation Views
- **Items** (`Cards` / `Rows` density toggle): Per-item probability bars, runner-up lead, filter by label, and sort by input order, score (high/low), or closest calls.
- **Heatmap**: Full input × label score matrix.
- **Distribution**: Aggregate label counts and probability distribution analytics.
- **Evaluate**: Compare predictions against imported expected labels.
- **History**: Keeps the last `10` live runs in memory (`5` persisted in `localStorage`).
- **JSON & Table**: Raw JSON payload viewer and structured spreadsheet table with score, runner-up, lead, and status.
- **Review Thresholds**: Live `Min score` slider and configurable `Close call` margin (`5%`, `10%`, `20%`, `30%`).

---

## API Proxy Specification

### `GET /api/classify` & `GET /api/embeddings`
Returns server key availability and the caller's remaining hourly demo quota.

```json
{
  "hasServerKey": true,
  "used": 1,
  "remaining": 4,
  "totalAllowed": 5,
  "limit": 5
}
```

### `POST /api/classify`
Forwards zero-shot classification requests to `https://api.jina.ai/v1/classify`.

| Field | Type | Required | Description |
| --- | --- | :---: | --- |
| `input` | `string[] \| string` | Yes | Passages to classify (strings are split on `\n`) |
| `labels` | `string[] \| string` | Yes | At least 2 unique candidate labels (strings split on `,`) |
| `model` | `string` | No | Defaults to `jina-embeddings-v3` |
| `apiKey` | `string` | No | Optional user key; bypasses server key and quota tracking |

### `POST /api/embeddings`
Forwards embedding requests to `https://api.jina.ai/v1/embeddings`.

| Field | Type | Required | Description |
| --- | --- | :---: | --- |
| `input` | `string[] \| string` | Yes | Strings to embed |
| `model` | `string` | No | Defaults to `jina-embeddings-v3` |
| `task` | `string` | No | Defaults to `classification` |
| `normalized` | `boolean` | No | Optional L2 normalization flag |
| `dimensions` | `number` | No | Optional Matryoshka output dimensionality |
| `apiKey` | `string` | No | Optional user key; bypasses server key and quota tracking |

### Rate Limiting & IP Resolution
- Visitor IPs are read from `x-nf-client-connection-ip`, `x-forwarded-for`, or `x-real-ip` (falling back to `127.0.0.1`).
- Keys are derived using HMAC-SHA256 truncated to 24 hex characters and scoped to the UTC hour (`YYYY-MM-DDTHH`).
- Quota counters are stored in an in-memory `Map` with automatic expiration at the top of the next UTC hour (`+60s` grace buffer).

> **Note**: Because quota state is held in memory, limits are per-process on Node.js and per warm function instance on serverless platforms like Netlify.

---

## Configuration

Copy `.env.example` to `.env` to configure optional server-side demo access:

```bash
cp .env.example .env
```

| Variable | Default | Description |
| --- | --- | --- |
| `JINA_API_KEY` | — | Optional server-side Jina API key for `/api/classify` & `/api/embeddings` (also checks `VITE_JINA_API_KEY`, `JINA_AI_API_KEY`, `JINA_KEY`, `JINA_TOKEN`, `JINA_READER_API_KEY`). |
| `CLASSIFIER_HOURLY_LIMIT` | `5` | Max shared-key requests per visitor IP per UTC hour. |
| `PORT` | `8765` | Listen port for the standalone Node server (`server.mjs`). |

---

## Getting Started

```bash
npm install
npm run dev
```

The Vite dev server starts on `http://localhost:5173` with `/api/classify` and `/api/embeddings` middleware enabled.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with local API proxy middleware |
| `npm run build` | Type-check (`tsc --noEmit`) and bundle static assets to `dist/` |
| `npm run preview` | Preview the production build with local API proxy middleware |
| `npm start` | Start the standalone Node production server (`server.mjs`) |
| `npm run typecheck` | Run TypeScript strict type-checking |

---

## Deployment

### Netlify
Connect this repository to Netlify — [`netlify.toml`](netlify.toml) handles everything automatically:
- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Functions directory**: `netlify/functions` (`esbuild` bundler)
- **Security headers**: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`

Set `JINA_API_KEY` (and optionally `CLASSIFIER_HOURLY_LIMIT`) in Netlify environment variables to enable shared demo mode.

### Standalone Node.js
```bash
npm install
npm run build
JINA_API_KEY=your_key PORT=8765 npm start
```

---

## Security & Privacy

- Personal API keys are stored solely in browser `localStorage` and sent directly to `https://api.jina.ai` in the `Authorization: Bearer` header — never to this app's server.
- All exports (copy, JSON, CSV) and label share links (`#` URL fragment) are generated entirely client-side.
- Session state (text, labels, descriptions, expected labels, and recent runs) stays in browser `localStorage` and can be cleared anytime from the Privacy dialog.
- Path traversal protection in `server.mjs` rejects requests resolving outside `dist/`.

---

## Project Structure

```text
.
├── index.html                        # Studio HTML shell, tabs, dialogs (Privacy, Import, Code)
├── netlify.toml                      # Netlify build, functions bundler, and HTTP security headers
├── server.mjs                        # Standalone Node.js production server (static + /api proxy)
├── vite.config.ts                    # Vite config with /api middleware plugin for dev/preview
├── tsconfig.json                     # TypeScript compiler configuration (ES2022, strict, noEmit)
├── package.json                      # Dependencies & scripts
├── .env.example                      # Optional server-side environment variable template
├── netlify/
│   ├── functions/
│   │   ├── classify.mts              # Netlify Function for /api/classify (GET, POST)
│   │   └── embeddings.mts            # Netlify Function for /api/embeddings (GET, POST)
│   └── lib/
│       └── classifier-proxy.ts       # Shared proxy handlers, validation, HMAC IP quota limiter
└── src/
    ├── main.ts                       # Vite entry point
    ├── app.ts                        # Classification studio, scoring math, batching, views, exports
    ├── styles.css                    # Dark studio design system & responsive layout
    └── vite-env.d.ts                 # Vite client type declarations
```

---

## Tech Stack

- **Language**: TypeScript `5.7` (ES2022, bundler module resolution)
- **Bundler / Dev Server**: Vite `6.0`
- **Serverless Runtime**: `@netlify/functions` `5.1` (`esbuild`)
- **Node Runtime Adapter**: `tsx` `4.19` (for importing TypeScript proxy handlers in `server.mjs`)
- **UI**: Vanilla HTML5 / CSS3 / DOM (zero frontend framework dependencies)
