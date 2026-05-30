// src/services/whatsapp.js
// Meta WhatsApp Cloud API v19.0
// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/messages
const axios = require('axios');
const { query } = require('../utils/db');

const BASE_URL = `https://graph.facebook.com/${process.env.META_WA_VERSION || 'v19.0'}`;
const PHONE_ID  = process.env.META_WA_PHONE_ID;
const TOKEN     = process.env.META_WA_TOKEN;
const HOTEL     = process.env.HOTEL_NAME || 'Hotel';

// ─────────────────────────────────────────────
// CORE SENDER
// ─────────────────────────────────────────────
async function sendMessage(to, payload) {
  if (!TOKEN || !PHONE_ID) {
    console.warn('⚠️  WhatsApp not configured — skipping send to', to);
    return null;
  }

  // Normalize number: must start with country code, no +, no spaces
  const normalized = to.replace(/\D/g, '').replace(/^0/, '62');

  try {
    const res = await axios.post(
      `${BASE_URL}/${PHONE_ID}/messages`,
      { messaging_product: 'whatsapp', to: normalized, ...payload },
      { headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' } }
    );

    const msgId = res.data?.messages?.[0]?.id;
    await logWA(null, normalized, payload.template?.name || 'text', msgId, 'SENT');
    console.log(`✅ WA sent to ${normalized} — msgId: ${msgId}`);
    return msgId;

  } catch (err) {
    const errMsg = err.response?.data?.error?.message || err.message;
    console.error(`❌ WA failed to ${normalized}:`, errMsg);
    await logWA(null, normalized, payload.template?.name || 'text', null, 'FAILED', errMsg);
    return null;
  }
}

// ─────────────────────────────────────────────
// SEND PLAIN TEXT (fallback / testing)
// ─────────────────────────────────────────────
async function sendText(to, text) {
  return sendMessage(to, { type: 'text', text: { body: text, preview_url: false } });
}

// ─────────────────────────────────────────────
// SEND TEMPLATE
// Meta requires pre-approved templates for business-initiated messages.
// Below uses the "utility" category templates.
// For TESTING without approved templates, use sendText() instead.
// ─────────────────────────────────────────────
async function sendTemplate(to, templateName, components = [], languageCode = 'id') {
  return sendMessage(to, {
    type: 'template',
    template: { name: templateName, language: { code: languageCode }, components },
  });
}

// ─────────────────────────────────────────────
// NOTIFICATION FUNCTIONS
// Each builds a well-formatted text message.
// Replace sendText() with sendTemplate() once templates are approved.
// ─────────────────────────────────────────────

/**
 * Notif ke engineering saat tiket baru masuk
 */
async function notifyNewTicket(ticket, engineeringNumbers) {
  const priorityEmoji = { URGENT: '🔴', HIGH: '🟠', MEDIUM: '🟡', LOW: '🟢' }[ticket.priority] || '⚪';
  const msg =
`🎫 *WORK ORDER BARU* — ${HOTEL}

*No Tiket:* ${ticket.ticket_number}
*Judul:* ${ticket.title}
*Area:* ${ticket.area}
*Prioritas:* ${priorityEmoji} ${ticket.priority}
*Pelapor:* ${ticket.reporter_name} (${ticket.reporter_dept})

📋 ${ticket.description || '-'}

Silakan buka aplikasi WOS untuk mengambil tiket ini.`;

  const sends = engineeringNumbers.map(num => sendText(num, msg));
  return Promise.allSettled(sends);
}

/**
 * Notif ke pelapor saat tiket diterima engineering
 */
async function notifyTicketAccepted(ticket, reporterNumber, engineerName) {
  const msg =
`✅ *TIKET DITERIMA* — ${HOTEL}

Tiket Anda sedang ditangani.

*No Tiket:* ${ticket.ticket_number}
*Masalah:* ${ticket.title}
*Engineer:* ${engineerName}
*Status:* 🔧 ON PROCESS

Kami akan menginformasikan perkembangan selanjutnya.`;

  return sendText(reporterNumber, msg);
}

/**
 * Notif ke pelapor saat status berubah
 */
async function notifyStatusChanged(ticket, reporterNumber, newStatus, notes, updaterName) {
  const statusLabel = {
    'ON PROCESS':       '🔧 Sedang Dikerjakan',
    'WAITING MATERIAL': '⏳ Menunggu Material',
    'DONE':             '✅ Pekerjaan Selesai',
    'REOPEN':           '🔄 Tiket Dibuka Kembali',
    'CLOSED':           '🔒 Tiket Ditutup',
  }[newStatus] || newStatus;

  const msg =
`📢 *UPDATE WORK ORDER* — ${HOTEL}

*No Tiket:* ${ticket.ticket_number}
*Masalah:* ${ticket.title}
*Status Baru:* ${statusLabel}
${notes ? `*Catatan:* ${notes}` : ''}
*Diperbarui oleh:* ${updaterName}

${newStatus === 'DONE' ? '⚠️ Silakan verifikasi hasil pekerjaan dan tutup tiket melalui aplikasi WOS.' : ''}`;

  return sendText(reporterNumber, msg);
}

/**
 * Notif ke engineering saat tiket di-reopen
 */
async function notifyTicketReopened(ticket, engineerNumber, reporterName) {
  const msg =
`🔄 *TIKET DIBUKA KEMBALI* — ${HOTEL}

*No Tiket:* ${ticket.ticket_number}
*Masalah:* ${ticket.title}
*Area:* ${ticket.area}

Pelapor (${reporterName}) menyatakan masalah belum selesai.
Mohon ditindaklanjuti kembali.`;

  return sendText(engineerNumber, msg);
}

/**
 * Notif ke pelapor konfirmasi tiket ditutup
 */
async function notifyTicketClosed(ticket, reporterNumber) {
  const stars = '⭐'.repeat(ticket.rating || 0);
  const msg =
`🎉 *TIKET SELESAI* — ${HOTEL}

*No Tiket:* ${ticket.ticket_number}
*Masalah:* ${ticket.title}
${ticket.rating ? `*Rating Anda:* ${stars} (${ticket.rating}/5)` : ''}

Terima kasih telah menggunakan layanan Engineering WOS.
Laporan Anda membantu kami menjaga kualitas properti.`;

  return sendText(reporterNumber, msg);
}

/**
 * Notif SLA breach ke admin
 */
async function notifySLABreach(ticket, adminNumbers) {
  const msg =
`⚠️ *SLA BREACHED* — ${HOTEL}

*No Tiket:* ${ticket.ticket_number}
*Masalah:* ${ticket.title}
*Area:* ${ticket.area}
*Prioritas:* ${ticket.priority}
*Dibuat:* ${new Date(ticket.created_at).toLocaleString('id-ID')}

Tiket ini melewati batas waktu penanganan!
Mohon segera ditindaklanjuti.`;

  return Promise.allSettled(adminNumbers.map(num => sendText(num, msg)));
}

// ─────────────────────────────────────────────
// WEBHOOK VERIFICATION (GET)
// Set webhook URL di Meta Developer Console:
// https://your-domain.com/api/webhook/whatsapp
// ─────────────────────────────────────────────
function verifyWebhook(req, res) {
  const mode      = req.query['hub.mode'];
  const token     = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.META_WA_VERIFY_TOKEN) {
    console.log('✅ WhatsApp webhook verified');
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
}

// ─────────────────────────────────────────────
// WEBHOOK HANDLER (POST) — incoming messages
// ─────────────────────────────────────────────
async function handleWebhook(req, res) {
  res.sendStatus(200); // acknowledge immediately

  const body = req.body;
  if (body.object !== 'whatsapp_business_account') return;

  const entry    = body.entry?.[0];
  const changes  = entry?.changes?.[0];
  const value    = changes?.value;
  const messages = value?.messages;

  if (!messages?.length) return;

  const msg  = messages[0];
  const from = msg.from; // sender's WA number
  const text = msg.text?.body?.toLowerCase() || '';

  console.log(`📩 Incoming WA from ${from}: ${text}`);

  // Simple keyword bot — can be extended
  if (text.includes('status')) {
    await sendText(from, `Untuk cek status tiket, silakan buka aplikasi Engineering WOS atau hubungi Front Desk.\n\n${HOTEL}`);
  }
}

// ─────────────────────────────────────────────
// AUDIT LOG
// ─────────────────────────────────────────────
async function logWA(ticketId, recipient, templateName, messageId, status, errorMsg = null) {
  try {
    await query(
      `INSERT INTO wa_logs (ticket_id, recipient, template_name, message_id, status, error_msg)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [ticketId, recipient, templateName, messageId, status, errorMsg]
    );
  } catch (e) {
    // Non-critical: don't throw
    console.error('WA log error:', e.message);
  }
}

module.exports = {
  sendText,
  sendTemplate,
  notifyNewTicket,
  notifyTicketAccepted,
  notifyStatusChanged,
  notifyTicketReopened,
  notifyTicketClosed,
  notifySLABreach,
  verifyWebhook,
  handleWebhook,
};
