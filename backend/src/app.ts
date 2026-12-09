import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { env } from './config/env';
import { prisma } from './config/database';
import { storedPhotoPath } from './services/storage.service';
import { requestLogger } from './middlewares/requestLogger';
import { notFoundHandler } from './middlewares/notFound';
import { AppError, errorHandler } from './middlewares/errorHandler';
import apiRouter from './routes/index';

const app: Express = express();

// ─── Core middleware ──────────────────────────
const allowedOrigins = new Set(env.CORS_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean));
const readOnlyMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

app.use(
  cors({
    origin: (origin, callback) => callback(null, origin !== undefined && allowedOrigins.has(origin)),
    credentials: true,
  })
);

app.use('/api', (req, _res, next) => {
  if (readOnlyMethods.has(req.method)) {
    return next();
  }

  const origin = req.get('Origin');
  const referer = req.get('Referer');
  const source = origin ?? (referer && URL.canParse(referer) ? new URL(referer).origin : undefined);

  // Calls from native clients and scripts may omit browser headers.
  if (source !== undefined ? !allowedOrigins.has(source) : Boolean(referer) || req.get('Sec-Fetch-Site') === 'cross-site') {
    return next(new AppError('Origem não autorizada.', 403));
  }

  next();
});
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ─── Static files ─────────────────────────────
app.get(`${storedPhotoPath}/:id`, async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) {
    throw new AppError('Foto não encontrada.', 404);
  }
  const photo = await prisma.storedPhoto.findUnique({ where: { id }, select: { contentType: true, contents: true } });
  if (!photo) throw new AppError('Foto não encontrada.', 404);
  res.set({ 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  res.type(photo.contentType).send(Buffer.from(photo.contents));
});
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));

// ─── Request logging ──────────────────────────
app.use(requestLogger);

// ─── API routes ───────────────────────────────
app.use('/api', apiRouter);

// ─── Error handling (MUST be last) ────────────
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
