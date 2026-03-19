const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const ctrl = require('../controllers/noiseSimulationController');

router.use(protect);
router.use(authorize('super_admin', 'regional_officer'));

router.post('/session', ctrl.createSession);
router.get('/session/:sessionId/locations', ctrl.getSessionLocations);
router.post('/session/:sessionId/location', ctrl.addLocation);
router.post('/location/:locationId/assign', ctrl.assignNoise);

module.exports = router;
