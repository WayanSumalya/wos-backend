// src/controllers/userController.js
const bcrypt = require('bcryptjs');
const { query } = require('../utils/db');

// GET /api/users
const getUsers = async (req, res) => {
  try {
    const { role, is_active } = req.query;
    let q = `SELECT id, name, username, role, department, whatsapp, avatar_url, is_active, last_login, created_at FROM users`;
    const cond = []; const params = [];
    if (role)      { cond.push(`role = $${params.length+1}`);      params.push(role); }
    if (is_active) { cond.push(`is_active = $${params.length+1}`); params.push(is_active === 'true'); }
    if (cond.length) q += ` WHERE ${cond.join(' AND ')}`;
    q += ' ORDER BY name';
    const result = await query(q, params);
    return res.json({ success: true, users: result.rows });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// POST /api/users
const createUser = async (req, res) => {
  try {
    const { name, username, password, role, department, whatsapp } = req.body;
    if (!name || !username || !password || !role) {
      return res.status(400).json({ success: false, message: 'Semua field wajib diisi' });
    }
    const hash = await bcrypt.hash(password, 10);
    const result = await query(`
      INSERT INTO users (name, username, password, role, department, whatsapp)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, username, role, department, whatsapp
    `, [name, username.toLowerCase(), hash, role, department, whatsapp]);
    return res.status(201).json({ success: true, user: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ success: false, message: 'Username sudah digunakan' });
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// PUT /api/users/:id
const updateUser = async (req, res) => {
  try {
    const { name, role, department, whatsapp, is_active } = req.body;
    const result = await query(`
      UPDATE users SET name=$1, role=$2, department=$3, whatsapp=$4, is_active=$5
      WHERE id=$6 RETURNING id, name, username, role, department, whatsapp, is_active
    `, [name, role, department, whatsapp, is_active, req.params.id]);
    if (!result.rows.length) return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    return res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// DELETE /api/users/:id (soft delete)
const deleteUser = async (req, res) => {
  try {
    await query('UPDATE users SET is_active = FALSE WHERE id=$1', [req.params.id]);
    return res.json({ success: true, message: 'User dinonaktifkan' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

module.exports = { getUsers, createUser, updateUser, deleteUser };
