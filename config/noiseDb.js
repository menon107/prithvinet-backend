/**
 * Separate MongoDB connection for noise simulation (read-only fetch from external DB).
 * Set NOISE_SIMULATION_MONGO_URI in .env. Include DB name in URI if needed, e.g.:
 *   ...mongodb.net/noise_db?appName=Cluster0
 * Optional: NOISE_SIMULATION_COLLECTION=locations (default) or noise_locations
 */
const mongoose = require('mongoose');

let noiseConnection = null;

function getNoiseConnection() {
  let uri = process.env.NOISE_SIMULATION_MONGO_URI || process.env.MONGODB_URI;
  if (!uri) return null;
  // If URI has no database name (e.g. ...mongodb.net/?...) use /test so we hit a real db
  if (uri.includes('.net/?') || uri.match(/\.net\?/)) {
    uri = uri.replace('.net/?', '.net/test?').replace(/.net\?/, '.net/test?');
  }
  if (!noiseConnection) {
    noiseConnection = mongoose.createConnection(uri, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
  }
  return noiseConnection;
}

const COLLECTION = process.env.NOISE_SIMULATION_COLLECTION || 'locations';

// Schema matches DB: camelCase (sessionId, noiseLevel, radiusMeters, createdAt, updatedAt)
const noiseLocationSchema = new mongoose.Schema({
  sessionId: { type: mongoose.Schema.Types.Mixed, required: true },
  point: {
    type: { type: String, enum: ['Point'], default: 'Point' },
    coordinates: { type: [Number], required: true },
  },
  label: { type: String, default: '' },
  noiseLevel: { type: String, enum: ['unassigned', 'low', 'medium', 'high'], default: 'unassigned' },
  decibel: { type: Number, default: null },
  radiusMeters: { type: Number, default: null },
}, {
  timestamps: true,
  collection: COLLECTION,
  strict: false,
});

noiseLocationSchema.index({ sessionId: 1 });

function getNoiseLocationModel() {
  const conn = getNoiseConnection();
  if (!conn) return null;
  const modelName = 'NoiseLocation';
  if (conn.models[modelName]) return conn.models[modelName];
  return conn.model(modelName, noiseLocationSchema);
}

module.exports = {
  getNoiseConnection,
  getNoiseLocationModel,
};
