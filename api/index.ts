import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { createApiRouter } from '../server/routes/api.ts';

const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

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

export default app;
