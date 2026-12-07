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

type BaseProfile = Omit<ServiceProfile, 'origin' | 'redirectUri' | 'postLogoutRedirectUri' | 'crossLinks'> & {
  defaultLocalOrigin: string;
};

const BASE_PROFILES: Record<ServiceKey, BaseProfile> = {
  'hust-sis': {
    key: 'hust-sis',
    name: 'HUST SIS Portal',
    shortName: 'SIS',
    tagline: 'Student Information & Academic Records System',
    tenantSlug: 'hust-soict',
    tenantName: 'HUST - SoICT',
    clientId: 'hust-sis-web',
    defaultLocalOrigin: 'http://localhost:5174',
    brandColor: '#b91c1c',
    brandBgSoft: '#fef2f2',
    scopeBanner: 'HUST - SoICT',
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
  },
  'hust-lms': {
    key: 'hust-lms',
    name: 'HUST LMS Hub',
    shortName: 'LMS',
    tagline: 'Course Materials & Assignment Hub',
    tenantSlug: 'hust-soict',
    tenantName: 'HUST - SoICT',
    clientId: 'hust-lms-web',
    defaultLocalOrigin: 'http://localhost:5175',
    brandColor: '#0369a1',
    brandBgSoft: '#f0f9ff',
    scopeBanner: 'HUST - SoICT',
    widgets: [
      {
        title: 'Upcoming Assignments',
        items: [
          { label: 'APP-04 Architecture Report', value: 'Due Friday 23:59', badge: 'Pending' },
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
  },
  'novacorp-hr': {
    key: 'novacorp-hr',
    name: 'NovaCorp HR Workspace',
    shortName: 'HR',
    tagline: 'Employee Payroll, Leave & People Operations',
    tenantSlug: 'novacorp',
    tenantName: 'NovaCorp Enterprise',
    clientId: 'novacorp-hr-web',
    defaultLocalOrigin: 'http://localhost:5176',
    brandColor: '#6d28d9',
    brandBgSoft: '#f5f3ff',
    scopeBanner: 'NovaCorp Enterprise',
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
  },
};

function resolveServiceUrls(): Record<ServiceKey, string> {
  return {
    'hust-sis': String(import.meta.env.VITE_SIS_URL || 'http://localhost:5174').replace(/\/+$/, ''),
    'hust-lms': String(import.meta.env.VITE_LMS_URL || 'http://localhost:5175').replace(/\/+$/, ''),
    'novacorp-hr': String(import.meta.env.VITE_HR_URL || 'http://localhost:5176').replace(/\/+$/, ''),
  };
}

function buildCrossLinks(key: ServiceKey): ServiceProfile['crossLinks'] {
  const urls = resolveServiceUrls();

  if (key === 'hust-sis') {
    return [
      {
        label: 'Open HUST LMS Hub →',
        url: urls['hust-lms'],
        hint: 'Same organization (HUST - SoICT) — sign in seamlessly with SSO.',
        sameTenant: true,
      },
      {
        label: 'Visit NovaCorp HR →',
        url: urls['novacorp-hr'],
        hint: 'Different organization (NovaCorp Enterprise).',
        sameTenant: false,
      },
    ];
  }

  if (key === 'hust-lms') {
    return [
      {
        label: 'Open HUST SIS Portal →',
        url: urls['hust-sis'],
        hint: 'Same organization (HUST - SoICT).',
        sameTenant: true,
      },
      {
        label: 'Visit NovaCorp HR →',
        url: urls['novacorp-hr'],
        hint: 'Different organization (NovaCorp Enterprise).',
        sameTenant: false,
      },
    ];
  }

  return [
    {
      label: 'Visit HUST SIS Portal →',
      url: urls['hust-sis'],
      hint: 'Different organization (HUST - SoICT).',
      sameTenant: false,
    },
  ];
}

export function getActiveServiceProfile(): ServiceProfile {
  const rawKey = String(
    import.meta.env.VITE_SERVICE_KEY || import.meta.env.MODE || '',
  ) as ServiceKey;
  const key: ServiceKey = rawKey in BASE_PROFILES ? rawKey : 'hust-sis';
  const base = BASE_PROFILES[key];

  // Dynamically follow the deployed origin (works on both localhost and custom domains).
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin.replace(/\/+$/, '')
      : base.defaultLocalOrigin;

  return {
    ...base,
    origin,
    redirectUri: `${origin}/callback`,
    postLogoutRedirectUri: `${origin}/`,
    crossLinks: buildCrossLinks(key),
  };
}

export function getIdpBaseUrl(): string {
  const configured = String(import.meta.env.VITE_IDP_BASE_URL || 'http://localhost:5173');
  return configured.replace(/\/+$/, '');
}