// backend/src/controllers/crmController.js
const crmService = require('../services/crmService');
const db = require('../config/database');
const logAudit = require('../utils');

const errorMsg = 'Failed to record CRM audit log:';

const crmController = {
  getCustomers: async (req, res) => {
    try {
      const customers = await crmService.getAllCustomers();
      res.json(customers);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  addCustomer: async (req, res) => {
    const { name, phone, email } = req.body;
    if (!name) {
      return res.status(400).json({ error: 'Customer name is required.' });
    }

    if (!phone) {
      return res.status(400).json({ error: 'Customer phone is required.' });
    }

    if (!email) {
      return res.status(400).json({ error: 'Customer email is required.' });
    }

    try {
      const customerId = await crmService.addCustomer({ name, phone, email });

      const timestamp = new Date().toISOString();
      const userId = req.body.user_id || 1;
      const descriptionText = `Created new customer: "${name}" (Phone: ${phone || 'N/A'}, Email: ${email || 'N/A'})`;

      await logAudit(
        userId,
        'CREATE_CUSTOMER',
        descriptionText,
        req.ip,
        timestamp,
        errorMsg,
      );

      res.json({ success: true, customerId });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  updateCustomer: async (req, res) => {
    const { id } = req.params;
    const { name, phone, email } = req.body;

    try {
      await crmService.updateCustomer(id, { name, phone, email });

      const timestamp = new Date().toISOString();
      const userId = req.body.user_id || 1;
      const descriptionText = `Updated customer ID #${id}: "${name}" (Phone: ${phone || 'N/A'}, Email: ${email || 'N/A'})`;

      await logAudit(
        userId,
        'UPDATE_CUSTOMER',
        descriptionText,
        req.ip,
        timestamp,
        errorMsg,
      );

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },

  deleteCustomer: async (req, res) => {
    const { id } = req.params;

    try {
      // Fetch customer details before deletion for a descriptive audit log
      db.get(
        `SELECT name, phone FROM customers WHERE id = ?`,
        [id],
        async (dbErr, customer) => {
          const customerDetails = customer
            ? `"${customer.name}" (${customer.phone || 'No phone'})`
            : `ID #${id}`;
          const timestamp = new Date().toISOString();
          const userId =
            req.body?.user_id || req.query?.user_id || req.user?.id || 1;
          const descriptionText = `Deleted customer: ${customerDetails}`;

          await logAudit(
            userId,
            'DELETE_CUSTOMER',
            descriptionText,
            req.ip,
            timestamp,
            errorMsg,
          );
        },
      );

      await crmService.deleteCustomer(id);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
};

module.exports = crmController;
