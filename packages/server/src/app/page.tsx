export default function Home() {
  return (
    <main style={{ maxWidth: 360, margin: '10vh auto', padding: '0 16px', fontFamily: 'system-ui, sans-serif' }}>
      <h1>Midnyte Account</h1>
      <p>
        <a href="/login">Sign in</a> or <a href="/signup">create an account</a>.
      </p>
    </main>
  );
}
