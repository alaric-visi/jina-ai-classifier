import type { Config } from '@netlify/functions';
import { handleEmbeddingsRequest } from '../lib/classifier-proxy';

export default (req: Request) => handleEmbeddingsRequest(req, process.env);

export const config: Config = {
  path: '/api/embeddings',
  method: ['GET', 'POST'],
};
