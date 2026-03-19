const mongoose = require('mongoose');

const noiseSessionSchema = new mongoose.Schema({
  created_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  collection: 'noise_sessions',
});

module.exports = mongoose.model('NoiseSession', noiseSessionSchema);
