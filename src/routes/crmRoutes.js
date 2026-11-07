// backend/src/routes/crmRoutes.js
const express = require('express');
const router = express.Router();
const crmController = require('../controllers/crmController');

// CRM Endpoints
router.get('/', crmController.getCustomers);
router.post('/add', crmController.addCustomer);
router.put('/:id', crmController.updateCustomer);
router.delete('/:id', crmController.deleteCustomer);

module.exports = router;