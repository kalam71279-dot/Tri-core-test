(() => {
  const client = window.TRI_CORE_SUPABASE_CLIENT;
  const gate = document.getElementById("auth-gate");
  const message = document.getElementById("auth-gate-message");
  const googleButton = document.getElementById("workbench-google-signin");
  let appLoaded = false;

  function loadWorkbench(user, session) {
    window.TRI_CORE_USER = user;
    window.TRI_CORE_ACCESS_TOKEN = session.access_token;
    gate.hidden = false;
    message.textContent = "Loading your notebook…";
    window.TRI_CORE_WORKBENCH_READY = () => { gate.hidden = true; };
    if (appLoaded) return;
    appLoaded = true;
    const script = document.createElement("script");
    script.src = "app.js?v=24";
    script.onerror = () => {
      appLoaded = false;
      gate.hidden = false;
      message.textContent = "The compiler workspace could not be loaded. Refresh and try again.";
    };
    document.body.append(script);

    const signOut = document.createElement("button");
    signOut.type = "button";
    signOut.className = "workbench-signout";
    signOut.textContent = "Sign out";
    signOut.addEventListener("click", async () => {
      const { error } = await client.auth.signOut();
      if (error) message.textContent = error.message;
      else window.location.href = "dashboard.html";
    });
    document.querySelector(".controls")?.append(signOut);
  }

  googleButton.addEventListener("click", async () => {
    if (!client) {
      message.textContent = "Authentication is not configured. Add the Supabase project URL and publishable key.";
      return;
    }
    googleButton.disabled = true;
    message.textContent = "Connecting to Google…";
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.href },
    });
    if (error) {
      googleButton.disabled = false;
      message.textContent = error.message;
    }
  });

  if (!client) {
    message.textContent = "Authentication is not configured. Add the Supabase project URL and publishable key.";
    return;
  }

  client.auth.getSession().then(({ data, error }) => {
    if (error) {
      message.textContent = error.message;
      return;
    }
    if (data.session?.user) loadWorkbench(data.session.user, data.session);
  });
  client.auth.onAuthStateChange((_event, session) => {
    if (session?.user) loadWorkbench(session.user, session);
    else if (appLoaded) window.location.href = "dashboard.html";
  });
})();
