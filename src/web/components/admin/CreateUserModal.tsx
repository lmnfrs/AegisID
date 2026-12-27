import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUserRole } from '../../context/mock/AdminContext';
import { useStepUpSubmit } from '../../hooks/useStepUpSubmit';
import { createAdminUser } from '../../lib/adminUsers';
import { ICONS } from '../../lib/icons';

interface CreateUserModalProps {
  isOpen: boolean;
  tenantSlug: string;
  tenantName: string;
  onClose: () => void;
  onCreated: (name: string) => void;
}

export default function CreateUserModal({
  isOpen,
  tenantSlug,
  tenantName,
  onClose,
  onCreated,
}: CreateUserModalProps) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ManagedUserRole>('USER');
  const { isBusy, needsConfirm, error, setError, submit, reset } = useStepUpSubmit(tenantSlug);

  useResetOnChange([isOpen], () => {
    if (isOpen) {
      setName('');
      setUsername('');
      setEmail('');
      setRole('USER');
      reset();
    }
  });

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanUsername || !cleanEmail) {
      setError('Please enter a full name, username and email address.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    void submit(async () => {
      await createAdminUser(tenantSlug, {
        username: cleanUsername,
        fullName: cleanName,
        email: cleanEmail,
        role: role === 'ADMIN' ? 'admin' : 'user',
      });
      onCreated(cleanName);
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
    >
      <div className="modal">
        <div className="modal__header">
          <h2 id="create-user-title" className="modal__title">
            Add User to {tenantName}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" disabled={isBusy} onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            <span>
              New accounts start in <b>Pending enrollment</b> status and cannot sign in until an Admin approves enrollment and issues a single-use Magic Link.
            </span>
          </div>

          <div className="field">
            <label htmlFor="new-user-name" className="field__label">
              Full Name
            </label>
            <input
              id="new-user-name"
              type="text"
              className="input"
              placeholder="e.g. Nguyen Minh Anh"
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              required
              autoFocus
            />
          </div>

          <div className="field">
            <label htmlFor="new-user-username" className="field__label">
              Username
            </label>
            <input
              id="new-user-username"
              type="text"
              className="input"
              placeholder="e.g. anh.nm"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="new-user-email" className="field__label">
              Organization Email
            </label>
            <input
              id="new-user-email"
              type="email"
              className="input"
              placeholder="anh.nm@soict.edu.vn"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="new-user-role" className="field__label">
              Tenant Role
            </label>
            <select
              id="new-user-role"
              className="input"
              value={role}
              onChange={(e) => setRole(e.target.value as ManagedUserRole)}
            >
              <option value="USER">User (Standard Member)</option>
              <option value="ADMIN">Administrator (Tenant Admin)</option>
            </select>
          </div>

          {error && (
            <div className="alert alert--error" role="alert" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          {needsConfirm && (
            <div className="alert alert--info" role="status" style={{ fontSize: '13px' }}>
              Creating a user needs a recent passkey check. Confirm with your passkey to continue.
            </div>
          )}

          <div className="modal__footer">
            <button type="button" className="btn" disabled={isBusy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={isBusy} aria-busy={isBusy}>
              <FontAwesomeIcon icon={ICONS.add} />
              <span>{isBusy ? 'Creating...' : needsConfirm ? 'Confirm with Passkey' : 'Create User'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}