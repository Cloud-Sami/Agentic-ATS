import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import apiRouter from './src/routes/api.ts';
import { SQLITE_DB_PATH, initSqliteSchema } from './src/db/index.ts';
import { ensureSeeded } from './src/lib/seed.ts';

async function startServer() {
  initSqliteSchema();
  await ensureSeeded();
  console.log(`SQLite ready at ${SQLITE_DB_PATH}`);

  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Mount API routes under /api/v1
  app.use('/api/v1', apiRouter);

  // Return JSON 404 for any unmatched API route before SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Express error handler for upload/JSON errors
  app.use((err: Error, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    console.error('Unhandled API error:', err.message);
    res.status(400).json({ error: err.message || 'Request failed.' });
  });

  const isProd = process.env['NODE_ENV'] === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, 'localhost', () => {
    console.log(`Shortlist ATS running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

