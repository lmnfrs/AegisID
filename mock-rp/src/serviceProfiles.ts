export type ServiceKey = 'hust-sis' | 'hust-lms' | 'novacorp-hr';

export interface WorkspaceWidget {
  title: string;
  items: { label: string; value: string; badge?: string }[];
}

export interface ServiceProfile {
  key: ServiceKey;
  name: string;
  shortName: string;
  tagline: string;
  tenantSlug: string;
  tenantName: string;
  clientId: string;
  port: number;
  origin: string;
  redirectUri: string;
  postLogoutRedirectUri: string;
  brandColor: string;
  brandBgSoft: string;
  scopeBanner: string;
  widgets: WorkspaceWidget[];
  crossLinks: {
    label: string;
    url: string;
    hint: string;
    sameTenant: boolean;
  }[];
}

export const SERVICE_PROFILES: Record<ServiceKey, ServiceProfile> = {
  'hust-sis': {
    key: 'hust-sis',
    name: 'HUST SIS Portal',
    shortName: 'SIS',
    tagline: 'Student Information & Academic Records System',
    tenantSlug: 'hust-soict',
    tenantName: 'HUST - SoICT',
    clientId: 'hust-sis-web',
    port: 5174,
    origin: 'http://localhost:5174',
    redirectUri: 'http://localhost:5174/callback',
    postLogoutRedirectUri: 'http://localhost:5174/',
    brandColor: '#b91c1c',
    brandBgSoft: '#fef2f2',
    scopeBanner: 'University Portal — Tenant: hust-soict',
    widgets: [
      {
        title: 'Weekly Class Schedule',
        items: [
          { label: 'IT4082E — Software Engineering', value: 'Mon 08:25 · D9-301', badge: 'Lecture' },
          { label: 'IT4735E — IoT & Applications', value: 'Wed 12:30 · B1-402', badge: 'Lab' },
          { label: 'IT4210E — Embedded Systems', value: 'Fri 09:20 · D5-204', badge: 'Lab' },
        ],
      },
      {
        title: 'Semester GPA Summary',
        items: [
          { label: 'Current Term (2026.1)', value: '3.78 / 4.00', badge: 'Excellent' },
          { label: 'Completed Credits', value: '96 / 132 TC' },
          { label: 'Tuition Status', value: 'Verified', badge: 'Paid' },
        ],
      },
    ],
    crossLinks: [
      {
        label: 'Open HUST LMS Hub (Test SSO →)',
        url: 'http://localhost:5175',
        hint: 'Same tenant (hust-soict): should sign in automatically without Passkey prompt.',
        sameTenant: true,
      },
      {
        label: 'Try NovaCorp HR (Test Isolation →)',
        url: 'http://localhost:5176',
        hint: 'Different tenant (novacorp): AegisID must block cross-tenant access.',
        sameTenant: false,
      },
    ],
  },
  'hust-lms': {
    key: 'hust-lms',
    name: 'HUST LMS Hub',
    shortName: 'LMS',
    tagline: 'Course Materials & Assignment Hub',
    tenantSlug: 'hust-soict',
    tenantName: 'HUST - SoICT',
    clientId: 'hust-lms-web',
    port: 5175,
    origin: 'http://localhost:5175',
    redirectUri: 'http://localhost:5175/callback',
    postLogoutRedirectUri: 'http://localhost:5175/',
    brandColor: '#0369a1',
    brandBgSoft: '#f0f9ff',
    scopeBanner: 'Academic Learning Hub — Tenant: hust-soict',
    widgets: [
      {
        title: 'Upcoming Assignments',
        items: [
          { label: 'APP-04 OIDC Architecture Report', value: 'Due Friday 23:59', badge: 'Pending' },
          { label: 'WebAuthn Security Review', value: 'Due Next Tuesday', badge: 'In Progress' },
        ],
      },
      {
        title: 'Enrolled Courses',
        items: [
          { label: 'Software Engineering (SE2026-T28)', value: '14 lectures · 4 labs' },
          { label: 'Computer Networks', value: '12 lectures · 5 labs' },
        ],
      },
    ],
    crossLinks: [
      {
        label: 'Back to HUST SIS Portal (5174)',
        url: 'http://localhost:5174',
        hint: 'Same tenant (hust-soict) SSO sibling service.',
        sameTenant: true,
      },
      {
        label: 'Try NovaCorp HR (Test Isolation →)',
        url: 'http://localhost:5176',
        hint: 'Different tenant (novacorp): cross-tenant access must be denied.',
        sameTenant: false,
      },
    ],
  },
  'novacorp-hr': {
    key: 'novacorp-hr',
    name: 'NovaCorp HR Workspace',
    shortName: 'HR',
    tagline: 'Employee Payroll, Leave & People Operations',
    tenantSlug: 'novacorp',
    tenantName: 'NovaCorp Enterprise',
    clientId: 'novacorp-hr-web',
    port: 5176,
    origin: 'http://localhost:5176',
    redirectUri: 'http://localhost:5176/callback',
    postLogoutRedirectUri: 'http://localhost:5176/',
    brandColor: '#6d28d9',
    brandBgSoft: '#f5f3ff',
    scopeBanner: 'Restricted to Enterprise Personnel — Tenant: novacorp',
    widgets: [
      {
        title: 'Leave Requests',
        items: [
          { label: 'Remaining Annual Leave', value: '9.5 days', badge: 'Active' },
          { label: 'Remote Work Schedule', value: 'Tue / Thu approved', badge: 'Hybrid' },
        ],
      },
      {
        title: 'Payroll & Benefits',
        items: [
          { label: 'Latest Payslip (Nov 2026)', value: 'Disbursed · Encrypted PDF', badge: 'Verified' },
          { label: 'Department', value: 'Platform Security Engineering' },
        ],
      },
    ],
    crossLinks: [
      {
        label: 'Try HUST SIS Portal (Test Isolation →)',
        url: 'http://localhost:5174',
        hint: 'Different tenant (hust-soict): novacorp session must be rejected.',
        sameTenant: false,
      },
    ],
  },
};

export function getActiveServiceProfile(): ServiceProfile {
  const key = String(
    import.meta.env.VITE_SERVICE_KEY || import.meta.env.MODE || '',
  ) as ServiceKey;
  if (key in SERVICE_PROFILES) {
    return SERVICE_PROFILES[key];
  }
  return SERVICE_PROFILES['hust-sis'];
}

export function getIdpBaseUrl(): string {
  const configured = String(import.meta.env.VITE_IDP_BASE_URL || 'http://localhost:5173');
  return configured.replace(/\/+$/, '');
}