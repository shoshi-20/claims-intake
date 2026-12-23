import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.route.js';
import {getJwks} from './lib/jwks.js';

const app = express();

app.use(cors(
  // {origin: 'http://localhost:5173'}
));
app.use(express.json());
app.use('/auth', authRoutes);
app.get('/health', (_, res) => res.json({status: 'ok'}));
app.get('/.well-known/jwks.json', async (_, res) => {
  try {
    res.json(await getJwks());
  } catch (err) {
    console.error('Failed to load signing key', err);
    res.status(500).json({error: 'Signing key unavailable'});
  }
});

export default app;
