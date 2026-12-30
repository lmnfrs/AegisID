
CREATE TABLE tenant (
    id INTEGER PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP NOT NULL
);

CREATE TABLE user_account (
    id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL,
    email VARCHAR(255) NOT NULL,
    display_name VARCHAR(255),
    role VARCHAR(20) NOT NULL
        CHECK (role IN ('admin', 'user')),
    status VARCHAR(30) NOT NULL
        CHECK (status IN ('PENDING_ENROLLMENT', 'ACTIVE')),
    disable BOOLEAN NOT NULL,
    last_visited_url TEXT,
    created_at TIMESTAMP,

    FOREIGN KEY (tenant_id)
        REFERENCES tenant(id) ON DELETE CASCADE
);

CREATE TABLE passkey_credential (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    credential_id VARCHAR(1024) NOT NULL UNIQUE,
    public_key TEXT NOT NULL,
    transports VARCHAR(255),
    aaguid VARCHAR(36),
    nickname VARCHAR(100),
    last_used_at TIMESTAMP,
    revoked_at TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES user_account(id) ON DELETE CASCADE
);

CREATE TABLE totp_authenticator (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    secret_encrypted TEXT NOT NULL,
    last_used_step INTEGER,
    failed_attempts INTEGER NOT NULL,

    FOREIGN KEY (user_id)
        REFERENCES user_account(id) ON DELETE CASCADE
);

CREATE TABLE oidc_client (
    id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL,
    client_id VARCHAR(255) NOT NULL UNIQUE,
    secret_hash VARCHAR(255),
    redirect_uris TEXT NOT NULL,
    scopes TEXT NOT NULL,

    FOREIGN KEY (tenant_id)
        REFERENCES tenant(id) ON DELETE CASCADE
);

CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    tenant_id INTEGER NOT NULL,
    actor_id INTEGER,
    event_type VARCHAR(100) NOT NULL,
    target VARCHAR(255),
    result VARCHAR(30) NOT NULL,
    ip VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMP NOT NULL,

    FOREIGN KEY (tenant_id)
        REFERENCES tenant(id),

    FOREIGN KEY (actor_id)
        REFERENCES user_account(id)
);

CREATE TABLE magic_link_token (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    purpose VARCHAR(20) NOT NULL,
    token_hash VARCHAR(255) NOT NULL UNIQUE,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,

    FOREIGN KEY (user_id)
        REFERENCES user_account(id) ON DELETE CASCADE
);

CREATE TABLE recovery_request (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL,
    type VARCHAR(20) NOT NULL,
    state VARCHAR(30) NOT NULL,
    attempts INTEGER NOT NULL,
    expires_at TIMESTAMP NOT NULL,

    FOREIGN KEY (user_id)
        REFERENCES user_account(id) ON DELETE CASCADE
);
