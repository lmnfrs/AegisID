import { Link } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';

const showDev = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEV === 'true';

const DEMO_SLUG = 'demo';

export function Home() {
  return (
    <main className="page home">
      <BrandLogo />
      <p className="home__lead">
        Self-hosted, multi-tenant identity provider with passkey-only sign-in.
      </p>
      <p className="home__note">Early development. Nothing here is ready for production use.</p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/login`}>Login</Link>
      </p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/authorize`}>Authorize</Link>
      </p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/enroll`}>Enroll</Link>
      </p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/recovery`}>Recover</Link>
      </p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/dash`}>User Portal</Link>
      </p>
      <p>
        <Link to={`/t/${DEMO_SLUG}/admin`}>Admin Portal</Link>
      </p>
      {showDev && (
        <p>
          <Link to="/dev">Dev tools</Link>
        </p>
      )}
    </main>
  );
}