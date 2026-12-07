import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  const apiRouterPromise: Promise<Router | null> = import('./server/routes/api.ts')
    .then(({ createApiRouter }) => createApiRouter())
    .catch((err) => {
      console.error('Error cargando rutas /api:', err);
      return null;
    });

  app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
    const apiRouter = await apiRouterPromise;
    if (!apiRouter) {
      res.status(503).json({ error: 'Servicio API no disponible temporalmente.' });
      return;
    }
    return apiRouter(req, res, next);
  });

  if (!isProduction) {
    const vitePromise = import('vite')
      .then(({ createServer: createViteServer }) =>
        createViteServer({
          server: { middlewareMode: true },
          appType: 'spa',
        }),
      )
      .catch((err) => {
        console.error('Error inicializando Vite:', err);
        return null;
      });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      const vite = await vitePromise;
      if (!vite) {
        res.status(503).send('Vite en inicialización o no disponible.');
        return;
      }
      return vite.middlewares(req, res, next);
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Portal Institucional Unifexia escuchando en http://0.0.0.0:${PORT}`);
  });
  server.on('error', (err) => {
    console.error('Error en servidor HTTP:', err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
