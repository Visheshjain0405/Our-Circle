const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const env = {
  PORT: process.env.PORT || 5050,
  NODE_ENV: process.env.NODE_ENV || 'development',
  MONGODB_URI:
    process.env.MONGODB_URI ||
    process.env.MONGO_URI ||
    'mongodb://127.0.0.1:27017/our_circle',
  JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || 'our_circle_default_access_secret_key_2026',
  JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || 'our_circle_default_refresh_secret_key_2026',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  CORS_ORIGIN: process.env.CORS_ORIGIN || '*',

  // Backblaze B2 Storage
  B2_ENDPOINT: process.env.B2_ENDPOINT || 'https://s3.us-east-005.backblazeb2.com',
  B2_REGION: process.env.B2_REGION || 'us-east-005',
  B2_BUCKET_NAME: process.env.B2_BUCKET_NAME || 'our-circle-media',
  B2_ACCESS_KEY_ID: process.env.B2_ACCESS_KEY_ID || '',
  B2_SECRET_ACCESS_KEY: process.env.B2_SECRET_ACCESS_KEY || '',
  B2_PRESIGNED_URL_EXPIRY: process.env.B2_PRESIGNED_URL_EXPIRY
    ? parseInt(process.env.B2_PRESIGNED_URL_EXPIRY, 10)
    : 300,

  // Web Push (VAPID)
  VAPID_PUBLIC_KEY:
    process.env.VAPID_PUBLIC_KEY ||
    'BFFN4SJSOres-eVsRQq6LLq-Zsqq1edBgB60zIBEMmlssGabbGzGP3leEO5PTWz-IEVkR-VXowzuL3Fpv0Rb6TQ',
  VAPID_PRIVATE_KEY:
    process.env.VAPID_PRIVATE_KEY ||
    'uGEv2n7Agh0kOQKPd_yeLEKzYxCRB1nSgkb1QTMlgb8',
  VAPID_SUBJECT: process.env.VAPID_SUBJECT || 'mailto:support@ourcircle.app',
};

module.exports = env;
