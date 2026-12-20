import type { Config } from '@netlify/functions';
import { handleClassifyRequest } from '../lib/classifier-proxy';

export default (req: Request) => handleClassifyRequest(req, process.env);

export const config: Config = {
  path: '/api/classify',
  method: ['GET', 'POST'],
};
