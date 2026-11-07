// backend/src/routes/inventoryRoutes.js
const express = require('express');
const router = express.Router();
const inventoryController = require('../controllers/inventoryController');

// Product Inventory Endpoints
router.get('/', inventoryController.getProducts);
router.post('/add', inventoryController.addProduct);
router.post('/restock', inventoryController.restockItem);
router.put('/:id/retail-price', inventoryController.updateRetailPrice);

// Stock Purchases / Restock History Endpoint
router.get('/restock-history', inventoryController.getRestockHistory);

// Category Management Endpoints
router.get('/categories', inventoryController.getCategories);
router.post('/categories', inventoryController.addCategory);
router.put('/categories/:id', inventoryController.updateCategory);

module.exports = router;