// backend/runSql.js
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const path = require('path');

const dbPath = path.resolve(__dirname, 'database.sqlite'); 
const db = new sqlite3.Database(dbPath, async (err) => {
    if (err) {
        console.error('Database connection error:', err.message);
        return;
    }

    try {
        // Generate a true, valid bcrypt hash for 'admin123'
        const validHash = await bcrypt.hash('admin123', 10);

        const query = `UPDATE users SET password_hash = ? WHERE id = 1 OR role = 'Admin';`;

        db.run(query, [validHash], function(updateErr) {
            if (updateErr) {
                console.error('SQL Execution Error:', updateErr.message);
            } else {
                console.log(`Successfully reset admin password! Rows updated: ${this.changes}`);
            }
            
            // Print out users so you can verify the email to log in with
            db.all("SELECT id, name, email, role FROM users", [], (err, rows) => {
                if (!err) {
                    console.log("\nRegistered Users in Database:");
                    console.table(rows);
                }
                db.close();
            });
        });
    } catch (hashErr) {
        console.error('Hashing error:', hashErr);
        db.close();
    }
});