const express = require('express');
const { admin, settingsRef } = require('../config/firebase');

const router = express.Router();

const DEFAULT_SETTINGS = {
  mode: 'lossy',
  quality: 85,
  maxDimension: 1280,
  autoStripExif: true,
  exportFormat: 'webp',
};

router.get('/', async (_req, res) => {
  try {
    const doc = await settingsRef.doc('compression').get();
    if (!doc.exists) {
      return res.json(DEFAULT_SETTINGS);
    }
    res.json({ ...DEFAULT_SETTINGS, ...doc.data() });
  } catch (err) {
    console.error('GET /api/settings error:', err);
    res.status(500).json({ error: 'Gagal mengambil pengaturan' });
  }
});

router.put('/', async (req, res) => {
  try {
    const body = req.body || {};
    const nextSettings = {
      mode: body.mode === 'lossless' ? 'lossless' : 'lossy',
      quality: Math.max(10, Math.min(100, Number(body.quality) || 85)),
      maxDimension: Math.max(320, Math.min(2560, Number(body.maxDimension) || 1280)),
      autoStripExif: body.autoStripExif !== false,
      exportFormat: body.exportFormat === 'zip' ? 'zip' : 'webp',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    await settingsRef.doc('compression').set(nextSettings, { merge: true });
    res.json(nextSettings);
  } catch (err) {
    console.error('PUT /api/settings error:', err);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan kompresi' });
  }
});

module.exports = router;

