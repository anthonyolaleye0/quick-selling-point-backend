// backend/src/controllers/expenseController.js
const expenseService = require('../services/expenseService');
const db = require('../config/database');

// Helper wrapper for async audit log insertion
const logAudit = (userId, actionType, description, ipAddress, createdAt) => {
    return new Promise((resolve) => {
        const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`;
        db.run(query, [userId || 1, actionType, description, ipAddress || '127.0.0.1', createdAt], (err) => {
            if (err) console.error('Failed to record expense audit log:', err.message);
            resolve();
        });
    });
};

const expenseController = {
    getExpenses: async (req, res) => {
        try {
            const expenses = await expenseService.getAllExpenses();
            res.json(expenses);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    addExpense: async (req, res) => {
        const { category, amount, expense_date, description } = req.body;
        if (!category || amount === undefined || Number(amount) <= 0) {
            return res.status(400).json({ error: 'Category and a valid expense amount are required.' });
        }

        try {
            const expenseId = await expenseService.addExpense(req.body);

            const timestamp = new Date().toISOString();
            const userId = req.body.user_id || 1;
            const descriptionText = `Recorded expense [${category}]: ₦${Number(amount).toFixed(2)} - "${description || 'No description'}"`;

            await logAudit(userId, 'ADD_EXPENSE', descriptionText, req.ip, timestamp);

            res.json({ success: true, expenseId, message: 'Expense recorded successfully.' });
        } catch (err) {
            console.error("CRITICAL BACKEND ADD EXPENSE ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    },

    updateExpense: async (req, res) => {
        const { id } = req.params;
        const { category, amount, description } = req.body;
        if (!category || amount === undefined || Number(amount) <= 0) {
            return res.status(400).json({ error: 'Category and a valid expense amount are required.' });
        }

        try {
            await expenseService.updateExpense(id, req.body);

            const timestamp = new Date().toISOString();
            const userId = req.body.user_id || 1;
            const descriptionText = `Updated expense ID #${id} [${category}]: ₦${Number(amount).toFixed(2)} - "${description || 'No description'}"`;

            await logAudit(userId, 'UPDATE_EXPENSE', descriptionText, req.ip, timestamp);

            res.json({ success: true, message: 'Expense updated successfully.' });
        } catch (err) {
            console.error("CRITICAL BACKEND UPDATE EXPENSE ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    },

    deleteExpense: async (req, res) => {
        const { id } = req.params;
        try {
            // Fetch expense details before deletion for a readable audit log
            db.get(`SELECT category, amount FROM expenses WHERE id = ?`, [id], async (dbErr, expense) => {
                const expenseDetails = expense ? `${expense.category} (₦${expense.amount})` : `ID #${id}`;
                const timestamp = new Date().toISOString();
                const userId = req.body.user_id || 1;
                const descriptionText = `Deleted operating expense: ${expenseDetails}`;

                await logAudit(userId, 'DELETE_EXPENSE', descriptionText, req.ip, timestamp);
            });

            await expenseService.deleteExpense(id);
            res.json({ success: true, message: 'Expense deleted successfully.' });
        } catch (err) {
            console.error("CRITICAL BACKEND DELETE EXPENSE ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = expenseController;