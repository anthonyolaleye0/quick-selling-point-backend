// backend/src/controllers/auditController.js
const db = require('../config/database');

const getAuditLogs = (req, res) => {
    const query = `
        SELECT a.*, COALESCE(u.name, 'System / Guest') as user_name 
        FROM audit_logs a 
        LEFT JOIN users u ON a.user_id = u.id 
        ORDER BY a.created_at DESC 
        LIMIT 100
    `;
    db.all(query, [], (err, rows) => {
        if (err) {
            console.error('Error fetching audit logs:', err.message);
            return res.status(500).json({ error: 'Failed to retrieve audit logs' });
        }
        res.json({ logs: rows });
    });
};

const logActivity = (param1, param2, param3, param4) => {
    let userId = null;
    let actionType = 'SYSTEM_ACTION';
    let description = '';
    let ipAddress = '127.0.0.1';

    // Support object invocation or positional parameters
    if (typeof param1 === 'object' && param1 !== null) {
        userId = param1.userId || param1.actorId || null;
        actionType = param1.actionType || 'SYSTEM_ACTION';
        description = param1.description || '';
        ipAddress = param1.ipAddress || param1.ip || '127.0.0.1';
    } else {
        // Positional: (userId, actionType, description, ipAddress)
        // If param1 is a string instead of a number/null, they might have passed actionType first
        if (typeof param1 === 'string' &&isNaN(param1)) {
            actionType = param1;
            description = param2;
            userId = param3 || null;
            ipAddress = param4 || '127.0.0.1';
        } else {
            userId = param1 || null;
            actionType = param2 || 'SYSTEM_ACTION';
            description = param3 || '';
            ipAddress = param4 || '127.0.0.1';
        }
    }

    const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address) VALUES (?, ?, ?, ?)`;
    db.run(query, [userId, actionType, description, ipAddress], (err) => {
        if (err) {
            console.error('Failed to save audit log:', err.message);
        }
    });
};

module.exports = { getAuditLogs, logActivity };