import { defineConfig, loadEnv, type Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleClassifyRequest, handleEmbeddingsRequest } from './netlify/lib/classifier-proxy';

async function readBody(req: IncomingMessage): Promise<string | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createClassifierMiddleware(env: Record<string, string | undefined>) {
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url ?? '';
    const pathname = url.split('?')[0] ?? '';

    if (pathname !== '/api/classify' && pathname !== '/api/embeddings') {
      return next();
    }

    try {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
        else if (Array.isArray(v)) headers.set(k, v.join(', '));
      }

      const body = await readBody(req);
      const host = req.headers.host || 'localhost:5173';
      const webReq = new Request(`http://${host}${url}`, {
        method: req.method || 'GET',
        headers,
        body,
      });

      const webRes =
        pathname === '/api/classify'
          ? await handleClassifyRequest(webReq, env)
          : await handleEmbeddingsRequest(webReq, env);

      res.statusCode = webRes.status;
      webRes.headers.forEach((val, key) => {
        res.setHeader(key, val);
      });
      res.end(await webRes.text());
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Internal server error',
        }),
      );
    }
  };
}

function classifierProxyPlugin(env: Record<string, string | undefined>): Plugin {
  return {
    name: 'jina-ai-classifier-proxy',
    configureServer(server) {
      server.middlewares.use(createClassifierMiddleware(env));
    },
    configurePreviewServer(server) {
      server.middlewares.use(createClassifierMiddleware(env));
    },
  };
}

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const mergedEnv: Record<string, string | undefined> = { ...fileEnv, ...process.env };

  return {
    plugins: [classifierProxyPlugin(mergedEnv)],
    server: {
      port: 5173,
    },
  };
});
