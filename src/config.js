/**
 * Configuration — อ่านจาก env เท่านั้น
 * EZ_SKU ห้าม hardcode
 */
import 'dotenv/config';

const EZ_SKU = process.env.EZ_SKU;
if (!EZ_SKU || EZ_SKU.trim() === '') {
  console.error('FATAL: EZ_SKU must be set in environment.');
  process.exit(1);
}

export const config = {
  ez: {
    baseUrl: process.env.EZ_BASE_URL || process.env.EZ_API_BASE,
    apiKey: process.env.EZ_API_KEY || '',
    accessToken: process.env.EZ_ACCESS_TOKEN || '',
    sku: EZ_SKU.trim(),
  },
  orderFulfillmentTimeoutSeconds: parseInt(process.env.ORDER_FULFILLMENT_TIMEOUT_SECONDS, 10) || 60,
  pollIntervalSeconds: parseInt(process.env.POLL_INTERVAL_SECONDS, 10) || 2,
};
