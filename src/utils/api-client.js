// api.js — Frontend API Client
// Letakkan di src/services/api.js pada project React

const BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';

// ─── Token Management ───
const getToken = () => localStorage.getItem('wos_token');
const setToken = (t) => localStorage.setItem('wos_token', t);
const clearToken = () => localStorage.removeItem('wos_token');

// ─── Base Fetcher ───
async function request(method, endpoint, data = null, isFormData = false) {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!isFormData) headers['Content-Type'] = 'application/json';

  const config = { method, headers };
  if (data) config.body = isFormData ? data : JSON.stringify(data);

  const res = await fetch(`${BASE_URL}${endpoint}`, config);
  const json = await res.json();

  if (res.status === 401) {
    clearToken();
    window.location.href = '/login';
  }

  if (!res.ok) throw new Error(json.message || 'Request failed');
  return json;
}

const get    = (ep)       => request('GET', ep);
const post   = (ep, data) => request('POST', ep, data);
const put    = (ep, data) => request('PUT', ep, data);
const del    = (ep)       => request('DELETE', ep);
const postFD = (ep, fd)   => request('POST', ep, fd, true);

// ══════════════════════════════════════════════
// AUTH
// ══════════════════════════════════════════════
export const auth = {
  login: async (username, password) => {
    const res = await post('/auth/login', { username, password });
    if (res.token) setToken(res.token);
    return res;
  },
  logout: () => { clearToken(); window.location.href = '/login'; },
  me:     () => get('/auth/me'),
  updateProfile: (data) => put('/auth/profile', data),
  changePassword: (data) => put('/auth/password', data),
};

// ══════════════════════════════════════════════
// TICKETS
// ══════════════════════════════════════════════
export const tickets = {
  // List dengan filter opsional
  list: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return get(`/tickets${qs ? '?' + qs : ''}`);
  },

  // Detail satu tiket
  get: (id) => get(`/tickets/${id}`),

  // Buat tiket baru
  create: (data) => post('/tickets', data),

  // Update status + notes
  updateStatus: (id, status, notes) => put(`/tickets/${id}/status`, { status, notes }),

  // Rating & feedback setelah close
  rate: (id, rating, feedback) => put(`/tickets/${id}/rate`, { rating, feedback }),

  // Upload foto (before / progress / after)
  uploadPhotos: (id, files, type = 'BEFORE', caption = '') => {
    const fd = new FormData();
    files.forEach(f => fd.append('photos', f));
    fd.append('type', type);
    fd.append('caption', caption);
    return postFD(`/tickets/${id}/photos`, fd);
  },

  // Dashboard stats
  stats: () => get('/tickets/stats'),
};

// ══════════════════════════════════════════════
// USERS (Admin only)
// ══════════════════════════════════════════════
export const users = {
  list:   (params = {}) => get(`/users?${new URLSearchParams(params)}`),
  create: (data)        => post('/users', data),
  update: (id, data)    => put(`/users/${id}`, data),
  delete: (id)          => del(`/users/${id}`),
};

// ══════════════════════════════════════════════
// NOTIFICATIONS
// ══════════════════════════════════════════════
export const notifications = {
  list:       () => get('/notifications'),
  markRead:   (id) => put(`/notifications/${id}/read`),
  markAllRead: () => put('/notifications/read-all'),
};

// ══════════════════════════════════════════════
// SOCKET.IO — Real-time
// ══════════════════════════════════════════════
// Usage in React component:
//
//   import { connectSocket } from './services/api';
//   const socket = connectSocket(user.id, user.role);
//   socket.on('ticket:new',     (ticket) => { ... });
//   socket.on('ticket:updated', (ticket) => { ... });
//   socket.on('notification:new', (notif) => { ... });
//   socket.on('sla:breached',   (ticket) => { ... });
//
export function connectSocket(userId, role) {
  const { io } = require('socket.io-client');
  const SOCKET_URL = process.env.REACT_APP_SOCKET_URL || 'http://localhost:3001';
  const socket = io(SOCKET_URL, { auth: { token: getToken() } });
  socket.on('connect', () => {
    socket.emit('join', { userId, role });
    console.log('🔌 Socket connected');
  });
  return socket;
}

export default { auth, tickets, users, notifications, connectSocket };
