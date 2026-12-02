const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const requiredSettings = ["DB_HOST", "DB_NAME", "DB_USER", "DB_PASSWORD"];
const databasePort = process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432;
const appPort = process.env.PORT ? Number(process.env.PORT) : 5000;
const nodeEnv = (process.env.NODE_ENV || "development").toLowerCase();
const jwtSecret =
  process.env.JWT_SECRET?.trim() ||
  (nodeEnv === "production" ? "" : crypto.randomBytes(32).toString("hex"));
const frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173";

const settings = {
  host: process.env.DB_HOST?.trim(),
  port: databasePort,
  database: process.env.DB_NAME?.trim(),
  user: process.env.DB_USER?.trim(),
  password: process.env.DB_PASSWORD,
  appPort,
  jwtSecret,
  frontendUrl,
  nodeEnv,
  ssl: process.env.DB_SSL === "true" || process.env.DB_SSL === "1",
};

function getMissingDatabaseSettings() {
  const missingSettings = requiredSettings.filter(
    (setting) => !process.env[setting]?.trim(),
  );

  if (!jwtSecret) {
    missingSettings.push("JWT_SECRET");
  }

  if (!Number.isInteger(databasePort) || databasePort < 1 || databasePort > 65535) {
    missingSettings.push("DB_PORT (must be a valid port number)");
  }

  if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65535) {
    missingSettings.push("PORT (must be a valid port number)");
  }

  return missingSettings;
}

module.exports = { settings, getMissingDatabaseSettings };
