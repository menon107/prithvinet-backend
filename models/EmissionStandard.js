const mongoose = require('mongoose');

/**
 * Global emission standards set by super admin.
 * Single-document collection: one record holds the current standards.
 * Regions are compared against these limits (or their own emission_limits override).
 */
const emissionStandardSchema = new mongoose.Schema({
  // Air quality — µg/m³ unless noted
  air: {
    pm25:    { type: Number, default: 60 },   // µg/m³ 24hr avg
    pm10:    { type: Number, default: 100 },
    so2:     { type: Number, default: 80 },
    no2:     { type: Number, default: 80 },
    co:      { type: Number, default: 4 },    // mg/m³
  },
  // Water
  water: {
    ph_min:  { type: Number, default: 6.5 },
    ph_max:  { type: Number, default: 8.5 },
    bod:     { type: Number, default: 3 },   // mg/L
  },
  // Noise — dB
  noise: {
    day_db:   { type: Number, default: 65 },
    night_db: { type: Number, default: 55 },
  },
  updated_by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  collection: 'emission_standards',
});

// Ensure only one document; use findOneAndUpdate with upsert
emissionStandardSchema.index({ _id: 1 }, { unique: true });

module.exports = mongoose.model('EmissionStandard', emissionStandardSchema);
