/**
 * EZ Sandbox API client
 * - Create Instant Order: POST /v2/orders/instant
 * - Get Orders: GET /v2/orders?transactionId=...
 * - Get Codes: GET /v2/orders/{transactionId}/codes
 * - Retry: เฉพาะ error ชั่วคราว (network, 5xx) ด้วย exponential backoff; ไม่ retry 4xx validation
 */
import { config } from './config.js';
import { fetchWithRetry } from './retry.js';

const { baseUrl, apiKey, accessToken } = config.ez;

/** สร้าง HTTP headers สำหรับเรียก EZ API — ใช้ทั้ง apiKey และ Bearer token */
function headers() {
  return {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    Authorization: `Bearer ${accessToken}`,
  };
}

/** fetch ไป EZ API พร้อม retry อัตโนมัติเมื่อเจอ network/5xx error */
async function ezFetch(url, options = {}) {
  const res = await fetchWithRetry(() => fetch(url, { ...options, headers: { ...headers(), ...options.headers } }));
  return res;
}

/**
 * Create instant order — สั่งซื้อ gift card ทันทีจาก EZ Sandbox
 * @param {string} sku - จาก env EZ_SKU
 * @returns {Promise<{ transactionId: string, status: 'COMPLETED'|'PROCESSING'|'CANCELLED' }>}
 */
export async function createInstantOrder(sku) {
  const res = await ezFetch(`${baseUrl}/v2/orders/instant`, {
    method: 'POST',
    body: JSON.stringify({ sku }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`EZ Create Instant Order failed: ${res.status} ${err}`);
  }
  const json = await res.json();
  const data = json.data || json; // รองรับทั้ง { data: {...} } และ {...} โดยตรง
  return {
    transactionId: data.transactionId,
    status: data.status,
  };
}

/**
 * Get order by transactionId — [GET] /v2/orders?transactionId=...
 * @returns {Promise<{ status: string, items?: Array }>}
 */
export async function getOrder(transactionId) {
  const res = await ezFetch(
    `${baseUrl}/v2/orders?transactionId=${encodeURIComponent(transactionId)}&limit=1`
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`EZ Get Orders failed: ${res.status} ${err}`);
  }
  const json = await res.json();
  const data = json.data || json;
  const items = data.items || [];
  const order = items[0] || null;
  if (!order) {
    return { status: 'UNKNOWN', items: [] };
  }
  return { status: order.status, items: [order] };
}

/**
 * Get codes for transactionId — ดึง redeem code ของ gift card
 * @returns {Promise<{ redeemCode: string|null, codes: Array }>}
 */
export async function getCodes(transactionId) {
  const res = await ezFetch(
    `${baseUrl}/v2/orders/${encodeURIComponent(transactionId)}/codes`
  );
  if (!res.ok) {
    if (res.status === 404) return { redeemCode: null, codes: [] }; // ยังไม่มี code
    const err = await res.text();
    throw new Error(`EZ Get Codes failed: ${res.status} ${err}`);
  }
  const json = await res.json();
  const data = json.data || json;
  const products = Array.isArray(data) ? data : [data];
  for (const product of products) {
    const codes = product.codes || [];
    const completed = codes.find((c) => c.status === 'COMPLETED' && c.redeemCode);
    if (completed) {
      return { redeemCode: completed.redeemCode, codes };
    }
  }
  return { redeemCode: null, codes: [] };
}

/**
 * Check if EZ order is AVAILABLE for reuse:
 * 1) EZ order status Completed, 2) Get Codes returns >= 1 code, 3) not yet used for any COMPLETED local order
 * (caller passes usedSet for #3)
 */
export async function isEzOrderAvailable(transactionId, usedEzTransactionIds) {
  if (usedEzTransactionIds.has(transactionId)) return false; // ใช้ไปแล้ว
  const orderRes = await getOrder(transactionId);
  if (orderRes.status !== 'COMPLETED') return false; // EZ ยังไม่ completed
  const codeRes = await getCodes(transactionId);
  return codeRes.redeemCode != null && codeRes.redeemCode !== ''; // มี redeem code พร้อมใช้
}
