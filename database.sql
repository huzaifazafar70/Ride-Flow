CREATE DATABASE IF NOT EXISTS RideFlow;
USE RideFlow;

-- User Table --
CREATE TABLE if not exists Users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    phone VARCHAR(20) NOT NULL,
    role ENUM('Admin', 'Rider', 'Driver') NOT NULL,
    account_status ENUM('Active', 'Suspended', 'Banned') DEFAULT 'Active',
    password_hash VARCHAR(255) NOT NULL
);

--  Drivers Table (Inherits from User)
CREATE TABLE if not exists Drivers (
    driver_id INT PRIMARY KEY,
    license_num VARCHAR(50) NOT NULL UNIQUE,
    cnic VARCHAR(15) NOT NULL UNIQUE,
    verification_status ENUM('Pending', 'Verified', 'Rejected') DEFAULT 'Pending',
    rating DECIMAL(3, 2) DEFAULT 0.00,
    availability ENUM('Online', 'Offline', 'On Trip') DEFAULT 'Offline',
    FOREIGN KEY (driver_id) REFERENCES Users(user_id) ON DELETE CASCADE
);

-- Rider Table --
CREATE TABLE Riders (
    rider_id INT PRIMARY KEY,
    wallet_balance DECIMAL(10, 2) DEFAULT 0.00 CHECK (wallet_balance >= 0),
    FOREIGN KEY (rider_id) REFERENCES Users(user_id) ON DELETE CASCADE
);

-- Vehicles Table
CREATE TABLE if not exists Vehicles (
    vehicle_id INT AUTO_INCREMENT PRIMARY KEY,
    driver_id INT NOT NULL,
    is_verified BOOLEAN DEFAULT FALSE,
    year INT CHECK (year >= 1990 AND year <= 2026),
    color VARCHAR(30),
    license_plate VARCHAR(20) NOT NULL UNIQUE,
    vehicle_type ENUM('Economy', 'Premium', 'Bike') NOT NULL,
    model VARCHAR(50) NOT NULL,
    FOREIGN KEY (driver_id) REFERENCES Drivers(driver_id) ON DELETE CASCADE
);

-- Rides Table
CREATE TABLE Rides (
    ride_id INT AUTO_INCREMENT PRIMARY KEY,
    driver_id INT, 
    vehicle_id INT,
    rider_id INT NOT NULL,
    pickup_loc VARCHAR(255) NOT NULL,
    dropoff_loc VARCHAR(255) NOT NULL,
    scheduled_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    fare DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    status ENUM('Requested', 'Accepted', 'En Route', 'In Progress', 'Completed', 'Cancelled') DEFAULT 'Requested',
    FOREIGN KEY (driver_id) REFERENCES Drivers(driver_id),
    FOREIGN KEY (vehicle_id) REFERENCES Vehicles(vehicle_id),
    FOREIGN KEY (rider_id) REFERENCES Riders(rider_id)
);

CREATE TABLE Payments (
    payment_id INT AUTO_INCREMENT PRIMARY KEY,
    ride_id INT NOT NULL UNIQUE, -- One payment per ride
    payment_type ENUM('Cash', 'Wallet', 'Card') NOT NULL,
    amount DECIMAL(10, 2) NOT NULL CHECK (amount > 0),
    payment_status ENUM('Pending', 'Paid', 'Failed', 'Refunded') DEFAULT 'Pending',
    transaction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (ride_id) REFERENCES Rides(ride_id)
);
-- Ratings table
CREATE TABLE Ratings (
    rating_id INT AUTO_INCREMENT PRIMARY KEY,
    ride_id INT NOT NULL,
    rated_to INT NOT NULL,
    rated_by INT NOT NULL,
    comment TEXT,
    score INT NOT NULL CHECK (score >= 1 AND score <= 5),
    FOREIGN KEY (ride_id) REFERENCES Rides(ride_id),
    FOREIGN KEY (rated_to) REFERENCES Users(user_id),
    FOREIGN KEY (rated_by) REFERENCES Users(user_id)
);

USE RideFlow;

CREATE TABLE PromoCodes (
    promo_id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL,
    discount_percentage DECIMAL(5,2) NOT NULL,
    expiry_date DATE NOT NULL,
    usage_count INT DEFAULT 0,
    status ENUM('Active', 'Expired') DEFAULT 'Active'
);

-- Add promo_id to Rides to track usage
ALTER TABLE Rides ADD COLUMN promo_id INT, 
ADD FOREIGN KEY (promo_id) REFERENCES PromoCodes(promo_id);

-- Stored Procedure for Fare Calculation
DELIMITER //
CREATE PROCEDURE CalculateFinalFare(
    IN p_ride_id INT,
    IN p_distance DECIMAL(10,2),
    IN p_duration_mins INT,
    IN p_is_peak_hour BOOLEAN
)
BEGIN
    DECLARE v_base_fare DECIMAL(10,2) DEFAULT 50.00;
    DECLARE v_km_rate DECIMAL(10,2) DEFAULT 25.00;
    DECLARE v_min_rate DECIMAL(10,2) DEFAULT 5.00;
    DECLARE v_surge_multiplier DECIMAL(3,1) DEFAULT 1.0;
    DECLARE v_total_fare DECIMAL(10,2);

    -- Apply Surge Pricing if peak hour is TRUE
    IF p_is_peak_hour THEN SET v_surge_multiplier = 1.5; END IF;

    SET v_total_fare = (v_base_fare + (v_km_rate * p_distance) + (v_min_rate * p_duration_mins)) * v_surge_multiplier;

    UPDATE Rides SET fare = v_total_fare WHERE ride_id = p_ride_id;
END //
DELIMITER ;

-- Create Performance Indexes
CREATE INDEX idx_ride_status ON Rides(status);
CREATE INDEX idx_rider_id ON Rides(rider_id);
CREATE INDEX idx_driver_id ON Rides(driver_id);



DELIMITER //

CREATE TRIGGER trg_CompleteRideOnPayment
AFTER UPDATE ON Payments
FOR EACH ROW
BEGIN
    -- Check if the status was changed to 'Paid'
    IF NEW.payment_status = 'Paid' THEN
        UPDATE Rides 
        SET status = 'Completed' 
        WHERE ride_id = NEW.ride_id;
    END IF;
END //

DELIMITER ;

DELIMITER //

CREATE TRIGGER trg_FlagLowRatingDriver
AFTER INSERT ON Ratings
FOR EACH ROW
BEGIN
    DECLARE v_avg_score DECIMAL(3,2);

    -- Calculate current average for the driver who was just rated
    SELECT AVG(score) INTO v_avg_score 
    FROM Ratings 
    WHERE rated_to = NEW.rated_to;

    -- Update the Driver table with the new average
    UPDATE Drivers 
    SET rating = v_avg_score 
    WHERE driver_id = NEW.rated_to;

    -- If average drops below threshold, suspend the user account
    IF v_avg_score < 3.5 THEN
        UPDATE Users 
        SET account_status = 'Suspended' 
        WHERE user_id = NEW.rated_to;
    END IF;
END //

DELIMITER ;

DELIMITER //

CREATE TRIGGER trg_IncrementPromoUsage
AFTER UPDATE ON Rides
FOR EACH ROW
BEGIN
    -- Only increment if a promo_id was added and didn't exist before
    IF NEW.promo_id IS NOT NULL AND OLD.promo_id IS NULL THEN
        UPDATE PromoCodes 
        SET usage_count = usage_count + 1 
        WHERE promo_id = NEW.promo_id;
    END IF;
END //

DELIMITER ;

-- Enable the background worker
SET GLOBAL event_scheduler = ON;

DELIMITER //

CREATE EVENT evt_ExpirePromoCodes
ON SCHEDULE EVERY 1 DAY
STARTS (TIMESTAMP(CURRENT_DATE) + INTERVAL 1 DAY) -- Starts tomorrow at midnight
DO
BEGIN
    UPDATE PromoCodes 
    SET status = 'Expired' 
    WHERE expiry_date < CURDATE() 
    AND status = 'Active';
END //

DELIMITER ;

-- 1. Insert an Admin, a Rider, and a Driver into the base Users table
INSERT INTO Users (name, email, phone, role, password_hash) VALUES 
('Huzaifa Admin', 'admin@rideflow.com', '03001234567', 'Admin', 'hash123'),
('Test Rider', 'rider@gmail.com', '03112233445', 'Rider', 'hash456'),
('Speedy Driver', 'driver@yahoo.com', '03223344556', 'Driver', 'hash789');

-- 2. Link them to their sub-tables (Assuming IDs are 1, 2, and 3)
INSERT INTO Riders (rider_id, wallet_balance) VALUES (2, 500.00);
INSERT INTO Drivers (driver_id, license_num, cnic, availability) 
VALUES (3, 'ABC-12345', '42101-1234567-1', 'Online');

-- 3. Register a Vehicle for the driver
INSERT INTO Vehicles (driver_id, license_plate, vehicle_type, model, year, is_verified)
VALUES (3, 'KHI-9988', 'Economy', 'Toyota Corolla', 2022, TRUE);

-- 4. Create a Promo Code
INSERT INTO PromoCodes (code, discount_percentage, expiry_date) 
VALUES ('FIRST50', 50.00, '2026-12-31');

SELECT 
    r.ride_id, 
    u_rider.name AS Rider, 
    u_driver.name AS Driver, 
    v.model AS Car, 
    r.fare, 
    r.status
FROM Rides r
JOIN Users u_rider ON r.rider_id = u_rider.user_id
JOIN Users u_driver ON r.driver_id = u_driver.user_id
JOIN Vehicles v ON r.vehicle_id = v.vehicle_id;

SELECT 
    payment_type, 
    COUNT(*) AS Total_Transactions, 
    SUM(amount) AS Total_Earnings
FROM Payments
WHERE payment_status = 'Paid'
GROUP BY payment_type;

DROP VIEW IF EXISTS TopDriversView;

CREATE VIEW TopDriversView AS
SELECT 
    u.name AS Driver_Name, 
    d.license_num, 
    d.rating AS Current_Rating,
    d.availability
FROM Drivers d
JOIN Users u ON d.driver_id = u.user_id
WHERE d.rating > 4.5;
SELECT * FROM TopDriversView;

-- First, let's create a dummy ride to test on
INSERT INTO Rides (rider_id, pickup_loc, dropoff_loc, status) 
VALUES (2, 'F-6 Markaz', 'I-8 Sector', 'Requested');

-- Now call the procedure (Ride ID 1, 10km, 15 mins, Peak Hour = True)
CALL CalculateFinalFare(1, 10.5, 15, TRUE);

-- Check if the fare was updated in the table
SELECT ride_id, fare, status FROM Rides WHERE ride_id = 1;

-- 1. Create a payment record for the ride
INSERT INTO Payments (ride_id, payment_type, amount, payment_status) 
VALUES (1, 'Cash', 350.00, 'Pending');

-- 2. Update it to 'Paid' and watch the trigger fire
UPDATE Payments SET payment_status = 'Paid' WHERE ride_id = 1;

-- 3. Verify: The Ride status should now be 'Completed' automatically
SELECT ride_id, status FROM Rides WHERE ride_id = 1;

-- ======================================================================
-- DCL COMMANDS (GRANT & REVOKE) for Role-Based Access
-- ======================================================================

-- Create Roles
CREATE ROLE IF NOT EXISTS 'admin_role';
CREATE ROLE IF NOT EXISTS 'rider_role';
CREATE ROLE IF NOT EXISTS 'driver_role';

-- 1. Admin Role (Full Access)
GRANT ALL PRIVILEGES ON RideFlow.* TO 'admin_role';

-- 2. Rider Role (Limited Access)
GRANT SELECT, UPDATE ON RideFlow.Users TO 'rider_role';
GRANT SELECT, UPDATE ON RideFlow.Riders TO 'rider_role';
GRANT SELECT, INSERT, UPDATE ON RideFlow.Rides TO 'rider_role';
GRANT SELECT, INSERT ON RideFlow.Payments TO 'rider_role';
GRANT SELECT, INSERT ON RideFlow.Ratings TO 'rider_role';
GRANT SELECT ON RideFlow.PromoCodes TO 'rider_role';
GRANT SELECT ON RideFlow.TopDriversView TO 'rider_role';

-- 3. Driver Role (Limited Access)
GRANT SELECT, UPDATE ON RideFlow.Users TO 'driver_role';
GRANT SELECT, UPDATE ON RideFlow.Drivers TO 'driver_role';
GRANT SELECT, INSERT, UPDATE ON RideFlow.Vehicles TO 'driver_role';
GRANT SELECT, UPDATE ON RideFlow.Rides TO 'driver_role';
GRANT SELECT ON RideFlow.Payments TO 'driver_role';
GRANT SELECT, INSERT ON RideFlow.Ratings TO 'driver_role';

-- Revoke Examples (Ensuring they cannot delete data)
REVOKE DELETE ON RideFlow.Rides FROM 'rider_role';
REVOKE DELETE ON RideFlow.Rides FROM 'driver_role';

-- Create Dummy Users for these roles and assign them
CREATE USER IF NOT EXISTS 'rider_user'@'%' IDENTIFIED BY 'riderpass123';
GRANT 'rider_role' TO 'rider_user'@'%';
SET DEFAULT ROLE 'rider_role' TO 'rider_user'@'%';

CREATE USER IF NOT EXISTS 'driver_user'@'%' IDENTIFIED BY 'driverpass123';
GRANT 'driver_role' TO 'driver_user'@'%';
SET DEFAULT ROLE 'driver_role' TO 'driver_user'@'%';

CREATE USER IF NOT EXISTS 'admin_user'@'%' IDENTIFIED BY 'adminpass123';
GRANT 'admin_role' TO 'admin_user'@'%';
SET DEFAULT ROLE 'admin_role' TO 'admin_user'@'%';

FLUSH PRIVILEGES;
