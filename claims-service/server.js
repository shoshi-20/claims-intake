import express from 'express';
import claimsRoutes from './routes/claims.route.js';
import {authenticate as authenticateFromEnv} from './middleware/auth.middleware.js';

// Builds the app without connecting to a database or listening, so tests can use it directly.
// Tests pass their own `authenticate` wired to a test key; production uses the JWKS one.
export const createApp = ({authenticate = authenticateFromEnv} = {}) => {
  const app = express();

  // No CORS here: browsers reach this service only through the gateway, which handles it.
  app.use(express.json());
  app.get('/health', (_, res) => res.json({status: 'ok'}));
  app.use(authenticate);
  app.use('/claims', claimsRoutes);

  // Last in the chain: errors such as malformed JSON get the usual {error} shape instead of
  // Express's HTML page with a stack trace. Express needs all four parameters to see an error handler.
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({error: 'Invalid JSON body'});
    if (err.type === 'entity.too.large') return res.status(413).json({error: 'Request body too large'});
    console.error(err);
    res.status(500).json({error: 'Server error'});
  });

  return app;
};
