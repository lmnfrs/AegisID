export type MockUserRole = 'ADMIN' | 'USER';
export type MockUserStatus = 'ACTIVE' | 'PENDING_ENROLLMENT';

export interface MockTenant {
  slug: string;
  name: string;
  status: 'ACTIVE';
  description: string;
}

export interface MockUser {
  id: string;
  name: string;
  email: string;
  tenantSlug: string;
  role: MockUserRole;
  status: MockUserStatus;
  disabled: boolean;
}

export interface MockOidcClient {
  clientId: string;
  name: string;
  tenantSlug: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  allowedScopes: string[];
  brandColor: string;
}

// TEMP SEED DATA: aligned with AdminContext.tsx for 2 tenants (replace when backend/DB APIs merge).
export const MOCK_TENANTS: MockTenant[] = [
  {
    slug: 'hust-soict',
    name: 'HUST - SoICT',
    status: 'ACTIVE',
    description: 'School of Information & Communication Technology',
  },
  {
    slug: 'novacorp',
    name: 'NovaCorp Enterprise',
    status: 'ACTIVE',
    description: 'Independent enterprise tenant for isolation testing',
  },
];

export const MOCK_USERS: MockUser[] = [
  {
    id: 'usr_hust_01',
    name: 'Admin SoICT',
    email: 'admin@soict.hust.local',
    tenantSlug: 'hust-soict',
    role: 'ADMIN',
    status: 'ACTIVE',
    disabled: false,
  },
  {
    id: 'usr_hust_02',
    name: 'Nguyễn Văn An',
    email: 'an.nv@soict.hust.local',
    tenantSlug: 'hust-soict',
    role: 'USER',
    status: 'ACTIVE',
    disabled: false,
  },
  {
    id: 'usr_hust_03',
    name: 'Trần Minh Bình',
    email: 'binh.tm@soict.hust.local',
    tenantSlug: 'hust-soict',
    role: 'USER',
    status: 'PENDING_ENROLLMENT',
    disabled: false,
  },
  {
    id: 'usr_hust_04',
    name: 'Lê Quốc Cường',
    email: 'cuong.lq@soict.hust.local',
    tenantSlug: 'hust-soict',
    role: 'USER',
    status: 'ACTIVE',
    disabled: true,
  },
  {
    id: 'usr_nova_01',
    name: 'Admin NovaCorp',
    email: 'admin@novacorp.local',
    tenantSlug: 'novacorp',
    role: 'ADMIN',
    status: 'ACTIVE',
    disabled: false,
  },
  {
    id: 'usr_nova_02',
    name: 'Phạm Thu Hà',
    email: 'ha.pt@novacorp.local',
    tenantSlug: 'novacorp',
    role: 'USER',
    status: 'ACTIVE',
    disabled: false,
  },
];

export const MOCK_CLIENTS: MockOidcClient[] = [
  {
    clientId: 'hust-sis-web',
    name: 'HUST SIS Portal',
    tenantSlug: 'hust-soict',
    redirectUris: ['http://localhost:5174/callback'],
    postLogoutRedirectUris: ['http://localhost:5174/'],
    allowedScopes: ['openid', 'profile', 'email'],
    brandColor: '#b91c1c',
  },
  {
    clientId: 'hust-lms-web',
    name: 'HUST LMS Hub',
    tenantSlug: 'hust-soict',
    redirectUris: ['http://localhost:5175/callback'],
    postLogoutRedirectUris: ['http://localhost:5175/'],
    allowedScopes: ['openid', 'profile', 'email'],
    brandColor: '#0369a1',
  },
  {
    clientId: 'novacorp-hr-web',
    name: 'NovaCorp HR',
    tenantSlug: 'novacorp',
    redirectUris: ['http://localhost:5176/callback'],
    postLogoutRedirectUris: ['http://localhost:5176/'],
    allowedScopes: ['openid', 'profile', 'email'],
    brandColor: '#6d28d9',
  },
];

export function findMockTenant(slug?: string | null): MockTenant | undefined {
  if (!slug) return undefined;
  return MOCK_TENANTS.find((t) => t.slug === slug);
}

export function findMockClient(
  tenantSlug: string | undefined,
  clientId: string,
): MockOidcClient | undefined {
  if (tenantSlug) {
    return MOCK_CLIENTS.find((c) => c.tenantSlug === tenantSlug && c.clientId === clientId);
  }
  return MOCK_CLIENTS.find((c) => c.clientId === clientId);
}

export function findMockClientById(clientId: string): MockOidcClient | undefined {
  return MOCK_CLIENTS.find((c) => c.clientId === clientId);
}

export function getMockUsersByTenant(tenantSlug?: string | null): MockUser[] {
  if (!tenantSlug) return MOCK_USERS;
  return MOCK_USERS.filter((u) => u.tenantSlug === tenantSlug);
}

export function getDefaultActiveUser(tenantSlug?: string | null): MockUser {
  const candidates = getMockUsersByTenant(tenantSlug);
  return (
    candidates.find((u) => u.role === 'USER' && u.status === 'ACTIVE' && !u.disabled) ??
    candidates.find((u) => u.status === 'ACTIVE' && !u.disabled) ??
    MOCK_USERS[1]
  );
}