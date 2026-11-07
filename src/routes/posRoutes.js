// backend/src/routes/posRoutes.js
const express = require('express');
const router = express.Router();
const posController = require('../controllers/posController');

// Define POS routes
router.get('/products', posController.getProducts);
router.post('/checkout', posController.checkout);
router.get('/receipts/:id', posController.getReceipt);
router.post('/redeem-points', posController.redeemPoints);
router.post('/sync-offline-sales', posController.syncOfflineSales);

module.exports = router;