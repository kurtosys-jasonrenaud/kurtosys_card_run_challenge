export function Privacy() {
  return (
    <section id="privacy" className="band band--cloud" aria-labelledby="privacy-heading">
      <div className="wrap">
      <h2 id="privacy-heading">Privacy</h2>
      <p className="lede">This site stores as little as it can, and everything is deleted after the challenge.</p>

      <details className="disclosure">
      <summary>What we store and why</summary>

      <h3>What we store</h3>
      <ul>
        <li>The name you choose and your default level.</li>
        <li>The runs you log: the date, and the distance or time.</li>
        <li>The level you chose for each run.</li>
        <li>Your Strava athlete number, so you can sign in with Strava.</li>
      </ul>
      <p>
        We do not store your email address, your location, your Strava name or any password. Your browser keeps a
        sign-in token so you stay signed in.
      </p>

      <h3>From Strava</h3>
      <ul>
        <li>We keep your Strava access, encrypted, so we can read your activities. We only ask to read them.</li>
        <li>
          We read your runs and walks for the days you can still log, and keep the date, type, distance and moving
          time for up to 10 minutes. We never keep maps or locations.
        </li>
        <li>
          Only you see your Strava activities. When you add a run to the leaderboard, others see it only as part of
          your distance and completed days.
        </li>
        <li>
          Disconnecting, deleting your account or removing access in Strava's settings deletes everything we have
          from Strava, including the runs you added from it. We keep only your athlete number, so you can sign in
          again, until you delete your account.
        </li>
      </ul>

      <h3>Why</h3>
      <p>To show your targets and progress, and to rank everyone on the leaderboard.</p>

      <h3>Who can see it</h3>
      <p>
        Anyone with the site link can see the leaderboard, without signing in. It shows the name you chose, how many
        targets you completed, your total distance and which days you completed. Choose a nickname if you prefer. The organiser who enters the cards can also
        see the stored data.
      </p>

      <h3>Where it is kept</h3>
      <p>On Cloudflare, the service that runs the site's server. Strava data comes from Strava.</p>

      <h3>How to delete it</h3>
      <p>
        Delete your account in the <a href="#you">You</a> section at any time. This removes your name, runs and
        Strava details straight away. All remaining data is deleted when the challenge ends.
      </p>
      </details>
      </div>
    </section>
  );
}
