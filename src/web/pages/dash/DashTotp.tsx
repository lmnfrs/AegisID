import { useState } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { usePortal } from '../../context/mock/PortalContext';
import ReconfigureTotpModal from '../../components/dash/ReconfigureTotpModal';
import { ICONS } from '../../lib/icons';

export default function DashTotp() {
  const { user, currentTenant, resetTotpTimestamp } = usePortal();

  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [showWhatIsTotp, setShowWhatIsTotp] = useState(false);
  const [justResetNotice, setJustResetNotice] = useState(false);

  const handleTotpResetCompleted = () => {
    resetTotpTimestamp();
    setJustResetNotice(true);
  };

  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>TOTP Recovery</h1>
        <p>Manage your backup authenticator app used to verify account recovery in {currentTenant.name}.</p>
      </div>

      {justResetNotice && (
        <div className="alert alert--success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="row" style={{ gap: 'var(--space-2)', fontSize: '14px' }}>
            <FontAwesomeIcon icon={ICONS.check} />
            <span>Configuration updated successfully. The old key has been revoked.</span>
          </div>
          <button
            type="button"
            className="btn"
            style={{ minHeight: '32px' }}
            onClick={() => setJustResetNotice(false)}
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="totp-card">
        <div className="totp-card__left">
          <div>
            <div className="row" style={{ gap: 'var(--space-2)' }}>
              <span className="passkey-card__title">{currentTenant.totp.appName}</span>
              <span className="badge badge--success">Active</span>
            </div>
            <div className="passkey-card__meta">Connected at {currentTenant.totp.connectedAt}</div>
          </div>
        </div>

        <button type="button" className="btn btn--primary" onClick={() => setIsResetModalOpen(true)}>
          Reset
        </button>
      </section>

      <div className="totp-footer-row">
        <button type="button" className="link-btn" onClick={() => setShowWhatIsTotp((prev) => !prev)}>
          <FontAwesomeIcon icon={ICONS.help} />
          <span>What is TOTP?</span>
        </button>
      </div>

      {showWhatIsTotp && (
        <div className="alert alert--info" style={{ fontSize: '13px', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="alert__title">What is TOTP (Time-based One-Time Password)?</div>
            <p style={{ margin: '6px 0 0' }}>
              TOTP creates a 6-digit authentication code that changes every 30 seconds in apps like Google Authenticator or Authy. In AegisID, this code serves as a mandatory backup factor when you lose your Passkey and need to recover your account. For security reasons, the system never displays the old QR code again — if you change phones, click <b>Reset</b> to link a new code.
            </p>
          </div>
          <button type="button" className="btn" style={{ minHeight: '32px' }} onClick={() => setShowWhatIsTotp(false)}>
            Close
          </button>
        </div>
      )}

      <ReconfigureTotpModal
        isOpen={isResetModalOpen}
        userEmail={user.email}
        tenantName={currentTenant.name}
        tenantSlug={currentTenant.slug}
        onClose={() => setIsResetModalOpen(false)}
        onCompleted={handleTotpResetCompleted}
      />
    </div>
  );
}