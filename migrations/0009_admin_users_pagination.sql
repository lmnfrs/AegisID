CREATE INDEX users_by_tenant_created ON users (tenant_id, created_at DESC, id);

CREATE INDEX users_by_tenant_active_admin ON users (tenant_id, id)
  WHERE role = 'admin' AND status = 'active';
