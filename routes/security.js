const express = require('express');
const { admin, settingsRef } = require('../config/firebase');
const { generateSalt, hashSecret, verifySecret } = require('../services/security');

const router = express.Router();

// GET /api/security/status
router.get('/status', async (_req, res) => {
  try {
    const doc = await settingsRef.doc('security').get();
    if (!doc.exists || !doc.data()?.hash) {
      return res.json({
        hasPin: false,
        appLockEnabled: false,
        hashAlgorithm: 'SHA-256 + 16B Salt',
      });
    }
    const data = doc.data();
    res.json({
      hasPin: true,
      appLockEnabled: Boolean(data.appLockEnabled),
      hashAlgorithm: 'SHA-256 + 16B Salt',
      updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
    });
  } catch (err) {
    console.error('GET /api/security/status error:', err);
    res.status(500).json({ error: 'Gagal memeriksa status keamanan' });
  }
});

// POST /api/security/setup — create or update PIN/Password with SHA-256 + random salt
router.post('/setup', async (req, res) => {
  try {
    const { currentPin = '', newPin, appLockEnabled = true } = req.body || {};
    if (!newPin || String(newPin).trim().length < 4) {
      return res.status(400).json({ error: 'PIN/Kata sandi minimal 4 karakter' });
    }

    const secRef = settingsRef.doc('security');
    const existing = await secRef.get();
    if (existing.exists && existing.data()?.hash) {
      const { salt, hash } = existing.data();
      if (!verifySecret(String(currentPin), salt, hash)) {
        return res.status(403).json({ error: 'PIN/Kata sandi saat ini salah' });
      }
    }

    const salt = generateSalt(16);
    const hash = hashSecret(String(newPin).trim(), salt);

    await secRef.set({
      salt,
      hash,
      appLockEnabled: Boolean(appLockEnabled),
      algorithm: 'sha256-salted',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({
      ok: true,
      hasPin: true,
      appLockEnabled: Boolean(appLockEnabled),
      hashAlgorithm: 'SHA-256 + 16B Salt',
    });
  } catch (err) {
    console.error('POST /api/security/setup error:', err);
    res.status(500).json({ error: 'Gagal menyimpan PIN keamanan' });
  }
});

// POST /api/security/verify — verify PIN/Password
router.post('/verify', async (req, res) => {
  try {
    const { pin } = req.body || {};
    const doc = await settingsRef.doc('security').get();
    if (!doc.exists || !doc.data()?.hash) {
      return res.json({ valid: true, hasPin: false });
    }
    const { salt, hash } = doc.data();
    const valid = verifySecret(String(pin || ''), salt, hash);
    if (!valid) {
      return res.status(401).json({ valid: false, error: 'PIN atau kata sandi salah' });
    }
    res.json({ valid: true, hasPin: true });
  } catch (err) {
    console.error('POST /api/security/verify error:', err);
    res.status(500).json({ error: 'Gagal memverifikasi PIN' });
  }
});

// PATCH /api/security/config — toggle appLockEnabled or remove PIN
router.patch('/config', async (req, res) => {
  try {
    const { pin = '', appLockEnabled, removePin = false } = req.body || {};
    const secRef = settingsRef.doc('security');
    const doc = await secRef.get();
    if (!doc.exists || !doc.data()?.hash) {
      return res.status(400).json({ error: 'PIN belum diatur' });
    }
    const { salt, hash } = doc.data();
    if (!verifySecret(String(pin), salt, hash)) {
      return res.status(403).json({ error: 'PIN salah' });
    }

    if (removePin) {
      await secRef.delete();
      return res.json({ ok: true, hasPin: false, appLockEnabled: false });
    }

    if (typeof appLockEnabled === 'boolean') {
      await secRef.update({
        appLockEnabled,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    res.json({ ok: true, hasPin: true, appLockEnabled: Boolean(appLockEnabled) });
  } catch (err) {
    console.error('PATCH /api/security/config error:', err);
    res.status(500).json({ error: 'Gagal memperbarui konfigurasi keamanan' });
  }
});

module.exports = router;

