/**
 * Noise simulation: read from external noise DB (NOISE_SIMULATION_MONGO_URI); no add/edit.
 */
const NoiseSession = require('../models/NoiseSession');
const NoiseLocation = require('../models/NoiseLocation');
const { getNoiseLocationModel } = require('../config/noiseDb');

const NOISE_LEVELS = ['unassigned', 'low', 'medium', 'high'];

function toLocationDto(doc) {
  if (!doc) return null;
  const d = doc.toObject ? doc.toObject() : doc;
  const sessionId = d.session_id ?? d.sessionId;
  const noiseLevel = d.noise_level ?? d.noiseLevel ?? 'unassigned';
  const radiusMeters = d.radius_meters ?? d.radiusMeters ?? null;
  const createdAt = d.created_at ?? d.createdAt;
  const updatedAt = d.updated_at ?? d.updatedAt;
  return {
    _id: d._id?.toString(),
    sessionId: sessionId != null ? String(sessionId) : null,
    point: d.point,
    label: d.label || '',
    noiseLevel,
    decibel: d.decibel ?? null,
    radiusMeters,
    createdAt,
    updatedAt,
  };
}

// POST /noise-simulation/session — create session
const createSession = async (req, res, next) => {
  try {
    const session = await NoiseSession.create({
      created_by: req.user?.id || null,
    });
    res.status(201).json({
      success: true,
      data: { sessionId: session._id.toString() },
    });
  } catch (err) {
    next(err);
  }
};

// GET /noise-simulation/session/:sessionId/locations — list locations (from noise DB when NOISE_SIMULATION_MONGO_URI is set)
const getSessionLocations = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const NoiseLocationExternal = getNoiseLocationModel();
    if (NoiseLocationExternal) {
      const docs = await NoiseLocationExternal.find({ sessionId }).sort({ createdAt: 1 }).lean();
      const locations = docs.map((d) => toLocationDto(d));
      console.log('[noise-simulation] Fetched locations for session', sessionId, 'count:', locations.length, 'points:', locations);
      if (locations.length === 0) {
        const anyDoc = await NoiseLocationExternal.findOne().lean();
        const totalCount = await NoiseLocationExternal.countDocuments();
        console.log('[noise-simulation] Diagnostic: collection has', totalCount, 'total docs; sample sessionId from first doc:', anyDoc?.sessionId);
      }
      return res.json({ success: true, data: { locations } });
    }
    const session = await NoiseSession.findById(sessionId);
    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found.' });
    }
    const docs = await NoiseLocation.find({ session_id: sessionId }).sort({ created_at: 1 }).lean();
    const locations = docs.map((d) => toLocationDto(d));
    res.json({ success: true, data: { locations } });
  } catch (err) {
    next(err);
  }
};

// POST /noise-simulation/session/:sessionId/location — add location (map click)
const addLocation = async (req, res, next) => {
  try {
    const { sessionId } = req.params;
    const { lat, lng, label } = req.body || {};
    const session = await NoiseSession.findById(sessionId);
    if (!session) {
      return res.status(404).json({ success: false, message: 'Session not found.' });
    }
    const latNum = parseFloat(lat);
    const lngNum = parseFloat(lng);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) {
      return res.status(400).json({ success: false, message: 'lat and lng required.' });
    }
    const location = await NoiseLocation.create({
      session_id: sessionId,
      point: { type: 'Point', coordinates: [lngNum, latNum] },
      label: label || `Point ${new Date().toLocaleTimeString()}`,
      noise_level: 'unassigned',
      decibel: null,
      radius_meters: null,
    });
    res.status(201).json({
      success: true,
      data: { location: toLocationDto(location) },
    });
  } catch (err) {
    next(err);
  }
};

// POST /noise-simulation/location/:locationId/assign — set noise level (low/medium/high) and optional decibel, radius
const assignNoise = async (req, res, next) => {
  try {
    const { locationId } = req.params;
    const { noiseLevel, decibel, radiusMeters } = req.body || {};
    const level = NOISE_LEVELS.includes(noiseLevel) ? noiseLevel : 'unassigned';
    const update = { noise_level: level };
    if (decibel !== undefined) update.decibel = decibel === null || decibel === '' ? null : Number(decibel);
    if (radiusMeters !== undefined) update.radius_meters = radiusMeters === null || radiusMeters === '' ? null : Number(radiusMeters);
    const location = await NoiseLocation.findByIdAndUpdate(locationId, update, { new: true });
    if (!location) {
      return res.status(404).json({ success: false, message: 'Location not found.' });
    }
    res.json({ success: true, data: { location: toLocationDto(location) } });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createSession,
  getSessionLocations,
  addLocation,
  assignNoise,
};
