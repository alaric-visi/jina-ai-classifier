// @ts-nocheck
/**
 * Classifier Studio — standalone application logic.
 * Zero-shot text classification via the Jina AI Classifier API.
 *
 * Data flow: the editor (inputs + labels) is only ever read when a run starts.
 * Each classification produces an immutable Run (see createRun) and every view,
 * colour and export reads from that Run, never from the editor.
 */

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Configuration
  // ---------------------------------------------------------------------------
  const CONFIG = {
    jinaUrl: 'https://api.jina.ai/v1/classify',
    proxyUrl: '/api/classify',
    jinaEmbeddingsUrl: 'https://api.jina.ai/v1/embeddings',
    proxyEmbeddingsUrl: '/api/embeddings',
    // Softmax temperature for embedding-based scores. 1 reproduces the scale of
    // Jina's own classifier output (see README), so "min score" and "close call"
    // mean the same thing whichever method produced the scores.
    embeddingTemperature: 1,
    // Inputs sent per request. Larger pastes are split into batches and merged.
    batchSize: 64,
    // Time budget for each batch request before it is abandoned.
    requestTimeoutMs: 30000,
    // Hourly allowance the portfolio proxy enforces, used only when the proxy
    // reports `remaining` without a `limit`.
    proxyDailyQuota: 5,
    proxyHourlyQuota: 5,
    // Hosts where the "Back to Tools" link has somewhere to go.
    homeHosts: ['mikehiggins.me.uk', 'www.mikehiggins.me.uk', 'localhost', '127.0.0.1'],
    storageKeys: {
      apiKey: 'jina_user_api_key',
      split: 'classifier_split_ratio',
      engine: 'classifier_engine',
      model: 'classifier_model',
      session: 'classifier_session_v1',
    },
    historySize: 10, // live runs kept in memory
    historySaved: 5, // live runs kept in this browser between visits
    maxImportRows: 5000,
  };

  // ---------------------------------------------------------------------------
  // Presets
  // ---------------------------------------------------------------------------
  // @samples:start (read by build.mjs --capture-samples; keep this a plain literal)
  const SAMPLES = [
    {
      id: 'support-tickets',
      label: 'Customer Support: Ticket Triage',
      category: 'Operations',
      labels: ['Bug Report', 'Feature Request', 'Billing Issue', 'Account Access', 'Spam'],
      inputs: [
        'Whenever I click export to CSV on the analytics dashboard, the page freezes and throws a 500 internal server error.',
        'Could you please add native dark mode support and keyboard navigation shortcuts to the mobile web app?',
        'I was charged twice on my invoice for October 2026. Please refund the duplicate transaction of $49.00.',
        'I lost my two-factor authenticator phone and cannot log in to my primary administrator account.',
        'Congratulations! You have been selected to win a complimentary luxury Caribbean cruise. Click here to claim!',
        'Is there an API endpoint available to programmatically stream webhook notifications for team member invites?',
      ],
    },
    {
      id: 'sentiment-feedback',
      label: 'Product Feedback: Sentiment Analysis',
      category: 'Marketing',
      labels: ['Very Positive', 'Constructive / Neutral', 'Critical / Negative'],
      inputs: [
        'The new release has completely revolutionized our team deployment cadence! Build times dropped from 20 minutes to 90 seconds.',
        'The user interface is generally clean and responsive, though search indexing can feel slightly sluggish with datasets over 100k rows.',
        'Extremely frustrated with the recent update. It broke backward compatibility, erased custom presets, and customer support has not responded.',
        'Customer onboarding was intuitive and seamless. The walkthrough videos saved us days of setup time.',
        'The pricing tier jump from Starter to Enterprise feels steep for bootstrapped teams, but the feature set is solid.',
      ],
    },
    {
      id: 'agent-intent',
      label: 'AI Agents: Intent Routing',
      category: 'AI / LLM',
      labels: ['Web Search', 'Code Execution', 'Meeting Scheduling', 'Document Summary', 'Chitchat / Greeting'],
      inputs: [
        'What was the closing stock price and market cap of NVIDIA yesterday afternoon?',
        'Run a Python script that calculates the 95th percentile latency from this Apache access log file.',
        'Book a 30-minute sync with Sarah and David next Tuesday at 3:00 PM London time.',
        'Can you give me a 3-bullet executive summary of this 40-page quarterly earnings report PDF?',
        'Good morning! Hope you are having a productive week.',
        'Execute a SQL query to find our top 10 churned customers over the last 90 days.',
      ],
    },
    {
      id: 'content-moderation',
      label: 'Trust & Safety: Content Moderation',
      category: 'Safety',
      labels: ['Safe & Benign', 'Commercial Promotion', 'Sensitive / PII', 'Harassment'],
      inputs: [
        'Here are our open-source contribution guidelines for submitting pull requests to the React component library.',
        'Buy verified high-DA backlinks and guaranteed Google page 1 ranking packages starting at just $19 on cheaplinks.io!',
        'My social security number is 123-45-6789 and my residential address is 742 Evergreen Terrace.',
        'You are completely useless and nobody in this community ever wants to see your posts again.',
        'The keynote presentation tomorrow will cover zero-knowledge rollups and decentralized sequencers in Web3.',
      ],
    },
    {
      id: 'tech-domains',
      label: 'Knowledge Base: Domain Tagging',
      category: 'Engineering',
      labels: ['Artificial Intelligence', 'Cybersecurity', 'Cloud Infrastructure', 'Quantum Computing', 'Biotechnology'],
      inputs: [
        'Transformer architectures utilize scaled dot-product multi-head attention to model long-range token dependencies.',
        'A zero-day vulnerability in OpenSSL enables remote arbitrary code execution via an unauthenticated heap buffer overflow.',
        'Automated horizontal pod autoscaling with KEDA configured to consume Prometheus custom queue depth metrics.',
        'Superconducting transmon qubits demonstrate quantum supremacy in cross-entropy benchmarking experiments.',
        'CRISPR-Cas9 ribonucleoprotein complexes achieve targeted genomic insertion with minimal off-target cleavage.',
      ],
    },
  ];
  // @samples:end

  // Bundled results for each preset, keyed by preset id. capturedAt: null marks
  // illustrative, hand-written scores. Replace them with real API responses by
  // running: JINA_API_KEY=jina_... node build.mjs --capture-samples
  // @sample-results:start (generated; do not edit by hand)
  // prettier-ignore
  const SAMPLE_RESULTS = {
    "support-tickets": {
      "capturedAt": null,
      "latencyMs": null,
      "model": "jina-embeddings-v3",
      "usage": {"total_tokens":188,"prompt_tokens":188},
      "data": [
        {"object":"classification","index":0,"prediction":"Bug Report","score":0.4008,"predictions":[{"label":"Bug Report","score":0.4008},{"label":"Feature Request","score":0.199},{"label":"Billing Issue","score":0.1334},{"label":"Account Access","score":0.1629},{"label":"Spam","score":0.1039}]},
        {"object":"classification","index":1,"prediction":"Feature Request","score":0.4352,"predictions":[{"label":"Bug Report","score":0.1956},{"label":"Feature Request","score":0.4352},{"label":"Billing Issue","score":0.1128},{"label":"Account Access","score":0.1378},{"label":"Spam","score":0.1186}]},
        {"object":"classification","index":2,"prediction":"Billing Issue","score":0.4558,"predictions":[{"label":"Bug Report","score":0.1373},{"label":"Feature Request","score":0.1124},{"label":"Billing Issue","score":0.4558},{"label":"Account Access","score":0.1763},{"label":"Spam","score":0.1182}]},
        {"object":"classification","index":3,"prediction":"Account Access","score":0.4429,"predictions":[{"label":"Bug Report","score":0.199},{"label":"Feature Request","score":0.1207},{"label":"Billing Issue","score":0.1334},{"label":"Account Access","score":0.4429},{"label":"Spam","score":0.1039}]},
        {"object":"classification","index":4,"prediction":"Spam","score":0.4975,"predictions":[{"label":"Bug Report","score":0.1056},{"label":"Feature Request","score":0.1227},{"label":"Billing Issue","score":0.1575},{"label":"Account Access","score":0.1167},{"label":"Spam","score":0.4975}]},
        {"object":"classification","index":5,"prediction":"Feature Request","score":0.2992,"predictions":[{"label":"Bug Report","score":0.2775},{"label":"Feature Request","score":0.2992},{"label":"Billing Issue","score":0.1279},{"label":"Account Access","score":0.1908},{"label":"Spam","score":0.1047}]}
      ]
    },
    "sentiment-feedback": {
      "capturedAt": null,
      "latencyMs": null,
      "model": "jina-embeddings-v3",
      "usage": {"total_tokens":142,"prompt_tokens":142},
      "data": [
        {"object":"classification","index":0,"prediction":"Very Positive","score":0.5896,"predictions":[{"label":"Very Positive","score":0.5896},{"label":"Constructive / Neutral","score":0.2649},{"label":"Critical / Negative","score":0.1454}]},
        {"object":"classification","index":1,"prediction":"Constructive / Neutral","score":0.4764,"predictions":[{"label":"Very Positive","score":0.2749},{"label":"Constructive / Neutral","score":0.4764},{"label":"Critical / Negative","score":0.2487}]},
        {"object":"classification","index":2,"prediction":"Critical / Negative","score":0.682,"predictions":[{"label":"Very Positive","score":0.102},{"label":"Constructive / Neutral","score":0.216},{"label":"Critical / Negative","score":0.682}]},
        {"object":"classification","index":3,"prediction":"Very Positive","score":0.5484,"predictions":[{"label":"Very Positive","score":0.5484},{"label":"Constructive / Neutral","score":0.3164},{"label":"Critical / Negative","score":0.1352}]},
        {"object":"classification","index":4,"prediction":"Constructive / Neutral","score":0.3993,"predictions":[{"label":"Very Positive","score":0.2303},{"label":"Constructive / Neutral","score":0.3993},{"label":"Critical / Negative","score":0.3704}]}
      ]
    },
    "agent-intent": {
      "capturedAt": null,
      "latencyMs": null,
      "model": "jina-embeddings-v3",
      "usage": {"total_tokens":164,"prompt_tokens":164},
      "data": [
        {"object":"classification","index":0,"prediction":"Web Search","score":0.4729,"predictions":[{"label":"Web Search","score":0.4729},{"label":"Code Execution","score":0.1829},{"label":"Meeting Scheduling","score":0.1004},{"label":"Document Summary","score":0.1574},{"label":"Chitchat / Greeting","score":0.0864}]},
        {"object":"classification","index":1,"prediction":"Code Execution","score":0.5217,"predictions":[{"label":"Web Search","score":0.1352},{"label":"Code Execution","score":0.5217},{"label":"Meeting Scheduling","score":0.0862},{"label":"Document Summary","score":0.1826},{"label":"Chitchat / Greeting","score":0.0742}]},
        {"object":"classification","index":2,"prediction":"Meeting Scheduling","score":0.5758,"predictions":[{"label":"Web Search","score":0.1052},{"label":"Code Execution","score":0.0905},{"label":"Meeting Scheduling","score":0.5758},{"label":"Document Summary","score":0.1001},{"label":"Chitchat / Greeting","score":0.1285}]},
        {"object":"classification","index":3,"prediction":"Document Summary","score":0.5503,"predictions":[{"label":"Web Search","score":0.1427},{"label":"Code Execution","score":0.1291},{"label":"Meeting Scheduling","score":0.0956},{"label":"Document Summary","score":0.5503},{"label":"Chitchat / Greeting","score":0.0823}]},
        {"object":"classification","index":4,"prediction":"Chitchat / Greeting","score":0.5738,"predictions":[{"label":"Web Search","score":0.0948},{"label":"Code Execution","score":0.0902},{"label":"Meeting Scheduling","score":0.1415},{"label":"Document Summary","score":0.0997},{"label":"Chitchat / Greeting","score":0.5738}]},
        {"object":"classification","index":5,"prediction":"Code Execution","score":0.3271,"predictions":[{"label":"Web Search","score":0.2193},{"label":"Code Execution","score":0.3271},{"label":"Meeting Scheduling","score":0.0807},{"label":"Document Summary","score":0.3035},{"label":"Chitchat / Greeting","score":0.0694}]}
      ]
    },
    "content-moderation": {
      "capturedAt": null,
      "latencyMs": null,
      "model": "jina-embeddings-v3",
      "usage": {"total_tokens":155,"prompt_tokens":155},
      "data": [
        {"object":"classification","index":0,"prediction":"Safe & Benign","score":0.5305,"predictions":[{"label":"Safe & Benign","score":0.5305},{"label":"Commercial Promotion","score":0.2157},{"label":"Sensitive / PII","score":0.152},{"label":"Harassment","score":0.1019}]},
        {"object":"classification","index":1,"prediction":"Commercial Promotion","score":0.6409,"predictions":[{"label":"Safe & Benign","score":0.136},{"label":"Commercial Promotion","score":0.6409},{"label":"Sensitive / PII","score":0.1059},{"label":"Harassment","score":0.1171}]},
        {"object":"classification","index":2,"prediction":"Sensitive / PII","score":0.6298,"predictions":[{"label":"Safe & Benign","score":0.1337},{"label":"Commercial Promotion","score":0.1094},{"label":"Sensitive / PII","score":0.6298},{"label":"Harassment","score":0.1271}]},
        {"object":"classification","index":3,"prediction":"Harassment","score":0.6288,"predictions":[{"label":"Safe & Benign","score":0.127},{"label":"Commercial Promotion","score":0.1039},{"label":"Sensitive / PII","score":0.1403},{"label":"Harassment","score":0.6288}]},
        {"object":"classification","index":4,"prediction":"Safe & Benign","score":0.3942,"predictions":[{"label":"Safe & Benign","score":0.3942},{"label":"Commercial Promotion","score":0.3657},{"label":"Sensitive / PII","score":0.1379},{"label":"Harassment","score":0.1022}]}
      ]
    },
    "tech-domains": {
      "capturedAt": null,
      "latencyMs": null,
      "model": "jina-embeddings-v3",
      "usage": {"total_tokens":172,"prompt_tokens":172},
      "data": [
        {"object":"classification","index":0,"prediction":"Artificial Intelligence","score":0.5526,"predictions":[{"label":"Artificial Intelligence","score":0.5526},{"label":"Cybersecurity","score":0.1009},{"label":"Cloud Infrastructure","score":0.1363},{"label":"Quantum Computing","score":0.1233},{"label":"Biotechnology","score":0.0869}]},
        {"object":"classification","index":1,"prediction":"Cybersecurity","score":0.5767,"predictions":[{"label":"Artificial Intelligence","score":0.1054},{"label":"Cybersecurity","score":0.5767},{"label":"Cloud Infrastructure","score":0.1652},{"label":"Quantum Computing","score":0.0821},{"label":"Biotechnology","score":0.0706}]},
        {"object":"classification","index":2,"prediction":"Cloud Infrastructure","score":0.5534,"predictions":[{"label":"Artificial Intelligence","score":0.1585},{"label":"Cybersecurity","score":0.1298},{"label":"Cloud Infrastructure","score":0.5534},{"label":"Quantum Computing","score":0.087},{"label":"Biotechnology","score":0.0712}]},
        {"object":"classification","index":3,"prediction":"Quantum Computing","score":0.5814,"predictions":[{"label":"Artificial Intelligence","score":0.1434},{"label":"Cybersecurity","score":0.0827},{"label":"Cloud Infrastructure","score":0.0914},{"label":"Quantum Computing","score":0.5814},{"label":"Biotechnology","score":0.101}]},
        {"object":"classification","index":4,"prediction":"Biotechnology","score":0.6374,"predictions":[{"label":"Artificial Intelligence","score":0.1224},{"label":"Cybersecurity","score":0.0742},{"label":"Cloud Infrastructure","score":0.0706},{"label":"Quantum Computing","score":0.0953},{"label":"Biotechnology","score":0.6374}]}
      ]
    }
  };
  // @sample-results:end

  const LABEL_PALETTES = [
    { name: 'emerald', bg: 'rgba(16, 185, 129, 0.12)', border: 'rgba(16, 185, 129, 0.35)', text: '#34d399', bar: '#10b981' },
    { name: 'sky', bg: 'rgba(14, 165, 233, 0.12)', border: 'rgba(14, 165, 233, 0.35)', text: '#38bdf8', bar: '#0284c7' },
    { name: 'violet', bg: 'rgba(139, 92, 246, 0.12)', border: 'rgba(139, 92, 246, 0.35)', text: '#a78bfa', bar: '#8b5cf6' },
    { name: 'amber', bg: 'rgba(245, 158, 11, 0.12)', border: 'rgba(245, 158, 11, 0.35)', text: '#fbbf24', bar: '#f59e0b' },
    { name: 'rose', bg: 'rgba(244, 63, 94, 0.12)', border: 'rgba(244, 63, 94, 0.35)', text: '#fb7185', bar: '#f43f5e' },
    { name: 'fuchsia', bg: 'rgba(217, 70, 239, 0.12)', border: 'rgba(217, 70, 239, 0.35)', text: '#e879f9', bar: '#d946ef' },
    { name: 'teal', bg: 'rgba(20, 184, 166, 0.12)', border: 'rgba(20, 184, 166, 0.35)', text: '#2dd4bf', bar: '#14b8a6' },
    { name: 'orange', bg: 'rgba(249, 115, 22, 0.12)', border: 'rgba(249, 115, 22, 0.35)', text: '#fb923c', bar: '#f97316' },
  ];

  // Which scoring methods each model supports. `task` is the embeddings task
  // adapter used for embedding-based scoring (null = not offered for it).
  const MODELS = {
    'jina-embeddings-v3': { classifier: true, task: 'classification' },
    'jina-embeddings-v4': { classifier: true, task: null },
    'jina-embeddings-v5-text-small': { classifier: false, task: 'classification' },
    'jina-embeddings-v5-text-nano': { classifier: false, task: 'classification' },
  };

  // @pure:start — no DOM, no state. Tested by app.test.mjs; build.mjs reuses SCORING.
  // Zero-shot scoring from embeddings, the way Jina describes its classifier:
  // cosine similarity between each input and each label, softmax across labels.
  const SCORING = {
    cosine(a, b) {
      let dot = 0;
      let na = 0;
      let nb = 0;
      for (let i = 0; i < a.length; i++) {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
      }
      return na && nb ? dot / Math.sqrt(na * nb) : 0;
    },
    score(inputVectors, labelVectors, labels, temperature) {
      return inputVectors.map((vector, index) => {
        const sims = labelVectors.map((labelVector) => SCORING.cosine(vector, labelVector));
        const scaled = sims.map((s) => s / temperature);
        const max = Math.max(...scaled);
        const exps = scaled.map((x) => Math.exp(x - max));
        const sum = exps.reduce((a, b) => a + b, 0);
        const predictions = labels
          .map((label, j) => ({ label, score: exps[j] / sum, similarity: sims[j] }))
          .sort((a, b) => b.score - a.score);
        return { object: 'classification', index, prediction: predictions[0].label, score: predictions[0].score, predictions };
      });
    },
  };

  /**
   * If the text contains a blank line, items are separated by blank lines (so an
   * item can span several lines). Otherwise every non-empty line is an item.
   */
  function parseInputs(text) {
    const normalized = (text || '').replace(/\r\n?/g, '\n').trim();
    if (!normalized) return { items: [], mode: 'lines' };
    const paragraphs = /\n[ \t]*\n/.test(normalized);
    const parts = paragraphs ? normalized.split(/\n[ \t]*\n/) : normalized.split('\n');
    return {
      items: parts.map((p) => p.trim()).filter(Boolean),
      mode: paragraphs ? 'paragraphs' : 'lines',
    };
  }

  /** RFC 4180-style parser: quoted fields, doubled quotes, newlines inside quotes. */
  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else quoted = false;
        } else field += c;
      } else if (c === '"' && field === '') quoted = true;
      else if (c === delimiter) {
        row.push(field);
        field = '';
      } else if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (c !== '\r') field += c;
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((r) => r.some((v) => v.trim() !== ''));
  }

  function detectDelimiter(text, filename) {
    if (/\.tsv$/i.test(filename)) return '\t';
    const firstLine = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'));
    const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length - 1]);
    counts.sort((a, b) => b[1] - a[1]);
    return counts[0][1] > 0 ? counts[0][0] : ',';
  }

  /** Imported text can't contain blank lines: they separate items in the editor. */
  function normalizeImportedText(value) {
    return String(value ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n(?:[ \t]*\n)+/g, '\n') // any run of blank or whitespace-only lines
      .trim();
  }

  function cellText(value) {
    if (value == null) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }

  /**
   * Quote a CSV cell. Text cells that start with = + - @ (or a tab/CR) get a
   * leading apostrophe so spreadsheet apps don't execute them as formulas.
   */
  function csvCell(value, { text = false } = {}) {
    let s = value == null ? '' : String(value);
    if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function sanitizeDescriptions(obj, labels) {
    const out = {};
    labels.forEach((label) => {
      const value = obj && obj[label];
      if (typeof value === 'string' && value.trim()) out[label] = value.trim().slice(0, 500);
    });
    return out;
  }

  /** Trimmed, non-empty, at most 200 characters, de-duplicated ignoring case (first spelling wins), at most 256. */
  function cleanLabels(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    list.forEach((value) => {
      if (typeof value !== 'string') return;
      const label = value.trim();
      const key = label.toLowerCase();
      if (!label || label.length > 200 || seen.has(key)) return;
      seen.add(key);
      out.push(label);
    });
    return out.slice(0, 256);
  }

  function toBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    bytes.forEach((b) => {
      binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  }

  /** A close call: the runner-up scored at least (1 − tolerance) of the winner's score. */
  function isCloseCall(ratio, tolerance) {
    return ratio != null && ratio >= 1 - tolerance;
  }

  /**
   * Accuracy, per-label precision/recall/F1, macro F1 (over labels that were
   * expected at least once) and a confusion matrix, from {truth, prediction} pairs.
   */
  function computeMetrics(pairs, labelOrder = []) {
    const labels = [...labelOrder];
    pairs.forEach(({ truth, prediction }) => {
      if (!labels.includes(truth)) labels.push(truth);
      if (!labels.includes(prediction)) labels.push(prediction);
    });
    const matrix = new Map(labels.map((t) => [t, new Map(labels.map((p) => [p, 0]))]));
    pairs.forEach(({ truth, prediction }) => {
      const row = matrix.get(truth);
      row.set(prediction, row.get(prediction) + 1);
    });
    const perLabel = labels.map((label) => {
      const tp = matrix.get(label).get(label);
      const support = [...matrix.get(label).values()].reduce((x, y) => x + y, 0);
      const predicted = labels.reduce((sum, t) => sum + matrix.get(t).get(label), 0);
      const precision = predicted ? tp / predicted : null;
      const recall = support ? tp / support : null;
      let f1 = null;
      if (support) f1 = precision && recall ? (2 * precision * recall) / (precision + recall) : 0;
      return { label, support, predicted, precision, recall, f1 };
    });
    const scored = perLabel.filter((p) => p.support > 0);
    const correct = pairs.filter((p) => p.truth === p.prediction).length;
    return {
      labels,
      matrix,
      perLabel,
      reviewed: pairs.length,
      correct,
      accuracy: pairs.length ? correct / pairs.length : null,
      macroF1: scored.length ? scored.reduce((x, p) => x + p.f1, 0) / scored.length : null,
    };
  }
  // @pure:end

  // Static icon markup. Only these constant strings are ever parsed as HTML.
  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  };

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  const state = {
    // Editor (what the next run will send)
    inputsText: SAMPLES[0].inputs.join('\n\n'),
    labels: [...SAMPLES[0].labels],
    labelDescriptions: {}, // label name → text sent to the model instead of the name
    activePreset: SAMPLES[0].id,
    model: 'jina-embeddings-v3',
    engine: 'auto', // auto | classifier | embeddings
    apiKey: '',

    // Request lifecycle
    isLoading: false,
    progress: null, // { done, total } batches while a run is in flight
    abortController: null,
    error: null, // ClassifyError shown in the banner
    quota: null, // { remaining, total } as last reported by the proxy

    // Results (what is on screen)
    run: null,
    history: [], // live runs, newest first
    liveSeq: 0, // numbers live runs: "Run 1", "Run 2", …
    compareId: null, // run shown as "before" in the History comparison
    truth: new Map(), // input text → expected label name (your corrections)
    importSource: null, // last imported table, for exports that keep its columns

    // View
    viewMode: 'split', // split | input | results (wide screens)
    mobileView: 'input', // input | results (phones: one panel at a time)
    activeTab: 'cards', // cards (Items) | heatmap | distribution | json | csv
    filter: 'all', // all | status:close | status:below | label:<name>
    sortBy: 'original', // original | score-desc | score-asc | closest
    density: 'cards', // cards | rows
    minScore: 0, // 0–1. Items whose top score is below it are flagged. 0 = off.
    closeWithin: 0.1, // close call when the runner-up scores ≥ (1 − closeWithin) × the winner
    expanded: new Set(), // item indices whose full score list is open
    splitRatio: 42,
  };

  // ---------------------------------------------------------------------------
  // Runs
  // ---------------------------------------------------------------------------
  let runCounter = 0;

  /**
   * A Run is an immutable snapshot of one classification: exactly what was sent,
   * what came back, and where it came from.
   */
  function createRun({
    source,
    route,
    request,
    response,
    latencyMs = null,
    capturedAt = null,
    engine = null,
    fallbackReason = null,
    seq = null,
  }) {
    return Object.freeze({
      id: ++runCounter,
      seq, // live runs only
      source, // 'live' | 'sample'
      route, // 'direct' | 'proxy' | null for samples
      engine, // 'classifier' | 'embeddings' | null (illustrative samples)
      fallbackReason, // why embeddings were used when the classifier was asked for
      createdAt: new Date().toISOString(),
      capturedAt, // samples only: when the bundled response was captured from the API
      latencyMs,
      request: Object.freeze({
        model: request.model,
        labels: Object.freeze([...request.labels]),
        labelPrompts: Object.freeze([...(request.labelPrompts || request.labels)]),
        inputs: Object.freeze([...request.inputs]),
      }),
      response,
    });
  }

  function serializeRun(run) {
    return {
      id: run.id,
      seq: run.seq,
      source: run.source,
      route: run.route,
      engine: run.engine,
      fallbackReason: run.fallbackReason,
      createdAt: run.createdAt,
      capturedAt: run.capturedAt,
      latencyMs: run.latencyMs,
      request: {
        model: run.request.model,
        labels: [...run.request.labels],
        labelPrompts: [...run.request.labelPrompts],
        inputs: [...run.request.inputs],
      },
      response: run.response,
    };
  }

  /** Rebuild a saved run, or return null if it doesn't look like one. */
  function reviveRun(o) {
    const ok =
      o &&
      Number.isInteger(o.id) &&
      o.request &&
      Array.isArray(o.request.labels) &&
      Array.isArray(o.request.inputs) &&
      o.response &&
      Array.isArray(o.response.data) &&
      o.response.data.every((d) => d && typeof d.prediction === 'string' && typeof d.score === 'number' && Number.isInteger(d.index));
    if (!ok) return null;
    runCounter = Math.max(runCounter, o.id);
    return Object.freeze({
      ...o,
      request: Object.freeze({
        model: o.request.model,
        labels: Object.freeze([...o.request.labels]),
        labelPrompts: Object.freeze([...(o.request.labelPrompts || o.request.labels)]),
        inputs: Object.freeze([...o.request.inputs]),
      }),
    });
  }

  function runName(run) {
    if (run.seq) return `Run ${run.seq}`;
    return run.capturedAt ? 'Captured sample' : 'Illustrative sample';
  }

  function createSampleRun(preset) {
    const sample = SAMPLE_RESULTS[preset.id];
    if (!sample || !Array.isArray(sample.data)) return null;

    // Bundled results only make sense for the exact inputs and labels they were
    // produced from. If the preset was edited without re-capturing, skip them.
    let data;
    try {
      data = sample.data.map((d, i) => normalizeItem(d, i, 0)).sort((a, b) => a.index - b.index);
    } catch {
      data = null;
    }
    const consistent = data && data.length === preset.inputs.length && data.every((d) => preset.labels.includes(d.prediction));
    if (!consistent) {
      console.warn(`Sample results for "${preset.id}" don't match the preset. Run: node build.mjs --capture-samples`);
      return null;
    }

    return createRun({
      source: 'sample',
      route: null,
      request: { model: sample.model, labels: preset.labels, inputs: preset.inputs },
      response: { model: sample.model, usage: sample.usage || null, data },
      latencyMs: sample.capturedAt ? sample.latencyMs : null,
      capturedAt: sample.capturedAt || null,
      engine: sample.capturedAt ? sample.engine || 'classifier' : null,
      fallbackReason: sample.fallbackReason || null,
    });
  }

  function textFor(run, item) {
    return run.request.inputs[item.index] ?? '';
  }

  /**
   * Validate one classification from the API (or a bundled sample) and put it in
   * the app's shape. `predictions` (a score for every candidate label) is kept,
   * sorted high to low, when the response includes it.
   */
  function normalizeItem(d, fallbackIndex, offset, nameFor = (label) => label) {
    if (!d || typeof d.prediction !== 'string' || typeof d.score !== 'number') {
      throw new ClassifyError('The response contained a malformed classification.');
    }
    const localIndex = Number.isInteger(d.index) ? d.index : fallbackIndex;
    const item = { object: d.object || 'classification', index: localIndex + offset, prediction: nameFor(d.prediction), score: d.score };
    if (Array.isArray(d.predictions)) {
      const scores = d.predictions
        .filter((p) => p && typeof p.label === 'string' && typeof p.score === 'number')
        .map((p) =>
          typeof p.similarity === 'number'
            ? { label: nameFor(p.label), score: p.score, similarity: p.similarity }
            : { label: nameFor(p.label), score: p.score },
        )
        .sort((a, b) => b.score - a.score);
      if (scores.length) item.predictions = scores;
    }
    return item;
  }

  // ---------------------------------------------------------------------------
  // Analysis
  // ---------------------------------------------------------------------------
  // Jina's scores are softmax-normalised: an item's scores across all candidate
  // labels sum to 1. So chance level is exactly 1 / (number of labels), and a
  // score only means something relative to that and to the runner-up.
  const analysisCache = new WeakMap();

  function analyze(run) {
    if (analysisCache.has(run)) return analysisCache.get(run);
    const labels = run.request.labels;
    const baseline = 1 / labels.length;
    let scaleMax = baseline;

    const items = run.response.data.map((item) => {
      const scores = item.predictions || null;
      const runnerUp = scores ? scores.find((p) => p.label !== item.prediction) || null : null;
      (scores || [item]).forEach((p) => {
        if (p.score > scaleMax) scaleMax = p.score;
      });
      return {
        item,
        scores,
        runnerUp,
        margin: runnerUp ? item.score - runnerUp.score : null,
        // Runner-up's score as a fraction of the winner's: 1 = dead heat.
        ratio: runnerUp && item.score > 0 ? runnerUp.score / item.score : null,
      };
    });

    const result = {
      labels,
      baseline,
      scaleMax, // highest score in the run: the shared scale for every bar
      items,
      hasScores: items.some((a) => a.scores),
    };
    analysisCache.set(run, result);
    return result;
  }

  function itemStatus(a) {
    return {
      unknown: a.ratio == null,
      close: isCloseCall(a.ratio, state.closeWithin),
      below: state.minScore > 0 && a.item.score < state.minScore,
    };
  }

  function countStatuses(an) {
    const counts = { clear: 0, close: 0, below: 0, unknown: 0 };
    an.items.forEach((a) => {
      const s = itemStatus(a);
      if (s.unknown) counts.unknown++;
      else if (s.close) counts.close++;
      else counts.clear++;
      if (s.below) counts.below++;
    });
    return counts;
  }

  // ---------------------------------------------------------------------------
  // Label colours
  // ---------------------------------------------------------------------------
  // Colours are keyed by label name, so a label keeps its colour when other
  // labels are added or removed, and results keep theirs after the editor changes.
  const colorRegistry = new Map();

  function paletteFor(label) {
    if (!colorRegistry.has(label)) {
      const live = new Set([...state.labels, ...(state.run ? state.run.request.labels : [])]);
      const taken = new Set();
      colorRegistry.forEach((slot, name) => {
        if (live.has(name)) taken.add(slot);
      });
      let slot = 0;
      while (taken.has(slot) && slot < LABEL_PALETTES.length) slot++;
      if (slot >= LABEL_PALETTES.length) slot = colorRegistry.size % LABEL_PALETTES.length;
      colorRegistry.set(label, slot);
    }
    return LABEL_PALETTES[colorRegistry.get(label)];
  }

  function resetColors(labels) {
    colorRegistry.clear();
    labels.forEach(paletteFor);
  }

  function chipStyle(pal) {
    return { backgroundColor: pal.bg, borderColor: pal.border, color: pal.text };
  }

  // ---------------------------------------------------------------------------
  // DOM helpers
  // ---------------------------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  let el = {};

  /** Build an element. Children are appended as text nodes unless they are Nodes. */
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      Object.entries(props).forEach(([key, value]) => {
        if (value == null || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'style') Object.assign(node.style, value);
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? '' : String(value));
      });
    }
    children.flat().forEach((child) => {
      if (child == null || child === false) return;
      node.append(child instanceof Node ? child : String(child));
    });
    return node;
  }

  /** replaceChildren() turns null into the text "null", so drop empty children first. */
  function setChildren(node, ...children) {
    node.replaceChildren(...children.flat().filter((c) => c != null && c !== false));
  }

  function icon(name, className = 'icon-xs') {
    const tpl = document.createElement('template');
    tpl.innerHTML = ICONS[name];
    const svg = tpl.content.firstElementChild;
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }

  function queryElements() {
    el = {
      workspace: $('workspace'),
      panelInput: $('panel-input'),
      panelOutput: $('panel-output'),
      resizer: $('resizer'),
      backLink: $('back-link'),

      // Header
      viewButtons: Array.from(document.querySelectorAll('.segment-btn[data-view]')),
      metricInputsCount: $('metric-inputs-count'),
      metricLabelsCount: $('metric-labels-count'),
      metricLatency: $('metric-latency'),
      metricLatencyVal: $('metric-latency-val'),
      btnPrivacy: $('btn-privacy'),
      privacyModal: $('privacy-modal'),
      btnClosePrivacy: $('btn-close-privacy'),

      // Input panel
      inputsCountTag: $('inputs-count-tag'),
      btnPasteInputs: $('btn-paste-inputs'),
      presetSelect: $('preset-select'),
      btnClearInputs: $('btn-clear-inputs'),
      labelsContainer: $('labels-container'),
      newLabelInput: $('new-label-input'),
      btnAddLabel: $('btn-add-label'),
      labelsCountHint: $('labels-count-hint'),
      inputsTextarea: $('inputs-textarea'),
      inputsSplitHint: $('inputs-split-hint'),
      btnClassify: $('btn-classify'),
      classifyBtnText: $('classify-btn-text'),
      classifyShortcut: $('classify-shortcut'),

      // Settings
      advancedToggle: $('advanced-toggle'),
      advancedBody: $('advanced-body'),
      modelSelect: $('model-select'),
      engineSelect: $('engine-select'),
      engineHint: $('engine-hint'),
      apiKeyInput: $('api-key-input'),
      btnClearKey: $('btn-clear-key'),
      quotaLabel: $('quota-label'),
      quotaStatusText: $('quota-status-text'),
      routeLabel: $('route-label'),
      apiStatusTag: $('api-status-tag'),
      apiStatusText: $('api-status-text'),

      // Output panel
      resultsCountTag: $('results-count-tag'),
      btnCopyAll: $('btn-copy-all'),
      btnExportJson: $('btn-export-json'),
      btnExportCsv: $('btn-export-csv'),
      tabButtons: Array.from(document.querySelectorAll('.tab-btn[data-tab]')),
      filterSelect: $('filter-label-select'),
      sortResultsSelect: $('sort-results-select'),
      densityToggle: $('density-toggle'),
      densityButtons: Array.from(document.querySelectorAll('.density-btn[data-density]')),

      runBar: $('run-bar'),
      runFacts: $('run-facts'),
      minScoreInput: $('min-score'),
      minScoreValue: $('min-score-value'),
      closeWithinSelect: $('close-within'),

      outputBody: $('output-body'),
      staleBanner: $('stale-banner'),
      staleText: $('stale-text'),
      btnStaleRerun: $('btn-stale-rerun'),
      runNotice: $('run-notice'),
      loadingState: $('loading-state'),
      loadingProgress: $('loading-progress'),
      emptyState: $('empty-state'),
      errorBanner: $('error-banner'),
      errorBannerText: $('error-banner-text'),
      btnErrorAction: $('btn-error-action'),
      btnDismissError: $('btn-dismiss-error'),
      cardsView: $('cards-view'),
      heatmapView: $('heatmap-view'),
      evaluateView: $('evaluate-view'),
      historyView: $('history-view'),
      btnToggleDescriptions: $('btn-toggle-descriptions'),
      descriptionsPanel: $('label-descriptions'),
      descriptionRows: $('label-description-rows'),
      btnShareLabels: $('btn-share-labels'),
      btnImport: $('btn-import'),
      importFile: $('import-file'),
      importDialog: $('import-dialog'),
      importTitle: $('import-title'),
      importHeaderRow: $('import-header-row'),
      importHasHeader: $('import-has-header'),
      importTextColumn: $('import-text-column'),
      importLabelColumn: $('import-label-column'),
      importUseLabelsRow: $('import-use-labels-row'),
      importUseLabels: $('import-use-labels'),
      importUseLabelsText: $('import-use-labels-text'),
      importSummary: $('import-summary'),
      importPreview: $('import-preview'),
      btnImportConfirm: $('btn-import-confirm'),
      btnImportCancel: $('btn-import-cancel'),
      btnExportColumns: $('btn-export-columns'),
      btnCode: $('btn-code'),
      codeDialog: $('code-dialog'),
      codeMethod: $('code-method'),
      codeTabs: Array.from(document.querySelectorAll('.code-tab[data-lang]')),
      codeOutput: $('code-output'),
      codeNote: $('code-note'),
      btnCodeCopy: $('btn-code-copy'),
      btnCodeClose: $('btn-code-close'),
      btnClearSaved: $('btn-clear-saved'),
      distributionView: $('distribution-view'),
      jsonView: $('json-view'),
      jsonPre: $('json-pre'),
      csvView: $('csv-view'),
      csvTbody: $('csv-tbody'),

      footerSummary: $('footer-summary'),
      footerAvgScore: $('footer-avg-score'),
      toast: $('toast'),
    };
  }

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  let toastTimer;
  function showToast(text) {
    if (!el.toast) return;
    el.toast.textContent = text;
    el.toast.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('is-visible'), 2400);
  }

  function formatPct(score) {
    return `${(score * 100).toFixed(1)}%`;
  }

  function formatDate(iso) {
    try {
      return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function formatTime(iso) {
    try {
      return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function formatPoints(diff) {
    return `${(diff * 100).toFixed(1)} pts`;
  }

  /** #rrggbb + alpha → rgba() */
  function tint(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha.toFixed(3)})`;
  }

  /**
   * The strongest tint of a colour (over the page background) that still keeps
   * #f5f5f5 text at 4.6:1 or better. Shaded cells scale their tint within this,
   * so every cell's number stays readable (WCAG AA) whatever its shade.
   */
  const maxTintCache = new Map();
  function maxReadableTint(hex) {
    if (maxTintCache.has(hex)) return maxTintCache.get(hex);
    const n = parseInt(hex.slice(1), 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const page = 8; // --bg-app is #080808
    const contrastAt = (alpha) => {
      const lin = rgb.map((c) => {
        const v = (c * alpha + page * (1 - alpha)) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      return (0.913 + 0.05) / (lum + 0.05);
    };
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (contrastAt(mid) >= 4.6) lo = mid;
      else hi = mid;
    }
    maxTintCache.set(hex, lo);
    return lo;
  }

  function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
  }

  async function copyText(text, successMessage) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMessage);
    } catch {
      showToast('Copy failed: the browser blocked clipboard access');
    }
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: filename, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    // Revoking immediately can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function saveSetting(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }

  function timestampForFile() {
    return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  }

  // ---------------------------------------------------------------------------
  // Routing (where requests go)
  // ---------------------------------------------------------------------------
  /**
   * With a key: straight to api.jina.ai. The key is never sent anywhere else.
   * Without a key: this site's /api/classify proxy, which only exists when the
   * page is served over http(s) by the portfolio server.
   */
  function cleanApiKey(raw) {
    if (!raw) return '';
    let k = String(raw).trim();
    if (k.toLowerCase().startsWith('bearer ')) k = k.slice(7).trim();
    return k.replace(/^["']|["']$/g, '');
  }

  function chooseRoute() {
    const key = cleanApiKey(state.apiKey);
    if (key) return { kind: 'direct', key, name: 'Jina' };
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return { kind: 'proxy', key: null, name: 'The classifier proxy' };
    }
    return null;
  }

  function endpointFor(route, engine) {
    if (route.kind === 'direct') return engine === 'embeddings' ? CONFIG.jinaEmbeddingsUrl : CONFIG.jinaUrl;
    return engine === 'embeddings' ? CONFIG.proxyEmbeddingsUrl : CONFIG.proxyUrl;
  }

  /** The text sent to the model for a label: its description if it has one. */
  function promptFor(name) {
    const description = (state.labelDescriptions[name] || '').trim();
    return description || name;
  }

  function truthFor(run, item) {
    return state.truth.get(textFor(run, item)) || null;
  }

  // ---------------------------------------------------------------------------
  // Render: editor side
  // ---------------------------------------------------------------------------
  function renderLabels() {
    setChildren(
      el.labelsContainer,
      ...state.labels.map((label) =>
        h(
          'div',
          {
            class: `label-chip${state.labelDescriptions[label] ? ' is-described' : ''}`,
            role: 'listitem',
            style: chipStyle(paletteFor(label)),
            title: state.labelDescriptions[label] ? `Sent to the model as: ${state.labelDescriptions[label]}` : null,
            'data-label': label,
          },
          h('span', null, label),
          h(
            'button',
            {
              type: 'button',
              class: 'label-chip-remove',
              title: `Remove label "${label}"`,
              'aria-label': `Remove label ${label}`,
              onclick: () => removeLabel(label),
            },
            '×',
          ),
        ),
      ),
    );
    el.labelsCountHint.textContent = `${plural(state.labels.length, 'candidate label')} (min 2)`;
    renderDescriptionRows();
  }

  function renderDescriptionRows() {
    const described = state.labels.filter((l) => state.labelDescriptions[l]).length;
    el.btnToggleDescriptions.textContent = described ? `Describe labels (${described} described)` : 'Describe labels';
    setChildren(
      el.descriptionRows,
      ...state.labels.map((label) =>
        h(
          'label',
          { class: 'description-row' },
          h('span', { class: 'label-chip', style: chipStyle(paletteFor(label)) }, label),
          h('input', {
            type: 'text',
            class: 'text-input',
            value: state.labelDescriptions[label] || '',
            placeholder: `e.g. a message about ${label.toLowerCase()}`,
            maxlength: '500',
            'data-label': label,
            'aria-label': `Description for ${label}`,
          }),
        ),
      ),
    );
  }

  /** Update one chip's described marker without re-rendering the inputs being typed in. */
  function markChip(label) {
    const chip = Array.from(el.labelsContainer.children).find((c) => c.dataset.label === label);
    const description = state.labelDescriptions[label];
    if (chip) {
      chip.classList.toggle('is-described', !!description);
      if (description) chip.title = `Sent to the model as: ${description}`;
      else chip.removeAttribute('title');
    }
    const described = state.labels.filter((l) => state.labelDescriptions[l]).length;
    el.btnToggleDescriptions.textContent = described ? `Describe labels (${described} described)` : 'Describe labels';
  }

  function renderMetrics() {
    const { items, mode } = parseInputs(state.inputsText);
    el.metricInputsCount.textContent = plural(items.length, 'input');
    el.metricLabelsCount.textContent = plural(state.labels.length, 'label');
    el.inputsCountTag.textContent = plural(items.length, 'item');
    el.inputsSplitHint.textContent = mode === 'paragraphs' ? 'Split on blank lines' : 'One item per line';

    const run = state.run;
    if (run && run.source === 'live' && run.latencyMs != null) {
      el.metricLatencyVal.textContent = `${run.latencyMs}ms`;
      el.metricLatency.title = 'Time taken by the last classification';
      el.metricLatency.classList.remove('is-sample');
    } else if (run) {
      el.metricLatencyVal.textContent = 'sample';
      el.metricLatency.title = 'Showing a bundled sample: no request has been made yet';
      el.metricLatency.classList.add('is-sample');
    } else {
      el.metricLatencyVal.textContent = 'no run';
      el.metricLatency.title = 'No results yet';
      el.metricLatency.classList.add('is-sample');
    }
  }

  function renderRouteStatus() {
    const route = chooseRoute();
    let label;
    let status;
    let tone;

    if (state.isLoading) {
      status = 'Classifying';
      tone = 'busy';
    } else if (route) {
      status = 'Ready';
      tone = 'ok';
    } else {
      status = 'Key needed';
      tone = 'warn';
    }

    if (!route) label = 'none (add an API key)';
    else if (route.kind === 'direct') label = 'api.jina.ai with custom key';
    else label = "Included demo key (proxy)";

    el.routeLabel.textContent = label;
    el.apiStatusText.textContent = status;
    el.apiStatusTag.dataset.tone = tone;

    if (route && route.kind === 'direct') {
      el.quotaLabel.textContent = 'Usage';
      el.quotaStatusText.textContent = 'Billed to your Jina account';
    } else if (route) {
      el.quotaLabel.textContent = 'Free hourly quota';
      el.quotaStatusText.textContent = state.quota
        ? `${state.quota.remaining} / ${state.quota.total} left this hour`
        : '5 runs / hr included';
    } else {
      el.quotaLabel.textContent = 'Free hourly quota';
      el.quotaStatusText.textContent = 'Only on the hosted site';
    }
  }

  const ENGINE_HINTS = {
    auto: 'Uses Jina’s Classifier API. If that endpoint isn’t available, scores are computed in your browser from Jina embeddings instead.',
    classifier: 'Uses Jina’s Classifier API only. Fails if the endpoint isn’t available.',
    embeddings:
      'Embeds your text and labels with Jina, then scores each label in your browser: cosine similarity, softmax across labels, as Jina describes its classifier.',
  };

  function modelAllowed(model, engine) {
    const spec = MODELS[model];
    if (!spec) return false;
    if (engine === 'classifier') return spec.classifier;
    if (engine === 'embeddings') return !!spec.task;
    return spec.classifier || !!spec.task;
  }

  function renderSettings() {
    if (!modelAllowed(state.model, state.engine)) state.model = 'jina-embeddings-v3';
    Array.from(el.modelSelect.options).forEach((opt) => {
      opt.disabled = !modelAllowed(opt.value, state.engine);
    });
    el.modelSelect.value = state.model;
    el.engineSelect.value = state.engine;
    el.engineHint.textContent = ENGINE_HINTS[state.engine];
  }

  function renderClassifyButton() {
    if (state.isLoading) {
      el.btnClassify.classList.add('is-cancel');
      el.classifyBtnText.textContent = 'Cancel';
      el.btnClassify.setAttribute('aria-label', 'Cancel classification');
    } else {
      el.btnClassify.classList.remove('is-cancel');
      el.classifyBtnText.textContent = 'Classify inputs';
      el.btnClassify.removeAttribute('aria-label');
    }
  }

  // ---------------------------------------------------------------------------
  // Render: results side
  // ---------------------------------------------------------------------------
  function matchesFilter(run, a) {
    const f = state.filter;
    if (f === 'all') return true;
    if (f === 'status:close') return itemStatus(a).close;
    if (f === 'status:below') return itemStatus(a).below;
    if (f === 'review:wrong') {
      const truth = truthFor(run, a.item);
      return !!truth && truth !== a.item.prediction;
    }
    if (f === 'review:none') return !truthFor(run, a.item);
    if (f.startsWith('label:')) return a.item.prediction === f.slice(6);
    return true;
  }

  function getProcessedItems(run) {
    const list = analyze(run).items.filter((a) => matchesFilter(run, a));
    const byIndex = (x, y) => x.item.index - y.item.index;
    if (state.sortBy === 'score-desc') list.sort((x, y) => y.item.score - x.item.score || byIndex(x, y));
    else if (state.sortBy === 'score-asc') list.sort((x, y) => x.item.score - y.item.score || byIndex(x, y));
    else if (state.sortBy === 'closest') list.sort((x, y) => (y.ratio ?? -1) - (x.ratio ?? -1) || byIndex(x, y));
    else list.sort(byIndex);
    return list;
  }

  function renderFilterOptions(run) {
    const an = run ? analyze(run) : null;
    const labels = run ? run.request.labels : [];
    const count = (pred) => (an ? an.items.filter(pred).length : 0);

    const reviewed = an ? count((a) => !!truthFor(run, a.item)) : 0;
    const f = state.filter;
    const valid =
      f === 'all' ||
      (f === 'status:close' && an && an.hasScores) ||
      (f === 'status:below' && state.minScore > 0) ||
      (f.startsWith('review:') && reviewed > 0) ||
      (f.startsWith('label:') && labels.includes(f.slice(6)));
    if (!valid) state.filter = 'all';

    const options = [h('option', { value: 'all' }, an ? `All items (${an.items.length})` : 'All items')];
    if (an && an.hasScores) {
      options.push(h('option', { value: 'status:close' }, `Close calls (${count((a) => itemStatus(a).close)})`));
    }
    if (an && state.minScore > 0) {
      options.push(h('option', { value: 'status:below' }, `Below min score (${count((a) => itemStatus(a).below)})`));
    }
    if (reviewed > 0) {
      const wrong = count((a) => {
        const truth = truthFor(run, a.item);
        return !!truth && truth !== a.item.prediction;
      });
      options.push(h('option', { value: 'review:wrong' }, `Mistakes (${wrong})`));
      options.push(h('option', { value: 'review:none' }, `Not reviewed (${an.items.length - reviewed})`));
    }
    if (labels.length) {
      options.push(
        h(
          'optgroup',
          { label: 'Predicted label' },
          ...labels.map((label) => h('option', { value: `label:${label}` }, `${label} (${count((a) => a.item.prediction === label)})`)),
        ),
      );
    }
    setChildren(el.filterSelect, ...options);
    el.filterSelect.value = state.filter;
  }

  function renderRunBar(run) {
    if (!run) {
      el.runBar.classList.add('hidden');
      return;
    }
    const an = analyze(run);
    const fact = (label, value, title) =>
      h('span', { class: 'run-fact', title }, h('span', { class: 'run-fact-label' }, label), h('span', { class: 'run-fact-value' }, value));

    let source;
    let tone;
    if (run.source === 'live') {
      source = run.route === 'direct' ? 'Live result (your key)' : 'Live result (via proxy)';
      tone = 'live';
    } else if (run.capturedAt) {
      source = `Sample captured ${formatDate(run.capturedAt)}`;
      tone = 'sample';
    } else {
      source = 'Illustrative sample';
      tone = 'illustrative';
    }

    const facts = [h('span', { class: 'run-source', 'data-tone': tone }, source)];
    if (run.engine) {
      facts.push(
        fact(
          'Scoring',
          run.engine === 'embeddings' ? 'Embeddings, in browser' : 'Classifier API',
          run.engine === 'embeddings'
            ? 'Cosine similarity between each text and each label, softmax across labels.'
            : 'Scores returned by Jina’s /v1/classify endpoint.',
        ),
      );
    }
    if (run.fallbackReason) facts.push(h('span', { class: 'run-flag', title: `Used because ${run.fallbackReason}.` }, 'Fallback'));
    facts.push(fact('Model', run.response.model || run.request.model));
    if (run.source === 'live' && run.latencyMs != null) facts.push(fact('Time', `${run.latencyMs} ms`));
    const tokens = run.response.usage && run.response.usage.total_tokens;
    // Hand-written samples have no real token count, so don't show one.
    if (typeof tokens === 'number' && (run.source === 'live' || run.capturedAt)) facts.push(fact('Tokens', tokens.toLocaleString()));
    if (run.source === 'live') facts.push(fact('Ran at', formatTime(run.createdAt)));
    facts.push(
      fact(
        'Chance',
        formatPct(an.baseline),
        `Scores across all ${an.labels.length} labels add up to 100%, so a label chosen at random would score ${formatPct(an.baseline)}.`,
      ),
    );

    setChildren(el.runFacts, ...facts);
    el.minScoreValue.textContent = state.minScore > 0 ? formatPct(state.minScore).replace('.0%', '%') : 'Off';
    el.closeWithinSelect.disabled = !an.hasScores;
    el.closeWithinSelect.title = an.hasScores ? '' : 'Needs per-label scores, which this run doesn’t have';
    el.runBar.classList.remove('hidden');
  }

  function staleness(run) {
    if (!run) return null;
    const { items } = parseInputs(state.inputsText);
    const sent = run.request;
    const inputs = items.length !== sent.inputs.length || items.some((t, i) => t !== sent.inputs[i]);
    const current = new Set(state.labels);
    const labels = current.size !== sent.labels.length || sent.labels.some((l) => !current.has(l));
    const descriptions = !labels && sent.labels.some((l, i) => promptFor(l) !== sent.labelPrompts[i]);
    const model = state.model !== sent.model;
    return inputs || labels || descriptions || model ? { inputs, labels, descriptions, model } : null;
  }

  function renderStale() {
    const s = state.isLoading ? null : staleness(state.run);
    if (!s) {
      el.staleBanner.classList.add('hidden');
      return;
    }
    const parts = [s.labels && 'labels', s.descriptions && 'label descriptions', s.inputs && 'text', s.model && 'model'].filter(Boolean);
    const what = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
    el.staleText.textContent = `Your ${what} changed after these results were produced, so they no longer match the editor.`;
    el.staleBanner.classList.remove('hidden');
  }

  function renderRunNotice(run) {
    let text = null;
    if (run && run.source === 'sample' && !run.capturedAt) {
      text =
        'Illustrative sample: these scores were written by hand to show how results are displayed. They weren’t returned by the API. Classify to see real results.';
    } else if (run && run.fallbackReason) {
      text = `Jina’s classifier wasn’t available (${run.fallbackReason}), so these scores were computed in your browser from ${run.request.model} embeddings. The method follows Jina’s description of its classifier, but the numbers won’t match it exactly.`;
    }
    el.runNotice.textContent = text || '';
    el.runNotice.classList.toggle('hidden', !text);
    el.runNotice.dataset.tone = run && run.fallbackReason ? 'info' : 'sample';
  }

  // ---- Item building blocks ----
  function statusChips(a, { showClear = true } = {}) {
    const s = itemStatus(a);
    const chips = [];
    if (s.below) {
      chips.push(
        h(
          'span',
          { class: 'status-chip', 'data-status': 'below', title: `The top score is below your minimum of ${formatPct(state.minScore)}.` },
          'Below min score',
        ),
      );
    }
    if (s.close) {
      chips.push(
        h(
          'span',
          {
            class: 'status-chip',
            'data-status': 'close',
            title: `${a.runnerUp.label} scored ${Math.round(a.ratio * 100)}% of the winner’s score. Worth checking by hand.`,
          },
          'Close call',
        ),
      );
    } else if (!s.unknown && showClear) {
      chips.push(
        h(
          'span',
          {
            class: 'status-chip',
            'data-status': 'clear',
            title: `The runner-up scored ${Math.round(a.ratio * 100)}% of the winner’s score.`,
          },
          'Clear',
        ),
      );
    }
    return chips;
  }

  /** All labels' scores as one 100% bar (they sum to 1), winner first. */
  function probabilityStrip(a) {
    const segments = (a.scores || [{ label: a.item.prediction, score: a.item.score }]).map((p) =>
      h('span', {
        class: `strip-seg${p.label === a.item.prediction ? ' is-top' : ''}`,
        style: { width: `${p.score * 100}%`, backgroundColor: paletteFor(p.label).bar },
        title: `${p.label}: ${formatPct(p.score)}`,
      }),
    );
    if (!a.scores) {
      segments.push(
        h('span', {
          class: 'strip-seg strip-rest',
          style: { width: `${Math.max(0, 1 - a.item.score) * 100}%` },
          title: 'Other labels: scores not returned',
        }),
      );
    }
    return h('div', { class: 'prob-strip', 'aria-hidden': 'true' }, ...segments);
  }

  function scoreDetails(run, a) {
    const an = analyze(run);
    const scores = a.scores || [{ label: a.item.prediction, score: a.item.score }];
    const chanceLeft = `${(an.baseline / an.scaleMax) * 100}%`;
    const hasSimilarity = scores.some((p) => typeof p.similarity === 'number');
    const list = h(
      'ol',
      { class: `score-list${hasSimilarity ? ' has-similarity' : ''}` },
      ...scores.map((p) => {
        const pal = paletteFor(p.label);
        return h(
          'li',
          { class: `score-row${p.label === a.item.prediction ? ' is-top' : ''}` },
          h('span', { class: 'score-row-label', style: { color: pal.text } }, p.label),
          h(
            'span',
            { class: 'score-row-track' },
            h('span', { class: 'score-row-fill', style: { width: `${(p.score / an.scaleMax) * 100}%`, backgroundColor: pal.bar } }),
            h('span', { class: 'score-row-chance', style: { left: chanceLeft } }),
          ),
          h('span', { class: 'score-row-value' }, formatPct(p.score)),
          hasSimilarity
            ? h(
                'span',
                { class: 'score-row-sim', title: 'Cosine similarity between the text and the label' },
                `cos ${p.similarity.toFixed(3)}`,
              )
            : null,
        );
      }),
    );
    const note = a.scores
      ? `Bars use one scale for the whole run (0 to ${formatPct(an.scaleMax)}). The tick marks chance level, ${formatPct(an.baseline)}.${
          hasSimilarity ? ' “cos” is the raw cosine similarity the score was computed from.' : ''
        }`
      : 'The API returned only the top label for this item, so the other labels’ scores aren’t available.';
    return h('div', { class: 'score-details' }, list, h('p', { class: 'score-note' }, note));
  }

  function predictionLine(a) {
    const pal = paletteFor(a.item.prediction);
    return h(
      'div',
      { class: 'item-prediction' },
      h('span', { class: 'label-chip', style: chipStyle(pal) }, a.item.prediction),
      h('span', { class: 'score-value', style: { color: pal.text } }, formatPct(a.item.score)),
      a.runnerUp
        ? h(
            'span',
            { class: 'runner-up' },
            'Runner-up ',
            h('span', { style: { color: paletteFor(a.runnerUp.label).text } }, a.runnerUp.label),
            ` ${formatPct(a.runnerUp.score)}`,
          )
        : null,
      a.margin != null
        ? h('span', { class: 'margin', title: 'Lead over the runner-up, in percentage points' }, `+${formatPoints(a.margin)}`)
        : null,
    );
  }

  function scoresToggle(a, detailsId, className) {
    const open = state.expanded.has(a.item.index);
    const label = open ? 'Hide scores' : a.scores ? `All ${a.scores.length} scores` : 'Score details';
    return h(
      'button',
      { type: 'button', class: className, 'data-action': 'toggle-scores', 'aria-expanded': String(open), 'aria-controls': detailsId },
      label,
    );
  }

  function copyButton() {
    return h('button', { type: 'button', class: 'btn btn-sm', 'data-action': 'copy' }, icon('copy'), 'Copy');
  }

  function renderItemCard(run, a) {
    const open = state.expanded.has(a.item.index);
    const detailsId = `scores-${run.id}-${a.item.index}`;
    return h(
      'article',
      { class: `classify-card item-card${itemStatus(a).below ? ' is-below' : ''}`, 'data-index': a.item.index },
      h(
        'div',
        { class: 'card-top' },
        h('span', { class: 'card-index' }, `#${a.item.index + 1}`),
        h('div', { class: 'item-status' }, verdictChip(run, a), ...statusChips(a)),
      ),
      h('p', { class: 'card-text' }, textFor(run, a.item)),
      predictionLine(a),
      probabilityStrip(a),
      h(
        'div',
        { class: 'card-actions' },
        scoresToggle(a, detailsId, 'btn btn-sm btn-quiet'),
        h('div', { class: 'card-actions-right' }, expectControl(run, a), copyButton()),
      ),
      open ? h('div', { id: detailsId }, scoreDetails(run, a)) : null,
    );
  }

  function renderItemRow(run, a) {
    const open = state.expanded.has(a.item.index);
    const detailsId = `scores-${run.id}-${a.item.index}`;
    const pal = paletteFor(a.item.prediction);
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'item-row-main',
        'data-action': 'toggle-scores',
        'aria-expanded': String(open),
        'aria-controls': detailsId,
        title: open ? 'Hide details' : 'Show details',
      },
      h('span', { class: 'card-index' }, `#${a.item.index + 1}`),
      h('span', { class: 'item-row-text' }, textFor(run, a.item)),
      probabilityStrip(a),
      h('span', { class: 'label-chip', style: chipStyle(pal) }, a.item.prediction),
      h('span', { class: 'score-value', style: { color: pal.text } }, formatPct(a.item.score)),
      h('span', { class: 'item-status' }, verdictChip(run, a), ...statusChips(a, { showClear: false })),
    );
    return h(
      'article',
      { class: `item-row${itemStatus(a).below ? ' is-below' : ''}${open ? ' is-open' : ''}`, 'data-index': a.item.index },
      toggle,
      open
        ? h(
            'div',
            { class: 'item-row-details', id: detailsId },
            h('p', { class: 'card-text' }, textFor(run, a.item)),
            predictionLine(a),
            scoreDetails(run, a),
            h('div', { class: 'card-actions' }, h('div', { class: 'card-actions-right' }, expectControl(run, a), copyButton())),
          )
        : null,
    );
  }

  function renderItem(run, a) {
    return state.density === 'rows' ? renderItemRow(run, a) : renderItemCard(run, a);
  }

  function renderItems(run, list) {
    el.cardsView.classList.toggle('is-rows', state.density === 'rows');
    if (!list.length) {
      setChildren(el.cardsView, h('p', { class: 'view-empty' }, 'No items match this filter.'));
      return;
    }
    setChildren(el.cardsView, ...list.map((a) => renderItem(run, a)));
  }

  function renderHeatmap(run, list) {
    const an = analyze(run);
    if (!an.hasScores) {
      setChildren(
        el.heatmapView,
        h(
          'div',
          { class: 'view-note' },
          h('p', { class: 'state-title' }, 'Per-label scores aren’t available for this run'),
          h(
            'p',
            { class: 'state-desc' },
            'The API returned only the top label for each item, so there is nothing to compare across labels.',
          ),
        ),
      );
      return;
    }
    if (!list.length) {
      setChildren(el.heatmapView, h('p', { class: 'view-empty' }, 'No items match this filter.'));
      return;
    }

    const span = Math.max(an.scaleMax - an.baseline, 1e-9);
    const head = h(
      'tr',
      null,
      h('th', { scope: 'col', class: 'hm-index' }, '#'),
      h('th', { scope: 'col', class: 'hm-text' }, 'Text'),
      ...an.labels.map((label) => h('th', { scope: 'col', class: 'hm-label', style: { color: paletteFor(label).text } }, label)),
    );

    const rows = list.map((a) => {
      const byLabel = new Map((a.scores || []).map((p) => [p.label, p.score]));
      return h(
        'tr',
        null,
        h('th', { scope: 'row', class: 'hm-index' }, String(a.item.index + 1)),
        h('td', { class: 'hm-text', title: textFor(run, a.item) }, textFor(run, a.item)),
        ...an.labels.map((label) => {
          const score = byLabel.get(label);
          if (score == null) return h('td', { class: 'hm-cell is-missing', title: `${label}: not returned` }, '–');
          const lift = Math.max(0, Math.min(1, (score - an.baseline) / span));
          const pal = paletteFor(label);
          const isTop = label === a.item.prediction;
          return h(
            'td',
            {
              class: `hm-cell${isTop ? ' is-top' : ''}${lift === 0 ? ' is-low' : ''}`,
              style: {
                backgroundColor: tint(pal.bar, lift * maxReadableTint(pal.bar)),
                ...(isTop ? { outlineColor: pal.text } : {}),
              },
              title: `${label}: ${formatPct(score)}${isTop ? ' (predicted)' : ''}`,
            },
            (score * 100).toFixed(1),
          );
        }),
      );
    });

    setChildren(
      el.heatmapView,
      h(
        'p',
        { class: 'view-legend' },
        `Each cell is that label’s score for the item, in %. Shading shows how far a score is above chance (${formatPct(an.baseline)}); unshaded cells are at or below chance. The outlined cell is the predicted label.`,
      ),
      h('div', { class: 'heatmap-wrap' }, h('table', { class: 'heatmap' }, h('thead', null, head), h('tbody', null, ...rows))),
    );
  }

  function renderDistribution(run) {
    const an = analyze(run);
    const total = an.items.length;
    const counts = countStatuses(an);

    const labels = [...an.labels];
    const byLabel = new Map(labels.map((label) => [label, { count: 0, close: 0 }]));
    an.items.forEach((a) => {
      if (!byLabel.has(a.item.prediction)) {
        byLabel.set(a.item.prediction, { count: 0, close: 0 });
        labels.push(a.item.prediction);
      }
      const entry = byLabel.get(a.item.prediction);
      entry.count++;
      if (itemStatus(a).close) entry.close++;
    });

    const metric = (title, value, sub, modifier) =>
      h(
        'div',
        { class: 'dist-metric-card' },
        h('span', { class: 'dist-metric-title' }, title),
        h('span', { class: `dist-metric-val${modifier ? ` ${modifier}` : ''}` }, value),
        sub ? h('span', { class: 'dist-metric-sub' }, sub) : null,
      );
    const share = (n) => `${Math.round((n / total) * 100)}% of items`;

    const metrics = [metric('Items', String(total))];
    if (an.hasScores) {
      metrics.push(metric('Clear', String(counts.clear), share(counts.clear), 'is-clear'));
      metrics.push(
        metric('Close calls', String(counts.close), `runner-up within ${Math.round(state.closeWithin * 100)}% of the winner`, 'is-close'),
      );
    } else {
      metrics.push(metric('Close calls', 'n/a', 'needs per-label scores'));
    }
    if (state.minScore > 0) metrics.push(metric('Below min score', String(counts.below), `under ${formatPct(state.minScore)}`, 'is-below'));
    metrics.push(metric('Chance level', formatPct(an.baseline), `${an.labels.length} labels`));

    const sections = [h('div', { class: 'dist-metrics-row' }, ...metrics)];

    // Predicted-label counts
    sections.push(
      h(
        'section',
        { class: 'dist-section' },
        h('h3', { class: 'dist-section-title' }, 'How often each label won'),
        h(
          'div',
          { class: 'dist-chart' },
          ...labels.map((label) => {
            const { count, close } = byLabel.get(label);
            const pct = (count / total) * 100;
            const pal = paletteFor(label);
            return h(
              'div',
              { class: 'dist-bar-row' },
              h(
                'div',
                { class: 'dist-bar-header' },
                h(
                  'span',
                  { class: 'dist-bar-label', style: { color: pal.text } },
                  h('span', { class: 'dist-bar-dot', style: { background: pal.bar } }),
                  label,
                ),
                h('span', { class: 'dist-bar-count' }, `${count} (${pct.toFixed(1)}%)${close ? `, ${close} close` : ''}`),
              ),
              h(
                'div',
                { class: 'dist-bar-bg' },
                h('div', { class: 'dist-bar-fill', style: { width: `${pct}%`, backgroundColor: pal.bar } }),
              ),
            );
          }),
        ),
      ),
    );

    // Label pairs that finished first and second together
    if (an.hasScores) {
      const pairs = new Map();
      an.items.forEach((a) => {
        if (!a.runnerUp) return;
        const pair = [a.item.prediction, a.runnerUp.label].sort();
        const key = JSON.stringify(pair);
        const entry = pairs.get(key) || { pair, count: 0, close: 0 };
        entry.count++;
        if (itemStatus(a).close) entry.close++;
        pairs.set(key, entry);
      });
      const top = [...pairs.values()].sort((x, y) => y.close - x.close || y.count - x.count).slice(0, 5);
      sections.push(
        h(
          'section',
          { class: 'dist-section' },
          h('h3', { class: 'dist-section-title' }, 'Labels the model weighs against each other'),
          h(
            'p',
            { class: 'dist-section-desc' },
            'Pairs that finished first and second on the same item. Pairs with close calls may be worded too similarly.',
          ),
          h(
            'ul',
            { class: 'pair-list' },
            ...top.map(({ pair, count, close }) =>
              h(
                'li',
                { class: 'pair-row' },
                h('span', { class: 'label-chip', style: chipStyle(paletteFor(pair[0])) }, pair[0]),
                h('span', { class: 'pair-and' }, 'and'),
                h('span', { class: 'label-chip', style: chipStyle(paletteFor(pair[1])) }, pair[1]),
                h('span', { class: 'pair-count' }, `${plural(count, 'item')}${close ? `, ${close} close` : ''}`),
              ),
            ),
          ),
        ),
      );
    }

    // Labels that never won
    const unused = an.labels.filter((label) => byLabel.get(label).count === 0);
    if (unused.length) {
      sections.push(
        h(
          'section',
          { class: 'dist-section' },
          h('h3', { class: 'dist-section-title' }, 'Labels that never won'),
          h('p', { class: 'dist-section-desc' }, 'These may be unnecessary for this text, or worded too close to another label.'),
          h(
            'div',
            { class: 'chip-row' },
            ...unused.map((label) => h('span', { class: 'label-chip', style: chipStyle(paletteFor(label)) }, label)),
          ),
        ),
      );
    }

    if (!an.hasScores) {
      sections.push(
        h(
          'p',
          { class: 'view-legend' },
          'This run has only the top label for each item, so close calls and label pairs can’t be worked out.',
        ),
      );
    }

    setChildren(el.distributionView, ...sections);
  }

  function renderTable(run, list) {
    setChildren(
      el.csvTbody,
      ...list.map((a) => {
        const pal = paletteFor(a.item.prediction);
        const s = itemStatus(a);
        const status = [s.below && 'Below min score', s.close ? 'Close call' : !s.unknown && 'Clear'].filter(Boolean).join(', ');
        return h(
          'tr',
          null,
          h('td', { class: 'cell-index' }, String(a.item.index + 1)),
          h('td', { class: 'cell-text' }, textFor(run, a.item)),
          h('td', null, h('span', { class: 'label-chip', style: chipStyle(pal) }, a.item.prediction)),
          h('td', { class: 'cell-mono cell-pct', style: { color: pal.text } }, formatPct(a.item.score)),
          h('td', { class: 'cell-runner' }, a.runnerUp ? `${a.runnerUp.label} ${formatPct(a.runnerUp.score)}` : '–'),
          h('td', { class: 'cell-mono' }, a.margin != null ? `+${formatPoints(a.margin)}` : '–'),
          h('td', { class: 'cell-status' }, status || '–'),
        );
      }),
    );
  }

  // ---- Review: expected labels ----
  function verdictChip(run, a) {
    const truth = truthFor(run, a.item);
    if (!truth) return null;
    return truth === a.item.prediction
      ? h('span', { class: 'verdict-chip', 'data-verdict': 'right', title: 'Matches the expected label you set' }, 'Correct')
      : h('span', { class: 'verdict-chip', 'data-verdict': 'wrong', title: `You expected ${truth}` }, `Expected ${truth}`);
  }

  function expectControl(run, a) {
    const truth = truthFor(run, a.item);
    const labels = [...run.request.labels];
    if (truth && !labels.includes(truth)) labels.push(truth);
    return h(
      'label',
      { class: 'expect-control' },
      h('span', null, 'Expected'),
      h(
        'select',
        { class: 'select-sm', 'data-action': 'set-truth', 'aria-label': `Expected label for item ${a.item.index + 1}` },
        h('option', { value: '', selected: !truth }, 'Not set'),
        ...labels.map((label) => h('option', { value: label, selected: label === truth }, label)),
      ),
    );
  }

  const fmtRate = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);

  /** Accuracy, per-label precision/recall/F1 and a confusion matrix over reviewed items. */
  function evaluate(run) {
    const an = analyze(run);
    const reviewed = an.items.map((a) => ({ a, truth: truthFor(run, a.item) })).filter((x) => x.truth);
    const m = computeMetrics(
      reviewed.map(({ a, truth }) => ({ truth, prediction: a.item.prediction })),
      an.labels,
    );
    const mistakes = reviewed.filter(({ a, truth }) => truth !== a.item.prediction);
    return {
      ...m,
      total: an.items.length,
      mistakes: mistakes.length,
      closeMistakes: mistakes.filter(({ a }) => itemStatus(a).close).length,
      hasScores: an.hasScores,
    };
  }

  function metricCard(title, value, sub, modifier) {
    return h(
      'div',
      { class: 'dist-metric-card' },
      h('span', { class: 'dist-metric-title' }, title),
      h('span', { class: `dist-metric-val${modifier ? ` ${modifier}` : ''}` }, value),
      sub ? h('span', { class: 'dist-metric-sub' }, sub) : null,
    );
  }

  function renderEvaluation(run) {
    const ev = evaluate(run);
    if (!ev.reviewed) {
      setChildren(
        el.evaluateView,
        h(
          'div',
          { class: 'view-note' },
          h('p', { class: 'state-title' }, 'No expected labels yet'),
          h(
            'p',
            { class: 'state-desc' },
            'Set the expected label on some items (in Items, use “Expected”), or import a file with an expected-label column. Accuracy, per-label precision and recall, and a confusion matrix will appear here.',
          ),
        ),
      );
      return;
    }

    const metrics = h(
      'div',
      { class: 'dist-metrics-row' },
      metricCard('Reviewed', String(ev.reviewed), `of ${plural(ev.total, 'item')}`),
      metricCard('Accuracy', fmtRate(ev.accuracy), `${ev.correct} correct`, 'is-clear'),
      metricCard('Macro F1', ev.macroF1 == null ? '–' : ev.macroF1.toFixed(2), 'averaged over expected labels'),
      metricCard(
        'Mistakes',
        String(ev.mistakes),
        ev.hasScores && ev.mistakes
          ? `${ev.closeMistakes} of them ${ev.closeMistakes === 1 ? 'was a close call' : 'were close calls'}`
          : null,
        ev.mistakes ? 'is-close' : null,
      ),
    );

    const actions = h(
      'div',
      { class: 'view-actions' },
      ev.mistakes
        ? h('button', { type: 'button', class: 'btn btn-sm', 'data-eval-action': 'mistakes' }, `Show the ${plural(ev.mistakes, 'mistake')}`)
        : null,
      h('button', { type: 'button', class: 'btn btn-sm btn-quiet', 'data-eval-action': 'clear' }, 'Clear expected labels for this run'),
    );

    const table = h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'csv-table eval-table' },
        h(
          'thead',
          null,
          h('tr', null, ...['Label', 'Precision', 'Recall', 'F1', 'Expected', 'Predicted'].map((t) => h('th', { scope: 'col' }, t))),
        ),
        h(
          'tbody',
          null,
          ...ev.perLabel
            .filter((p) => p.support || p.predicted)
            .map((p) =>
              h(
                'tr',
                null,
                h('td', null, h('span', { class: 'label-chip', style: chipStyle(paletteFor(p.label)) }, p.label)),
                h('td', { class: 'cell-mono' }, fmtRate(p.precision)),
                h('td', { class: 'cell-mono' }, fmtRate(p.recall)),
                h('td', { class: 'cell-mono' }, p.f1 == null ? '–' : p.f1.toFixed(2)),
                h('td', { class: 'cell-mono' }, String(p.support)),
                h('td', { class: 'cell-mono' }, String(p.predicted)),
              ),
            ),
        ),
      ),
    );

    const used = ev.labels.filter((l) => ev.perLabel.find((p) => p.label === l && (p.support || p.predicted)));
    const max = Math.max(1, ...used.flatMap((t) => used.map((p) => ev.matrix.get(t).get(p))));
    const confusion = h(
      'div',
      { class: 'heatmap-wrap' },
      h(
        'table',
        { class: 'confusion' },
        h('caption', null, 'Rows are the expected label, columns the predicted label. The diagonal is correct.'),
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', { scope: 'col', class: 'cm-corner' }, 'Expected'),
            ...used.map((p) => h('th', { scope: 'col', style: { color: paletteFor(p).text } }, p)),
          ),
        ),
        h(
          'tbody',
          null,
          ...used.map((t) =>
            h(
              'tr',
              null,
              h('th', { scope: 'row', style: { color: paletteFor(t).text } }, t),
              ...used.map((p) => {
                const n = ev.matrix.get(t).get(p);
                const diag = t === p;
                const hue = diag ? '#10b981' : '#f43f5e';
                const alpha = n ? maxReadableTint(hue) * (0.25 + 0.75 * (n / max)) : 0;
                return h(
                  'td',
                  {
                    class: `cm-cell${diag ? ' is-diag' : ''}${n ? '' : ' is-zero'}`,
                    style: n ? { backgroundColor: tint(hue, alpha) } : {},
                    title: `${plural(n, 'item')} expected ${t}, predicted ${p}`,
                  },
                  String(n),
                );
              }),
            ),
          ),
        ),
      ),
    );

    setChildren(
      el.evaluateView,
      metrics,
      ev.reviewed < 30
        ? h('p', { class: 'view-legend' }, `Based on ${plural(ev.reviewed, 'reviewed item')}, so treat these numbers as rough.`)
        : null,
      actions,
      h('section', { class: 'dist-section' }, h('h3', { class: 'dist-section-title' }, 'By label'), table),
      h('section', { class: 'dist-section' }, h('h3', { class: 'dist-section-title' }, 'Confusion matrix'), confusion),
    );
  }

  // ---- History and comparison ----
  /** Match items by their text, so runs with edited or reordered inputs still compare. */
  function diffRuns(before, after) {
    const beforeByText = new Map();
    before.response.data.forEach((item) => {
      const text = textFor(before, item);
      if (!beforeByText.has(text)) beforeByText.set(text, item);
    });
    const afterTexts = new Set();
    const rows = [...after.response.data]
      .sort((x, y) => x.index - y.index)
      .map((item) => {
        const text = textFor(after, item);
        afterTexts.add(text);
        const prev = beforeByText.get(text) || null;
        const truth = state.truth.get(text) || null;
        let verdict = null;
        if (truth && prev && prev.prediction !== item.prediction) {
          if (item.prediction === truth) verdict = 'fixed';
          else if (prev.prediction === truth) verdict = 'broke';
        }
        return { text, before: prev, after: item, truth, verdict };
      });

    const common = rows.filter((r) => r.before);
    const reviewedCommon = common.filter((r) => r.truth);
    const promptOf = (run, label) => run.request.labelPrompts[run.request.labels.indexOf(label)];
    return {
      rows,
      changed: common.filter((r) => r.before.prediction !== r.after.prediction),
      unchanged: common.filter((r) => r.before.prediction === r.after.prediction).length,
      added: rows.filter((r) => !r.before).length,
      removed: [...beforeByText.keys()].filter((t) => !afterTexts.has(t)).length,
      labelsAdded: after.request.labels.filter((l) => !before.request.labels.includes(l)),
      labelsRemoved: before.request.labels.filter((l) => !after.request.labels.includes(l)),
      redescribed: after.request.labels.filter((l) => before.request.labels.includes(l) && promptOf(before, l) !== promptOf(after, l)),
      modelChanged: before.request.model !== after.request.model,
      methodChanged: before.engine !== after.engine,
      fixed: rows.filter((r) => r.verdict === 'fixed').length,
      broke: rows.filter((r) => r.verdict === 'broke').length,
      accuracyBefore: reviewedCommon.length
        ? reviewedCommon.filter((r) => r.before.prediction === r.truth).length / reviewedCommon.length
        : null,
      accuracyAfter: reviewedCommon.length
        ? reviewedCommon.filter((r) => r.after.prediction === r.truth).length / reviewedCommon.length
        : null,
      reviewedCommon: reviewedCommon.length,
    };
  }

  function predictionCell(item) {
    if (!item) return h('span', { class: 'muted' }, 'not in this run');
    return h(
      'span',
      { class: 'diff-pred' },
      h('span', { class: 'label-chip', style: chipStyle(paletteFor(item.prediction)) }, item.prediction),
      h('span', { class: 'score-value' }, formatPct(item.score)),
    );
  }

  function renderComparison(before, after) {
    const d = diffRuns(before, after);
    const facts = [];
    facts.push(`${d.changed.length} of ${plural(d.changed.length + d.unchanged, 'shared item')} changed label.`);
    if (d.added) facts.push(`${plural(d.added, 'item')} only in ${runName(after)}.`);
    if (d.removed) facts.push(`${plural(d.removed, 'item')} only in ${runName(before)}.`);
    if (d.labelsAdded.length) facts.push(`Labels added: ${d.labelsAdded.join(', ')}.`);
    if (d.labelsRemoved.length) facts.push(`Labels removed: ${d.labelsRemoved.join(', ')}.`);
    if (d.redescribed.length) facts.push(`Descriptions changed: ${d.redescribed.join(', ')}.`);
    if (d.modelChanged) facts.push(`Model changed from ${before.request.model} to ${after.request.model}.`);
    if (d.methodChanged && before.engine && after.engine) facts.push(`Scoring method changed from ${before.engine} to ${after.engine}.`);
    if (d.reviewedCommon) {
      facts.push(
        `On ${plural(d.reviewedCommon, 'reviewed item')}: accuracy ${fmtRate(d.accuracyBefore)} before, ${fmtRate(d.accuracyAfter)} now. ${d.fixed} fixed, ${d.broke} broken.`,
      );
    }

    const table = d.changed.length
      ? h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'csv-table diff-table' },
            h('thead', null, h('tr', null, ...['#', 'Text', runName(before), runName(after), ''].map((t) => h('th', { scope: 'col' }, t)))),
            h(
              'tbody',
              null,
              ...d.changed.map((r) =>
                h(
                  'tr',
                  null,
                  h('td', { class: 'cell-index' }, String(r.after.index + 1)),
                  h('td', { class: 'cell-text' }, r.text),
                  h('td', null, predictionCell(r.before)),
                  h('td', null, predictionCell(r.after)),
                  h(
                    'td',
                    null,
                    r.verdict
                      ? h(
                          'span',
                          { class: 'verdict-chip', 'data-verdict': r.verdict === 'fixed' ? 'right' : 'wrong' },
                          r.verdict === 'fixed' ? 'Fixed' : 'Broke',
                        )
                      : null,
                  ),
                ),
              ),
            ),
          ),
        )
      : h('p', { class: 'view-legend' }, 'No shared item changed its predicted label.');

    return h(
      'section',
      { class: 'dist-section compare-panel' },
      h(
        'div',
        { class: 'compare-head' },
        h('h3', { class: 'dist-section-title' }, `Comparing ${runName(before)} (before) with ${runName(after)} (showing)`),
        h('button', { type: 'button', class: 'btn btn-sm btn-quiet', 'data-history-action': 'stop-compare' }, 'Stop comparing'),
      ),
      h('ul', { class: 'diff-summary' }, ...facts.map((f) => h('li', null, f))),
      table,
    );
  }

  function renderHistory() {
    if (!state.history.length) {
      setChildren(
        el.historyView,
        h(
          'div',
          { class: 'view-note' },
          h('p', { class: 'state-title' }, 'No runs yet'),
          h(
            'p',
            { class: 'state-desc' },
            `Each live classification is kept here (the last ${CONFIG.historySize}, and ${CONFIG.historySaved} between visits), so you can compare results as you refine your labels.`,
          ),
        ),
      );
      return;
    }

    const shown = state.run;
    const rows = state.history.map((run) => {
      const an = analyze(run);
      const counts = countStatuses(an);
      const ev = evaluate(run);
      const isShown = shown && shown.id === run.id;
      const isCompared = state.compareId === run.id;
      return h(
        'tr',
        { class: isShown ? 'is-shown' : '' },
        h('th', { scope: 'row' }, runName(run)),
        h('td', { class: 'cell-mono cell-nowrap' }, `${formatDate(run.createdAt)}, ${formatTime(run.createdAt)}`),
        h('td', null, run.engine === 'embeddings' ? `Embeddings${run.fallbackReason ? ' (fallback)' : ''}` : 'Classifier'),
        h('td', { class: 'cell-mono' }, String(run.request.inputs.length)),
        h('td', { class: 'cell-mono' }, String(run.request.labels.length)),
        h('td', { class: 'cell-mono' }, an.hasScores ? String(counts.close) : '–'),
        h('td', { class: 'cell-mono' }, ev.reviewed ? fmtRate(ev.accuracy) : '–'),
        h(
          'td',
          null,
          h(
            'div',
            { class: 'history-actions' },
            h(
              'button',
              { type: 'button', class: 'btn btn-sm', 'data-history-action': 'show', 'data-run-id': run.id, disabled: isShown },
              isShown ? 'Showing' : 'Show',
            ),
            h(
              'button',
              {
                type: 'button',
                class: `btn btn-sm${isCompared ? ' is-active' : ''}`,
                'data-history-action': 'compare',
                'data-run-id': run.id,
                disabled: isShown,
                'aria-pressed': String(isCompared),
                title: 'Compare this run with the one showing',
              },
              'Compare',
            ),
            h(
              'button',
              { type: 'button', class: 'btn btn-sm btn-quiet', 'data-history-action': 'restore', 'data-run-id': run.id },
              'Load into editor',
            ),
          ),
        ),
      );
    });

    const before = state.compareId ? state.history.find((r) => r.id === state.compareId) : null;
    const comparison = before && shown && before.id !== shown.id ? renderComparison(before, shown) : null;

    setChildren(
      el.historyView,
      comparison,
      h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          { class: 'csv-table history-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              ...['Run', 'When', 'Scoring', 'Items', 'Labels', 'Close calls', 'Accuracy', ''].map((t) => h('th', { scope: 'col' }, t)),
            ),
          ),
          h('tbody', null, ...rows),
        ),
      ),
      comparison ? null : h('p', { class: 'view-legend' }, 'Select Compare on an earlier run to see which items changed label.'),
    );
  }

  function showRun(run) {
    state.run = run;
    state.expanded = new Set();
    state.filter = 'all';
    if (state.compareId === run.id) state.compareId = null;
    renderAll();
    scheduleSave();
  }

  function loadRunIntoEditor(run) {
    state.labels = [...run.request.labels];
    state.labelDescriptions = {};
    run.request.labels.forEach((label, i) => {
      if (run.request.labelPrompts[i] !== label) state.labelDescriptions[label] = run.request.labelPrompts[i];
    });
    state.inputsText = run.request.inputs.join('\n\n');
    el.inputsTextarea.value = state.inputsText;
    if (MODELS[run.request.model]) state.model = run.request.model;
    renderAll();
    scheduleSave();
    showToast(`Loaded ${runName(run)} into the editor`);
  }

  function setViewVisibility({ loading = false, empty = false, tab = null }) {
    el.loadingState.classList.toggle('hidden', !loading);
    el.emptyState.classList.toggle('hidden', !empty);
    el.cardsView.classList.toggle('hidden', tab !== 'cards');
    el.heatmapView.classList.toggle('hidden', tab !== 'heatmap');
    el.distributionView.classList.toggle('hidden', tab !== 'distribution');
    el.evaluateView.classList.toggle('hidden', tab !== 'evaluate');
    el.historyView.classList.toggle('hidden', tab !== 'history');
    el.jsonView.classList.toggle('hidden', tab !== 'json');
    el.csvView.classList.toggle('hidden', tab !== 'csv');
  }

  function renderResults() {
    const run = state.run;
    const hasResults = !!(run && run.response.data.length);

    [el.btnCopyAll, el.btnExportJson, el.btnExportCsv, el.btnExportColumns].forEach((btn) => {
      btn.disabled = !hasResults || state.isLoading;
    });
    el.btnExportColumns.classList.toggle('hidden', !state.importSource);
    if (state.importSource) el.btnExportColumns.title = `Download ${state.importSource.name} with result columns added`;
    el.densityToggle.classList.toggle('hidden', state.activeTab !== 'cards');
    el.densityButtons.forEach((btn) => {
      const active = btn.dataset.density === state.density;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    renderFilterOptions(hasResults ? run : null);
    renderStale();

    if (state.isLoading) {
      el.runNotice.classList.add('hidden');
      el.runBar.classList.add('hidden');
      const p = state.progress;
      el.loadingProgress.textContent = p && p.total > 1 ? `Request ${Math.min(p.done + 1, p.total)} of ${p.total}` : '';
      setViewVisibility({ loading: true });
      return;
    }

    if (!hasResults) {
      el.runNotice.classList.add('hidden');
      el.runBar.classList.add('hidden');
      if (state.activeTab === 'history' && state.history.length) {
        setViewVisibility({ tab: 'history' });
        renderHistory();
      } else {
        setViewVisibility({ empty: true });
      }
      el.resultsCountTag.textContent = '0 classified';
      el.footerSummary.textContent = 'No items classified';
      el.footerAvgScore.textContent = '';
      return;
    }

    renderRunBar(run);
    renderRunNotice(run);
    setViewVisibility({ tab: state.activeTab });

    const list = getProcessedItems(run);
    if (state.activeTab === 'cards') renderItems(run, list);
    else if (state.activeTab === 'heatmap') renderHeatmap(run, list);
    else if (state.activeTab === 'distribution') renderDistribution(run);
    else if (state.activeTab === 'evaluate') renderEvaluation(run);
    else if (state.activeTab === 'history') renderHistory();
    else if (state.activeTab === 'json') el.jsonPre.textContent = JSON.stringify(exportPayload(run), null, 2);
    else if (state.activeTab === 'csv') renderTable(run, list);

    const an = analyze(run);
    const total = an.items.length;
    const counts = countStatuses(an);
    el.resultsCountTag.textContent = `${list.length} of ${total} shown`;
    const reviewedCount = an.items.filter((a) => truthFor(run, a.item)).length;
    const reviewText = reviewedCount ? `, ${reviewedCount} reviewed` : '';
    el.footerSummary.textContent = an.hasScores
      ? `${plural(total, 'item')}: ${counts.clear} clear, ${plural(counts.close, 'close call')}${reviewText}`
      : `${plural(total, 'item')} classified${reviewText}`;
    setChildren(el.footerAvgScore, 'Chance level: ', h('strong', null, formatPct(an.baseline)));
  }

  /** Re-render one item in place (keeps scroll position and focus). */
  function rerenderItem(index, focusAction) {
    const run = state.run;
    const node = el.cardsView.querySelector(`[data-index="${index}"]`);
    const a = run && analyze(run).items.find((x) => x.item.index === index);
    if (!node || !a) return;
    const next = renderItem(run, a);
    node.replaceWith(next);
    if (focusAction) {
      const target = next.querySelector(`[data-action="${focusAction}"]`);
      if (target) target.focus();
    }
  }

  function renderAll() {
    renderSettings();
    renderLabels();
    renderMetrics();
    renderRouteStatus();
    renderClassifyButton();
    renderResults();
  }

  // ---------------------------------------------------------------------------
  // Errors
  // ---------------------------------------------------------------------------
  class ClassifyError extends Error {
    constructor(message, { action = null, cancelled = false, status = null, endpointMissing = false } = {}) {
      super(message);
      this.name = 'ClassifyError';
      this.action = action; // 'add-key' shows an "Add API key" button
      this.cancelled = cancelled;
      this.status = status;
      this.endpointMissing = endpointMissing; // the endpoint itself isn't there (404/405/410/501)
    }
  }

  function showError(err) {
    const error = err instanceof ClassifyError ? err : new ClassifyError(err && err.message ? err.message : 'Classification failed.');
    state.error = error;
    el.errorBannerText.textContent = error.message;
    el.btnErrorAction.classList.toggle('hidden', error.action !== 'add-key');
    el.errorBanner.classList.remove('hidden');
    // The banner lives in the results panel; make sure the message is seen.
    if (effectiveView() === 'input') showToast(error.message);
  }

  function clearError() {
    state.error = null;
    el.errorBanner.classList.add('hidden');
  }

  function openApiKeySettings() {
    if (el.advancedToggle.getAttribute('aria-expanded') !== 'true') toggleAdvanced();
    if (effectiveView() === 'results') setViewMode(isNarrow() ? 'input' : 'split');
    el.apiKeyInput.focus();
  }

  function detailFrom(payload) {
    if (!payload || typeof payload !== 'object') return '';
    const raw = payload.detail ?? payload.message ?? payload.error ?? '';
    if (typeof raw === 'string') return raw;
    if (Array.isArray(raw)) return raw.map((d) => (d && d.msg) || JSON.stringify(d)).join('; ');
    return JSON.stringify(raw);
  }

  const MISSING_STATUSES = new Set([404, 405, 410, 501]);

  function httpError(route, status, payload, url) {
    const detail = detailFrom(payload);
    const withDetail = (text) => (detail ? `${text}: ${detail}` : `${text}.`);
    const base = { status, endpointMissing: MISSING_STATUSES.has(status) };

    if (route.kind === 'direct') {
      if (status === 401) {
        return new ClassifyError("Jina didn't accept your API key. Check it under Model & API configuration.", {
          ...base,
          action: 'add-key',
        });
      }
      if (status === 402 || status === 403) {
        return new ClassifyError(
          withDetail('Your Jina key is out of balance or has reached a limit for its plan. Check it in your Jina dashboard'),
          base,
        );
      }
      if (status === 429) return new ClassifyError('Jina is rate-limiting your key. Wait a minute, then try again.', base);
      if (status === 400 || status === 422) return new ClassifyError(withDetail(`Jina rejected the request (HTTP ${status})`), base);
      if (base.endpointMissing) {
        return new ClassifyError(`Jina's ${new URL(url).pathname} endpoint isn't available (HTTP ${status}).`, base);
      }
      if (status >= 500) return new ClassifyError(`Jina's service returned an error (HTTP ${status}). Try again shortly.`, base);
      return new ClassifyError(withDetail(`Jina returned HTTP ${status}`), base);
    }

    if (base.endpointMissing) {
      return new ClassifyError(
        `This host doesn't provide the ${url} proxy (HTTP ${status}). Add your Jina API key to classify directly from the browser.`,
        { ...base, action: 'add-key' },
      );
    }
    if (status === 429) {
      return new ClassifyError('The free demo quota (5 runs per hour) is used up. Add your own Jina API key to keep classifying, or try again next hour.', {
        ...base,
        action: 'add-key',
      });
    }
    if (status === 400 || status === 422)
      return new ClassifyError(withDetail(`The classifier rejected the request (HTTP ${status})`), base);
    if (status >= 500) {
      return new ClassifyError(
        `The classifier proxy returned an error (HTTP ${status}). Try again, or add your own Jina API key to bypass it.`,
        {
          ...base,
          action: 'add-key',
        },
      );
    }
    return new ClassifyError(withDetail(`The classifier proxy returned HTTP ${status}`), base);
  }

  function networkError(route, url) {
    if (route.kind === 'direct') {
      return new ClassifyError(
        "Couldn't reach api.jina.ai. Check your connection. If you're online, a browser extension or network policy may be blocking the request.",
      );
    }
    return new ClassifyError(
      `Couldn't reach this site's ${url} proxy. Check your connection, or add your Jina API key to classify directly.`,
      {
        action: 'add-key',
      },
    );
  }

  // ---------------------------------------------------------------------------
  // API client
  // ---------------------------------------------------------------------------
  async function postBatch(route, url, body, signal) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (route.kind === 'direct') headers.Authorization = `Bearer ${route.key}`;

    let res;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw networkError(route, url);
    }

    const payload = await res.json().catch(() => null);
    if (!res.ok) throw httpError(route, res.status, payload, url);
    if (!payload) throw new ClassifyError(`${route.name} sent a response that isn't valid JSON.`);
    return payload;
  }

  /** One batch with its own timeout, also cancelled when the whole run is. */
  async function fetchBatch(route, url, body, runSignal) {
    const controller = new AbortController();
    const onRunAbort = () => controller.abort();
    runSignal.addEventListener('abort', onRunAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CONFIG.requestTimeoutMs);

    try {
      return await postBatch(route, url, body, controller.signal);
    } catch (err) {
      if (err && err.name === 'AbortError') {
        if (timedOut) {
          throw new ClassifyError(
            `${route.name} didn't respond within ${CONFIG.requestTimeoutMs / 1000} seconds. Try again, or classify fewer items at once.`,
          );
        }
        throw new ClassifyError('Classification cancelled.', { cancelled: true });
      }
      throw err;
    } finally {
      clearTimeout(timer);
      runSignal.removeEventListener('abort', onRunAbort);
    }
  }

  /** Validate one batch response and shift its indices to the run's positions. */
  function normalizeBatch(payload, expected, offset, nameFor) {
    const data = payload && Array.isArray(payload.data) ? payload.data : null;
    if (!data) throw new ClassifyError('The response contained no classification data.');
    if (data.length !== expected) {
      throw new ClassifyError(`Expected ${plural(expected, 'result')} but received ${data.length}.`);
    }
    return data.map((d, i) => normalizeItem(d, i, offset, nameFor)).sort((a, b) => a.index - b.index);
  }

  /** Embedding vectors from an /embeddings response, in input order. */
  function embeddingsFrom(payload, expected) {
    const data = payload && Array.isArray(payload.data) ? payload.data : null;
    if (!data || data.length !== expected) {
      throw new ClassifyError(`Expected ${plural(expected, 'embedding')} but received ${data ? data.length : 0}.`);
    }
    return [...data]
      .sort((a, b) => (a && Number.isInteger(a.index) ? a.index : 0) - (b && Number.isInteger(b.index) ? b.index : 0))
      .map((d) => {
        if (!d || !Array.isArray(d.embedding) || !d.embedding.length || typeof d.embedding[0] !== 'number') {
          throw new ClassifyError('The embeddings response contained a malformed vector.');
        }
        return d.embedding;
      });
  }

  function chunk(list) {
    const batches = [];
    for (let i = 0; i < list.length; i += CONFIG.batchSize) batches.push(list.slice(i, i + CONFIG.batchSize));
    return batches;
  }

  /** Tracks token usage and the proxy's quota across every request in a run. */
  function createTally(model) {
    const tally = { usage: {}, model, quota: null };
    tally.add = (payload) => {
      tally.usage = addUsage(tally.usage, payload.usage);
      if (typeof payload.model === 'string') tally.model = payload.model;
      if (typeof payload.remaining === 'number') {
        tally.quota = { remaining: payload.remaining, total: typeof payload.limit === 'number' ? payload.limit : CONFIG.proxyDailyQuota };
      }
    };
    return tally;
  }

  /** Score with Jina's /v1/classify endpoint. */
  async function runClassifier({ route, request, signal, step }) {
    const url = endpointFor(route, 'classifier');
    const nameFor = (sent) => request.labels[request.labelPrompts.indexOf(sent)] ?? sent;
    const batches = chunk(request.inputs);
    const tally = createTally(request.model);
    step(0, batches.length);
    let data = [];
    for (let b = 0; b < batches.length; b++) {
      const payload = await fetchBatch(route, url, { model: request.model, input: batches[b], labels: request.labelPrompts }, signal);
      data = data.concat(normalizeBatch(payload, batches[b].length, b * CONFIG.batchSize, nameFor));
      tally.add(payload);
      step(b + 1, batches.length);
    }
    return { data, tally };
  }

  /** Score in the browser from /v1/embeddings: cosine similarity + softmax. */
  async function runEmbeddings({ route, request, signal, step }) {
    const spec = MODELS[request.model];
    if (!spec || !spec.task) {
      throw new ClassifyError(
        `${request.model} isn't available for embedding-based scoring. Choose jina-embeddings-v3 or a v5 text model.`,
      );
    }
    const url = endpointFor(route, 'embeddings');
    const body = (input) => ({ model: request.model, task: spec.task, input });
    const batches = chunk(request.inputs);
    const total = batches.length + 1; // labels first, then each batch of inputs
    const tally = createTally(request.model);

    step(0, total);
    const labelPayload = await fetchBatch(route, url, body(request.labelPrompts), signal);
    const labelVectors = embeddingsFrom(labelPayload, request.labelPrompts.length);
    tally.add(labelPayload);
    step(1, total);

    let data = [];
    for (let b = 0; b < batches.length; b++) {
      const payload = await fetchBatch(route, url, body(batches[b]), signal);
      const vectors = embeddingsFrom(payload, batches[b].length);
      const scored = SCORING.score(vectors, labelVectors, request.labels, CONFIG.embeddingTemperature);
      data = data.concat(scored.map((d, i) => normalizeItem(d, i, b * CONFIG.batchSize)));
      tally.add(payload);
      step(b + 2, total);
    }
    return { data, tally };
  }

  function addUsage(total, usage) {
    if (!usage || typeof usage !== 'object') return total;
    const next = { ...total };
    Object.entries(usage).forEach(([key, value]) => {
      if (typeof value === 'number') next[key] = (next[key] || 0) + value;
    });
    return next;
  }

  async function classify() {
    if (state.isLoading) return;

    const inputs = parseInputs(state.inputsText).items;
    const labels = [...state.labels];
    const model = state.model;

    if (inputs.length === 0) {
      showToast('Add at least one text passage to classify');
      return;
    }
    if (labels.length < 2) {
      showToast('Add at least 2 candidate labels');
      return;
    }

    clearError();
    const route = chooseRoute();
    if (!route) {
      showError(
        new ClassifyError(
          "This page is open as a local file, so there's no proxy to send requests through. Add your Jina API key to classify directly from the browser.",
          { action: 'add-key' },
        ),
      );
      return;
    }

    const labelPrompts = labels.map(promptFor);
    const duplicate = labelPrompts.find((p, i) => labelPrompts.indexOf(p) !== i);
    if (duplicate) {
      showToast(`Two labels would send the same text to the model ("${duplicate}"). Make them different.`);
      return;
    }

    const request = { model, labels, labelPrompts, inputs };
    const choice = state.engine;
    const spec = MODELS[model] || { classifier: true, task: null };
    let engine = choice === 'embeddings' || (choice === 'auto' && !spec.classifier) ? 'embeddings' : 'classifier';

    const controller = new AbortController();
    state.abortController = controller;
    state.isLoading = true;
    state.progress = { done: 0, total: 1 };
    renderClassifyButton();
    renderRouteStatus();
    renderResults();

    const context = {
      route,
      request,
      signal: controller.signal,
      step: (done, total) => {
        state.progress = { done, total };
        renderResults();
      },
    };
    const started = performance.now();
    try {
      let result;
      let fallbackReason = null;
      let activeRoute = route;

      async function executeRun(currRoute) {
        const runContext = { ...context, route: currRoute };
        try {
          return await (engine === 'embeddings' ? runEmbeddings(runContext) : runClassifier(runContext));
        } catch (err) {
          const canFallBack =
            choice === 'auto' && engine === 'classifier' && spec.task && err instanceof ClassifyError && err.endpointMissing;
          if (!canFallBack) throw err;
          fallbackReason = `the classifier endpoint answered HTTP ${err.status}`;
          engine = 'embeddings';
          try {
            return await runEmbeddings(runContext);
          } catch (err2) {
            if (currRoute.kind === 'proxy' && err2 instanceof ClassifyError && err2.endpointMissing) {
              throw new ClassifyError(
                `This host doesn't provide the classifier proxy (${CONFIG.proxyUrl} or ${CONFIG.proxyEmbeddingsUrl}). Add your Jina API key to classify directly from the browser.`,
                { action: 'add-key' },
              );
            }
            throw err2;
          }
        }
      }

      try {
        result = await executeRun(activeRoute);
      } catch (err) {
        // If direct client key was rejected (401), automatically fallback to site demo proxy!
        if (
          activeRoute.kind === 'direct' &&
          (location.protocol === 'http:' || location.protocol === 'https:') &&
          err instanceof ClassifyError &&
          err.status === 401
        ) {
          console.warn('Personal Jina key rejected (401). Falling back to included demo proxy.');
          showToast('Personal key not accepted. Continuing with included demo key...');
          activeRoute = { kind: 'proxy', key: null, name: 'The classifier proxy' };
          result = await executeRun(activeRoute);
        } else {
          throw err;
        }
      }

      const latencyMs = Math.round(performance.now() - started);
      const previous = state.run && state.run.seq ? state.run : null;
      state.run = createRun({
        seq: ++state.liveSeq,
        source: 'live',
        route: activeRoute.kind,
        engine,
        fallbackReason,
        request,
        response: { model: result.tally.model, usage: result.tally.usage, data: result.data },
        latencyMs,
      });
      if (result.tally.quota) state.quota = result.tally.quota;
      state.history = [state.run, ...state.history].slice(0, CONFIG.historySize);
      // The History tab compares the new run with the one it replaced.
      state.compareId = previous ? previous.id : null;
      state.filter = 'all';
      state.expanded = new Set();
      scheduleSave();
      if (isNarrow()) {
        state.mobileView = 'results';
        applyViewMode();
        window.scrollTo(0, 0);
      }
      showToast(
        fallbackReason
          ? `The classifier endpoint wasn't available, so ${plural(inputs.length, 'item')} were scored from embeddings in ${latencyMs}ms`
          : `Classified ${plural(inputs.length, 'item')} in ${latencyMs}ms`,
      );
    } catch (err) {
      if (err instanceof ClassifyError && err.cancelled) showToast('Classification cancelled');
      else showError(err);
    } finally {
      state.isLoading = false;
      state.progress = null;
      state.abortController = null;
      renderMetrics();
      renderRouteStatus();
      renderClassifyButton();
      renderResults();
    }
  }

  function cancelClassify() {
    if (state.abortController) state.abortController.abort();
  }

  // ---------------------------------------------------------------------------
  // Exports
  // ---------------------------------------------------------------------------
  function exportPayload(run) {
    const an = analyze(run);
    const meta = {
      source: run.source,
      route: run.route,
      created_at: run.createdAt,
      latency_ms: run.latencyMs,
      chance_level: an.baseline,
      per_label_scores: an.hasScores,
      engine: run.engine,
    };
    if (run.fallbackReason) meta.fallback_reason = run.fallbackReason;
    if (run.engine === 'embeddings') {
      meta.scoring = {
        method: 'softmax over cosine similarity, computed in the browser',
        temperature: CONFIG.embeddingTemperature,
        task: (MODELS[run.request.model] || {}).task || null,
      };
    }
    if (run.source === 'sample') {
      meta.captured_at = run.capturedAt;
      if (!run.capturedAt) meta.note = 'Illustrative sample: scores were written by hand, not returned by the API.';
    }
    return {
      meta,
      request: { model: run.request.model, labels: [...run.request.labels], input: [...run.request.inputs] },
      response: run.response,
    };
  }

  function buildCSV(run) {
    const an = analyze(run);
    const labelColumns = an.hasScores ? an.labels : [];
    const hasTruth = an.items.some((a) => truthFor(run, a.item));
    const header = [
      'Index',
      'Text',
      'Predicted_Label',
      'Confidence_Score',
      'Score_Percentage',
      'Runner_Up_Label',
      'Runner_Up_Score',
      'Margin',
      'Status',
      'Meets_Min_Score',
      ...labelColumns.map((label) => csvCell(`Score: ${label}`, { text: true })),
      ...(hasTruth ? ['Expected_Label', 'Correct'] : []),
    ].join(',');

    const rows = [...an.items]
      .sort((x, y) => x.item.index - y.item.index)
      .map((a) => {
        const s = itemStatus(a);
        const byLabel = new Map((a.scores || []).map((p) => [p.label, p.score]));
        return [
          a.item.index + 1,
          csvCell(textFor(run, a.item), { text: true }),
          csvCell(a.item.prediction, { text: true }),
          a.item.score.toFixed(4),
          csvCell(formatPct(a.item.score)),
          a.runnerUp ? csvCell(a.runnerUp.label, { text: true }) : '',
          a.runnerUp ? a.runnerUp.score.toFixed(4) : '',
          a.margin != null ? a.margin.toFixed(4) : '',
          s.unknown ? 'unknown' : s.close ? 'close_call' : 'clear',
          state.minScore > 0 ? (s.below ? 'no' : 'yes') : '',
          ...labelColumns.map((label) => (byLabel.has(label) ? byLabel.get(label).toFixed(4) : '')),
          ...(hasTruth
            ? (() => {
                const truth = truthFor(run, a.item);
                return truth ? [csvCell(truth, { text: true }), truth === a.item.prediction ? 'yes' : 'no'] : ['', ''];
              })()
            : []),
        ].join(',');
      });
    // BOM so Excel reads UTF-8 correctly; CRLF per RFC 4180.
    return `\uFEFF${[header, ...rows].join('\r\n')}\r\n`;
  }

  function exportJSON() {
    if (!state.run) return;
    download(`jina-classification-${timestampForFile()}.json`, JSON.stringify(exportPayload(state.run), null, 2), 'application/json');
    showToast('Downloaded JSON');
  }

  function exportCSV() {
    if (!state.run) return;
    download(`jina-classification-${timestampForFile()}.csv`, buildCSV(state.run), 'text/csv;charset=utf-8');
    showToast('Downloaded CSV');
  }

  function copyAll() {
    const run = state.run;
    if (!run) return;
    const lines = [...run.response.data]
      .sort((a, b) => a.index - b.index)
      .map((item) => `[${item.prediction}] (${formatPct(item.score)}): ${textFor(run, item)}`);
    copyText(lines.join('\n\n'), 'Copied all results');
  }

  // ---------------------------------------------------------------------------
  // Editor actions
  // ---------------------------------------------------------------------------
  function addLabel(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return;
    el.newLabelInput.value = '';
    const existing = state.labels.find((l) => l.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      showToast(`"${existing}" is already a label`);
      return;
    }
    state.labels.push(trimmed);
    renderLabels();
    renderMetrics();
    renderStale();
    scheduleSave();
  }

  function removeLabel(label) {
    if (state.labels.length <= 2) {
      showToast('Keep at least 2 candidate labels');
      return;
    }
    state.labels = state.labels.filter((l) => l !== label);
    delete state.labelDescriptions[label];
    renderLabels();
    renderMetrics();
    renderStale();
    scheduleSave();
  }

  function selectPreset(presetId) {
    const preset = SAMPLES.find((s) => s.id === presetId);
    if (!preset || state.isLoading) return;
    state.activePreset = preset.id;
    state.labels = [...preset.labels];
    state.labelDescriptions = {};
    state.inputsText = preset.inputs.join('\n\n');
    el.inputsTextarea.value = state.inputsText;
    state.run = createSampleRun(preset);
    state.filter = 'all';
    state.expanded = new Set();
    resetColors(preset.labels);
    clearError();
    renderAll();
    scheduleSave();
    showToast(`Loaded ${preset.label}`);
  }

  function toggleAdvanced() {
    const expanded = el.advancedToggle.getAttribute('aria-expanded') === 'true';
    el.advancedToggle.setAttribute('aria-expanded', String(!expanded));
    el.advancedBody.classList.toggle('hidden', expanded);
  }

  // ---------------------------------------------------------------------------
  // Import (CSV, TSV, JSON, JSONL, plain text)
  // ---------------------------------------------------------------------------

  const TEXT_COLUMN = /^(text|message|content|body|comment|review|ticket|description|query|utterance|input|sentence|prompt|title)$/i;
  const LABEL_COLUMN = /^(label|labels|category|class|intent|expected|expected_label|topic|tag|sentiment|ground_?truth|target|y)$/i;

  /** Build a table description from parsed rows. */
  function makeTable(name, format, columns, rows) {
    const sample = rows.slice(0, 50);
    const avgLength = (i) => sample.reduce((sum, r) => sum + cellText(r[i]).length, 0) / Math.max(1, sample.length);
    let textColumn = columns.findIndex((c) => TEXT_COLUMN.test(c.trim()));
    if (textColumn === -1) {
      textColumn = columns.reduce((best, _, i) => (avgLength(i) > avgLength(best) ? i : best), 0);
    }
    const labelColumn = columns.findIndex((c, i) => i !== textColumn && LABEL_COLUMN.test(c.trim()));
    return { name, format, columns, rows, textColumn, labelColumn };
  }

  let pendingImport = null; // { table, csvText?, delimiter? } while the dialog is open

  function tableFromCsv(name, text, hasHeader) {
    const delimiter = detectDelimiter(text, name);
    const parsed = parseDelimited(text.replace(/^\uFEFF/, ''), delimiter);
    if (!parsed.length) throw new Error('The file has no rows.');
    const width = Math.max(...parsed.map((r) => r.length));
    const header = hasHeader ? parsed[0] : [];
    const columns = Array.from({ length: width }, (_, i) => (header[i] && header[i].trim()) || `Column ${i + 1}`);
    const rows = (hasHeader ? parsed.slice(1) : parsed).map((r) => columns.map((_, i) => r[i] ?? ''));
    return { ...makeTable(name, 'csv', columns, rows), hasHeader };
  }

  function tableFromObjects(name, format, objects) {
    const columns = [];
    objects.forEach((o) => Object.keys(o).forEach((k) => columns.includes(k) || columns.push(k)));
    const rows = objects.map((o) => columns.map((k) => o[k]));
    return { ...makeTable(name, format, columns, rows), objects };
  }

  /** Plain text, or a JSON/JSONL list of strings, goes straight into the editor. */
  function loadPlainItems(name, items) {
    const texts = items.map(normalizeImportedText).filter(Boolean).slice(0, CONFIG.maxImportRows);
    if (!texts.length) throw new Error('No text found in the file.');
    state.inputsText = texts.join('\n\n');
    el.inputsTextarea.value = state.inputsText;
    state.importSource = null;
    renderAll();
    scheduleSave();
    showToast(`Imported ${plural(texts.length, 'item')} from ${name}. Classify to score them.`);
  }

  async function handleImportFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      showToast('That file is over 20 MB. Split it into smaller files.');
      return;
    }
    try {
      const text = await file.text();
      const name = file.name || 'file';
      if (/\.(csv|tsv)$/i.test(name)) {
        pendingImport = { csvText: text, name };
        openImportDialog(tableFromCsv(name, text, true));
      } else if (/\.(jsonl|ndjson)$/i.test(name)) {
        const lines = text.split(/\r?\n/).filter((l) => l.trim());
        const values = lines.map((line, i) => {
          try {
            return JSON.parse(line);
          } catch {
            throw new Error(`Line ${i + 1} isn’t valid JSON.`);
          }
        });
        importValues(name, 'jsonl', values);
      } else if (/\.json$/i.test(name)) {
        let data = JSON.parse(text);
        if (!Array.isArray(data) && data && typeof data === 'object') {
          data = Object.values(data).find((v) => Array.isArray(v)) || null;
        }
        if (!Array.isArray(data)) throw new Error('Expected a JSON array of strings or objects.');
        importValues(name, 'json', data);
      } else {
        const { items } = parseInputs(text);
        loadPlainItems(name, items);
      }
    } catch (err) {
      showToast(`Couldn’t import ${file.name}: ${err.message || err}`);
    } finally {
      el.importFile.value = '';
    }
  }

  function importValues(name, format, values) {
    if (values.every((v) => typeof v === 'string')) return loadPlainItems(name, values);
    const objects = values.filter((v) => v && typeof v === 'object' && !Array.isArray(v));
    if (!objects.length) throw new Error('Expected strings or objects.');
    pendingImport = { name };
    openImportDialog(tableFromObjects(name, format, objects));
  }

  function openImportDialog(table) {
    pendingImport.table = table;
    el.importTitle.textContent = `Import ${table.name}`;
    el.importHeaderRow.classList.toggle('hidden', table.format !== 'csv');
    el.importHasHeader.checked = table.format !== 'csv' || table.hasHeader;
    renderImportDialog();
    if (!el.importDialog.open) el.importDialog.showModal();
  }

  function importSelection() {
    const t = pendingImport.table;
    const textColumn = Number(el.importTextColumn.value);
    const labelColumn = el.importLabelColumn.value === '' ? -1 : Number(el.importLabelColumn.value);
    const items = [];
    t.rows.forEach((row, rowIndex) => {
      const text = normalizeImportedText(cellText(row[textColumn]));
      if (!text) return;
      items.push({ rowIndex, text, label: labelColumn >= 0 ? cellText(row[labelColumn]).trim() : '' });
    });
    return { t, textColumn, labelColumn, items: items.slice(0, CONFIG.maxImportRows), truncated: items.length > CONFIG.maxImportRows };
  }

  function renderImportDialog() {
    const t = pendingImport.table;
    const option = (value, label, selected) => h('option', { value, selected }, label);
    const current = (sel, fallback) =>
      sel.options.length && sel.dataset.table === t.name + t.columns.join() ? sel.value : String(fallback);
    const textValue = current(el.importTextColumn, t.textColumn);
    const labelValue = current(el.importLabelColumn, t.labelColumn >= 0 ? t.labelColumn : '');
    setChildren(el.importTextColumn, ...t.columns.map((c, i) => option(String(i), c, String(i) === textValue)));
    setChildren(
      el.importLabelColumn,
      option('', 'None', labelValue === ''),
      ...t.columns.map((c, i) => option(String(i), c, String(i) === labelValue)),
    );
    el.importTextColumn.dataset.table = el.importLabelColumn.dataset.table = t.name + t.columns.join();

    const sel = importSelection();
    const distinct = [...new Set(sel.items.map((x) => x.label).filter(Boolean))];
    el.importUseLabelsRow.classList.toggle('hidden', sel.labelColumn < 0);
    if (sel.labelColumn >= 0) {
      el.importUseLabelsText.textContent = `Use the ${plural(distinct.length, 'distinct value')} in this column as the candidate labels`;
      el.importUseLabels.disabled = distinct.length < 2 || distinct.length > 256;
      if (el.importUseLabels.disabled) el.importUseLabels.checked = false;
    }

    el.importSummary.textContent =
      `${plural(t.rows.length, 'row')}, ${plural(sel.items.length, 'with text', 'with text')}` +
      (sel.truncated ? ` (only the first ${CONFIG.maxImportRows.toLocaleString()} will be imported)` : '') +
      (sel.labelColumn >= 0 ? `. ${sel.items.filter((x) => x.label).length} have an expected label.` : '.');
    setChildren(
      el.importPreview,
      h(
        'table',
        { class: 'csv-table' },
        h(
          'thead',
          null,
          h('tr', null, h('th', { scope: 'col' }, 'Text'), sel.labelColumn >= 0 ? h('th', { scope: 'col' }, 'Expected label') : null),
        ),
        h(
          'tbody',
          null,
          ...sel.items
            .slice(0, 5)
            .map((x) =>
              h('tr', null, h('td', { class: 'cell-text' }, x.text), sel.labelColumn >= 0 ? h('td', null, x.label || '–') : null),
            ),
        ),
      ),
    );
    el.btnImportConfirm.textContent = `Import ${plural(sel.items.length, 'item')}`;
    el.btnImportConfirm.disabled = !sel.items.length;
  }

  function confirmImport() {
    const sel = importSelection();
    const { t } = sel;
    state.inputsText = sel.items.map((x) => x.text).join('\n\n');
    el.inputsTextarea.value = state.inputsText;
    sel.items.forEach((x) => {
      if (x.label) state.truth.set(x.text, x.label);
    });
    if (sel.labelColumn >= 0 && el.importUseLabels.checked && !el.importUseLabels.disabled) {
      state.labels = cleanLabels(sel.items.map((x) => x.label));
      state.labelDescriptions = {};
    }
    state.importSource = {
      name: t.name,
      format: t.format,
      columns: t.columns,
      rows: t.rows,
      objects: t.objects || null,
      hasHeader: t.hasHeader !== false,
      rowTexts: t.rows.map((row) => normalizeImportedText(cellText(row[sel.textColumn]))),
    };
    el.importDialog.close();
    pendingImport = null;
    renderAll();
    scheduleSave();
    const truthCount = sel.items.filter((x) => x.label).length;
    showToast(
      `Imported ${plural(sel.items.length, 'item')}${truthCount ? ` with ${truthCount} expected labels` : ''}. Classify to score them.`,
    );
  }

  /** Export the imported file with result columns added, in its own format. */
  function exportWithColumns() {
    const src = state.importSource;
    const run = state.run;
    if (!src || !run) return;
    const an = analyze(run);
    const queues = new Map();
    an.items
      .slice()
      .sort((x, y) => x.item.index - y.item.index)
      .forEach((a) => {
        const text = textFor(run, a.item);
        if (!queues.has(text)) queues.set(text, []);
        queues.get(text).push(a);
      });
    let matched = 0;
    const resultFor = (text) => {
      const q = queues.get(text);
      const a = q && q.length ? q.shift() : null;
      if (a) matched++;
      return a;
    };
    const base = src.name.replace(/\.[^.]+$/, '');

    if (src.format === 'csv') {
      const extra = ['Predicted_Label', 'Score', 'Runner_Up_Label', 'Runner_Up_Score', 'Margin', 'Status', 'Expected_Label', 'Correct'];
      const lines = [];
      if (src.hasHeader) lines.push([...src.columns, ...extra].map((c) => csvCell(c, { text: true })).join(','));
      src.rows.forEach((row, i) => {
        const a = src.rowTexts[i] ? resultFor(src.rowTexts[i]) : null;
        const truth = src.rowTexts[i] ? state.truth.get(src.rowTexts[i]) : null;
        const s = a ? itemStatus(a) : null;
        lines.push(
          [
            ...row.map((v) => csvCell(cellText(v), { text: true })),
            a ? csvCell(a.item.prediction, { text: true }) : '',
            a ? a.item.score.toFixed(4) : '',
            a && a.runnerUp ? csvCell(a.runnerUp.label, { text: true }) : '',
            a && a.runnerUp ? a.runnerUp.score.toFixed(4) : '',
            a && a.margin != null ? a.margin.toFixed(4) : '',
            s ? (s.unknown ? 'unknown' : s.close ? 'close_call' : 'clear') : '',
            truth ? csvCell(truth, { text: true }) : '',
            truth && a ? (truth === a.item.prediction ? 'yes' : 'no') : '',
          ].join(','),
        );
      });
      download(`${base}-classified.csv`, `\uFEFF${lines.join('\r\n')}\r\n`, 'text/csv;charset=utf-8');
    } else {
      const lines = src.objects.map((obj, i) => {
        const a = src.rowTexts[i] ? resultFor(src.rowTexts[i]) : null;
        const s = a ? itemStatus(a) : null;
        return JSON.stringify({
          ...obj,
          classification: a
            ? {
                label: a.item.prediction,
                score: a.item.score,
                runner_up: a.runnerUp ? a.runnerUp.label : null,
                runner_up_score: a.runnerUp ? a.runnerUp.score : null,
                status: s.unknown ? 'unknown' : s.close ? 'close_call' : 'clear',
                scores: a.scores ? Object.fromEntries(a.scores.map((p) => [p.label, p.score])) : null,
              }
            : null,
        });
      });
      download(`${base}-classified.jsonl`, `${lines.join('\n')}\n`, 'application/x-ndjson');
    }
    const missing = src.rows.length - matched;
    showToast(missing ? `Downloaded. ${plural(missing, 'row')} had no result in this run.` : 'Downloaded with your original columns');
  }

  // ---------------------------------------------------------------------------
  // Code snippets
  // ---------------------------------------------------------------------------
  const SNIPPET_ITEMS = 10;

  function snippetRequest() {
    const items = parseInputs(state.inputsText).items;
    const descriptions = sanitizeDescriptions(state.labelDescriptions, state.labels);
    return {
      model: state.model,
      labels: [...state.labels],
      descriptions,
      texts: items.slice(0, SNIPPET_ITEMS),
      omitted: Math.max(0, items.length - SNIPPET_ITEMS),
      task: (MODELS[state.model] || {}).task || 'classification',
    };
  }

  const pretty = (value, indent = 0) =>
    JSON.stringify(value, null, 4)
      .split('\n')
      .map((line, i) => (i ? ' '.repeat(indent) + line : line))
      .join('\n');

  function buildSnippet(lang, method, r) {
    const hasDesc = Object.keys(r.descriptions).length > 0;
    const prompts = r.labels.map((l) => r.descriptions[l] || l);
    const more = (comment) => (r.omitted ? `${comment} …and ${r.omitted} more items from the editor\n` : '');

    if (lang === 'curl') {
      if (method === 'classifier') {
        return `curl https://api.jina.ai/v1/classify \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $JINA_API_KEY" \\
  -d @- <<'JSON_BODY'
${pretty({ model: r.model, input: r.texts, labels: prompts })}
JSON_BODY
${more('#')}`;
      }
      return `# 1. Embed the labels
curl https://api.jina.ai/v1/embeddings \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $JINA_API_KEY" \\
  -d @- <<'JSON_BODY'
${pretty({ model: r.model, task: r.task, input: prompts })}
JSON_BODY

# 2. Embed the texts
curl https://api.jina.ai/v1/embeddings \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer $JINA_API_KEY" \\
  -d @- <<'JSON_BODY'
${pretty({ model: r.model, task: r.task, input: r.texts })}
JSON_BODY

# 3. Score: for each text, the cosine similarity with each label,
#    then softmax across labels (temperature ${CONFIG.embeddingTemperature}).
${more('#')}`;
    }

    if (lang === 'python') {
      const head = `${method === 'embeddings' ? 'import math\n' : ''}import os

import requests

MODEL = ${JSON.stringify(r.model)}
LABELS = ${pretty(r.labels)}
${hasDesc ? `# Sent to the model instead of the short label name\nDESCRIPTIONS = ${pretty(r.descriptions)}\n` : ''}TEXTS = ${pretty(r.texts)}
${more('#')}HEADERS = {"Authorization": f"Bearer {os.environ['JINA_API_KEY']}"}
PROMPTS = [${hasDesc ? 'DESCRIPTIONS.get(label, label)' : 'label'} for label in LABELS]
`;
      if (method === 'classifier') {
        return `${head}
response = requests.post(
    "https://api.jina.ai/v1/classify",
    headers=HEADERS,
    json={"model": MODEL, "input": TEXTS, "labels": PROMPTS},
    timeout=30,
)
response.raise_for_status()
name_for = dict(zip(PROMPTS, LABELS))

for item in response.json()["data"]:
    label = name_for.get(item["prediction"], item["prediction"])
    print(f"{label:<24} {item['score']:.1%}  {TEXTS[item['index']][:60]}")
`;
      }
      return `${head}

def embed(texts):
    response = requests.post(
        "https://api.jina.ai/v1/embeddings",
        headers=HEADERS,
        json={"model": MODEL, "task": ${JSON.stringify(r.task)}, "input": texts},
        timeout=30,
    )
    response.raise_for_status()
    return [d["embedding"] for d in sorted(response.json()["data"], key=lambda d: d["index"])]


def cosine(a, b):
    dot = sum(x * y for x, y in zip(a, b))
    return dot / math.sqrt(sum(x * x for x in a) * sum(y * y for y in b))


label_vectors = embed(PROMPTS)
for text, vector in zip(TEXTS, embed(TEXTS)):
    sims = [cosine(vector, lv) for lv in label_vectors]
    exps = [math.exp(s - max(sims)) for s in sims]  # softmax, temperature ${CONFIG.embeddingTemperature}
    scores = [e / sum(exps) for e in exps]
    best = max(range(len(LABELS)), key=scores.__getitem__)
    print(f"{LABELS[best]:<24} {scores[best]:.1%}  {text[:60]}")
`;
    }

    // JavaScript (Node 18+ or a browser)
    const head = `const MODEL = ${JSON.stringify(r.model)};
const LABELS = ${pretty(r.labels)};
${hasDesc ? `// Sent to the model instead of the short label name\nconst DESCRIPTIONS = ${pretty(r.descriptions)};\n` : ''}const TEXTS = ${pretty(r.texts)};
${more('//')}const HEADERS = {
  'Content-Type': 'application/json',
  Authorization: \`Bearer \${process.env.JINA_API_KEY}\`,
};
const PROMPTS = LABELS.map((label) => ${hasDesc ? 'DESCRIPTIONS[label] ?? label' : 'label'});
`;
    if (method === 'classifier') {
      return `${head}
const response = await fetch('https://api.jina.ai/v1/classify', {
  method: 'POST',
  headers: HEADERS,
  body: JSON.stringify({ model: MODEL, input: TEXTS, labels: PROMPTS }),
});
if (!response.ok) throw new Error(\`HTTP \${response.status}\`);
const { data } = await response.json();

for (const item of data) {
  const label = LABELS[PROMPTS.indexOf(item.prediction)] ?? item.prediction;
  console.log(label.padEnd(24), (item.score * 100).toFixed(1) + '%', TEXTS[item.index].slice(0, 60));
}
`;
    }
    return `${head}
async function embed(input) {
  const response = await fetch('https://api.jina.ai/v1/embeddings', {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ model: MODEL, task: ${JSON.stringify(r.task)}, input }),
  });
  if (!response.ok) throw new Error(\`HTTP \${response.status}\`);
  const { data } = await response.json();
  return data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

const cosine = (a, b) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / Math.sqrt(na * nb);
};

const labelVectors = await embed(PROMPTS);
const textVectors = await embed(TEXTS);
textVectors.forEach((vector, i) => {
  const sims = labelVectors.map((lv) => cosine(vector, lv));
  const max = Math.max(...sims);
  const exps = sims.map((s) => Math.exp(s - max)); // softmax, temperature ${CONFIG.embeddingTemperature}
  const sum = exps.reduce((a, b) => a + b, 0);
  const best = exps.indexOf(Math.max(...exps));
  console.log(LABELS[best].padEnd(24), ((exps[best] / sum) * 100).toFixed(1) + '%', TEXTS[i].slice(0, 60));
});
`;
  }

  let codeLang = 'python';

  function renderCodeDialog() {
    const spec = MODELS[state.model] || {};
    Array.from(el.codeMethod.options).forEach((o) => {
      o.disabled = o.value === 'classifier' ? !spec.classifier : !spec.task;
    });
    if (el.codeMethod.selectedOptions[0] && el.codeMethod.selectedOptions[0].disabled) {
      el.codeMethod.value = spec.classifier ? 'classifier' : 'embeddings';
    }
    el.codeTabs.forEach((b) => {
      const active = b.dataset.lang === codeLang;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    const r = snippetRequest();
    el.codeOutput.textContent = r.texts.length
      ? buildSnippet(codeLang, el.codeMethod.value, r)
      : '# Add some text to classify first: the snippet uses your current text and labels.';
    el.codeNote.textContent = `Uses your current ${plural(r.labels.length, 'label')} and ${
      r.omitted ? `the first ${SNIPPET_ITEMS} of ${r.texts.length + r.omitted} items` : plural(r.texts.length, 'item')
    }. Your API key isn’t included: set JINA_API_KEY in your environment.`;
  }

  function openCodeDialog() {
    el.codeMethod.value = state.engine === 'embeddings' ? 'embeddings' : 'classifier';
    renderCodeDialog();
    el.codeDialog.showModal();
  }

  // ---------------------------------------------------------------------------
  // Saved work (this browser) and share links
  // ---------------------------------------------------------------------------
  let saveTimer = null;
  let saveWarned = false;

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveSession, 400);
  }

  function saveSession() {
    clearTimeout(saveTimer);
    saveTimer = null;
    const base = {
      v: 1,
      savedAt: new Date().toISOString(),
      inputsText: state.inputsText,
      labels: state.labels,
      labelDescriptions: state.labelDescriptions,
      activePreset: state.activePreset,
      truth: [...state.truth].slice(-CONFIG.maxImportRows),
      liveSeq: state.liveSeq,
      shownRunId: state.run && state.run.seq ? state.run.id : null,
      compareId: state.compareId,
    };
    // Runs are the bulky part: if storage is full, keep fewer of them.
    for (let keep = Math.min(CONFIG.historySaved, state.history.length); keep >= 0; keep--) {
      try {
        localStorage.setItem(
          CONFIG.storageKeys.session,
          JSON.stringify({ ...base, history: state.history.slice(0, keep).map(serializeRun) }),
        );
        return;
      } catch {}
    }
    if (!saveWarned) {
      saveWarned = true;
      showToast('Couldn’t save your work in this browser: storage is full or blocked');
    }
  }

  /** Returns true if saved work was found and applied. */
  function restoreSession() {
    let data = null;
    try {
      data = JSON.parse(localStorage.getItem(CONFIG.storageKeys.session) || 'null');
    } catch {
      data = null;
    }
    if (!data || data.v !== 1) return false;

    if (typeof data.inputsText === 'string') state.inputsText = data.inputsText;
    const labels = cleanLabels(data.labels);
    if (labels.length >= 2) state.labels = labels;
    state.labelDescriptions = sanitizeDescriptions(data.labelDescriptions, state.labels);
    if (typeof data.activePreset === 'string') state.activePreset = data.activePreset;
    if (Array.isArray(data.truth)) {
      state.truth = new Map(data.truth.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string'));
    }
    state.history = (Array.isArray(data.history) ? data.history : []).map(reviveRun).filter(Boolean).slice(0, CONFIG.historySize);
    state.liveSeq = Math.max(Number(data.liveSeq) || 0, ...state.history.map((r) => r.seq || 0));
    state.run = state.history.find((r) => r.id === data.shownRunId) || state.history[0] || null;
    state.compareId = state.history.some((r) => r.id === data.compareId) ? data.compareId : null;
    return true;
  }

  function clearSavedWork() {
    if (
      !window.confirm('Clear the text, labels, expected labels and run history saved in this browser? Your API key and settings are kept.')
    )
      return;
    clearTimeout(saveTimer);
    try {
      localStorage.removeItem(CONFIG.storageKeys.session);
    } catch {}
    window.removeEventListener('pagehide', flushSave);
    location.reload();
  }

  function flushSave() {
    if (saveTimer) saveSession();
  }

  /** The link carries labels and descriptions only, never the text being classified. */
  function shareLabelsLink() {
    const d = sanitizeDescriptions(state.labelDescriptions, state.labels);
    const url = `${location.href.split('#')[0]}#labels=${toBase64Url(JSON.stringify({ v: 1, labels: state.labels, d }))}`;
    copyText(
      url,
      url.length > 6000
        ? 'Link copied. It’s long, so some apps may cut it off'
        : 'Link copied. It holds your labels and descriptions, not your text',
    );
  }

  function applySharedLink() {
    const match = location.hash.match(/(?:^#|&)labels=([A-Za-z0-9_-]+)/);
    if (!match) return;
    try {
      const data = JSON.parse(fromBase64Url(match[1]));
      const labels = cleanLabels(data.labels);
      if (labels.length < 2) throw new Error('Too few labels');
      state.labels = labels;
      state.labelDescriptions = sanitizeDescriptions(data.d, labels);
      showToast(`Loaded ${plural(labels.length, 'label')} from a shared link`);
      scheduleSave();
    } catch {
      showToast('That share link couldn’t be read');
    }
    window.history.replaceState(null, '', location.href.split('#')[0]);
  }

  // ---------------------------------------------------------------------------
  // Layout: resizer and view switcher
  // ---------------------------------------------------------------------------
  function applySplit(ratio, { persist = true } = {}) {
    state.splitRatio = Math.round(Math.min(80, Math.max(20, ratio)));
    el.panelInput.style.width = `${state.splitRatio}%`;
    el.resizer.setAttribute('aria-valuenow', String(state.splitRatio));
    el.resizer.setAttribute('aria-valuetext', `Input panel ${state.splitRatio}% of the width`);
    if (!persist) return;
    try {
      localStorage.setItem(CONFIG.storageKeys.split, String(state.splitRatio));
    } catch {}
  }

  function initResizer() {
    el.resizer.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      el.resizer.classList.add('is-dragging');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEvt) => {
        const rect = el.workspace.getBoundingClientRect();
        applySplit(((moveEvt.clientX - rect.left) / rect.width) * 100);
      };
      const onPointerUp = () => {
        el.resizer.classList.remove('is-dragging');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    });

    el.resizer.addEventListener('dblclick', () => applySplit(42));

    // Keyboard: arrows move 2% (Shift: 10%), Home/End go to the limits, Enter resets.
    el.resizer.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 2;
      const moves = {
        ArrowLeft: state.splitRatio - step,
        ArrowRight: state.splitRatio + step,
        Home: 20,
        End: 80,
        Enter: 42,
      };
      if (!(e.key in moves)) return;
      e.preventDefault();
      applySplit(moves[e.key]);
    });
  }

  const narrowQuery = window.matchMedia('(max-width: 768px)');
  const isNarrow = () => narrowQuery.matches;

  /** The view actually on screen: phones only ever show one panel. */
  function effectiveView() {
    return isNarrow() ? state.mobileView : state.viewMode;
  }

  function setViewMode(mode) {
    if (isNarrow()) state.mobileView = mode === 'results' ? 'results' : 'input';
    else state.viewMode = mode;
    applyViewMode();
  }

  function applyViewMode() {
    const mode = effectiveView();
    el.viewButtons.forEach((btn) => {
      const active = btn.dataset.view === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    // Clear widths left over from the previous mode before applying this one.
    el.panelInput.style.width = '';
    el.panelOutput.style.width = '';

    el.panelInput.classList.toggle('hidden', mode === 'results');
    el.panelOutput.classList.toggle('hidden', mode === 'input');
    el.resizer.classList.toggle('hidden', mode !== 'split');

    if (mode === 'split') applySplit(state.splitRatio, { persist: false });
    else if (mode === 'input') el.panelInput.style.width = '100%';
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  function selectTab(tab, { focus = false } = {}) {
    state.activeTab = tab;
    el.tabButtons.forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
      if (active && focus) b.focus();
    });
    renderResults();
  }

  /** Arrow keys move between tabs (wrapping); Home and End jump to the ends. */
  function onTabKeydown(e) {
    const tabs = el.tabButtons;
    const current = tabs.findIndex((b) => b.dataset.tab === state.activeTab);
    const targets = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 };
    if (!(e.key in targets)) return;
    e.preventDefault();
    const next = tabs[(targets[e.key] + tabs.length) % tabs.length];
    selectTab(next.dataset.tab, { focus: true });
  }

  function initEvents() {
    el.viewButtons.forEach((btn) => btn.addEventListener('click', () => setViewMode(btn.dataset.view)));

    el.btnPrivacy.addEventListener('click', () => el.privacyModal.showModal());
    el.btnClosePrivacy.addEventListener('click', () => el.privacyModal.close());
    // A click on the dialog element itself (not its content) is a click on the backdrop.
    [el.privacyModal, el.importDialog, el.codeDialog].forEach((dialog) =>
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) dialog.close();
      }),
    );

    el.btnPasteInputs.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text) {
          showToast('The clipboard is empty');
          return;
        }
        // Insert at the cursor (replacing any selection), like a normal paste.
        const area = el.inputsTextarea;
        const start = area.selectionStart ?? area.value.length;
        const end = area.selectionEnd ?? start;
        area.setRangeText(text, start, end, 'end');
        area.focus();
        state.inputsText = area.value;
        renderMetrics();
        renderStale();
        scheduleSave();
        showToast('Pasted from clipboard');
      } catch {
        showToast('Paste failed: the browser blocked clipboard access');
      }
    });

    el.presetSelect.addEventListener('change', (e) => selectPreset(e.target.value));

    el.btnClearInputs.addEventListener('click', () => {
      state.inputsText = '';
      el.inputsTextarea.value = '';
      renderMetrics();
      renderStale();
      scheduleSave();
      showToast('Cleared inputs');
    });

    el.inputsTextarea.addEventListener('input', (e) => {
      state.inputsText = e.target.value;
      renderMetrics();
      renderStale();
      scheduleSave();
    });

    el.btnAddLabel.addEventListener('click', () => addLabel(el.newLabelInput.value));
    el.newLabelInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addLabel(el.newLabelInput.value);
      }
    });

    el.advancedToggle.addEventListener('click', toggleAdvanced);

    el.engineSelect.addEventListener('change', (e) => {
      state.engine = e.target.value;
      renderSettings();
      saveSetting(CONFIG.storageKeys.engine, state.engine);
      saveSetting(CONFIG.storageKeys.model, state.model);
    });
    el.modelSelect.addEventListener('change', (e) => {
      state.model = e.target.value;
      renderSettings();
      renderStale();
      saveSetting(CONFIG.storageKeys.model, state.model);
    });

    el.apiKeyInput.addEventListener('input', (e) => {
      state.apiKey = cleanApiKey(e.target.value);
      try {
        if (state.apiKey) localStorage.setItem(CONFIG.storageKeys.apiKey, state.apiKey);
        else localStorage.removeItem(CONFIG.storageKeys.apiKey);
      } catch {}
      renderRouteStatus();
    });

    if (el.btnClearKey) {
      el.btnClearKey.addEventListener('click', () => {
        state.apiKey = '';
        el.apiKeyInput.value = '';
        try {
          localStorage.removeItem(CONFIG.storageKeys.apiKey);
        } catch {}
        renderRouteStatus();
        showToast('Switched to included demo key');
      });
    }

    el.btnClassify.addEventListener('click', () => (state.isLoading ? cancelClassify() : classify()));

    el.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => selectTab(btn.dataset.tab));
      btn.addEventListener('keydown', onTabKeydown);
    });

    el.filterSelect.addEventListener('change', (e) => {
      state.filter = e.target.value;
      renderResults();
    });

    el.densityButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.density = btn.dataset.density;
        renderResults();
      });
    });

    el.minScoreInput.addEventListener('input', (e) => {
      state.minScore = Number(e.target.value) / 100;
      renderResults();
    });

    el.closeWithinSelect.addEventListener('change', (e) => {
      state.closeWithin = Number(e.target.value);
      renderResults();
    });

    // Item actions (event delegation: items are re-rendered often)
    el.cardsView.addEventListener('click', (e) => {
      const button = e.target.closest('[data-action]');
      const node = e.target.closest('[data-index]');
      if (!button || !node || !state.run) return;
      const index = Number(node.dataset.index);
      if (button.dataset.action === 'toggle-scores') {
        if (state.expanded.has(index)) state.expanded.delete(index);
        else state.expanded.add(index);
        rerenderItem(index, 'toggle-scores');
      } else if (button.dataset.action === 'copy') {
        const a = analyze(state.run).items.find((x) => x.item.index === index);
        if (a) copyText(`[${a.item.prediction}] (${formatPct(a.item.score)})\n${textFor(state.run, a.item)}`, 'Copied item');
      }
    });

    el.btnStaleRerun.addEventListener('click', () => classify());

    el.btnToggleDescriptions.addEventListener('click', () => {
      const open = el.btnToggleDescriptions.getAttribute('aria-expanded') !== 'true';
      el.btnToggleDescriptions.setAttribute('aria-expanded', String(open));
      el.descriptionsPanel.classList.toggle('hidden', !open);
    });
    el.descriptionRows.addEventListener('input', (e) => {
      const label = e.target.dataset.label;
      if (!label) return;
      const value = e.target.value.trim();
      if (value) state.labelDescriptions[label] = value;
      else delete state.labelDescriptions[label];
      markChip(label);
      renderStale();
      scheduleSave();
    });
    el.btnShareLabels.addEventListener('click', shareLabelsLink);

    // Import
    el.btnImport.addEventListener('click', () => el.importFile.click());
    el.importFile.addEventListener('change', () => handleImportFile(el.importFile.files[0]));
    el.inputsTextarea.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        el.inputsTextarea.classList.add('is-drop-target');
      }
    });
    el.inputsTextarea.addEventListener('dragleave', () => el.inputsTextarea.classList.remove('is-drop-target'));
    el.inputsTextarea.addEventListener('drop', (e) => {
      el.inputsTextarea.classList.remove('is-drop-target');
      if (e.dataTransfer && e.dataTransfer.files.length) {
        e.preventDefault();
        handleImportFile(e.dataTransfer.files[0]);
      }
    });
    el.importHasHeader.addEventListener('change', () => {
      if (!pendingImport || !pendingImport.csvText) return;
      pendingImport.table = tableFromCsv(pendingImport.name, pendingImport.csvText, el.importHasHeader.checked);
      renderImportDialog();
    });
    [el.importTextColumn, el.importLabelColumn].forEach((sel) => sel.addEventListener('change', renderImportDialog));
    el.btnImportConfirm.addEventListener('click', confirmImport);
    el.btnImportCancel.addEventListener('click', () => el.importDialog.close());
    el.importDialog.addEventListener('close', () => {
      pendingImport = null;
    });
    el.btnExportColumns.addEventListener('click', exportWithColumns);

    // Code
    el.btnCode.addEventListener('click', openCodeDialog);
    el.codeMethod.addEventListener('change', renderCodeDialog);
    el.codeTabs.forEach((b) =>
      b.addEventListener('click', () => {
        codeLang = b.dataset.lang;
        renderCodeDialog();
      }),
    );
    el.btnCodeCopy.addEventListener('click', () => copyText(el.codeOutput.textContent, 'Copied code'));
    el.btnCodeClose.addEventListener('click', () => el.codeDialog.close());
    el.btnClearSaved.addEventListener('click', clearSavedWork);
    window.addEventListener('pagehide', flushSave);

    // Expected label set on an item
    el.cardsView.addEventListener('change', (e) => {
      const select = e.target.closest('select[data-action="set-truth"]');
      const node = e.target.closest('[data-index]');
      if (!select || !node || !state.run) return;
      const index = Number(node.dataset.index);
      const item = state.run.response.data.find((d) => d.index === index);
      const text = textFor(state.run, item);
      if (select.value) state.truth.set(text, select.value);
      else state.truth.delete(text);
      renderResults();
      const again = el.cardsView.querySelector(`[data-index="${index}"] select[data-action="set-truth"]`);
      if (again) again.focus();
      scheduleSave();
    });

    el.evaluateView.addEventListener('click', (e) => {
      const button = e.target.closest('[data-eval-action]');
      if (!button || !state.run) return;
      if (button.dataset.evalAction === 'mistakes') {
        state.filter = 'review:wrong';
        selectTab('cards');
      } else if (button.dataset.evalAction === 'clear') {
        state.run.request.inputs.forEach((text) => state.truth.delete(text));
        renderResults();
        scheduleSave();
        showToast('Cleared expected labels for this run');
      }
    });

    el.historyView.addEventListener('click', (e) => {
      const button = e.target.closest('[data-history-action]');
      if (!button) return;
      const action = button.dataset.historyAction;
      const run = state.history.find((r) => String(r.id) === button.dataset.runId);
      if (action === 'stop-compare') state.compareId = null;
      else if (action === 'compare' && run) state.compareId = state.compareId === run.id ? null : run.id;
      else if (action === 'show' && run) return showRun(run);
      else if (action === 'restore' && run) return loadRunIntoEditor(run);
      renderResults();
      scheduleSave();
    });
    el.sortResultsSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderResults();
    });

    el.btnCopyAll.addEventListener('click', copyAll);
    el.btnExportJson.addEventListener('click', exportJSON);
    el.btnExportCsv.addEventListener('click', exportCSV);

    el.btnDismissError.addEventListener('click', clearError);
    el.btnErrorAction.addEventListener('click', openApiKeySettings);

    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        classify(); // ignored while a run is in flight
      } else if (e.key === 'Escape') {
        if (el.privacyModal.open || el.importDialog.open || el.codeDialog.open) return; // dialogs handle Esc themselves
        if (state.isLoading) cancelClassify();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Init
  // ---------------------------------------------------------------------------
  function init() {
    queryElements();
    if (!el.workspace || !el.inputsTextarea) return;

    try {
      const storedKey = cleanApiKey(localStorage.getItem(CONFIG.storageKeys.apiKey));
      if (storedKey) {
        state.apiKey = storedKey;
        el.apiKeyInput.value = storedKey;
      }
      const storedEngine = localStorage.getItem(CONFIG.storageKeys.engine);
      if (storedEngine && ENGINE_HINTS[storedEngine]) state.engine = storedEngine;
      const storedModel = localStorage.getItem(CONFIG.storageKeys.model);
      if (storedModel && MODELS[storedModel]) state.model = storedModel;
      const storedSplit = parseFloat(localStorage.getItem(CONFIG.storageKeys.split));
      if (!Number.isNaN(storedSplit) && storedSplit >= 20 && storedSplit <= 80) state.splitRatio = storedSplit;
    } catch {}
    applySplit(state.splitRatio, { persist: false });

    const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    el.classifyShortcut.textContent = isMac ? '⌘ Enter' : 'Ctrl Enter';

    restoreSession();
    applySharedLink();
    if (!state.run) {
      const preset = SAMPLES.find((s) => s.id === state.activePreset) || SAMPLES[0];
      state.run = createSampleRun(preset);
    }
    resetColors(state.labels);

    el.inputsTextarea.value = state.inputsText;
    el.backLink.classList.toggle('hidden', !CONFIG.homeHosts.includes(window.location.hostname));

    initResizer();
    initEvents();
    narrowQuery.addEventListener('change', applyViewMode);
    applyViewMode();
    renderAll();
  }

  function setup() {
    const ws = document.getElementById('workspace');
    if (!ws) return;
    if (ws.dataset.initialized === 'true') return;
    ws.dataset.initialized = 'true';
    init();
  }

  document.addEventListener('astro:page-load', setup);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup);
  else setup();
})();
