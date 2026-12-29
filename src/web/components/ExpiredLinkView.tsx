import { Link } from 'react-router-dom';

interface ExpiredLinkViewProps {
  purpose: 'enroll' | 'recover';
  slug?: string;
  onRequestNewLink?: () => void;
}

export default function ExpiredLinkView({ purpose, slug, onRequestNewLink }: ExpiredLinkViewProps) {
  const isEnroll = purpose === 'enroll';

  return (
    <div className="stack" style={{ alignItems: 'center', textAlign: 'center', maxWidth: '400px', margin: '0 auto' }}>
      <h3>Link expired or invalid</h3>

      <div className="alert alert--error" style={{ textAlign: 'left', fontSize: '13px', width: '100%' }}>
        {isEnroll
          ? 'An activation link works for 24 hours, until you finish setup or until a newer link is sent.'
          : 'The recovery link is only valid for a short period of time (about 15 minutes) to ensure the security of your account.'}
      </div>

      {isEnroll ? (
        <p style={{ fontSize: '14px', color: 'var(--fg-muted)', margin: 0 }}>
          Please contact your organization's <b>Administrator</b> to get a new account activation link.
          {slug && (
            <>
              {' '}Already finished setup? <Link to={`/t/${encodeURIComponent(slug)}/login`}>Sign in</Link>
            </>
          )}
        </p>
      ) : (
        <div className="stack" style={{ width: '100%', alignItems: 'center' }}>
          <p style={{ fontSize: '14px', color: 'var(--fg-muted)', margin: 0 }}>
            You can go back to the first step to request a new recovery link.
          </p>
          {onRequestNewLink && (
            <button type="button" className="btn btn--primary btn--block" onClick={onRequestNewLink}>
                Request new recovery link
            </button>
          )}
        </div>
      )}
    </div>
  );
}