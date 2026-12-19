const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL fehlt. PostgreSQL-Verbindung in Render konfigurieren.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: true } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on("error", err => console.error("PostgreSQL Pool error:", err));

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      password_hash TEXT NOT NULL,
      recovery_code_hash TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT UNIQUE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_tier TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_expires_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS premium_updated_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_required BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
    -- Accounts without an email address cannot be email-verified.
    UPDATE users SET email_verified=FALSE WHERE email IS NULL AND email_verified=TRUE;
    CREATE TABLE IF NOT EXISTS premium_redemption_codes (
      id BIGSERIAL PRIMARY KEY,
      code_hash TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL CHECK (tier IN ('premium','premium_plus','premium_pro')),
      duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 3650),
      expires_at TIMESTAMPTZ,
      redeemed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
      redeemed_at TIMESTAMPTZ,
      created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS premium_codes_unredeemed ON premium_redemption_codes(expires_at) WHERE redeemed_at IS NULL;
    CREATE TABLE IF NOT EXISTS email_action_tokens (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS email_action_tokens_user_purpose ON email_action_tokens(user_id,purpose);
    CREATE TABLE IF NOT EXISTS chats (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Neuer Chat',
      history TEXT NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS chats_user_updated ON chats(user_id, updated_at);
    CREATE TABLE IF NOT EXISTS user_feedback (id BIGSERIAL PRIMARY KEY, category TEXT NOT NULL DEFAULT 'general', message TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS user_feedback_recent ON user_feedback(created_at DESC);
    CREATE TABLE IF NOT EXISTS support_tickets(id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,subject TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',admin_reply TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS tickets_user_updated ON support_tickets(user_id,updated_at);
    CREATE TABLE IF NOT EXISTS user_message_usage (user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, usage_date DATE NOT NULL DEFAULT CURRENT_DATE, message_count INTEGER NOT NULL DEFAULT 0, blocked_until TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO app_settings(key,value) VALUES ('maintenance_enabled','false') ON CONFLICT(key) DO NOTHING;
    INSERT INTO app_settings(key,value) VALUES ('daily_message_limit','30') ON CONFLICT(key) DO NOTHING;
    INSERT INTO app_settings(key,value) VALUES ('maintenance_message','TILLBOT wird gerade gewartet. Bitte später erneut versuchen.') ON CONFLICT(key) DO NOTHING;
    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      instructions TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT 'openai/gpt-oss-120b',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      description TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO feature_flags(key,enabled,description) VALUES
      ('voice_mode',TRUE,'Browser-Sprachsteuerung'),
      ('code_mode',TRUE,'Programmiermodus'),
      ('file_analysis',TRUE,'Datei- und Bildanalyse'),
      ('image_generation',FALSE,'Bildgenerierung – externer Anbieter erforderlich'),
      ('web_search',FALSE,'Websuche – Suchanbieter erforderlich'),
      ('workspaces',TRUE,'Projekt-Workspaces'),
      ('core',TRUE,'TILLBOT CORE KI-Assistent und Game Studio'),
      ('memory',TRUE,'Persönliche Erinnerungen'),
      ('public_api',FALSE,'Externe API – Schlüsselverwaltung erforderlich')
    ON CONFLICT(key) DO NOTHING;
    CREATE TABLE IF NOT EXISTS guard_warnings (
      id BIGSERIAL PRIMARY KEY,
      subject_key TEXT NOT NULL,
      user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      display_label TEXT NOT NULL DEFAULT 'Gast',
      warning_number INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS guard_warnings_subject_recent ON guard_warnings(subject_key,created_at DESC);
    CREATE INDEX IF NOT EXISTS guard_warnings_recent ON guard_warnings(created_at DESC);
    CREATE TABLE IF NOT EXISTS guard_abuse (
      abuse_key TEXT PRIMARY KEY,
      strike_count INTEGER NOT NULL DEFAULT 0,
      window_started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      request_count INTEGER NOT NULL DEFAULT 0,
      request_window_started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      request_timestamps TIMESTAMPTZ[] NOT NULL DEFAULT ARRAY[]::TIMESTAMPTZ[],
      blocked_until TIMESTAMPTZ,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reason TEXT NOT NULL DEFAULT 'spam'
    );
    ALTER TABLE guard_abuse ADD COLUMN IF NOT EXISTS request_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE guard_abuse ADD COLUMN IF NOT EXISTS request_window_started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
    ALTER TABLE guard_abuse ADD COLUMN IF NOT EXISTS request_timestamps TIMESTAMPTZ[] NOT NULL DEFAULT ARRAY[]::TIMESTAMPTZ[];
    CREATE INDEX IF NOT EXISTS guard_abuse_blocked ON guard_abuse(blocked_until);
    CREATE TABLE IF NOT EXISTS system_error_logs (
      id BIGSERIAL PRIMARY KEY,
      level TEXT NOT NULL DEFAULT 'error',
      source TEXT NOT NULL DEFAULT 'server',
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS system_error_recent ON system_error_logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS admin_permission_overrides (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      permission_key TEXT NOT NULL CHECK(permission_key IN ('users','support','features','system')),
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id,permission_key)
    );
    CREATE TABLE IF NOT EXISTS admin_activity_log (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS admin_activity_recent ON admin_activity_log(created_at DESC);
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      actor_label TEXT NOT NULL DEFAULT 'System',
      event_type TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      changed_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      outcome TEXT NOT NULL DEFAULT 'recorded',
      status_code INTEGER,
      details JSONB NOT NULL DEFAULT '{}'::JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS security_audit_recent ON security_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS security_audit_type_recent ON security_audit_logs(event_type,created_at DESC);
    CREATE TABLE IF NOT EXISTS daily_usage_stats (
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      usage_date DATE NOT NULL,
      message_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(user_id,usage_date)
    );
    CREATE INDEX IF NOT EXISTS daily_usage_date ON daily_usage_stats(usage_date);
    CREATE TABLE IF NOT EXISTS user_memories (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'Erinnerung',
      content TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS user_memories_user ON user_memories(user_id,updated_at DESC);
    CREATE TABLE IF NOT EXISTS workspaces (
      id BIGSERIAL PRIMARY KEY,
      owner_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS workspace_members (
      workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','member')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(workspace_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS workspace_members_user ON workspace_members(user_id);
    CREATE TABLE IF NOT EXISTS studio_announcements (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'update',
      level TEXT NOT NULL DEFAULT 'info',
      published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE studio_announcements ADD COLUMN IF NOT EXISTS link_url TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS studio_announcements_recent ON studio_announcements(published,created_at DESC);
    INSERT INTO studio_announcements(title,message,category,level,published)
    SELECT 'TILLBOT CORE & Studio erweitert','CORE bietet jetzt eigene Arbeitsbereiche für Lernen, Programmieren, Schreiben, Recherche, Planung, Kreativität und Analyse. Das neue Updates-Center sammelt Releases, Funktionen, Wartungshinweise und Systemmeldungen.','release','info',TRUE
    WHERE NOT EXISTS (SELECT 1 FROM studio_announcements);
  `);
}

module.exports = { pool, initDatabase };
