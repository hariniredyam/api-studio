import { Link } from "react-router-dom";

function Home() {
  return (
    <main className="page-content home-page">
      <section className="home-hero">
        <div className="home-copy">
          <p className="page-eyebrow">Your API workspace</p>
          <h1>Welcome to My API Workspace</h1>
          <p>Build requests, inspect responses, and keep useful API calls organized in one simple workspace.</p>
          <Link className="home-cta" to="/api-testing">Open API Testing</Link>
        </div>
      </section>

      <section className="home-features" aria-label="Workspace features">
        <article>
          <h2>Test</h2>
          <p>Send HTTP requests and review response details.</p>
        </article>
        <article>
          <h2>Organize</h2>
          <p>Save requests in collections right in your browser.</p>
        </article>
        <article>
          <h2>Review</h2>
          <p>Return to recent requests and export API docs.</p>
        </article>
      </section>
    </main>
  );
}

export default Home;