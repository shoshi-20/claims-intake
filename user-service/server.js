import express from 'express';
import authRoutes from './routes/auth.route.js';
import {getJwks} from './lib/jwks.js';

const app = express();

// No CORS here: browsers reach this service only through the gateway, which handles it.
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

// Last in the chain: errors thrown before a controller runs (such as malformed JSON from
// express.json) get the usual {error} shape instead of Express's HTML page with a stack trace.
// Express recognises an error handler by its four parameters, so `_next` must stay.
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({error: 'Invalid JSON body'});
  if (err.type === 'entity.too.large') return res.status(413).json({error: 'Request body too large'});
  console.error(err);
  res.status(500).json({error: 'Server error'});
});

export default app;
