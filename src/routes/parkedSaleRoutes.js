// backend/src/routes/parkedSaleRoutes.js
const express = require('express');
const router = express.Router();
const parkedSaleController = require('../controllers/parkedSaleController');

router.post('/park', parkedSaleController.parkSale);
router.get('/parked', parkedSaleController.getParkedSales);
router.delete('/parked/:id', parkedSaleController.deleteParkedSale);

router.use((err, req, res, next) => {
    console.error('Parked Sale Route Error:', err.stack);
    res.status(500).json({ error: 'Internal server error on parked sales route.' });
});

module.exports = router;