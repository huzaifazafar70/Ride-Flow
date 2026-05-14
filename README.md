# RideFlow

RideFlow is a comprehensive, full-stack ride-hailing application designed to provide a seamless experience for riders, drivers, and administrators. 

## Features

- **Role-Based Access Control:** Dedicated dashboards for Riders, Drivers, and Admins.
- **Ride Management:** Book rides, track statuses (Requested, Accepted, En Route, In Progress, Completed, Cancelled), and manage trip histories.
- **Dynamic Fare Calculation:** Real-time fare calculation including support for distance, duration, peak hours, and promotional codes.
- **Payment Integration:** Support for Wallet, Cash, and Card payments. Riders can top up their wallets directly within the app.
- **Ratings & Reviews:** Two-way rating system allowing riders to rate drivers and provide feedback upon ride completion.
- **Admin Dashboard:** Comprehensive oversight with analytics, user management, ride monitoring, payment tracking, and driver verification.
- **Driver Verification & Availability:** Drivers can manage their status (Online, Offline, On Trip) and undergo profile and vehicle verification.

## Technology Stack

- **Backend:** Node.js, Express.js
- **Database:** MySQL (Hosted on Aiven Cloud)
- **Frontend:** Vanilla HTML, Tailwind CSS, JavaScript
- **API Communication:** RESTful endpoints using JSON

## Project Structure

```text
RideFlow/
├── frontend/           # Client-side HTML, CSS (Tailwind), and JS
│   ├── admin.html      # Administrator Dashboard
│   ├── driver.html     # Driver Dashboard
│   ├── rider.html      # Rider Dashboard
│   ├── index.html      # Landing & Login Page
│   └── script.js       # Frontend API interaction logic
├── server.js           # Express.js application entry point & API routes
├── db.js               # MySQL database connection configuration
├── database.sql        # SQL schema, triggers, stored procedures, and initial data
├── package.json        # Node.js dependencies and scripts
└── README.md           # Project documentation
```

## Setup & Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v14 or higher recommended)
- [MySQL](https://www.mysql.com/) server (Local or Cloud-based like Aiven)

### Installation Steps

1. **Clone the repository (or extract the project files):**
   Navigate to the project directory:
   ```bash
   cd Ride-flow
   ```

2. **Install Dependencies:**
   ```bash
   npm install
   ```

3. **Database Setup:**
   - Execute the SQL script provided in `database.sql` to initialize your database schema, tables, views, stored procedures, and triggers.
   - Update the database connection credentials in your `db.js` file (or use a `.env` file if configured).

4. **Start the Server:**
   ```bash
   npm start
   # or for development
   npm run dev
   ```

5. **Access the Application:**
   Open your browser and navigate to:
   ```
   http://localhost:5000/
   ```

## API Endpoints Overview

The application features a rich set of REST APIs grouped by role:

- **Auth:** `/api/login`
- **Rider:** Endpoints for profile management, booking rides, checking active rides, rating, paying, and wallet top-ups.
- **Driver:** Endpoints for setting availability, accepting rides, updating ride statuses, and calculating fares.
- **Admin:** Endpoints for platform statistics, user management, ride/payment tracking, driver verification, and promo code management.

## Contributing

Contributions, issues, and feature requests are welcome! 

## License

This project is licensed under the MIT License.
