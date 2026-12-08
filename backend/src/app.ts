import express, { type Express } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import { env } from './config/env';
import { requestLogger } from './middlewares/requestLogger';
import { notFoundHandler } from './middlewares/notFound';
import { AppError, errorHandler } from './middlewares/errorHandler';
import apiRouter from './routes/index';

const app: Express = express();

// ─── Ensure Upload Directories Exist ──────────
const uploadsDir = path.join(__dirname, '../public/uploads');
const avatarsDir = path.join(__dirname, '../public/uploads/avatars');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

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
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));

// ─── Request logging ──────────────────────────
app.use(requestLogger);

// ─── API routes ───────────────────────────────
app.use('/api', apiRouter);

// ─── Error handling (MUST be last) ────────────
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
