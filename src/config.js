/**
 * Configuration — อ่านจาก env เท่านั้น
 * EZ_SKU ห้าม hardcode
 */
import 'dotenv/config'; // โหลดตัวแปรจาก .env เข้า process.env อัตโนมัติ

// EZ_SKU เป็น required — ใช้ระบุสินค้า gift card ที่จะซื้อจาก EZ Sandbox
const EZ_SKU = process.env.EZ_SKU;
if (!EZ_SKU || EZ_SKU.trim() === '') {
  console.error('FATAL: EZ_SKU must be set in environment.');
  process.exit(1); // หยุดโปรแกรมทันทีถ้าไม่มี EZ_SKU
}

export const config = {
  ez: {
    baseUrl: process.env.EZ_BASE_URL || process.env.EZ_API_BASE, // URL ของ EZ Sandbox API
    apiKey: process.env.EZ_API_KEY || '', // API Key สำหรับยืนยันตัวตน
    accessToken: process.env.EZ_ACCESS_TOKEN || '', // Bearer token สำหรับ Authorization
    sku: EZ_SKU.trim(), // SKU ของสินค้าที่จะสั่งซื้อ
  },
  // ระยะเวลารอสูงสุดก่อน mark order เป็น CANCELLED (วินาที) — default 60 วินาที
  orderFulfillmentTimeoutSeconds: parseInt(process.env.ORDER_FULFILLMENT_TIMEOUT_SECONDS, 10) || 60,
  // ช่วงเวลาระหว่างการ poll เช็คสถานะ EZ order (วินาที) — default 2 วินาที
  pollIntervalSeconds: parseInt(process.env.POLL_INTERVAL_SECONDS, 10) || 2,
};
