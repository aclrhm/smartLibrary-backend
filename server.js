require('dotenv').config();
const os = require('os');
const express = require('express');
const cors = require('cors');

const entriesRouter = require('./routes/entries');
const mediaRouter = require('./routes/media');
const settingsRouter = require('./routes/settings');
const securityRouter = require('./routes/security');
const { seedIfEmpty } = require('./services/seedData');

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

// Health check
app.get('/health', (_req, res) => res.json({ ok: true, service: 'SmartDiary API' }));

// Simple API key auth for /api routes
app.use('/api', (req, res, next) => {
  const expectedKey = process.env.API_KEY;
  if (expectedKey && req.header('x-api-key') !== expectedKey) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
});

app.use('/api/entries', entriesRouter);
app.use('/api/media', mediaRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/security', securityRouter);

// Optional manual/initial seed endpoint
app.post('/api/seed', async (req, res) => {
  try {
    const force = Boolean(req.body?.force);
    const result = await seedIfEmpty(force);
    res.json(result);
  } catch (err) {
    console.error('Seed error:', err);
    res.status(500).json({ error: 'Gagal melakukan seed data awal' });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`SmartDiary API berjalan di http://localhost:${port}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  -> Akses LAN (${name}): http://${net.address}:${port}`);
      }
    }
  }
  seedIfEmpty()
    .then((r) => {
      if (r.seeded) console.log(`Seeded ${r.count} initial SmartDiary entries to Firestore.`);
    })
    .catch((e) => console.warn('Auto-seed skipped:', e.message));
});
