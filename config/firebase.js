
const admin = require('firebase-admin');
const path = require('path');

if (!admin.apps.length) {
  let serviceAccount;

  // Jika berjalan di Vercel, gunakan Environment Variable
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    serviceAccount = JSON.parse(
      process.env.FIREBASE_SERVICE_ACCOUNT
    );
  } else {
    // Jika berjalan secara lokal, gunakan file JSON
    serviceAccount = require(
      path.join(__dirname, 'serviceAccountKey.json')
    );
  }

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });
}

const db = admin.firestore();

const entriesRef = db.collection('journalEntries');
const mediaRef = db.collection('journalMedia');
const settingsRef = db.collection('appSettings');

module.exports = {
  admin,
  db,
  entriesRef,
  mediaRef,
  settingsRef,
};
