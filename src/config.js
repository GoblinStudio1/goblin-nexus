const required = (env, key) => {
  const value = (env[key] || '').trim();
  if (!value) throw new Error('Missing server configuration: ' + key);
  return value;
};
export function getConfig(env = process.env) {
  const mode = env.NEXUS_MODE || 'demo';
  if (!['demo','live'].includes(mode)) throw new Error('NEXUS_MODE must be demo or live');
  const rawPort = env.PORT || '3000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
  const host = env.HOST || (mode === 'live' ? '0.0.0.0' : '127.0.0.1');
  const supportUrl = (env.NEXUS_SUPPORT_URL || '').trim();
  if (supportUrl) {
    const u = new URL(supportUrl);
    if (u.protocol !== 'https:' || u.username || u.password) throw new Error('NEXUS_SUPPORT_URL must be an HTTPS URL');
  }
  const config = { mode, port, host, supportUrl, aiEnabled: mode === 'live' && env.NEXUS_AI_ENABLED === '1' };
  if (mode === 'live') {
    config.verifyToken = required(env, 'WHATSAPP_VERIFY_TOKEN');
    config.appSecret = required(env, 'WHATSAPP_APP_SECRET');
    config.accessToken = required(env, 'WHATSAPP_ACCESS_TOKEN');
    config.phoneNumberId = required(env, 'WHATSAPP_PHONE_NUMBER_ID');
    config.graphVersion = required(env, 'WHATSAPP_GRAPH_VERSION');
    if (!/^\d{5,30}$/.test(config.phoneNumberId)) throw new Error('Invalid phone number ID');
    if (!/^v\d{1,3}\.\d{1,3}$/.test(config.graphVersion)) throw new Error('Invalid Graph API version');
    if (config.aiEnabled) {
      config.aiKey = required(env, 'OPENAI_API_KEY');
      config.aiModel = required(env, 'OPENAI_MODEL');
    }
  }
  return Object.freeze(config);
}
