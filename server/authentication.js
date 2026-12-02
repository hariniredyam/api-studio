const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { pool } = require("./db");
const { settings } = require("./dbSettings");

const router = express.Router();

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const JWT_SECRET = settings.jwtSecret;

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
    },
    JWT_SECRET,
    { expiresIn: "24h" },
  );
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);

  if (!match) {
    return res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
  }

  try {
    const payload = jwt.verify(match[1], JWT_SECRET);
    req.user = {
      id: Number(payload.sub),
      email: payload.email,
      name: payload.name,
    };
    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Your session has expired or is invalid.",
    });
  }
}

async function ensureUsersTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
    ON public.users (LOWER(email));
  `);
}

function validateSignupInput({ name, email, password }) {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const normalizedEmail = normalizeEmail(email);
  const passwordText = typeof password === "string" ? password : "";

  if (!trimmedName || trimmedName.length < 2) {
    return "Name must be at least 2 characters long.";
  }

  if (!normalizedEmail || !emailPattern.test(normalizedEmail)) {
    return "Please enter a valid email address.";
  }

  if (!passwordText || passwordText.length < 6) {
    return "Password must be at least 6 characters long.";
  }

  return null;
}

function validateLoginInput({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  const passwordText = typeof password === "string" ? password : "";

  if (!normalizedEmail || !emailPattern.test(normalizedEmail)) {
    return "Please enter a valid email address.";
  }

  if (!passwordText || passwordText.length < 6) {
    return "Password must be at least 6 characters long.";
  }

  return null;
}

router.get("/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, created_at
       FROM public.users
       WHERE id = $1`,
      [req.user.id],
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: "User session is invalid.",
      });
    }

    const user = result.rows[0];

    return res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.created_at,
      },
    });
  } catch (error) {
    console.error("Current user lookup error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Could not verify the authenticated user.",
    });
  }
});

router.post("/signup", async (req, res) => {
  const validationError = validateSignupInput(req.body || {});

  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
    });
  }

  try {
    await ensureUsersTable();

    const { name, email, password } = req.body;
    const trimmedName = name.trim();
    const normalizedEmail = normalizeEmail(email);
    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO public.users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, created_at`,
      [trimmedName, normalizedEmail, passwordHash],
    );

    const user = result.rows[0];
    const token = signToken(user);

    return res.status(201).json({
      success: true,
      message: "User registered successfully.",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.created_at,
      },
    });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({
        success: false,
        message: "An account with that email address already exists.",
      });
    }

    console.error("Signup error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Could not create the user account.",
    });
  }
});

router.post("/login", async (req, res) => {
  const validationError = validateLoginInput(req.body || {});

  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
    });
  }

  try {
    await ensureUsersTable();

    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);

    const result = await pool.query(
      `SELECT id, name, email, password_hash
       FROM public.users
       WHERE LOWER(email) = LOWER($1)`,
      [normalizedEmail],
    );

    if (result.rowCount === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const user = result.rows[0];
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password.",
      });
    }

    const token = signToken(user);

    return res.json({
      success: true,
      message: "Login successful.",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Could not authenticate the user.",
    });
  }
});

module.exports = { router, requireAuth };
