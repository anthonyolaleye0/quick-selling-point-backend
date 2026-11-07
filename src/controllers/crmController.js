// backend/src/controllers/crmController.js
const crmService = require('../services/crmService');
const db = require('../config/database');

// Helper wrapper for async audit log insertion
const logAudit = (userId, actionType, description, ipAddress, createdAt) => {
    return new Promise((resolve) => {
        const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`;
        db.run(query, [userId || 1, actionType, description, ipAddress || '127.0.0.1', createdAt], (err) => {
            if (err) console.error('Failed to record CRM audit log:', err.message);
            resolve();
        });
    });
};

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

        try {
            const customerId = await crmService.addCustomer({ name, phone, email });

            const timestamp = new Date().toISOString();
            const userId = req.body.user_id || 1;
            const descriptionText = `Created new customer: "${name}" (Phone: ${phone || 'N/A'}, Email: ${email || 'N/A'})`;

            await logAudit(userId, 'CREATE_CUSTOMER', descriptionText, req.ip, timestamp);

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

            await logAudit(userId, 'UPDATE_CUSTOMER', descriptionText, req.ip, timestamp);

            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    deleteCustomer: async (req, res) => {
        const { id } = req.params;

        try {
            // Fetch customer details before deletion for a descriptive audit log
            db.get(`SELECT name, phone FROM customers WHERE id = ?`, [id], async (dbErr, customer) => {
                const customerDetails = customer ? `"${customer.name}" (${customer.phone || 'No phone'})` : `ID #${id}`;
                const timestamp = new Date().toISOString();
                const userId = req.body.user_id || 1;
                const descriptionText = `Deleted customer: ${customerDetails}`;

                await logAudit(userId, 'DELETE_CUSTOMER', descriptionText, req.ip, timestamp);
            });

            await crmService.deleteCustomer(id);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = crmController;