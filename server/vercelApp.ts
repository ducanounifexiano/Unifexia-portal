import express, { type Request, type Response } from 'express';
import { createApiRouter } from './routes/api.ts';

const app = express();

app.set('trust proxy', 1);

const jsonParser = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') {
    next();
    return;
  }
  if (req.readableEnded) {
    next();
    return;
  }
  jsonParser(req, res, next);
});

// Restaura la ruta /api/* cuando Vercel reescribe /api/(.*) hacia /api/index
app.use((req, _res, next) => {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const forwardedPath = parsed.searchParams.get('__vercel_api_path');
  if (forwardedPath !== null) {
    parsed.searchParams.delete('__vercel_api_path');
    const qs = parsed.searchParams.toString();
    const normalizedPath = forwardedPath.replace(/^\/+/, '');
    req.url = `/api/${normalizedPath}${qs ? `?${qs}` : ''}`;
  }
  next();
});

app.use('/api', createApiRouter());

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Ruta de API no encontrada.' });
});

export default function handler(req: Request, res: Response) {
  return app(req, res);
}
