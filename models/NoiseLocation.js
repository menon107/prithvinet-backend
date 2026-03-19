const mongoose = require('mongoose');

const noiseLocationSchema = new mongoose.Schema({
  session_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'NoiseSession',
    required: true,
    index: true,
  },
  point: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number], // [longitude, latitude]
      required: true,
    },
  },
  label: {
    type: String,
    default: '',
  },
  noise_level: {
    type: String,
    enum: ['unassigned', 'low', 'medium', 'high'],
    default: 'unassigned',
  },
  decibel: {
    type: Number,
    default: null,
  },
  radius_meters: {
    type: Number,
    default: null,
  },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  collection: 'noise_locations',
});

noiseLocationSchema.index({ session_id: 1 });

module.exports = mongoose.model('NoiseLocation', noiseLocationSchema);
