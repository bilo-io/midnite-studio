import { MidniteLogo } from '@bilo-io/ui';

export default function Home() {
  return (
    <main className="account-card">
      <div className="account-card-brand">
        <MidniteLogo size={28} product="Account" />
      </div>
      <h1>Midnyte Account</h1>
      <p className="muted" style={{ textAlign: 'center', margin: '0.25rem 0 0' }}>
        Sign in to manage your Midnyte account, devices, and plan.
      </p>
      <div className="actions-row">
        <a href="/login" className="primary">
          Sign in
        </a>
        <a href="/signup" className="secondary">
          Create account
        </a>
      </div>
    </main>
  );
}
