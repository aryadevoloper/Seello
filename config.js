require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 3000,
  SESSION_SECRET: process.env.SESSION_SECRET || 'change-this-session-secret',
  ADMIN_KEY: process.env.ADMIN_KEY || 'change-this-admin-key',
  SERVICE_NAME: 'QPay',
  DEMO_MODE: (process.env.DEMO_MODE || 'true') === 'true',

  // Isi setelah akun payment gateway disetujui.
  PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER || 'xendit',
  XENDIT_SECRET_KEY: process.env.XENDIT_SECRET_KEY || '',
  XENDIT_WEBHOOK_TOKEN: process.env.XENDIT_WEBHOOK_TOKEN || '',
  // Jangan pernah taruh secret key di public/app.js.
};
