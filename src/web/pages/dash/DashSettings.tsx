import ThemeToggle from '../../components/ThemeToggle';

export default function DashSettings() {
  return (
    <div className="stack">
      <div className="portal-page-header" style={{ marginBottom: 0 }}>
        <h1>Settings</h1>
        <p>Customize display preferences for your AegisID portal.</p>
      </div>

      <section className="card" style={{ marginBottom: 0 }}>
        <div className="portal-card__eyebrow">Theme</div>
        <div className="stack">
          <ThemeToggle />
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--fg-muted)' }}>
            Your theme choice is saved in this browser.
          </p>
        </div>
      </section>
    </div>
  );
}
