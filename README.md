# Jina AI Classifier

A standalone, client-side TypeScript studio for zero-shot text classification, intent routing, and probability distribution analytics powered by [Jina AI](https://jina.ai/) (`https://api.jina.ai/v1/classify` and `https://api.jina.ai/v1/embeddings`).

**Bring your own API key.** Live classification requests require a personal Jina AI API key and are sent directly from your browser to `api.jina.ai` over HTTPS. There is no server-side proxy, shared key, or demo quota.

---

## Screenshots

### Split View — Inputs & Predictions (`Items`)
Manage candidate labels, paste or import text passages, tune review thresholds (`Min score`, `Close call`), and inspect ranked probability bars side-by-side.

![Split View — Items](docs/screenshots/items-view.png)

### Heatmap Matrix
Inspect every input × label score across the batch at a glance against the random-chance baseline.

![Heatmap Matrix](docs/screenshots/heatmap-view.png)

### Distribution Analytics
Review summary counts (clear vs. close calls), how often each label won, and the most frequently confused runner-up pairs.

![Distribution Analytics](docs/screenshots/distribution-view.png)

### Evaluation & Confusion Matrix
Assign expected labels to items (or import labeled CSV/JSON datasets) to compute live accuracy, Macro F1, per-label metrics, and a confusion matrix.

![Evaluate View](docs/screenshots/evaluate-view.png)

### Structured Table View
Scan predictions, winning scores, runner-ups, score leads, and review status in a compact table ready for CSV/JSON export.

![Table View](docs/screenshots/table-view.png)

### Model & API Configuration (BYOK)
Select scoring method (Classifier API vs. browser-side cosine embeddings), choose a Jina model, and enter your personal API key stored only in `localStorage`.

![Model & API Configuration](docs/screenshots/api-config.png)

### Code Generator
Export ready-to-run `Python`, `cURL`, or `JavaScript` snippets reflecting your current inputs, candidate labels, and selected model.

![Code Generator Modal](docs/screenshots/code-modal.png)

---

## Architecture

```mermaid
flowchart LR
  UI["Browser Studio (src/app.ts)"]
  LS["localStorage\n(API key, session, history)"]
  JinaC["Jina Classifier API\nPOST /v1/classify"]
  JinaE["Jina Embeddings API\nPOST /v1/embeddings"]

  UI <--> LS
  UI -->|"Bearer <user API key> (direct HTTPS)"| JinaC
  UI -->|"Bearer <user API key> (direct HTTPS)"| JinaE
```

### Runtime Targets
The app builds to a static bundle in `dist/` with no backend required:
1. **Local dev & preview** — Vite dev/preview server (`vite.config.ts`).
2. **Netlify** — Static hosting configured via [`netlify.toml`](netlify.toml) with security response headers.
3. **Standalone Node.js** — Zero-dependency static file server in [`server.mjs`](server.mjs) serving `dist/`.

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
- **Bundled Presets**: Five built-in scenarios ship with pre-computed sample results so the UI can be previewed immediately before entering an API key:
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

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:5173`, expand **Model & API Configuration**, and enter your personal Jina AI API key (`jina_...`). All requests go directly from your browser to `https://api.jina.ai`.

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server on port `5173` |
| `npm run build` | Type-check (`tsc --noEmit`) and bundle static assets to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm start` | Serve `dist/` with the standalone static Node server (`server.mjs`) |
| `npm run typecheck` | Run TypeScript strict type-checking |

---

## Deployment

### Netlify
Connect this repository to Netlify — [`netlify.toml`](netlify.toml) builds and publishes `dist/` with security headers:
- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Security headers**: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`

No server environment variables are required.

### Standalone Node.js
```bash
npm install
npm run build
PORT=8765 npm start
```

---

## Security & Privacy

- A personal Jina AI API key is required for all live classifications. It is stored solely in browser `localStorage` and sent directly to `https://api.jina.ai` in the `Authorization: Bearer` header.
- There is no backend proxy or shared API key anywhere in the application.
- All exports (copy, JSON, CSV) and label share links (`#` URL fragment) are generated entirely client-side.
- Session state (text, labels, descriptions, expected labels, and recent runs) stays in browser `localStorage` and can be cleared anytime from the Privacy dialog.
- Path traversal protection in `server.mjs` rejects requests resolving outside `dist/`.

---

## Project Structure

```text
.
├── index.html          # Studio HTML shell, tabs, dialogs (Privacy, Import, Code)
├── netlify.toml        # Netlify static build and HTTP security headers
├── server.mjs          # Zero-dependency static Node.js server for dist/
├── vite.config.ts      # Vite dev/build configuration
├── tsconfig.json       # TypeScript compiler configuration (ES2022, strict, noEmit)
├── package.json        # Dependencies & scripts
├── docs/
│   └── screenshots/    # Application screenshots referenced by README.md
└── src/
    ├── main.ts         # Vite entry point
    ├── app.ts          # Classification studio, scoring math, batching, views, exports
    ├── styles.css      # Dark studio design system & responsive layout
    └── vite-env.d.ts   # Vite client type declarations
```

---

## Tech Stack

- **Language**: TypeScript `5.7` (ES2022, bundler module resolution)
- **Bundler / Dev Server**: Vite `6.0`
- **UI**: Vanilla HTML5 / CSS3 / DOM (zero runtime dependencies)
