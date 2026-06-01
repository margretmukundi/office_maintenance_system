// =============================================================
// OFFICE MAINTENANCE REQUEST SYSTEM
// Backend: Node.js + Express
// =============================================================
//
// FIRST TIME SETUP (run these in your terminal):
//
//   cd C:\xampp\htdocs\office_maintenance
//   npm install
//   node server.js
//
// Then open: http://localhost:3000
//
// If npm install fails try:
//   npm install --legacy-peer-deps
// =============================================================

// Load .env file if it exists (optional — config also works below)
try { require('dotenv').config(); } catch(e) { /* dotenv optional */ }

const express    = require('express');
const cors       = require('cors');
const bcrypt     = require('bcryptjs');
const crypto     = require('crypto');
const path       = require('path');
const mysql      = require('mysql2/promise');
const nodemailer = require('nodemailer');

const app  = express();
const PORT = process.env.PORT || 3000;

// =============================================================
// ⚙️  DATABASE CONFIG
// These values work for a default XAMPP installation.
// Only change them if your MySQL has a password set.
// =============================================================
const DB_CONFIG = {
  host:               'localhost',       // almost always localhost for XAMPP
  port:               3306,             // default MySQL port
  database:           'maintenance_db', // must match what you created in phpMyAdmin
  user:               'root',           // XAMPP default username
  password:           '',               // XAMPP default = blank (no password)
  charset:            'utf8mb4',
  waitForConnections: true,
  connectionLimit:    10,
  queueLimit:         0,
  multipleStatements: false,
};

// =============================================================
// ✉️  EMAIL CONFIG — EDIT THESE FOR EMAIL NOTIFICATIONS
//    (leave MAIL_USER blank to disable emails during testing)
// =============================================================
const MAIL_CONFIG = {
  host:    process.env.MAIL_HOST || 'smtp.gmail.com',
  port:    parseInt(process.env.MAIL_PORT || '587'),
  secure:  false,
  auth: {
    user:  process.env.MAIL_USER || '',   // your Gmail address
    pass:  process.env.MAIL_PASS || '',   // Gmail App Password (16 chars)
  },
  tls: { rejectUnauthorized: false },
};
const MAIL_FROM   = `"Maintenance System" <${process.env.MAIL_USER || 'noreply@maintenance.local'}>`;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || process.env.MAIL_USER || '';
const APP_URL     = process.env.APP_URL || `http://localhost:${PORT}`;

// =============================================================
// INIT
// =============================================================
const pool        = mysql.createPool(DB_CONFIG);
const transporter = nodemailer.createTransport(MAIL_CONFIG);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// =============================================================
// TEST DB CONNECTION ON STARTUP
// =============================================================
async function testConnection() {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.execute('SELECT 1');
    console.log('✅ Database connected successfully to maintenance_db');
  } catch(e) {
    console.error('\n❌ DATABASE CONNECTION FAILED');
    console.error('   Error code   :', e.code);
    console.error('   Error message:', e.message);
    console.error('');
    if (e.code === 'ECONNREFUSED') {
      console.error('   👉 MySQL is NOT running.');
      console.error('      Open XAMPP Control Panel and click START next to MySQL.');
    } else if (e.code === 'ER_ACCESS_DENIED_ERROR') {
      console.error('   👉 Wrong username or password.');
      console.error('      Open server.js and check DB_CONFIG at the top.');
      console.error('      For XAMPP: user=root, password=(blank)');
    } else if (e.code === 'ER_BAD_DB_ERROR') {
      console.error('   👉 Database "maintenance_db" does not exist.');
      console.error('      Go to http://localhost/phpmyadmin');
      console.error('      Create a database named: maintenance_db');
      console.error('      Then import database.sql into it.');
    } else {
      console.error('   👉 Run: node test-db.js for a detailed diagnosis.');
    }
    console.error('');
    console.error('   ⚠️  The server is still running but all API calls will fail');
    console.error('       until the database connection is fixed.\n');
  } finally {
    if (conn) conn.release();
  }
}
testConnection();

// =============================================================
// HELPERS
// =============================================================
const ok  = (res, data = {})       => res.json({ success: true, ...data });
const err = (res, msg, code = 400) => res.status(code).json({ success: false, message: msg });
const db  = ()                     => pool.getConnection();

function genToken() { return crypto.randomBytes(64).toString('hex'); }

function requireFields(body, fields) {
  for (const f of fields) {
    if (body[f] === undefined || body[f] === null || body[f] === '') {
      return `"${f}" is required.`;
    }
  }
  return null;
}

// Admin token middleware
async function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'] || req.query.token;
  if (!token) return err(res, 'Admin token required.', 401);
  const conn = await db();
  try {
    const [rows] = await conn.execute(
      `SELECT at.user_id, u.name, u.email, u.role
       FROM admin_tokens at
       JOIN users u ON u.id = at.user_id
       WHERE at.token = ? AND at.expires_at > NOW()`,
      [token]
    );
    if (!rows.length) return err(res, 'Session expired. Please log in again.', 401);
    if (rows[0].role !== 'admin') return err(res, 'Access denied.', 403);
    req.admin = rows[0];
    next();
  } catch(e) {
    return err(res, 'Auth check failed: ' + e.message, 500);
  } finally { conn.release(); }
}

// =============================================================
// EMAIL HELPERS
// =============================================================
function emailWrap(title, body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  body{font-family:Arial,sans-serif;background:#f7f5f0;margin:0;padding:20px}
  .w{max-width:560px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.1)}
  .h{background:#1a2f4a;color:#fff;padding:24px 28px}
  .h h1{margin:0;font-size:1.1rem;font-weight:600}
  .h p{margin:4px 0 0;font-size:.78rem;color:#a0b4c8;letter-spacing:.04em}
  .b{padding:24px 28px;color:#1a1814;font-size:.9rem;line-height:1.7}
  .lbl{font-size:.68rem;text-transform:uppercase;letter-spacing:.06em;color:#6b6560;font-weight:600;margin-bottom:2px;margin-top:12px}
  .val{font-size:.9rem;font-weight:500;color:#1a2f4a}
  .track{display:flex;margin:16px 0}
  .step{flex:1;text-align:center;font-size:.62rem;font-weight:700;text-transform:uppercase;padding:6px 2px;color:#a0a09a;border-bottom:3px solid #e2ddd6}
  .done{color:#2d7a4f;border-bottom-color:#2d7a4f}
  .active{color:#2d5a8e;border-bottom-color:#2d5a8e}
  .rej{color:#b03030;border-bottom-color:#b03030}
  .note{background:#e8f0f9;border-left:3px solid #2d5a8e;padding:10px 14px;border-radius:4px;font-size:.85rem;color:#1a2f4a;margin-top:12px}
  .ft{background:#f0f0ed;padding:14px 28px;font-size:.72rem;color:#a0a09a;border-top:1px solid #e2ddd6}
</style></head><body><div class="w">
<div class="h"><h1>${title}</h1><p>Office Maintenance Request System</p></div>
<div class="b">${body}</div>
<div class="ft">This is an automated message. © ${new Date().getFullYear()} Facilities Management</div>
</div></body></html>`;
}

function trackHtml(status) {
  const steps = ['pending','approved','in_progress','completed'];
  const idx   = steps.indexOf(status);
  const html  = steps.map((s, i) => {
    let cls = '';
    if (status === 'rejected') cls = 'rej';
    else if (i < idx) cls = 'done';
    else if (i === idx) cls = 'active';
    return `<div class="step ${cls}">${s.replace('_', ' ')}</div>`;
  }).join('');
  return `<div class="track">${html}</div>`;
}

async function sendMail({ to, subject, html, requestId = null }) {
  let status = 'sent', errorMsg = null;
  try {
    if (MAIL_CONFIG.auth.user) {
      await transporter.sendMail({ from: MAIL_FROM, to, subject, html });
    }
  } catch(e) {
    status   = 'failed';
    errorMsg = e.message;
    console.warn('[EMAIL FAILED]', e.message);
  }
  try {
    await pool.execute(
      'INSERT INTO email_log (request_id, recipient, subject, body, status, error_msg) VALUES (?,?,?,?,?,?)',
      [requestId, to, subject, html, status, errorMsg]
    );
  } catch(_) {}
}

// =============================================================
// ROUTE: POST /api/register
// =============================================================
app.post('/api/register', async (req, res) => {
  const { name, department, floor_office, designation, email, password, confirm_password } = req.body;

  const missing = requireFields(req.body, ['name','department','floor_office','designation','email','password','confirm_password']);
  if (missing) return err(res, missing);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(res, 'Invalid email address.');
  if (password.length < 8) return err(res, 'Password must be at least 8 characters.');
  if (password !== confirm_password) return err(res, 'Passwords do not match.');

  const conn = await db();
  try {
    const [exists] = await conn.execute(
      'SELECT id FROM users WHERE email = ?', [email.toLowerCase().trim()]
    );
    if (exists.length) return err(res, 'An account with this email already exists. Please sign in.');

    const hash = await bcrypt.hash(password, 12);
    const [result] = await conn.execute(
      'INSERT INTO users (name, department, floor_office, designation, email, password_hash, role) VALUES (?,?,?,?,?,?,?)',
      [name.trim(), department, floor_office.trim(), designation.trim(), email.toLowerCase().trim(), hash, 'user']
    );
    const userId = result.insertId;

    // Welcome email
    await sendMail({
      to: email, requestId: null,
      subject: 'Welcome to the Office Maintenance Request System',
      html: emailWrap('Welcome! 👋', `
        <p>Hi <strong>${name}</strong>,</p>
        <p>Your account has been created. You can now log in and submit maintenance requests.</p>
        <div class="lbl">Email</div><div class="val">${email}</div>
        <div class="lbl">Department</div><div class="val">${department}</div>
        <div class="lbl">Portal</div><div class="val"><a href="${APP_URL}">${APP_URL}</a></div>
        <p style="margin-top:16px">If you did not create this account, contact your facilities team immediately.</p>
      `),
    });

    return ok(res, {
      user: { id: userId, name: name.trim(), department, floor_office: floor_office.trim(), designation: designation.trim(), email: email.toLowerCase().trim(), role: 'user' }
    });
  } catch(e) {
    console.error('[REGISTER ERROR]', e);
    return err(res, 'Registration failed: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: POST /api/login
// =============================================================
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return err(res, 'Email and password are required.');

  const conn = await db();
  try {
    const [rows] = await conn.execute(
      'SELECT id, name, department, floor_office, designation, email, password_hash, role, is_active FROM users WHERE email = ?',
      [email.toLowerCase().trim()]
    );
    if (!rows.length) return err(res, 'No account found with this email address.', 401);
    const user = rows[0];
    if (!user.is_active) return err(res, 'Your account has been deactivated. Contact your administrator.', 403);
    if (user.role === 'admin') return err(res, 'Please use the Admin Panel login for admin accounts.', 403);

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return err(res, 'Incorrect password. Please try again.', 401);

    delete user.password_hash;
    return ok(res, { user });
  } catch(e) {
    console.error('[LOGIN ERROR]', e);
    return err(res, 'Login failed: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: POST /api/admin-login
// =============================================================
app.post('/api/admin-login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return err(res, 'Email and password are required.');

  const conn = await db();
  try {
    const [rows] = await conn.execute(
      'SELECT id, name, department, floor_office, designation, email, password_hash, role, is_active FROM users WHERE email = ?',
      [email.toLowerCase().trim()]
    );
    if (!rows.length) return err(res, 'No admin account found with this email.', 401);
    const user = rows[0];
    if (user.role !== 'admin') return err(res, 'This account does not have admin access.', 403);
    if (!user.is_active) return err(res, 'This account is deactivated.', 403);

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return err(res, 'Incorrect password.', 401);

    // Clean up expired tokens, create new one
    await conn.execute('DELETE FROM admin_tokens WHERE user_id = ? OR expires_at <= NOW()', [user.id]);
    const token   = genToken();
    const expires = new Date(Date.now() + 8 * 60 * 60 * 1000); // 8 hours
    const expiresStr = expires.toISOString().slice(0, 19).replace('T', ' ');
    await conn.execute(
      'INSERT INTO admin_tokens (user_id, token, expires_at) VALUES (?,?,?)',
      [user.id, token, expiresStr]
    );

    delete user.password_hash;
    return ok(res, { user, token });
  } catch(e) {
    console.error('[ADMIN LOGIN ERROR]', e);
    return err(res, 'Admin login failed: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: POST /api/admin-logout
// =============================================================
app.post('/api/admin-logout', requireAdmin, async (req, res) => {
  const token = req.headers['x-admin-token'];
  await pool.execute('DELETE FROM admin_tokens WHERE token = ?', [token]).catch(() => {});
  return ok(res, { message: 'Logged out.' });
});

// =============================================================
// ROUTE: POST /api/requests  (submit new request)
// =============================================================
app.post('/api/requests', async (req, res) => {
  const {
    user_id, request_type, item_name,
    priority = 'med', notes = '',
    quantity, required_by,
    asset_tag, issue_description, preferred_date,
  } = req.body;

  if (!user_id)      return err(res, 'user_id is required.');
  if (!request_type) return err(res, 'request_type is required.');
  if (!item_name)    return err(res, 'item_name is required.');
  if (!['new_item','repair'].includes(request_type)) return err(res, 'Invalid request_type.');
  if (!['low','med','high'].includes(priority))      return err(res, 'Invalid priority.');
  if (request_type === 'new_item' && (!quantity || quantity < 1)) return err(res, 'Quantity must be at least 1.');
  if (request_type === 'repair' && !issue_description)           return err(res, 'Issue description is required for repairs.');

  const conn = await db();
  try {
    const [userRows] = await conn.execute(
      'SELECT id, name, email, department, floor_office FROM users WHERE id = ? AND is_active = 1',
      [user_id]
    );
    if (!userRows.length) return err(res, 'User not found.');
    const user = userRows[0];

    const [result] = await conn.execute(
      `INSERT INTO maintenance_requests
       (user_id, request_type, item_name, priority, notes, quantity, required_by, asset_tag, issue_description, preferred_date)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [user_id, request_type, item_name, priority, notes || null,
       quantity || null, required_by || null,
       asset_tag || null, issue_description || null, preferred_date || null]
    );
    const reqId = result.insertId;

    // Email to user
    const typeLabel  = request_type === 'new_item' ? 'New Item Request' : 'Repair Request';
    const detailHtml = request_type === 'new_item'
      ? `<div class="lbl">Item</div><div class="val">${item_name}</div>
         <div class="lbl">Quantity</div><div class="val">${quantity}</div>
         ${required_by ? `<div class="lbl">Required By</div><div class="val">${required_by}</div>` : ''}`
      : `<div class="lbl">Item</div><div class="val">${item_name}</div>
         <div class="lbl">Issue</div><div class="val">${issue_description}</div>
         ${asset_tag ? `<div class="lbl">Asset Tag</div><div class="val">${asset_tag}</div>` : ''}`;

    await sendMail({
      to: user.email, requestId: reqId,
      subject: `[#${reqId}] ${typeLabel} Submitted — ${item_name}`,
      html: emailWrap(`${typeLabel} Received ✅`, `
        <p>Hi <strong>${user.name}</strong>,</p>
        <p>Your request has been received and is now under review.</p>
        <div class="lbl">Request ID</div><div class="val">#${reqId}</div>
        ${detailHtml}
        <div class="lbl">Priority</div><div class="val">${priority === 'med' ? 'Medium' : priority.charAt(0).toUpperCase() + priority.slice(1)}</div>
        ${trackHtml('pending')}
        <p>You will receive an email whenever your request status changes.</p>
      `),
    });

    // Email to admin
    if (ADMIN_EMAIL) {
      await sendMail({
        to: ADMIN_EMAIL, requestId: reqId,
        subject: `[NEW] ${typeLabel} #${reqId} — ${item_name} (${user.department})`,
        html: emailWrap(`New ${typeLabel}`, `
          <p>A new request has been submitted and needs your review.</p>
          <div class="lbl">ID</div><div class="val">#${reqId}</div>
          <div class="lbl">Requester</div><div class="val">${user.name}</div>
          <div class="lbl">Department</div><div class="val">${user.department}</div>
          <div class="lbl">Location</div><div class="val">${user.floor_office}</div>
          ${detailHtml}
          <div class="lbl">Priority</div><div class="val">${priority}</div>
          <p><a href="${APP_URL}">Open Admin Panel →</a></p>
        `),
      });
    }

    return ok(res, { request_id: reqId, message: 'Request submitted successfully.' });
  } catch(e) {
    console.error('[REQUEST ERROR]', e);
    return err(res, 'Failed to submit request: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: GET /api/requests/my?user_id=X
// =============================================================
app.get('/api/requests/my', async (req, res) => {
  const { user_id } = req.query;
  if (!user_id) return err(res, 'user_id is required.');

  const conn = await db();
  try {
    const [rows] = await conn.execute(
      `SELECT id, request_type, item_name, quantity, required_by, asset_tag,
              issue_description, preferred_date, priority, notes,
              status, admin_notes,
              DATE_FORMAT(created_at, '%d %b %Y %H:%i') AS created_at,
              DATE_FORMAT(updated_at, '%d %b %Y %H:%i') AS updated_at
       FROM maintenance_requests
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [user_id]
    );
    return ok(res, { requests: rows });
  } catch(e) {
    return err(res, 'Failed to load requests: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: GET /api/admin/dashboard
// =============================================================
app.get('/api/admin/dashboard', requireAdmin, async (req, res) => {
  const conn = await db();
  try {
    const [[sc]] = await conn.execute(`
      SELECT
        SUM(status='pending')     AS pending,
        SUM(status='approved')    AS approved,
        SUM(status='in_progress') AS in_progress,
        SUM(status='completed')   AS completed,
        SUM(status='rejected')    AS rejected
      FROM maintenance_requests`);

    const [[tc]] = await conn.execute(`
      SELECT
        SUM(request_type='new_item') AS new_item,
        SUM(request_type='repair')   AS repair
      FROM maintenance_requests`);

    const [byDept] = await conn.execute(`
      SELECT u.department, COUNT(*) AS cnt
      FROM maintenance_requests mr
      JOIN users u ON u.id = mr.user_id
      GROUP BY u.department
      ORDER BY cnt DESC LIMIT 10`);

    const [recent] = await conn.execute(`
      SELECT mr.id, mr.item_name, mr.request_type, mr.status, mr.priority,
             u.name AS requester, u.department,
             DATE_FORMAT(mr.created_at, '%d %b %Y %H:%i') AS created_at
      FROM maintenance_requests mr
      JOIN users u ON u.id = mr.user_id
      ORDER BY mr.created_at DESC LIMIT 8`);

    return ok(res, {
      stats: {
        status_counts: sc,
        type_counts:   tc,
        by_department: byDept,
        recent,
      }
    });
  } catch(e) {
    return err(res, 'Dashboard error: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: GET /api/admin/requests  (with filter/search/pagination)
// =============================================================
app.get('/api/admin/requests', requireAdmin, async (req, res) => {
  const { status, type, priority, department, search, date_from, date_to, page = 1, per_page = 20 } = req.query;

  const conditions = ['1=1'];
  const params     = [];

  if (status)     { conditions.push('mr.status = ?');        params.push(status); }
  if (type)       { conditions.push('mr.request_type = ?');  params.push(type); }
  if (priority)   { conditions.push('mr.priority = ?');      params.push(priority); }
  if (department) { conditions.push('u.department = ?');     params.push(department); }
  if (date_from)  { conditions.push('mr.created_at >= ?');   params.push(date_from + ' 00:00:00'); }
  if (date_to)    { conditions.push('mr.created_at <= ?');   params.push(date_to   + ' 23:59:59'); }
  if (search) {
    conditions.push('(u.name LIKE ? OR u.email LIKE ? OR mr.item_name LIKE ? OR mr.asset_tag LIKE ? OR mr.issue_description LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q, q, q);
  }

  const where  = conditions.join(' AND ');
  const offset = (parseInt(page) - 1) * parseInt(per_page);

  const conn = await db();
  try {
    const [[{ total }]] = await conn.execute(
      `SELECT COUNT(*) AS total FROM maintenance_requests mr JOIN users u ON u.id = mr.user_id WHERE ${where}`,
      params
    );

    const [rows] = await conn.execute(
      `SELECT mr.id, mr.request_type, mr.item_name, mr.quantity, mr.required_by,
              mr.asset_tag, mr.issue_description, mr.preferred_date,
              mr.priority, mr.status, mr.notes, mr.admin_notes,
              DATE_FORMAT(mr.created_at, '%d %b %Y %H:%i') AS created_at,
              DATE_FORMAT(mr.updated_at, '%d %b %Y %H:%i') AS updated_at,
              u.id AS user_id, u.name AS requester_name, u.department,
              u.floor_office, u.email AS requester_email, u.designation
       FROM maintenance_requests mr
       JOIN users u ON u.id = mr.user_id
       WHERE ${where}
       ORDER BY FIELD(mr.priority,'high','med','low'), mr.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(per_page), offset]
    );

    return ok(res, {
      requests: rows,
      pagination: {
        total:    parseInt(total),
        page:     parseInt(page),
        per_page: parseInt(per_page),
        pages:    Math.max(1, Math.ceil(total / per_page)),
      }
    });
  } catch(e) {
    return err(res, 'Failed to load requests: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: POST /api/admin/requests/:id/status
// =============================================================
app.post('/api/admin/requests/:id/status', requireAdmin, async (req, res) => {
  const reqId  = parseInt(req.params.id);
  const { status, admin_notes = '' } = req.body;
  const valid = ['pending','approved','in_progress','completed','rejected'];
  if (!valid.includes(status)) return err(res, 'Invalid status value.');

  const conn = await db();
  try {
    const [rows] = await conn.execute(
      `SELECT mr.*, u.name AS requester_name, u.email AS requester_email
       FROM maintenance_requests mr
       JOIN users u ON u.id = mr.user_id
       WHERE mr.id = ?`,
      [reqId]
    );
    if (!rows.length) return err(res, 'Request not found.', 404);
    const req_ = rows[0];

    await conn.execute(
      'UPDATE maintenance_requests SET status = ?, admin_notes = ?, updated_at = NOW() WHERE id = ?',
      [status, admin_notes || null, reqId]
    );

    await conn.execute(
      'INSERT INTO request_audit_log (request_id, changed_by, old_status, new_status, comment) VALUES (?,?,?,?,?)',
      [reqId, req.admin.user_id, req_.status, status, admin_notes || null]
    );

    // Notify requester by email
    const labels = { pending:'Pending',approved:'Approved',in_progress:'In Progress',completed:'Completed',rejected:'Rejected' };
    await sendMail({
      to: req_.requester_email, requestId: reqId,
      subject: `[#${reqId}] Your request is now: ${labels[status]} — ${req_.item_name}`,
      html: emailWrap('Request Status Update', `
        <p>Hi <strong>${req_.requester_name}</strong>,</p>
        <p>Your maintenance request has been updated by the Facilities team.</p>
        <div class="lbl">Request ID</div><div class="val">#${reqId}</div>
        <div class="lbl">Item</div><div class="val">${req_.item_name}</div>
        <div class="lbl">New Status</div><div class="val"><strong>${labels[status]}</strong></div>
        ${trackHtml(status)}
        ${admin_notes ? `<div class="note"><strong>Message from Facilities Team:</strong><br/>${admin_notes}</div>` : ''}
        <p style="margin-top:16px">For questions contact the Facilities team or visit <a href="${APP_URL}">${APP_URL}</a></p>
      `),
    });

    return ok(res, { message: `Status updated to "${status}". Requester notified.` });
  } catch(e) {
    console.error('[STATUS UPDATE ERROR]', e);
    return err(res, 'Failed to update status: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: GET /api/admin/requests/:id/audit
// =============================================================
app.get('/api/admin/requests/:id/audit', requireAdmin, async (req, res) => {
  const conn = await db();
  try {
    const [rows] = await conn.execute(
      `SELECT al.old_status, al.new_status, al.comment,
              DATE_FORMAT(al.changed_at, '%d %b %Y %H:%i') AS changed_at,
              u.name AS changed_by_name
       FROM request_audit_log al
       LEFT JOIN users u ON u.id = al.changed_by
       WHERE al.request_id = ?
       ORDER BY al.changed_at ASC`,
      [req.params.id]
    );
    return ok(res, { log: rows });
  } catch(e) {
    return err(res, 'Failed to load audit log: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: DELETE /api/admin/requests/:id
// =============================================================
app.delete('/api/admin/requests/:id', requireAdmin, async (req, res) => {
  const conn = await db();
  try {
    const [result] = await conn.execute(
      'DELETE FROM maintenance_requests WHERE id = ?', [req.params.id]
    );
    if (!result.affectedRows) return err(res, 'Request not found.', 404);
    return ok(res, { message: 'Request deleted.' });
  } catch(e) {
    return err(res, 'Delete failed: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// ROUTE: GET /api/admin/export-csv
// =============================================================
app.get('/api/admin/export-csv', requireAdmin, async (req, res) => {
  const { status, type, priority, department, search, date_from, date_to } = req.query;
  const conditions = ['1=1'], params = [];
  if (status)     { conditions.push('mr.status = ?');       params.push(status); }
  if (type)       { conditions.push('mr.request_type = ?'); params.push(type); }
  if (priority)   { conditions.push('mr.priority = ?');     params.push(priority); }
  if (department) { conditions.push('u.department = ?');    params.push(department); }
  if (date_from)  { conditions.push('mr.created_at >= ?');  params.push(date_from + ' 00:00:00'); }
  if (date_to)    { conditions.push('mr.created_at <= ?');  params.push(date_to   + ' 23:59:59'); }
  if (search) {
    conditions.push('(u.name LIKE ? OR u.email LIKE ? OR mr.item_name LIKE ?)');
    const q = `%${search}%`;
    params.push(q, q, q);
  }

  const conn = await db();
  try {
    const [rows] = await conn.execute(
      `SELECT mr.id AS ID, u.name AS Requester, u.department AS Department,
              u.floor_office AS 'Floor/Office', u.email AS Email,
              mr.item_name AS Item, mr.request_type AS Type,
              mr.quantity AS Quantity, mr.priority AS Priority,
              mr.status AS Status, mr.issue_description AS 'Issue Description',
              mr.asset_tag AS 'Asset Tag', mr.required_by AS 'Required By',
              mr.preferred_date AS 'Preferred Date',
              mr.notes AS Notes, mr.admin_notes AS 'Admin Notes',
              mr.created_at AS Submitted, mr.updated_at AS 'Last Updated'
       FROM maintenance_requests mr
       JOIN users u ON u.id = mr.user_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY mr.created_at DESC`,
      params
    );

    const headers = rows.length ? Object.keys(rows[0]) : [];
    const csv = [
      headers.map(h => `"${h}"`).join(','),
      ...rows.map(row => headers.map(h => `"${String(row[h] ?? '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');

    const filename = `maintenance_requests_${new Date().toISOString().slice(0,10)}.csv`;
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  } catch(e) {
    return err(res, 'Export failed: ' + e.message, 500);
  } finally { conn.release(); }
});

// =============================================================
// SERVE index.html FOR ALL OTHER ROUTES
// =============================================================
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// =============================================================
// GLOBAL ERROR HANDLER
// =============================================================
app.use((error, req, res, next) => {
  console.error('[SERVER ERROR]', error);
  res.status(500).json({ success: false, message: 'Internal server error.' });
});

// =============================================================
// START SERVER
// =============================================================
app.listen(PORT, () => {
  console.log('\n========================================');
  console.log(`  Office Maintenance System`);
  console.log(`  Running at: http://localhost:${PORT}`);
  console.log('========================================');
  console.log('  Admin login: admin@organisation.com');
  console.log('  Password:    Admin@1234');
  console.log('  !! Change password after first login !!');
  console.log('========================================\n');
});