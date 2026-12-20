
require('dotenv').config();

const express = require('express');
const cors = require('cors');

const entriesRouter = require('./routes/entries');
const mediaRouter = require('./routes/media');
const settingsRouter = require('./routes/settings');
const securityRouter = require('./routes/security');

const app = express();
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to SmartDiary API',
    status: 'Server is running'
  });
});

// Middleware
app.use(cors());
app.use(express.json({ limit: '25mb' }));


// Health check
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'SmartDiary API'
  });
});

// API Key authentication
app.use('/api', (req, res, next) => {
  const expectedKey = process.env.API_KEY;

  if (expectedKey && req.header('x-api-key') !== expectedKey) {
    return res.status(401).json({
      error: 'Unauthorized'
    });
  }

  next();
});

// API Routes
app.use('/api/entries', entriesRouter);
app.use('/api/media', mediaRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/security', securityRouter);

// Manual seed endpoint
app.post('/api/seed', async (req, res) => {
  try {
    const { seedIfEmpty } = require('./services/seedData');

    const force = Boolean(req.body?.force);
    const result = await seedIfEmpty(force);

    res.json(result);
  } catch (err) {
    console.error('Seed error:', err);

    res.status(500).json({
      error: 'Gagal melakukan seed data awal'
    });
  }
});

// Export Express app for Vercel
module.exports = app;
