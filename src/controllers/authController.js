// backend/src/controllers/authController.js
const db = require('../config/database');
const bcrypt = require('bcrypt');
const { logActivity } = require('./auditController');

const login = async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ error: 'Email and password are required' });
    }

    const query = `SELECT * FROM users WHERE email = ? AND is_active = 1`;
    db.get(query, [email], async (err, user) => {
        if (err) {
            console.error('Database error during authentication:', err);
            return res.status(500).json({ error: 'Database error during authentication' });
        }
        if (!user) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }

        try {
            // Verify password via bcrypt (with fallback for legacy plaintext rows)
            const isMatch = await bcrypt.compare(password, user.password_hash).catch(() => password === user.password_hash);

            if (!isMatch) {
                return res.status(401).json({ error: 'Invalid email or password' });
            }

            // Log successful login safely
            if (typeof logActivity === 'function') {
                logActivity(user.id, 'LOGIN', `User ${user.name} logged in successfully`, req.ip);
            }

            // Return user profile (exclude password hash)
            const { password_hash: _, ...userProfile } = user;
            res.json({
                message: 'Login successful',
                user: userProfile,
                token: `qsp-token-${user.id}-${Date.now()}`
            });
        } catch (authErr) {
            console.error('Authentication error:', authErr);
            res.status(500).json({ error: 'Server error during authentication' });
        }
    });
};

module.exports = { login };