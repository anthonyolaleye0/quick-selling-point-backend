const db = require('./config/database');

const logAudit = (
  userId,
  actionType,
  description,
  ipAddress,
  createdAt,
  errorMessage,
) => {
  return new Promise((resolve, reject) => {
    const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`;
    db.run(
      query,
      [
        userId || 1,
        actionType,
        description,
        ipAddress || '127.0.0.1',
        createdAt,
      ],
      (err) => {
        if (err) console.error(errorMessage, err.message);
        resolve();
      },
    );
  });
};

module.exports = logAudit;
