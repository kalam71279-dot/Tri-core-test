(() => {
  const config = window.TRI_CORE_SUPABASE_CONFIG;
  const validConfig = config?.url?.startsWith("https://")
    && !config.url.includes("YOUR_PROJECT_ID")
    && config.anonKey
    && !config.anonKey.includes("YOUR_SUPABASE");
  window.TRI_CORE_SUPABASE_CLIENT = validConfig && window.supabase
    ? window.supabase.createClient(config.url, config.anonKey)
    : null;
})();
