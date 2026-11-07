// backend/src/controllers/userController.js
const db = require('../config/database');
const bcrypt = require('bcrypt');
const auditService = require('../services/auditService');

// Helper to extract IP address safely from requests
const getIp = (req) => req.ip || req.connection?.remoteAddress || '127.0.0.1';

// Fetch all users
const getUsers = (req, res) => {
    db.all('SELECT id, name, email, role, is_active, created_at FROM users', [], (err, rows) => {
        if (err) {
            console.error('Error fetching users:', err.message);
            return res.status(500).json({ error: 'Failed to fetch users' });
        }
        res.json(rows);
    });
};

// Create a new user with proper password hashing
const createUser = async (req, res) => {
    const { name, email, password, role } = req.body;
    const plainPassword = password || 'default123';
    
    try {
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(plainPassword, saltRounds);

        const query = 'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)';
        
        db.run(query, [name, email, passwordHash, role || 'Cashier'], async function(err) {
            if (err) {
                console.error('Error creating user:', err.message);
                return res.status(400).json({ error: 'Failed to create user (Email may already exist)' });
            }

            const newUserId = this.lastID;
            const actorId = req.user?.id || req.headers['x-user-id'] || 1;
            
            await auditService.logAction({
                actorId,
                actionType: 'CREATE_USER',
                module: 'USER_MANAGEMENT',
                description: `Created new user account: ${name} (${email}) with role [${role || 'Cashier'}]`,
                ipAddress: getIp(req)
            });

            res.json({ message: 'User created successfully', userId: newUserId });
        });
    } catch (err) {
        console.error('Error hashing password during creation:', err);
        res.status(500).json({ error: 'Server error creating user' });
    }
};

// Update an existing user (role or status)
const updateUser = (req, res) => {
    const userId = req.params.id;
    const { role, is_active } = req.body;

    db.get('SELECT name, role, is_active FROM users WHERE id = ?', [userId], (fetchErr, targetUser) => {
        if (fetchErr || !targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        const fields = [];
        const values = [];
        const changesDesc = [];

        if (role !== undefined && role !== targetUser.role) {
            fields.push('role = ?');
            values.push(role);
            changesDesc.push(`role changed from '${targetUser.role}' to '${role}'`);
        }
        if (is_active !== undefined && is_active !== targetUser.is_active) {
            fields.push('is_active = ?');
            values.push(is_active);
            changesDesc.push(`status changed to ${is_active ? 'Active' : 'Deactivated'}`);
        }

        if (fields.length === 0) {
            return res.status(400).json({ error: 'No changes provided for update' });
        }

        values.push(userId);
        const query = `UPDATE users SET ${fields.join(', ')} WHERE id = ?`;

        db.run(query, values, async function(err) {
            if (err) {
                console.error('Error updating user:', err.message);
                return res.status(500).json({ error: 'Failed to update user' });
            }

            const actorId = req.user?.id || req.headers['x-user-id'] || 1;
            await auditService.logAction({
                actorId,
                actionType: 'UPDATE_USER',
                module: 'USER_MANAGEMENT',
                description: `Updated user [ID: ${userId}] - ${changesDesc.join(', ')}`,
                ipAddress: getIp(req)
            });

            res.json({ message: 'User updated successfully' });
        });
    });
};

// Delete a user
const deleteUser = (req, res) => {
    const userId = req.params.id;

    if (userId == 1) {
        return res.status(400).json({ error: 'Cannot delete the primary system administrator.' });
    }

    db.get('SELECT name, email FROM users WHERE id = ?', [userId], (fetchErr, targetUser) => {
        if (fetchErr || !targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        db.run('DELETE FROM users WHERE id = ?', [userId], async function(err) {
            if (err) {
                console.error('Error deleting user:', err.message);
                return res.status(500).json({ error: 'Failed to delete user' });
            }

            const actorId = req.user?.id || req.headers['x-user-id'] || 1;
            await auditService.logAction({
                actorId,
                actionType: 'DELETE_USER',
                module: 'USER_MANAGEMENT',
                description: `Deleted user account: ${targetUser.name} (${targetUser.email})`,
                ipAddress: getIp(req)
            });

            res.json({ message: 'User deleted successfully' });
        });
    });
};

// Change user password
const changePassword = async (req, res) => {
    const userId = req.params.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Both current and new passwords are required.' });
    }

    db.get('SELECT * FROM users WHERE id = ?', [userId], async (err, user) => {
        if (err || !user) {
            return res.status(404).json({ error: 'User not found' });
        }

        try {
            const isMatch = await bcrypt.compare(currentPassword, user.password_hash).catch(() => currentPassword === user.password_hash);

            if (!isMatch) {
                return res.status(400).json({ error: 'Incorrect current password.' });
            }

            const saltRounds = 10;
            const newPasswordHash = await bcrypt.hash(newPassword, saltRounds);

            db.run('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, userId], async function(updateErr) {
                if (updateErr) {
                    console.error('Error updating password:', updateErr.message);
                    return res.status(500).json({ error: 'Failed to update password.' });
                }

                await auditService.logAction({
                    actorId: userId,
                    actionType: 'PASSWORD_CHANGE',
                    module: 'USER_MANAGEMENT',
                    description: `User ${user.name} successfully updated their password`,
                    ipAddress: getIp(req)
                });

                res.json({ message: 'Password updated successfully.' });
            });
        } catch (hashErr) {
            console.error('Password hashing error:', hashErr);
            res.status(500).json({ error: 'Server error processing password.' });
        }
    });
};

module.exports = { getUsers, createUser, updateUser, deleteUser, changePassword };