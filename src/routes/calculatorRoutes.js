// backend/src/routes/calculatorRoutes.js
const express = require('express');
const router = express.Router();
const calculatorController = require('../controllers/calculatorController');

router.post('/log', calculatorController.recordCalculation);

module.exports = router;