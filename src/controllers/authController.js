// src/controllers/authController.js
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query } = require('../utils/db');

const generateToken = (user) =>
  jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

// POST /api/auth/login
const login = async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username dan password wajib diisi' });
    }

    const result = await query(
      'SELECT * FROM users WHERE username = $1 AND is_active = TRUE',
      [username.toLowerCase()]
    );
    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ success: false, message: 'Username atau password salah' });
    }

    await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

    const token = generateToken(user);
    const { password: _, ...safeUser } = user;

    return res.json({ success: true, token, user: safeUser });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// GET /api/auth/me
const getMe = async (req, res) => {
  try {
    const result = await query(
      'SELECT id, name, username, role, department, whatsapp, avatar_url, last_login, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    return res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT /api/auth/profile
const updateProfile = async (req, res) => {
  try {
    const { name, whatsapp } = req.body;
    const result = await query(
      'UPDATE users SET name=$1, whatsapp=$2 WHERE id=$3 RETURNING id, name, username, role, department, whatsapp',
      [name, whatsapp, req.user.id]
    );
    return res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT /api/auth/password
const changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const result = await query('SELECT password FROM users WHERE id=$1', [req.user.id]);
    if (!(await bcrypt.compare(oldPassword, result.rows[0].password))) {
      return res.status(400).json({ success: false, message: 'Password lama salah' });
    }
    const hashed = await bcrypt.hash(newPassword, 10);
    await query('UPDATE users SET password=$1 WHERE id=$2', [hashed, req.user.id]);
    return res.json({ success: true, message: 'Password berhasil diubah' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { login, getMe, updateProfile, changePassword };
