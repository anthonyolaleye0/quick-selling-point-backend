// backend/src/routes/shiftRoutes.js
const express = require('express');
const router = express.Router();
const shiftController = require('../controllers/shiftController');

// Shift lifecycle & reporting routes
router.post('/open', shiftController.openShift);
router.post('/close', shiftController.closeShiftZReport);
router.get('/active/:cashier_id', shiftController.getActiveShift);
router.get('/', shiftController.getAllShifts);

// Cash drop & shift audit trail routes
router.post('/cash-drop', shiftController.logCashDrop);
router.get('/:shift_id/audit-trail', shiftController.getShiftAuditTrail);

module.exports = router;