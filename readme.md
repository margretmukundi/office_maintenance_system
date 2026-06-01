# Office Maintenance Request System

Node.js + Express + MySQL backend with a single-file HTML/CSS/JS frontend.

---

## Quick Start

### 1. Database
Import the schema into MySQL 8.0+:
```bash
mysql -u root -p < database.sql
```
This creates the `maintenance_db` database, all tables, views, seed data, and the default admin account.

**Default admin credentials:**
- Email: `admin@organisation.com`
- Password: `Admin@1234`
- ⚠️ **Change this password immediately after first login.**

---

### 2. Install Dependencies
```bash
npm install
```

---

### 3. Configure server.js
Open `server.js` and update the `CONFIG` block at the top:

```js
const CONFIG = {
  DB_HOST:    'localhost',
  DB_PORT:    3306,
  DB_NAME:    'maintenance_db',
  DB_USER:    'root',
  DB_PASS:    'your_mysql_password',

  MAIL_HOST:      'smtp.gmail.com',
  MAIL_PORT:      587,
  MAIL_SECURE:    false,
  MAIL_USERNAME:  'your@gmail.com',
  MAIL_PASSWORD:  'your_app_password',    // Gmail App Password
  MAIL_FROM_ADDR: 'maintenance@yourorg.com',
  MAIL_FROM_NAME: 'Facilities Maintenance System',
  ADMIN_EMAIL:    'admin@yourorg.com',

  ADMIN_SECRET: 'change-this-to-a-random-32-char-string',
  APP_URL: 'http://localhost:3000',
  PORT:    3000,
};
```

For Gmail SMTP, generate an **App Password** at https://myaccount.google.com/apppasswords (requires 2FA enabled).

---

### 4. Run
```bash
npm start
# or for development with auto-reload:
npm run dev   # requires: npm install -g nodemon
```

Open http://localhost:3000 in your browser.

---

## File Structure
```
├── index.html     — Complete frontend (single HTML file)
├── server.js      — Node.js + Express REST API
├── database.sql   — MySQL schema + seed data + views
├── package.json   — Node dependencies
└── README.md      — This file
```

## API Endpoints
All endpoints are under `/api`:

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/register` | — | Create staff account |
| POST | `/api/login` | — | Staff login |
| POST | `/api/admin_login` | — | Admin login (returns token) |
| POST | `/api/logout_admin` | Token | Invalidate admin token |
| POST | `/api/new_request` | — | Submit maintenance request |
| GET | `/api/my_requests` | — | Get user's own requests |
| GET | `/api/dashboard` | Token | Admin dashboard stats |
| GET | `/api/all_requests` | Token | Paginated + filtered requests |
| POST | `/api/update_status` | Token | Update request status |
| POST | `/api/delete_request` | Token | Delete a request |
| GET | `/api/export_csv` | Token (query) | Download CSV export |
| GET | `/api/get_audit_log` | Token | Request audit history |

Admin routes require the `X-Admin-Token` header (obtained from `/api/admin_login`).

---

## User Flows

**Staff:**
1. Sign Up → auto-login → land on Request Item tab
2. Select item → fill form → submit
3. Track status in "My Requests" tab with 4-step progress bar
4. Receive email on status changes

**Admin:**
1. Click "Admin Panel" on login screen
2. Login with admin credentials
3. Dashboard shows live stats with charts
4. Filter/search all requests in the sidebar panels
5. Click ✏ to update status → user gets email notification
6. Export filtered results as CSV