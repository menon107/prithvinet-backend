const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const adminCtrl = require('../controllers/adminController');

router.use(protect);
router.use(authorize('super_admin'));

router.get('/emission-standards', adminCtrl.getEmissionStandards);
router.put('/emission-standards', adminCtrl.updateEmissionStandards);
router.get('/regions-compliance', adminCtrl.getRegionsCompliance);
router.get('/regions/:id/standards-dashboard', adminCtrl.getRegionStandardsDashboard);

module.exports = router;
