const mysql = require('mysql2');
require('dotenv').config();

const connection = mysql.createConnection({
    host: 'huzaifahere-isb-2747.g.aivencloud.com',
    user: 'avnadmin',
    password: '**************',
    port: 14392, // Double check this port on Aiven
    database: 'RideFlow',
    ssl: { rejectUnauthorized: false } // Required for Aiven
});

connection.connect(err => {
    if (err) throw err;
    console.log("Connected to Aiven Cloud MySQL!");
});

module.exports = connection;