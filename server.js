const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'frontend')));

// Promise wrapper around db.query
const q = (sql, params = []) =>
    new Promise((resolve, reject) =>
        db.query(sql, params, (err, results) => (err ? reject(err) : resolve(results)))
    );

// Helper: send error
const fail = (res, err, code = 500) => {
    console.error(err);
    res.status(code).json({ error: err.message || String(err) });
};

// =====================================================
// AUTH
// =====================================================
app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const rows = await q(
            `SELECT user_id, name, role, account_status
               FROM Users
              WHERE email = ? AND password_hash = ?`,
            [email, password]
        );

        if (!rows.length) {
            return res.status(401).json({ success: false, message: 'Invalid email or password.' });
        }
        const user = rows[0];
        if (user.account_status !== 'Active') {
            return res.status(403).json({ success: false, message: `Account is ${user.account_status.toLowerCase()}.` });
        }
        res.json({
            success: true,
            message: `Welcome back, ${user.name}!`,
            role: user.role,
            user_id: user.user_id,
            name: user.name
        });
    } catch (err) { fail(res, err); }
});

// =====================================================
// RIDER
// =====================================================
app.get('/api/rider/:id/profile', async (req, res) => {
    try {
        const rows = await q(
            `SELECT u.user_id, u.name, u.email, u.phone, u.account_status,
                    r.wallet_balance,
                    (SELECT COUNT(*) FROM Rides WHERE rider_id = u.user_id) AS total_rides,
                    (SELECT COUNT(*) FROM Rides WHERE rider_id = u.user_id AND status = 'Completed') AS completed_rides
               FROM Users u
               JOIN Riders r ON r.rider_id = u.user_id
              WHERE u.user_id = ?`,
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ error: 'Rider not found' });
        res.json(rows[0]);
    } catch (err) { fail(res, err); }
});

app.get('/api/rider/:id/rides', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.ride_id, r.pickup_loc, r.dropoff_loc, r.scheduled_time,
                    r.fare, r.status, r.driver_id,
                    du.name AS driver_name,
                    v.model AS vehicle_model, v.license_plate,
                    p.payment_status, p.payment_type, p.amount AS paid_amount,
                    pc.code AS promo_code,
                    (SELECT COUNT(*) FROM Ratings rt WHERE rt.ride_id = r.ride_id AND rt.rated_by = ?) AS rated
               FROM Rides r
          LEFT JOIN Users du ON du.user_id = r.driver_id
          LEFT JOIN Vehicles v ON v.vehicle_id = r.vehicle_id
          LEFT JOIN Payments p ON p.ride_id = r.ride_id
          LEFT JOIN PromoCodes pc ON pc.promo_id = r.promo_id
              WHERE r.rider_id = ?
              ORDER BY r.scheduled_time DESC`,
            [req.params.id, req.params.id]
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.get('/api/rider/:id/active-ride', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.*, du.name AS driver_name, du.phone AS driver_phone,
                    d.rating AS driver_rating,
                    v.model AS vehicle_model, v.license_plate, v.color, v.vehicle_type
               FROM Rides r
          LEFT JOIN Users du ON du.user_id = r.driver_id
          LEFT JOIN Drivers d ON d.driver_id = r.driver_id
          LEFT JOIN Vehicles v ON v.vehicle_id = r.vehicle_id
              WHERE r.rider_id = ?
                AND r.status IN ('Requested','Accepted','En Route','In Progress')
              ORDER BY r.scheduled_time DESC
              LIMIT 1`,
            [req.params.id]
        );
        res.json(rows[0] || null);
    } catch (err) { fail(res, err); }
});

app.post('/api/rider/:id/rides', async (req, res) => {
    try {
        const pickup_loc = (req.body.pickup_loc || '').trim();
        const dropoff_loc = (req.body.dropoff_loc || '').trim();
        const promo_code = (req.body.promo_code || '').trim().toUpperCase();
        const fare = req.body.fare;
        if (!pickup_loc || !dropoff_loc) return res.status(400).json({ error: 'Pickup & dropoff required.' });
        if (pickup_loc.toLowerCase() === dropoff_loc.toLowerCase()) {
            return res.status(400).json({ error: 'Pickup and dropoff must differ.' });
        }

        // Check if rider is active
        const rCheck = await q(`SELECT account_status FROM Users WHERE user_id = ?`, [req.params.id]);
        if (!rCheck.length || rCheck[0].account_status !== 'Active') {
            return res.status(403).json({ error: 'Your account is suspended or banned.' });
        }

        // Block if rider already has a non-terminal ride
        const active = await q(
            `SELECT ride_id FROM Rides
              WHERE rider_id = ? AND status IN ('Requested','Accepted','En Route','In Progress')
              LIMIT 1`,
            [req.params.id]
        );
        if (active.length) {
            return res.status(409).json({ error: 'You already have an active ride. Finish or cancel it first.' });
        }

        let promo_id = null;
        let final_fare = Number(fare) || 250;
        if (promo_code) {
            const promos = await q(
                `SELECT * FROM PromoCodes WHERE code = ? AND status='Active' AND expiry_date >= CURDATE()`,
                [promo_code]
            );
            if (!promos.length) return res.status(400).json({ error: 'Invalid or expired promo code.' });
            promo_id = promos[0].promo_id;
            final_fare = +(final_fare * (1 - promos[0].discount_percentage / 100)).toFixed(2);
        }

        const result = await q(
            `INSERT INTO Rides (rider_id, pickup_loc, dropoff_loc, fare, status, promo_id)
             VALUES (?, ?, ?, ?, 'Requested', ?)`,
            [req.params.id, pickup_loc, dropoff_loc, final_fare, promo_id]
        );

        res.json({ success: true, ride_id: result.insertId, fare: final_fare });
    } catch (err) { fail(res, err); }
});

app.post('/api/rides/:ride_id/cancel', async (req, res) => {
    try {
        await q(
            `UPDATE Rides SET status='Cancelled'
              WHERE ride_id=? AND status IN ('Requested','Accepted')`,
            [req.params.ride_id]
        );
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.post('/api/rides/:ride_id/rate', async (req, res) => {
    try {
        const { score, comment, rated_by, rated_to } = req.body;
        if (!score || score < 1 || score > 5) {
            return res.status(400).json({ error: 'Score must be between 1 and 5.' });
        }
        const ride = await q(`SELECT status FROM Rides WHERE ride_id = ?`, [req.params.ride_id]);
        if (!ride.length) return res.status(404).json({ error: 'Ride not found.' });
        if (ride[0].status !== 'Completed') {
            return res.status(400).json({ error: 'Can only rate completed rides.' });
        }
        const existing = await q(
            `SELECT rating_id FROM Ratings WHERE ride_id = ? AND rated_by = ?`,
            [req.params.ride_id, rated_by]
        );
        if (existing.length) {
            return res.status(409).json({ error: 'You already rated this ride.' });
        }
        await q(
            `INSERT INTO Ratings (ride_id, rated_to, rated_by, comment, score)
             VALUES (?, ?, ?, ?, ?)`,
            [req.params.ride_id, rated_to, rated_by, comment || null, score]
        );
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.post('/api/rides/:ride_id/pay', async (req, res) => {
    try {
        const { payment_type } = req.body;
        if (!['Cash','Wallet','Card'].includes(payment_type)) {
            return res.status(400).json({ error: 'Invalid payment type.' });
        }
        const rideRows = await q(`SELECT fare, rider_id, status FROM Rides WHERE ride_id = ?`, [req.params.ride_id]);
        if (!rideRows.length) return res.status(404).json({ error: 'Ride not found.' });
        const { fare, rider_id, status } = rideRows[0];
        if (status === 'Cancelled') return res.status(400).json({ error: 'Cannot pay for a cancelled ride.' });

        // Reject if already paid
        const paid = await q(
            `SELECT payment_status FROM Payments WHERE ride_id = ?`,
            [req.params.ride_id]
        );
        if (paid.length && paid[0].payment_status === 'Paid') {
            return res.status(409).json({ error: 'This ride is already paid.' });
        }

        // Wallet must have enough balance
        if (payment_type === 'Wallet') {
            const w = await q(`SELECT wallet_balance FROM Riders WHERE rider_id = ?`, [rider_id]);
            if (!w.length || Number(w[0].wallet_balance) < Number(fare)) {
                return res.status(400).json({ error: 'Insufficient wallet balance.' });
            }
        }

        if (paid.length) {
            await q(
                `UPDATE Payments SET payment_status='Paid', payment_type=?, transaction_date=NOW()
                  WHERE ride_id=?`,
                [payment_type, req.params.ride_id]
            );
        } else {
            await q(
                `INSERT INTO Payments (ride_id, payment_type, amount, payment_status)
                 VALUES (?, ?, ?, 'Pending')`,
                [req.params.ride_id, payment_type, fare]
            );
            await q(
                `UPDATE Payments SET payment_status='Paid', transaction_date=NOW() WHERE ride_id=?`,
                [req.params.ride_id]
            );
        }

        if (payment_type === 'Wallet') {
            await q(
                `UPDATE Riders SET wallet_balance = GREATEST(wallet_balance - ?, 0) WHERE rider_id = ?`,
                [fare, rider_id]
            );
        }
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.post('/api/rider/:id/wallet/topup', async (req, res) => {
    try {
        const { amount } = req.body;
        const amt = Number(amount);
        if (!amt || amt <= 0) return res.status(400).json({ error: 'Invalid amount' });
        await q(`UPDATE Riders SET wallet_balance = wallet_balance + ? WHERE rider_id = ?`, [amt, req.params.id]);
        const rows = await q(`SELECT wallet_balance FROM Riders WHERE rider_id = ?`, [req.params.id]);
        res.json({ success: true, wallet_balance: rows[0].wallet_balance });
    } catch (err) { fail(res, err); }
});

// Validate promo
app.get('/api/promos/code/:code', async (req, res) => {
    try {
        const rows = await q(
            `SELECT promo_id, code, discount_percentage, expiry_date, status
               FROM PromoCodes
              WHERE code = ? AND status='Active' AND expiry_date >= CURDATE()`,
            [req.params.code]
        );
        if (!rows.length) return res.status(404).json({ error: 'Invalid or expired code' });
        res.json(rows[0]);
    } catch (err) { fail(res, err); }
});

// =====================================================
// DRIVER
// =====================================================
app.get('/api/driver/:id/profile', async (req, res) => {
    try {
        const rows = await q(
            `SELECT u.user_id, u.name, u.email, u.phone, u.account_status,
                    d.license_num, d.cnic, d.verification_status, d.rating, d.availability,
                    v.vehicle_id, v.model, v.license_plate, v.color, v.year, v.vehicle_type, v.is_verified,
                    (SELECT COUNT(*) FROM Rides r WHERE r.driver_id = d.driver_id AND r.status='Completed') AS completed_trips,
                    d.wallet_balance AS total_earnings
               FROM Users u
               JOIN Drivers d ON d.driver_id = u.user_id
          LEFT JOIN Vehicles v ON v.driver_id = d.driver_id
              WHERE u.user_id = ?
              LIMIT 1`,
            [req.params.id]
        );
        if (!rows.length) return res.status(404).json({ error: 'Driver not found' });
        res.json(rows[0]);
    } catch (err) { fail(res, err); }
});

app.get('/api/driver/:id/available-rides', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.ride_id, r.pickup_loc, r.dropoff_loc, r.scheduled_time, r.fare,
                    u.name AS rider_name, u.phone AS rider_phone
               FROM Rides r
               JOIN Users u ON u.user_id = r.rider_id
              WHERE r.status='Requested' AND r.driver_id IS NULL
              ORDER BY r.scheduled_time DESC`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.get('/api/driver/:id/active-ride', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.*, u.name AS rider_name, u.phone AS rider_phone
               FROM Rides r
               JOIN Users u ON u.user_id = r.rider_id
              WHERE r.driver_id = ?
                AND r.status IN ('Accepted','En Route','In Progress')
              ORDER BY r.scheduled_time DESC
              LIMIT 1`,
            [req.params.id]
        );
        res.json(rows[0] || null);
    } catch (err) { fail(res, err); }
});

app.get('/api/driver/:id/rides', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.ride_id, r.pickup_loc, r.dropoff_loc, r.scheduled_time, r.fare, r.status,
                    u.name AS rider_name, u.user_id AS rider_id,
                    p.payment_status,
                    (SELECT COUNT(*) FROM Ratings rt WHERE rt.ride_id = r.ride_id AND rt.rated_by = ?) AS rated
               FROM Rides r
               JOIN Users u ON u.user_id = r.rider_id
          LEFT JOIN Payments p ON p.ride_id = r.ride_id
              WHERE r.driver_id = ?
              ORDER BY r.scheduled_time DESC`,
            [req.params.id, req.params.id]
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.post('/api/driver/:id/availability', async (req, res) => {
    try {
        const { availability } = req.body;
        if (!['Online', 'Offline', 'On Trip'].includes(availability)) {
            return res.status(400).json({ error: 'Invalid availability' });
        }
        await q(`UPDATE Drivers SET availability=? WHERE driver_id=?`, [availability, req.params.id]);
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.post('/api/rides/:ride_id/accept', async (req, res) => {
    try {
        const { driver_id } = req.body;
        
        // Check if driver is Active
        const dCheck = await q(`SELECT account_status FROM Users WHERE user_id = ?`, [driver_id]);
        if (!dCheck.length || dCheck[0].account_status !== 'Active') {
            return res.status(403).json({ error: 'Your account is suspended. You cannot accept rides.' });
        }

        // Get vehicle for driver
        const v = await q(`SELECT vehicle_id FROM Vehicles WHERE driver_id = ? LIMIT 1`, [driver_id]);
        const vehicle_id = v[0]?.vehicle_id || null;
        const result = await q(
            `UPDATE Rides
                SET driver_id=?, vehicle_id=?, status='Accepted'
              WHERE ride_id=? AND status='Requested' AND driver_id IS NULL`,
            [driver_id, vehicle_id, req.params.ride_id]
        );
        if (result.affectedRows === 0) return res.status(409).json({ error: 'Ride already taken or unavailable.' });
        await q(`UPDATE Drivers SET availability='On Trip' WHERE driver_id=?`, [driver_id]);
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.post('/api/rides/:ride_id/status', async (req, res) => {
    try {
        const { status } = req.body;
        const allowed = ['Accepted', 'En Route', 'In Progress', 'Completed', 'Cancelled'];
        if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
        await q(`UPDATE Rides SET status=? WHERE ride_id=?`, [status, req.params.ride_id]);
        // If completing trip without payment, free the driver
        if (status === 'Completed' || status === 'Cancelled') {
            const r = await q(`SELECT driver_id FROM Rides WHERE ride_id=?`, [req.params.ride_id]);
            if (r[0]?.driver_id) {
                await q(`UPDATE Drivers SET availability='Online' WHERE driver_id=?`, [r[0].driver_id]);
            }
        }
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

// Calls the stored procedure
app.post('/api/rides/:ride_id/calculate-fare', async (req, res) => {
    try {
        const { distance, duration_mins, is_peak_hour } = req.body;
        await q(`CALL CalculateFinalFare(?, ?, ?, ?)`, [
            req.params.ride_id,
            Number(distance),
            Number(duration_mins),
            is_peak_hour ? 1 : 0
        ]);
        const rows = await q(`SELECT fare FROM Rides WHERE ride_id=?`, [req.params.ride_id]);
        res.json({ success: true, fare: rows[0]?.fare });
    } catch (err) { fail(res, err); }
});

// =====================================================
// ADMIN
// =====================================================
app.get('/api/admin/stats', async (req, res) => {
    try {
        const [users, riders, drivers, rides, completed, revenue, online, pending] = await Promise.all([
            q(`SELECT COUNT(*) AS n FROM Users`),
            q(`SELECT COUNT(*) AS n FROM Users WHERE role='Rider'`),
            q(`SELECT COUNT(*) AS n FROM Users WHERE role='Driver'`),
            q(`SELECT COUNT(*) AS n FROM Rides`),
            q(`SELECT COUNT(*) AS n FROM Rides WHERE status='Completed'`),
            q(`SELECT COALESCE(SUM(amount),0) AS total FROM Payments WHERE payment_status='Paid'`),
            q(`SELECT COUNT(*) AS n FROM Drivers WHERE availability='Online'`),
            q(`SELECT COUNT(*) AS n FROM Drivers WHERE verification_status='Pending'`)
        ]);
        res.json({
            total_users: users[0].n,
            total_riders: riders[0].n,
            total_drivers: drivers[0].n,
            total_rides: rides[0].n,
            completed_rides: completed[0].n,
            total_revenue: revenue[0].total,
            online_drivers: online[0].n,
            pending_drivers: pending[0].n
        });
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/users', async (req, res) => {
    try {
        const rows = await q(
            `SELECT u.user_id, u.name, u.email, u.phone, u.role, u.account_status,
                    d.rating AS driver_rating, d.availability AS driver_availability,
                    d.verification_status,
                    r.wallet_balance
               FROM Users u
          LEFT JOIN Drivers d ON d.driver_id = u.user_id
          LEFT JOIN Riders  r ON r.rider_id  = u.user_id
              ORDER BY u.user_id ASC`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.post('/api/admin/users/:id/status', async (req, res) => {
    try {
        const { account_status } = req.body;
        if (!['Active', 'Suspended', 'Banned'].includes(account_status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }
        await q(`UPDATE Users SET account_status=? WHERE user_id=?`, [account_status, req.params.id]);
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/rides', async (req, res) => {
    try {
        const rows = await q(
            `SELECT r.ride_id, r.pickup_loc, r.dropoff_loc, r.scheduled_time, r.fare, r.status,
                    ur.name AS rider_name,
                    ud.name AS driver_name,
                    p.payment_status, p.payment_type,
                    pc.code AS promo_code
               FROM Rides r
               JOIN Users ur ON ur.user_id = r.rider_id
          LEFT JOIN Users ud ON ud.user_id = r.driver_id
          LEFT JOIN Payments p ON p.ride_id = r.ride_id
          LEFT JOIN PromoCodes pc ON pc.promo_id = r.promo_id
              ORDER BY r.scheduled_time DESC
              LIMIT 200`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/payments', async (req, res) => {
    try {
        const rows = await q(
            `SELECT p.payment_id, p.ride_id, p.payment_type, p.amount, p.payment_status, p.transaction_date,
                    ur.name AS rider_name, ud.name AS driver_name
               FROM Payments p
               JOIN Rides r ON r.ride_id = p.ride_id
               JOIN Users ur ON ur.user_id = r.rider_id
          LEFT JOIN Users ud ON ud.user_id = r.driver_id
              ORDER BY p.transaction_date DESC
              LIMIT 200`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/drivers', async (req, res) => {
    try {
        const rows = await q(
            `SELECT d.driver_id, u.name, u.email, u.phone, u.account_status,
                    d.license_num, d.cnic, d.verification_status, d.rating, d.availability,
                    v.model, v.license_plate, v.vehicle_type, v.is_verified
               FROM Drivers d
               JOIN Users u ON u.user_id = d.driver_id
          LEFT JOIN Vehicles v ON v.driver_id = d.driver_id
              ORDER BY d.driver_id ASC`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.post('/api/admin/drivers/:id/verify', async (req, res) => {
    try {
        const { verification_status } = req.body;
        if (!['Pending', 'Verified', 'Rejected'].includes(verification_status)) {
            return res.status(400).json({ error: 'Invalid status' });
        }
        await q(`UPDATE Drivers SET verification_status=? WHERE driver_id=?`, [verification_status, req.params.id]);
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/promos', async (req, res) => {
    try {
        const rows = await q(`SELECT * FROM PromoCodes ORDER BY expiry_date DESC`);
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.post('/api/admin/promos', async (req, res) => {
    try {
        const { code, discount_percentage, expiry_date } = req.body;
        if (!code || !discount_percentage || !expiry_date) {
            return res.status(400).json({ error: 'Missing fields' });
        }
        await q(
            `INSERT INTO PromoCodes (code, discount_percentage, expiry_date, usage_count, status)
             VALUES (?, ?, ?, 0, 'Active')`,
            [code.toUpperCase(), discount_percentage, expiry_date]
        );
        res.json({ success: true });
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/top-drivers', async (req, res) => {
    try {
        const rows = await q(`SELECT * FROM TopDriversView`);
        res.json(rows);
    } catch (err) { fail(res, err); }
});

app.get('/api/admin/ratings', async (req, res) => {
    try {
        const rows = await q(
            `SELECT rt.rating_id, rt.score, rt.comment,
                    rt.ride_id,
                    ub.name AS rated_by_name,
                    ut.name AS rated_to_name, ut.role AS rated_to_role
               FROM Ratings rt
               JOIN Users ub ON ub.user_id = rt.rated_by
               JOIN Users ut ON ut.user_id = rt.rated_to
              ORDER BY rt.rating_id DESC
              LIMIT 100`
        );
        res.json(rows);
    } catch (err) { fail(res, err); }
});

// =====================================================
const PORT = 5000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
