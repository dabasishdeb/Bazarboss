import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { env } from './config.js';
import { pool } from './db/pool.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { dealsRouter } from './routes/deals.js';
import { followsRouter } from './routes/follows.js';
import { listingsRouter } from './routes/listings.js';
import { nidRouter } from './routes/nid.js';
import { profileRouter } from './routes/profile.js';
import { trustRouter } from './routes/trust.js';
import { uniqueRouter } from './routes/unique.js';

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.status(200).json({ ok: true });
});

app.use('/api/auth', authRouter);
app.use('/api/profile', profileRouter);
app.use('/api/nid', nidRouter);
app.use('/api/admin', adminRouter);
app.use('/api/listings', listingsRouter);
app.use('/api/follows', followsRouter);
app.use('/api', dealsRouter);
app.use('/api', trustRouter);
app.use('/api', uniqueRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(env.PORT, () => {
  console.log(`Bazarboss API listening on :${env.PORT}`);
});
