const { Pool } = require('pg');
const pool = new Pool({
    user: "postgres",
    host: "localhost",
    database: "ocrdb",
    password: "1234",
    port: 5432,
})
pool.connect((err, client, release) => {
    if (err) {
        console.error("DB CONNECTION FAILED:", err.message)
    } else {
        console.log("DB CONNECTED SUCCESSFULLY to:", "ocrdb")
        release()
    }
})

module.exports = pool