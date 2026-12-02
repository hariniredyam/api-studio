const { Pool } = require("pg");
const { settings } = require("./dbSettings");

const sslConfig = settings.ssl
  ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" }
  : false;

const pool = new Pool({
  host: settings.host,
  port: settings.port,
  database: settings.database,
  user: settings.user,
  password: settings.password,
  ssl: sslConfig,
});

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error.code || "unknown error");
});

module.exports = { pool };