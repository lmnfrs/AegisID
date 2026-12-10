import { useState } from 'react';
import { useResetOnChange } from '../../hooks/useResetOnChange';
import type { FormEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import type { ManagedUserRole } from '../../context/mock/AdminContext';
import { ICONS } from '../../lib/icons';

interface CreateUserModalProps {
  isOpen: boolean;
  tenantName: string;
  existingEmails: string[];
  onClose: () => void;
  onCreate: (payload: { name: string; email: string; role: ManagedUserRole }) => void;
}

export default function CreateUserModal({
  isOpen,
  tenantName,
  existingEmails,
  onClose,
  onCreate,
}: CreateUserModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ManagedUserRole>('USER');
  const [error, setError] = useState<string | null>(null);

  useResetOnChange([isOpen], () => {
    if (isOpen) {
      setName('');
      setEmail('');
      setRole('USER');
      setError(null);
    }
  });

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !cleanEmail) {
      setError('Please enter both full name and email address.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (existingEmails.some((existing) => existing.toLowerCase() === cleanEmail)) {
      setError('A user with this email already exists in this tenant.');
      return;
    }

    // TODO: Call API POST /t/:slug/api/admin/users 
    onCreate({ name: cleanName, email: cleanEmail, role });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-user-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <div className="modal__header">
          <h2 id="create-user-title" className="modal__title">
            Add User to {tenantName}
          </h2>
          <button type="button" className="inline-icon-btn" aria-label="Close modal" onClick={onClose}>
            <FontAwesomeIcon icon={ICONS.close} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack">
          <div className="alert alert--info" style={{ fontSize: '13px' }}>
            New accounts start in <b>Pending enrollment</b> status and cannot sign in until an Admin approves enrollment and issues a single-use Magic Link.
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
            <div className="alert alert--error" style={{ fontSize: '13px' }}>
              {error}
            </div>
          )}

          <div className="modal__footer">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary">
              <FontAwesomeIcon icon={ICONS.add} />
              <span>Create User</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}