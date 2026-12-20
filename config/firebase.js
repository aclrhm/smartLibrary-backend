
const admin = require('firebase-admin');
const path = require('path');

if (!admin.apps.length) {
  const credPath = path.resolve(
    __dirname,
    './serviceAccountKey.json'
  );

  const serviceAccount = require(credPath);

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
