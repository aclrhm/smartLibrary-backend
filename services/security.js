const crypto = require('crypto');

function generateSalt(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function hashSecret(secret, salt) {
  return crypto
    .createHash('sha256')
    .update(`${salt}:${String(secret)}`)
    .digest('hex');
}

function verifySecret(secret, salt, expectedHash) {
  if (!secret || !salt || !expectedHash) return false;
  const computed = hashSecret(secret, salt);
  const a = Buffer.from(computed, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  generateSalt,
  hashSecret,
  verifySecret,
};

