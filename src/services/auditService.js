// backend/src/services/auditService.js
const db = require('../config/database');

const auditService = {
    logAction: ({ actorId, user_id, actionType, action_type, description, ipAddress, ip_address }) => {
        return new Promise((resolve, reject) => {
            const query = `
                INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at)
                VALUES (?, ?, ?, ?, datetime('now', '+1 hours'))
            `;
            
            const finalUserId = user_id || actorId || 1;
            const finalActionType = action_type || actionType || 'UNKNOWN_ACTION';
            const finalIp = ip_address || ipAddress || '127.0.0.1';

            db.run(query, [finalUserId, finalActionType, description, finalIp], function(err) {
                if (err) {
                    console.error('Failed to record audit log:', err.message);
                    return reject(err);
                }
                resolve(this ? this.lastID : null);
            });
        });
    }
};

module.exports = auditService;