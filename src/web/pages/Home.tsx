import { useState } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import { readKnownTenants } from '../lib/knownTenants';

const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';

export function Home() {
  // Read once from this browser's storage. No D1 or network fetch on mount.
  const [knownTenants] = useState(readKnownTenants);

  return (
    <main className="page home">
      <BrandLogo />
      <p className="home__lead">
        Self-hosted, multi-tenant identity provider with passkey-only sign-in.
      </p>
      <p className="home__note">Early development. Nothing here is ready for production use.</p>
      <p>
        <Link to="/login" className="btn btn--primary">Sign in</Link>
      </p>
      {knownTenants.length > 0 && (
        <section aria-labelledby="home-known-tenants">
          <h2 id="home-known-tenants" style={{ fontSize: '16px', margin: 'var(--space-4) 0 var(--space-2)' }}>
            Your organizations
          </h2>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {knownTenants.map((tenant) => (
              <li key={tenant.slug}>
                <Link to={`/t/${encodeURIComponent(tenant.slug)}/dash`}>{tenant.name}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {showDev && (
        <p>
          <Link to="/dev">Dev tools</Link>
        </p>
      )}
    </main>
  );
}
