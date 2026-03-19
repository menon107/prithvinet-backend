const EmissionStandard = require('../models/EmissionStandard');
const Region = require('../models/Region');
const MonitoringReport = require('../models/MonitoringReport');
const Industry = require('../models/Industry');
const mongoose = require('mongoose');

const DEFAULT_STANDARDS = {
  air: { pm25: 60, pm10: 100, so2: 80, no2: 80, co: 4 },
  water: { ph_min: 6.5, ph_max: 8.5, bod: 3 },
  noise: { day_db: 65, night_db: 55 },
};

// GET /admin/emission-standards — get current global standards (super_admin)
const getEmissionStandards = async (req, res, next) => {
  try {
    const doc = await EmissionStandard.findOne().lean();
    const data = {
      air: { ...DEFAULT_STANDARDS.air, ...(doc?.air || {}) },
      water: { ...DEFAULT_STANDARDS.water, ...(doc?.water || {}) },
      noise: { ...DEFAULT_STANDARDS.noise, ...(doc?.noise || {}) },
      updated_at: doc?.updated_at || null,
    };
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

// Helper: merge incoming object with defaults, keep only valid numbers
const sanitizeLimits = (incoming, defaults) => {
  const out = { ...defaults };
  if (!incoming || typeof incoming !== 'object') return out;
  for (const [k, v] of Object.entries(incoming)) {
    const num = Number(v);
    if (defaults[k] !== undefined && !Number.isNaN(num)) out[k] = num;
  }
  return out;
};

// PUT /admin/emission-standards — update global standards (super_admin)
const updateEmissionStandards = async (req, res, next) => {
  try {
    const { air, water, noise } = req.body;
    const newAir = sanitizeLimits(air, DEFAULT_STANDARDS.air);
    const newWater = sanitizeLimits(water, DEFAULT_STANDARDS.water);
    const newNoise = sanitizeLimits(noise, DEFAULT_STANDARDS.noise);

    const doc = await EmissionStandard.findOneAndUpdate(
      {},
      {
        $set: {
          air: newAir,
          water: newWater,
          noise: newNoise,
          updated_by: req.user?.id || null,
        },
      },
      { new: true, upsert: true, runValidators: true }
    );

    const data = {
      air: doc?.air || DEFAULT_STANDARDS.air,
      water: doc?.water || DEFAULT_STANDARDS.water,
      noise: doc?.noise || DEFAULT_STANDARDS.noise,
      updated_at: doc?.updated_at || null,
    };
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

/**
 * Compare region aggregates to standards.
 * Logic: For each region, aggregate MonitoringReports from last 30 days.
 * Compute average (and optionally max) for each parameter. Region is compliant
 * if no parameter exceeds the global standard (or region's emission_limits if stricter).
 */
// GET /admin/regions-compliance — list regions with compliance vs standards (super_admin)
const getRegionsCompliance = async (req, res, next) => {
  try {
    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30));
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    let standards = DEFAULT_STANDARDS;
    try {
      const standardsDoc = await EmissionStandard.findOne().lean();
      if (standardsDoc) {
        standards = {
          air: { ...DEFAULT_STANDARDS.air, ...(standardsDoc.air || {}) },
          water: { ...DEFAULT_STANDARDS.water, ...(standardsDoc.water || {}) },
          noise: { ...DEFAULT_STANDARDS.noise, ...(standardsDoc.noise || {}) },
        };
      }
    } catch (_) {
      // use DEFAULT_STANDARDS so regions still load
    }

    const regions = await Region.find({ is_active: true }).select('name state emission_limits').lean();

    const regionIds = regions.map((r) => r._id);

    const aggregates = await MonitoringReport.aggregate([
      { $match: { region_id: { $in: regionIds }, date: { $gte: fromDate } } },
      {
        $group: {
          _id: '$region_id',
          avg_pm25: { $avg: '$air_data.pm25' },
          avg_pm10: { $avg: '$air_data.pm10' },
          avg_so2: { $avg: '$air_data.so2' },
          avg_no2: { $avg: '$air_data.no2' },
          avg_co: { $avg: '$air_data.co' },
          max_pm25: { $max: '$air_data.pm25' },
          avg_ph: { $avg: '$water_data.ph' },
          avg_bod: { $avg: '$water_data.bod' },
          avg_day_db: { $avg: '$noise_data.day_db' },
          avg_night_db: { $avg: '$noise_data.night_db' },
          report_count: { $sum: 1 },
        },
      },
    ]);

    const aggByRegion = {};
    aggregates.forEach((a) => { aggByRegion[a._id.toString()] = a; });

    const result = regions.map((region) => {
      const agg = aggByRegion[region._id.toString()];
      const violations = [];
      let compliant = true;
      const air = standards.air;
      const water = standards.water;
      const noise = standards.noise;
      const rLim = region?.emission_limits || {};

      if (agg && agg.report_count > 0) {
        const pm25Limit = rLim.pm25 ?? air.pm25;
        const pm10Limit = rLim.pm10 ?? air.pm10;
        if (agg.avg_pm25 != null && agg.avg_pm25 > pm25Limit) {
          violations.push({ parameter: 'PM2.5', value: agg.avg_pm25.toFixed(1), limit: pm25Limit, unit: 'µg/m³' });
          compliant = false;
        }
        if (agg.avg_pm10 != null && agg.avg_pm10 > pm10Limit) {
          violations.push({ parameter: 'PM10', value: agg.avg_pm10.toFixed(1), limit: pm10Limit, unit: 'µg/m³' });
          compliant = false;
        }
        if (agg.avg_so2 != null && agg.avg_so2 > (rLim.so2 ?? air.so2)) {
          violations.push({ parameter: 'SO2', value: agg.avg_so2.toFixed(1), limit: (rLim.so2 ?? air.so2), unit: 'µg/m³' });
          compliant = false;
        }
        if (agg.avg_no2 != null && agg.avg_no2 > (rLim.no2 ?? air.no2)) {
          violations.push({ parameter: 'NO2', value: agg.avg_no2.toFixed(1), limit: (rLim.no2 ?? air.no2), unit: 'µg/m³' });
          compliant = false;
        }
        if (agg.avg_co != null && agg.avg_co > (rLim.co ?? air.co)) {
          violations.push({ parameter: 'CO', value: agg.avg_co.toFixed(2), limit: (rLim.co ?? air.co), unit: 'mg/m³' });
          compliant = false;
        }
        const phMin = rLim.ph_min ?? water.ph_min;
        const phMax = rLim.ph_max ?? water.ph_max;
        if (agg.avg_ph != null) {
          if (agg.avg_ph < phMin) {
            violations.push({ parameter: 'pH (low)', value: agg.avg_ph.toFixed(2), limit: phMin, unit: '' });
            compliant = false;
          }
          if (agg.avg_ph > phMax) {
            violations.push({ parameter: 'pH (high)', value: agg.avg_ph.toFixed(2), limit: phMax, unit: '' });
            compliant = false;
          }
        }
        if (agg.avg_bod != null && agg.avg_bod > (rLim.bod ?? water.bod)) {
          violations.push({ parameter: 'BOD', value: agg.avg_bod.toFixed(2), limit: (rLim.bod ?? water.bod), unit: 'mg/L' });
          compliant = false;
        }
        const dayDbLimit = rLim.noise_day ?? noise.day_db;
        const nightDbLimit = rLim.noise_night ?? noise.night_db;
        if (agg.avg_day_db != null && agg.avg_day_db > dayDbLimit) {
          violations.push({ parameter: 'Noise (day)', value: agg.avg_day_db.toFixed(1), limit: dayDbLimit, unit: 'dB' });
          compliant = false;
        }
        if (agg.avg_night_db != null && agg.avg_night_db > nightDbLimit) {
          violations.push({ parameter: 'Noise (night)', value: agg.avg_night_db.toFixed(1), limit: nightDbLimit, unit: 'dB' });
          compliant = false;
        }
      }

      const reportCount = agg?.report_count ?? 0;
      const complianceStatus = reportCount === 0 ? 'no_data' : compliant ? 'compliant' : 'non_compliant';

      return {
        region: {
          _id: region._id,
          name: region.name,
          state: region.state,
        },
        report_count: reportCount,
        compliance_status: complianceStatus,
        compliant,
        violations,
        aggregates: agg
          ? {
              avg_pm25: agg.avg_pm25?.toFixed(2),
              avg_pm10: agg.avg_pm10?.toFixed(2),
              avg_ph: agg.avg_ph?.toFixed(2),
              avg_bod: agg.avg_bod?.toFixed(2),
            }
          : null,
      };
    });

    res.json({
      success: true,
      data: {
        standards,
        days,
        regions: result,
        summary: {
          total: result.length,
          compliant: result.filter((r) => r.compliance_status === 'compliant').length,
          non_compliant: result.filter((r) => r.compliance_status === 'non_compliant').length,
          no_data: result.filter((r) => r.compliance_status === 'no_data').length,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /admin/regions/:id/standards-dashboard
 * Single region's dashboard + comparison to preset industrial standards.
 */
const getRegionStandardsDashboard = async (req, res, next) => {
  try {
    const { id } = req.params;
    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 30));
    const fromDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const today = new Date(); today.setHours(0, 0, 0, 0);

    const region = await Region.findById(id).select('name state emission_limits').lean();
    if (!region) return res.status(404).json({ success: false, message: 'Region not found.' });

    let standards = DEFAULT_STANDARDS;
    try {
      const standardsDoc = await EmissionStandard.findOne().lean();
      if (standardsDoc) {
        standards = {
          air: { ...DEFAULT_STANDARDS.air, ...(standardsDoc.air || {}) },
          water: { ...DEFAULT_STANDARDS.water, ...(standardsDoc.water || {}) },
          noise: { ...DEFAULT_STANDARDS.noise, ...(standardsDoc.noise || {}) },
        };
      }
    } catch (_) {}

    const [industryCount, todayReports, aggregates] = await Promise.all([
      Industry.countDocuments({ region_id: id, is_active: true }),
      MonitoringReport.countDocuments({ region_id: id, date: { $gte: today } }),
      MonitoringReport.aggregate([
        { $match: { region_id: mongoose.Types.ObjectId(id), date: { $gte: fromDate } } },
        {
          $group: {
            _id: null,
            avg_pm25: { $avg: '$air_data.pm25' },
            avg_pm10: { $avg: '$air_data.pm10' },
            avg_so2: { $avg: '$air_data.so2' },
            avg_no2: { $avg: '$air_data.no2' },
            avg_co: { $avg: '$air_data.co' },
            avg_ph: { $avg: '$water_data.ph' },
            avg_bod: { $avg: '$water_data.bod' },
            avg_day_db: { $avg: '$noise_data.day_db' },
            avg_night_db: { $avg: '$noise_data.night_db' },
            report_count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const agg = aggregates[0] || {};
    const air = standards.air;
    const water = standards.water;
    const noise = standards.noise;
    const rLim = region.emission_limits || {};
    const violations = [];
    let compliant = true;

    if (agg.report_count > 0) {
      const pm25Limit = rLim.pm25 ?? air.pm25;
      const pm10Limit = rLim.pm10 ?? air.pm10;
      if (agg.avg_pm25 != null && agg.avg_pm25 > pm25Limit) {
        violations.push({ parameter: 'PM2.5', value: agg.avg_pm25.toFixed(1), limit: pm25Limit, unit: 'µg/m³' });
        compliant = false;
      }
      if (agg.avg_pm10 != null && agg.avg_pm10 > pm10Limit) {
        violations.push({ parameter: 'PM10', value: agg.avg_pm10.toFixed(1), limit: pm10Limit, unit: 'µg/m³' });
        compliant = false;
      }
      if (agg.avg_so2 != null && agg.avg_so2 > (rLim.so2 ?? air.so2)) {
        violations.push({ parameter: 'SO2', value: agg.avg_so2.toFixed(1), limit: (rLim.so2 ?? air.so2), unit: 'µg/m³' });
        compliant = false;
      }
      if (agg.avg_no2 != null && agg.avg_no2 > (rLim.no2 ?? air.no2)) {
        violations.push({ parameter: 'NO2', value: agg.avg_no2.toFixed(1), limit: (rLim.no2 ?? air.no2), unit: 'µg/m³' });
        compliant = false;
      }
      if (agg.avg_co != null && agg.avg_co > (rLim.co ?? air.co)) {
        violations.push({ parameter: 'CO', value: agg.avg_co.toFixed(2), limit: (rLim.co ?? air.co), unit: 'mg/m³' });
        compliant = false;
      }
      const phMin = rLim.ph_min ?? water.ph_min;
      const phMax = rLim.ph_max ?? water.ph_max;
      if (agg.avg_ph != null) {
        if (agg.avg_ph < phMin) {
          violations.push({ parameter: 'pH (low)', value: agg.avg_ph.toFixed(2), limit: phMin, unit: '' });
          compliant = false;
        }
        if (agg.avg_ph > phMax) {
          violations.push({ parameter: 'pH (high)', value: agg.avg_ph.toFixed(2), limit: phMax, unit: '' });
          compliant = false;
        }
      }
      if (agg.avg_bod != null && agg.avg_bod > (rLim.bod ?? water.bod)) {
        violations.push({ parameter: 'BOD', value: agg.avg_bod.toFixed(2), limit: (rLim.bod ?? water.bod), unit: 'mg/L' });
        compliant = false;
      }
      const dayDbLimit = rLim.noise_day ?? noise.day_db;
      const nightDbLimit = rLim.noise_night ?? noise.night_db;
      if (agg.avg_day_db != null && agg.avg_day_db > dayDbLimit) {
        violations.push({ parameter: 'Noise (day)', value: agg.avg_day_db.toFixed(1), limit: dayDbLimit, unit: 'dB' });
        compliant = false;
      }
      if (agg.avg_night_db != null && agg.avg_night_db > nightDbLimit) {
        violations.push({ parameter: 'Noise (night)', value: agg.avg_night_db.toFixed(1), limit: nightDbLimit, unit: 'dB' });
        compliant = false;
      }
    }

    const reportCount = agg.report_count ?? 0;
    const complianceStatus = reportCount === 0 ? 'no_data' : compliant ? 'compliant' : 'non_compliant';

    res.json({
      success: true,
      data: {
        region: {
          _id: region._id,
          name: region.name,
          state: region.state,
          emission_limits: region.emission_limits,
        },
        stats: {
          total_industries: industryCount,
          reports_today: todayReports,
          report_count_period: reportCount,
          days,
        },
        standards,
        comparison: {
          compliance_status: complianceStatus,
          compliant,
          violations,
          aggregates: reportCount > 0 ? {
            avg_pm25: agg.avg_pm25?.toFixed(2),
            avg_pm10: agg.avg_pm10?.toFixed(2),
            avg_so2: agg.avg_so2?.toFixed(2),
            avg_no2: agg.avg_no2?.toFixed(2),
            avg_co: agg.avg_co?.toFixed(2),
            avg_ph: agg.avg_ph?.toFixed(2),
            avg_bod: agg.avg_bod?.toFixed(2),
            avg_day_db: agg.avg_day_db?.toFixed(1),
            avg_night_db: agg.avg_night_db?.toFixed(1),
          } : null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getEmissionStandards,
  updateEmissionStandards,
  getRegionsCompliance,
  getRegionStandardsDashboard,
};
