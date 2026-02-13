/**
 * Retry with exponential backoff — เฉพาะ error ชั่วคราว (network, 5xx)
 * ไม่ retry 4xx ที่เป็น validation / client error
 */

/**
 * @param {number} attempt - 0-based attempt index
 * @returns {number} delay in ms
 */
function delayMs(attempt) {
  const baseMs = 500;
  return baseMs * Math.pow(2, attempt);
}

/**
 * @param {Response} res
 * @returns {boolean} true ถ้าเป็น error ที่ควร retry (5xx, 429)
 */
function isRetryableStatus(res) {
  if (!res) return true; // network error
  const s = res.status;
  return s >= 500 || s === 429;
}

/**
 * @param {Error} err
 * @returns {boolean} true ถ้าเป็น transient (network ฯลฯ)
 */
function isRetryableError(err) {
  const msg = (err && err.message) || '';
  if (msg.includes('fetch') || msg.includes('ECONNRESET') || msg.includes('ETIMEDOUT') || msg.includes('network')) return true;
  return false;
}

const DEFAULT_MAX_RETRIES = 3;

/**
 * Run async fn with exponential backoff retry.
 * Retry เมื่อ: network error หรือ response 5xx (หรือ 429)
 * ไม่ retry เมื่อ: 4xx (นอกจาก 429)
 *
 * @param {() => Promise<Response>} fn - ส่งคืน Response (ไม่ throw ถ้า res.ok = false)
 * @param {{ maxRetries?: number }} [opts]
 * @returns {Promise<Response>}
 */
export async function fetchWithRetry(fn, opts = {}) {
  const maxRetries = opts.maxRetries ?? DEFAULT_MAX_RETRIES;
  let lastRes = null;
  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fn();
      lastRes = res;
      if (res.ok) return res;
      if (!isRetryableStatus(res)) return res; // 4xx (except 429) — ไม่ retry
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
      if (!isRetryableError(err) && attempt < maxRetries) {
        // ไม่ใช่ transient แต่ยังมี retry เหลือ — อาจเป็น type error ฯลฯ ไม่ retry
        throw err;
      }
    }

    if (attempt < maxRetries) {
      const wait = delayMs(attempt);
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  if (lastRes) return lastRes;
  throw lastErr || new Error('Retry exhausted');
}
