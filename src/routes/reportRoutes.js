// backend/src/routes/reportRoutes.js
const express = require('express');
const router = express.Router();
const reportController = require('../controllers/reportController');

router.get('/sales', reportController.getAllSales);
router.get('/receipt/:id', reportController.getTransactionReceipt);
router.get('/analysis', reportController.getBusinessAnalysisReport);
router.get('/vat-schedule', reportController.getVatScheduleReport);

module.exports = router;