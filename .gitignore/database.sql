-- =============================================================
-- OFFICE MAINTENANCE REQUEST SYSTEM — DATABASE v3.0
-- Engine  : MySQL 8.0+
-- Backend : Node.js + Express
-- =============================================================
--
-- HOW TO IMPORT (3 options):
--
-- Option A — Command line (recommended):
--   mysql -u root -p -e "CREATE DATABASE IF NOT EXISTS maintenance_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
--   mysql -u root -p maintenance_db < database.sql
--
-- Option B — phpMyAdmin:
--   1. Open phpMyAdmin
--   2. Click "New" in the left panel
--   3. Name the database: maintenance_db
--   4. Set collation: utf8mb4_unicode_ci → click Create
--   5. Click the database name → Import tab → choose this file → Go
--
-- Option C — MySQL Workbench:
--   File → Run SQL Script → select this file → Run
--
-- =============================================================
-- IMPORTANT: ADMIN PASSWORD SETUP
-- =============================================================
-- After running "npm install", generate your admin password hash:
--
--   node -e "const b=require('bcryptjs');console.log(b.hashSync('YourPassword',12));"
--
-- Then UPDATE the admin seed INSERT below with your generated hash.
--
-- The hash already in the file is for password: Admin@1234
-- (pre-computed bcrypt cost-12 — safe to use for initial setup)
-- CHANGE IT IMMEDIATELY after first login via the system.
-- =============================================================

SET NAMES utf8mb4;
SET time_zone = '+03:00';
SET FOREIGN_KEY_CHECKS = 0;
SET SQL_MODE = 'STRICT_TRANS_TABLES,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO';

-- =============================================================
-- TABLE 1: departments
-- =============================================================
DROP TABLE IF EXISTS departments;
CREATE TABLE departments (
  id        SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name      VARCHAR(100)      NOT NULL,
  is_active TINYINT(1)        NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uq_dept_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Organisational departments reference list';

-- =============================================================
-- TABLE 2: item_catalogue
-- =============================================================
DROP TABLE IF EXISTS item_catalogue;
CREATE TABLE item_catalogue (
  id         SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_key   VARCHAR(60)       NOT NULL  COMMENT 'Internal key used in JS',
  item_label VARCHAR(120)      NOT NULL  COMMENT 'Display name shown to users',
  icon       VARCHAR(20)       DEFAULT NULL COMMENT 'Emoji icon',
  is_active  TINYINT(1)        NOT NULL DEFAULT 1,
  sort_order TINYINT UNSIGNED  NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_item_key (item_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Master catalogue of requestable furniture/office items';

-- =============================================================
-- TABLE 3: users
-- =============================================================
DROP TABLE IF EXISTS users;
CREATE TABLE users (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  name          VARCHAR(120)  NOT NULL,
  department    VARCHAR(100)  NOT NULL,
  floor_office  VARCHAR(100)  NOT NULL  COMMENT 'e.g. 3rd Floor, Room 301',
  designation   VARCHAR(100)  NOT NULL  COMMENT 'Job title / role',
  email         VARCHAR(180)  NOT NULL,
  password_hash VARCHAR(255)  NOT NULL  COMMENT 'bcrypt cost-12 — NEVER store plain text',
  role          ENUM('user','admin') NOT NULL DEFAULT 'user',
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  created_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_email (email),
  KEY idx_role      (role),
  KEY idx_is_active (is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='All registered portal users (staff and admins)';

-- =============================================================
-- TABLE 4: admin_tokens
-- (8-hour session tokens for admin authentication)
-- =============================================================
DROP TABLE IF EXISTS admin_tokens;
CREATE TABLE admin_tokens (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  token      VARCHAR(128) NOT NULL COMMENT '64-byte hex token',
  expires_at DATETIME     NOT NULL,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_token (token),
  KEY idx_expires (expires_at),
  CONSTRAINT fk_token_user FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Admin session tokens — auto-expire after 8 hours';

-- =============================================================
-- TABLE 5: maintenance_requests
-- (Core table — every new-item and repair request)
-- =============================================================
DROP TABLE IF EXISTS maintenance_requests;
CREATE TABLE maintenance_requests (
  id                INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  user_id           INT UNSIGNED  NOT NULL,

  -- Classification
  request_type      ENUM('new_item','repair') NOT NULL
                    COMMENT 'new_item = requesting new furniture; repair = fix existing',

  -- Shared fields
  item_name         VARCHAR(120)  NOT NULL  COMMENT 'One of the 9 catalogue items',
  priority          ENUM('low','med','high') NOT NULL DEFAULT 'med',
  notes             TEXT          DEFAULT NULL COMMENT 'General notes from requester',

  -- Status workflow: pending → approved → in_progress → completed
  -- Any stage can go → rejected
  status            ENUM('pending','approved','in_progress','completed','rejected')
                    NOT NULL DEFAULT 'pending',
  admin_notes       TEXT          DEFAULT NULL COMMENT 'Admin reply — emailed to requester',

  -- New item fields
  quantity          SMALLINT UNSIGNED DEFAULT NULL COMMENT 'Number of units (new_item only)',
  required_by       DATE          DEFAULT NULL    COMMENT 'Date needed by (new_item only)',

  -- Repair fields
  asset_tag         VARCHAR(60)   DEFAULT NULL    COMMENT 'Asset ID/tag (repair only)',
  issue_description TEXT          DEFAULT NULL    COMMENT 'Description of fault (repair only)',
  preferred_date    DATE          DEFAULT NULL    COMMENT 'Preferred repair date (repair only)',

  -- Timestamps
  created_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  CONSTRAINT fk_req_user FOREIGN KEY (user_id)
    REFERENCES users (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  KEY idx_user_id    (user_id),
  KEY idx_status     (status),
  KEY idx_type       (request_type),
  KEY idx_priority   (priority),
  KEY idx_created_at (created_at),
  KEY idx_updated_at (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='All maintenance and new-item requests';

-- =============================================================
-- TABLE 6: request_audit_log
-- (Full audit trail of every status change)
-- =============================================================
DROP TABLE IF EXISTS request_audit_log;
CREATE TABLE request_audit_log (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id   INT UNSIGNED NOT NULL,
  changed_by   INT UNSIGNED DEFAULT NULL COMMENT 'Admin user who changed status',
  old_status   ENUM('pending','approved','in_progress','completed','rejected') DEFAULT NULL,
  new_status   ENUM('pending','approved','in_progress','completed','rejected') NOT NULL,
  comment      TEXT         DEFAULT NULL COMMENT 'Admin notes at time of change',
  changed_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_log_request FOREIGN KEY (request_id)
    REFERENCES maintenance_requests (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_log_admin FOREIGN KEY (changed_by)
    REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE,
  KEY idx_log_request  (request_id),
  KEY idx_log_changed  (changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Immutable audit trail for all request status changes';

-- =============================================================
-- TABLE 7: email_log
-- (Record of every outbound email — sent or failed)
-- =============================================================
DROP TABLE IF EXISTS email_log;
CREATE TABLE email_log (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_id INT UNSIGNED DEFAULT NULL COMMENT 'NULL for welcome/general emails',
  recipient  VARCHAR(180) NOT NULL,
  subject    VARCHAR(255) NOT NULL,
  body       MEDIUMTEXT   DEFAULT NULL,
  status     ENUM('sent','failed') NOT NULL DEFAULT 'sent',
  error_msg  VARCHAR(500) DEFAULT NULL COMMENT 'SMTP error message if failed',
  sent_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_email_req       (request_id),
  KEY idx_email_recipient (recipient),
  KEY idx_email_status    (status),
  KEY idx_email_sent_at   (sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Log of all outbound email notifications';

-- =============================================================
-- SEED DATA: departments
-- =============================================================
INSERT INTO departments (name) VALUES
  ('Administration'),
  ('Finance & Accounts'),
  ('Human Resources'),
  ('ICT & Systems'),
  ('Legal & Compliance'),
  ('Operations'),
  ('Procurement'),
  ('Strategy & Planning'),
  ('Other');

-- =============================================================
-- SEED DATA: item_catalogue (9 furniture/office items)
-- =============================================================
INSERT INTO item_catalogue (item_key, item_label, icon, sort_order) VALUES
  ('desk',             'Desk',                        '🖥️',  1),
  ('desk_side_drawer', 'Desk & Side Drawer',           '🗂️',  2),
  ('side_drawer',      'Side Drawer',                  '📂',  3),
  ('office_chair',     'Office Chair',                 '🪑',  4),
  ('coat_hanger',      'Coat Hanger',                  '🪝',  5),
  ('metallic_cabinet', 'Metallic Cabinet',             '🗄️',  6),
  ('mdf_cabinet',      'MDF Low Level Cabinet',        '📦',  7),
  ('double_cabinet',   'Double Door Metallic Cabinet', '🚪',  8),
  ('visitor_chair',    'Visitor Chair',                '💺',  9);

-- =============================================================
-- SEED DATA: Admin account
-- =============================================================
-- !! CHANGE THIS PASSWORD IMMEDIATELY AFTER FIRST LOGIN !!
--
-- Default credentials:
--   Email    : admin@organisation.com
--   Password : Admin@1234
--
-- The password_hash below is a valid bcrypt cost-12 hash of "Admin@1234"
-- To generate a new hash for a different password, run after npm install:
--   node -e "const b=require('bcryptjs'); console.log(b.hashSync('NewPassword',12));"
--
INSERT INTO users (name, department, floor_office, designation, email, password_hash, role)
VALUES (
  'System Administrator',
  'Administration',
  'Ground Floor, Admin Office',
  'Facilities Manager',
  'admin@organisation.com',
  '$2b$12$9YdpQ.NFSJUfFdlAFvCCO.nGdqHMYXXJMI5V3WqP4K8PpKl9hO5Di',
  'admin'
);

-- =============================================================
-- VIEWS
-- =============================================================

-- 1. All pending requests ordered by priority then date
CREATE OR REPLACE VIEW v_pending_requests AS
SELECT
  mr.id, mr.request_type, mr.item_name, mr.priority,
  mr.status, mr.quantity, mr.issue_description,
  DATE_FORMAT(mr.created_at, '%d %b %Y %H:%i') AS created_at,
  u.name AS requester, u.department,
  u.floor_office, u.email AS requester_email, u.designation
FROM maintenance_requests mr
JOIN users u ON u.id = mr.user_id
WHERE mr.status = 'pending'
ORDER BY
  FIELD(mr.priority, 'high', 'med', 'low'),
  mr.created_at ASC;

-- 2. Full request pipeline (all active, non-rejected)
CREATE OR REPLACE VIEW v_request_pipeline AS
SELECT
  mr.id, mr.request_type, mr.item_name, mr.priority,
  mr.status, mr.admin_notes,
  DATE_FORMAT(mr.created_at, '%d %b %Y %H:%i') AS created_at,
  DATE_FORMAT(mr.updated_at, '%d %b %Y %H:%i') AS updated_at,
  u.name AS requester, u.department, u.floor_office, u.email
FROM maintenance_requests mr
JOIN users u ON u.id = mr.user_id
WHERE mr.status != 'rejected'
ORDER BY
  FIELD(mr.status, 'in_progress', 'approved', 'pending', 'completed'),
  FIELD(mr.priority, 'high', 'med', 'low'),
  mr.created_at ASC;

-- 3. Summary counts by department and status (for reporting)
CREATE OR REPLACE VIEW v_request_summary AS
SELECT
  u.department,
  mr.status,
  COUNT(*) AS total
FROM maintenance_requests mr
JOIN users u ON u.id = mr.user_id
GROUP BY u.department, mr.status
ORDER BY u.department, mr.status;

-- 4. Full email log with request and requester details
CREATE OR REPLACE VIEW v_email_log AS
SELECT
  el.id, el.recipient, el.subject, el.status,
  el.error_msg, el.sent_at,
  mr.id AS request_id, mr.item_name, mr.request_type,
  u.name AS requester_name, u.department
FROM email_log el
LEFT JOIN maintenance_requests mr ON mr.id = el.request_id
LEFT JOIN users u ON u.id = mr.user_id
ORDER BY el.sent_at DESC;

-- 5. Audit log with admin names (useful for admin UI)
CREATE OR REPLACE VIEW v_audit_log AS
SELECT
  al.id, al.request_id, al.old_status, al.new_status, al.comment,
  DATE_FORMAT(al.changed_at, '%d %b %Y %H:%i') AS changed_at,
  admin.name AS changed_by_name, admin.email AS changed_by_email,
  mr.item_name, mr.request_type,
  requester.name AS requester_name
FROM request_audit_log al
LEFT JOIN users admin ON admin.id = al.changed_by
LEFT JOIN maintenance_requests mr ON mr.id = al.request_id
LEFT JOIN users requester ON requester.id = mr.user_id
ORDER BY al.changed_at DESC;

-- =============================================================
SET FOREIGN_KEY_CHECKS = 1;
-- =============================================================
-- STATUS WORKFLOW REFERENCE:
--   pending  → approved   (admin reviews and approves the request)
--   approved → in_progress (procurement started / technician assigned)
--   in_progress → completed (item delivered or repair done)
--   Any stage  → rejected  (admin rejects with reason in admin_notes)
-- =============================================================
-- TABLES SUMMARY:
--   departments       — 9 departments reference list
--   item_catalogue    — 9 requestable furniture items
--   users             — all staff and admin accounts
--   admin_tokens      — 8-hour admin session tokens
--   maintenance_requests — all new-item and repair requests
--   request_audit_log — full history of every status change
--   email_log         — record of every email sent or failed
-- =============================================================