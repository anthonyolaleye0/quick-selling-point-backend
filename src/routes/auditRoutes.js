// backend/src/routes/auditRoutes.js
const express = require('express');
const router = express.Router();
const db = require('../config/database');

// GET /api/audit-logs
router.get('/', (req, res) => {
    const query = `
        SELECT 
            T1.id,
            T1.action_type,
            T1.description,
            T1.ip_address,
            T1.created_at,
            COALESCE(T2.name, 'System / Guest') as user_name
        FROM audit_logs T1
        LEFT JOIN users T2 ON T1.user_id = T2.id
        ORDER BY T1.created_at DESC
        LIMIT 100
    `;

    db.all(query, [], (err, rows) => {
        if (err) {
            console.error('Error fetching audit logs:', err.message);
            return res.status(500).json({ error: err.message });
        }
        res.json({ logs: rows });
    });
});

module.exports = router;