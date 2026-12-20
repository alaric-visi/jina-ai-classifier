import crypto from 'node:crypto';

const DEFAULT_HOURLY_LIMIT = 5;

const memoryCounters = new Map<string, { count: number; expiresAt: number }>();

function cleanKey(key: string | undefined): string | undefined {
  if (!key) return undefined;
  let value = key.trim();
  if (value.toLowerCase().startsWith('bearer ')) value = value.slice(7).trim();
  return value.replace(/^["']|["']$/g, '') || undefined;
}

function resolveServerKey(env: Record<string, string | undefined>): string | undefined {
  return cleanKey(
    env.JINA_API_KEY ||
      env.VITE_JINA_API_KEY ||
      env.JINA_AI_API_KEY ||
      env.JINA_KEY ||
      env.JINA_TOKEN ||
      env.JINA_READER_API_KEY,
  );
}

function getHourlyLimit(env: Record<string, string | undefined>): number {
  const parsed = Number(env.CLASSIFIER_HOURLY_LIMIT);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_HOURLY_LIMIT;
}

function getClientIp(req: Request): string {
  const forwarded =
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for') ||
    req.headers.get('x-real-ip') ||
    '';
  return forwarded.split(',')[0]?.trim() || '127.0.0.1';
}

function hourStamp(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 13);
}

function nextHourEpochMs(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours() + 1) + 60_000;
}

function visitorHash(secret: string, ip: string): string {
  return crypto.createHmac('sha256', secret).update(ip).digest('hex').slice(0, 24);
}

function getCount(key: string): number {
  const entry = memoryCounters.get(key);
  if (!entry) return 0;
  if (Date.now() >= entry.expiresAt) {
    memoryCounters.delete(key);
    return 0;
  }
  return entry.count;
}

function incrementCount(key: string): number {
  const next = getCount(key) + 1;
  memoryCounters.set(key, { count: next, expiresAt: nextHourEpochMs() });
  return next;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function quotaKey(req: Request, serverKey: string | undefined): string {
  const secret = serverKey || 'classify-secret-fallback';
  return `classify:limit:${visitorHash(secret, getClientIp(req))}:${hourStamp()}`;
}

export async function handleClassifyRequest(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<Response> {
  const serverKey = resolveServerKey(env);
  const hourlyLimit = getHourlyLimit(env);
  const key = quotaKey(req, serverKey);

  if (req.method === 'GET') {
    const used = getCount(key);
    return jsonResponse({
      hasServerKey: Boolean(serverKey),
      used,
      remaining: Math.max(0, hourlyLimit - used),
      totalAllowed: hourlyLimit,
      limit: hourlyLimit,
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let body: {
    input?: string[] | string;
    labels?: string[] | string;
    model?: string;
    apiKey?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  let inputs: string[] = [];
  if (Array.isArray(body.input)) {
    inputs = body.input.map((i) => (typeof i === 'string' ? i.trim() : '')).filter(Boolean);
  } else if (typeof body.input === 'string') {
    inputs = body.input
      .split('\n')
      .map((i) => i.trim())
      .filter(Boolean);
  }

  if (inputs.length === 0) {
    return jsonResponse({ error: 'At least one text input is required to classify' }, 400);
  }

  let labels: string[] = [];
  if (Array.isArray(body.labels)) {
    labels = body.labels.map((l) => (typeof l === 'string' ? l.trim() : '')).filter(Boolean);
  } else if (typeof body.labels === 'string') {
    labels = body.labels
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
  }
  labels = Array.from(new Set(labels));

  if (labels.length < 2) {
    return jsonResponse(
      { error: 'At least 2 unique candidate labels are required for classification' },
      400,
    );
  }

  const userKey = cleanKey(body.apiKey);
  const effectiveKey = userKey || serverKey;

  if (!effectiveKey) {
    return jsonResponse(
      {
        error:
          'Demo classification is not configured on this server. Please enter your personal Jina API key.',
        remaining: 0,
      },
      503,
    );
  }

  let currentCount = 0;
  if (!userKey) {
    currentCount = incrementCount(key);
    if (currentCount > hourlyLimit) {
      return jsonResponse(
        {
          error: `Hourly free classification limit reached (${hourlyLimit}/${hourlyLimit}). Please wait until the next hour, or enter your personal Jina API key for unlimited requests.`,
          remaining: 0,
          limit: hourlyLimit,
        },
        429,
      );
    }
  }

  const remaining = userKey ? null : Math.max(0, hourlyLimit - currentCount);

  try {
    const jinaRes = await fetch('https://api.jina.ai/v1/classify', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${effectiveKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: body.model || 'jina-embeddings-v3',
        input: inputs,
        labels,
      }),
    });

    if (!jinaRes.ok) {
      const errJson = (await jinaRes.json().catch(() => ({}))) as { message?: string; error?: string };
      const errText = errJson.message || errJson.error || jinaRes.statusText;
      return jsonResponse(
        {
          error: `Jina Classifier error: ${jinaRes.status} - ${errText}`,
          remaining,
          limit: hourlyLimit,
        },
        jinaRes.status,
      );
    }

    const data = (await jinaRes.json()) as Record<string, unknown>;
    return jsonResponse({
      ...data,
      remaining,
      totalAllowed: hourlyLimit,
      limit: hourlyLimit,
    });
  } catch (err) {
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Failed to query Jina Classifier API',
        remaining,
        limit: hourlyLimit,
      },
      502,
    );
  }
}

export async function handleEmbeddingsRequest(
  req: Request,
  env: Record<string, string | undefined> = process.env,
): Promise<Response> {
  const serverKey = resolveServerKey(env);
  const hourlyLimit = getHourlyLimit(env);
  const key = quotaKey(req, serverKey);

  if (req.method === 'GET') {
    const used = getCount(key);
    return jsonResponse({
      hasServerKey: Boolean(serverKey),
      used,
      remaining: Math.max(0, hourlyLimit - used),
      totalAllowed: hourlyLimit,
      limit: hourlyLimit,
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let body: {
    model?: string;
    task?: string;
    input?: string[] | string;
    apiKey?: string;
    normalized?: boolean;
    dimensions?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  let inputs: string[] = [];
  if (Array.isArray(body.input)) {
    inputs = body.input.map((i) => (typeof i === 'string' ? i : '')).filter(Boolean);
  } else if (typeof body.input === 'string') {
    inputs = [body.input];
  }

  if (inputs.length === 0) {
    return jsonResponse({ error: 'At least one input string is required' }, 400);
  }

  const userKey = cleanKey(body.apiKey);
  const effectiveKey = userKey || serverKey;

  if (!effectiveKey) {
    return jsonResponse(
      {
        error:
          'Demo embeddings service is not configured on this server. Please enter your personal Jina API key.',
        remaining: 0,
      },
      503,
    );
  }

  let currentCount = 0;
  if (!userKey) {
    currentCount = incrementCount(key);
    if (currentCount > hourlyLimit) {
      return jsonResponse(
        {
          error: `Hourly free demo limit reached (${hourlyLimit}/${hourlyLimit}). Please wait until the next hour, or enter your personal Jina API key for unlimited requests.`,
          remaining: 0,
          limit: hourlyLimit,
        },
        429,
      );
    }
  }

  const remaining = userKey ? null : Math.max(0, hourlyLimit - currentCount);

  try {
    const jinaRes = await fetch('https://api.jina.ai/v1/embeddings', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${effectiveKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: body.model || 'jina-embeddings-v3',
        task: body.task || 'classification',
        input: inputs,
        ...(typeof body.normalized === 'boolean' ? { normalized: body.normalized } : {}),
        ...(typeof body.dimensions === 'number' ? { dimensions: body.dimensions } : {}),
      }),
    });

    if (!jinaRes.ok) {
      const errJson = (await jinaRes.json().catch(() => ({}))) as { message?: string; error?: string };
      const errText = errJson.message || errJson.error || jinaRes.statusText;
      return jsonResponse(
        {
          error: `Jina Embeddings error: ${jinaRes.status} - ${errText}`,
          remaining,
          limit: hourlyLimit,
        },
        jinaRes.status,
      );
    }

    const data = (await jinaRes.json()) as Record<string, unknown>;
    return jsonResponse({
      ...data,
      remaining,
      totalAllowed: hourlyLimit,
      limit: hourlyLimit,
    });
  } catch (err) {
    return jsonResponse(
      {
        error: err instanceof Error ? err.message : 'Failed to query Jina Embeddings API',
        remaining,
        limit: hourlyLimit,
      },
      502,
    );
  }
}
