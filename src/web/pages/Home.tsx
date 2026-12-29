import { useState } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import ThemeToggle from '../components/ThemeToggle';
import { readKnownTenants } from '../lib/knownTenants';
import { tenantPathFor } from '../lib/tenantPath';

const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';

const FEATURES = [
  {
    title: 'Sign in with a passkey',
    text: 'Use your fingerprint, face, device PIN or a security key. There is no password to remember or leak.',
  },
  {
    title: 'One sign-in for your apps',
    text: 'Sign in once, then open the apps your organization has connected.',
  },
  {
    title: 'Separate organizations',
    text: 'Each organization has its own accounts, apps and administrators.',
  },
  {
    title: 'A way back in',
    text: 'Lost your passkey? Recover with your email and authenticator app, or ask your administrator for help.',
  },
];

const STEPS = [
  { title: 'Get invited', text: 'Your administrator sends an invitation to your email.' },
  { title: 'Set up your account', text: 'Create a passkey and add an authenticator app for recovery.' },
  { title: 'Sign in', text: 'Use your passkey here or from any connected app.' },
];

export function Home() {
  // Read once from this browser's storage. No D1 or network fetch on mount.
  const [knownTenants] = useState(readKnownTenants);

  return (
    <div className="home">
      <header className="home__header">
        <BrandLogo height={32} />
        <ThemeToggle />
      </header>

      <main>
        <section className="home__hero">
          <h1>Sign in to your organization without a password</h1>
          <p className="home__lead">AegisID signs you in to your organization&apos;s apps with a passkey.</p>
          <Link to="/login" className="btn btn--primary home__cta">Sign in</Link>
          <p className="home__note">Early development. Nothing here is ready for production use.</p>
        </section>

        {knownTenants.length > 0 && (
          <section aria-labelledby="home-tenants">
            <h2 id="home-tenants">Your organizations</h2>
            <ul className="home__tenants">
              {knownTenants.map((tenant) => (
                <li key={tenant.slug}>
                  <Link to={tenantPathFor(tenant.slug, '/dash')} className="btn">{tenant.name}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="home-features">
          <h2 id="home-features">What you get</h2>
          <div className="home__features">
            {FEATURES.map((feature) => (
              <div key={feature.title}>
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="home-steps">
          <h2 id="home-steps">How to start</h2>
          <ol className="home__steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      {showDev && (
        <footer>
          <Link to="/dev">Dev tools</Link>
        </footer>
      )}
    </div>
  );
}
