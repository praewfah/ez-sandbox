/**
 * Orders service: Create Order, Polling, Get Order
 * - Reuse AVAILABLE EZ order ก่อน; ไม่มีค่อยซื้อใหม่
 * - Timeout ตาม ORDER_FULFILLMENT_TIMEOUT_SECONDS -> CANCELLED + หยุด polling
 */
import { randomUUID } from 'crypto';
import { config } from './config.js';
import * as ez from './ezClient.js';
import * as store from './orderStore.js';

const TIMEOUT_MS = config.orderFulfillmentTimeoutSeconds * 1000;
const POLL_INTERVAL_MS = config.pollIntervalSeconds * 1000;

/**
 * Refresh available pool: scan Local Orders ที่ CANCELLED แล้วเช็ค EZ ว่าอันไหน completed + ดึง code ได้
 * เมื่อเจอ AVAILABLE ให้ใส่ ezTransactionId เข้า pool
 * (pool = คลัง EZ orders ที่ซื้อไว้แล้วแต่ยังไม่ได้ใช้ — จาก order ที่ timeout/CANCELLED)
 */
async function refreshAvailablePool() {
  const used = store.getUsedEzTransactionIds();
  const candidates = store.getCandidateEzIdsForReuse(); // ezTransactionId จาก CANCELLED orders
  for (const txId of candidates) {
    const ok = await ez.isEzOrderAvailable(txId, used);
    if (ok) store.addToAvailablePool(txId);
  }
}

/**
 * สร้าง Local Order ใหม่ (สร้าง id เอง) — format: lo-{uuid}
 */
function createOrderId() {
  return `lo-${randomUUID()}`;
}

/**
 * Create Order: reuse จาก pool ก่อน -> ไม่มีค่อยซื้อ EZ instant
 * ทุกครั้งให้ refresh pool (scan CANCELLED + เช็ค EZ) แล้ว reuse จาก pool ก่อนเสมอ
 *
 * ## Pool คืออะไร
 * Pool (available pool) = คลัง ezTransactionId ที่ "พร้อม reuse"
 * - มาจาก Local Orders ที่ CANCELLED (timeout/ยกเลิก) แต่ EZ order ฝั่ง supplier ยัง COMPLETED และมี redeem code อยู่
 * - แทนที่จะทิ้ง — เก็บไว้ใช้กับ order ใหม่ได้ทันที (ไม่ต้องซื้อ EZ ใหม่ = เร็ว + ประหยัด)
 * - เก็บใน orderStore.availablePool (Set ของ ezTransactionId)
 *
 * ## Flow สรุป
 * 1. refreshAvailablePool() — scan CANCELLED orders, เช็ค EZ ว่า completed + มี code ไหม → ใส่เข้า pool
 * 2. takeFromAvailablePool() — ดึงจาก pool ถ้ามี
 * 3. ถ้า pool ว่าง → ซื้อ EZ instant ใหม่
 *
 * @returns {{ id: string, status: 'PROCESSING'|'COMPLETED'|'CANCELLED' }}
 */
export async function createOrder() {
  const sku = config.ez.sku;

  // Step 1: Refresh pool แล้ว reuse จาก pool ก่อนเสมอ
  await refreshAvailablePool();
  const availableEzTxId = store.takeFromAvailablePool();
  if (availableEzTxId) {
    const { redeemCode } = await ez.getCodes(availableEzTxId);
    const localOrderId = createOrderId();
    store.createLocalOrder({
      localOrderId,
      localStatus: 'COMPLETED',
      ezTransactionId: availableEzTxId,
      redeemCode: redeemCode || null,
    });
    return { id: localOrderId, status: 'COMPLETED' };
  }

  // Step 2: ซื้อ EZ order ใหม่
  const { transactionId: ezTransactionId, status: ezStatus } = await ez.createInstantOrder(sku);
  const localOrderId = createOrderId();

  if (ezStatus === 'COMPLETED') {
    const { redeemCode } = await ez.getCodes(ezTransactionId);
    store.createLocalOrder({
      localOrderId,
      localStatus: 'COMPLETED',
      ezTransactionId,
      redeemCode: redeemCode || null,
    });
    return { id: localOrderId, status: 'COMPLETED' };
  }

  // PROCESSING -> เก็บ order แล้วเริ่ม polling
  store.createLocalOrder({
    localOrderId,
    localStatus: 'PROCESSING',
    ezTransactionId,
    redeemCode: null,
  });

  startPolling(localOrderId, ezTransactionId);
  return { id: localOrderId, status: 'PROCESSING' };
}

/**
 * Poll EZ until COMPLETED or timeout -> CANCELLED
 * หยุด polling ทันทีเมื่อเกิน timeout: ทุกครั้งที่ tick ถูกเรียก จะเช็ค elapsed ก่อน;
 * ถ้า elapsed >= TIMEOUT_MS จะ mark CANCELLED และ return โดยไม่ setTimeout(tick) อีก
 */
function startPolling(localOrderId, ezTransactionId) {
  const start = Date.now();

  const tick = async () => {
    const order = store.getLocalOrder(localOrderId);
    if (!order || order.localStatus !== 'PROCESSING') return; // already resolved (COMPLETED/CANCELLED)

    const elapsed = Date.now() - start;
    if (elapsed >= TIMEOUT_MS) {
      store.updateLocalOrder(localOrderId, 'CANCELLED', null);
      return; // หยุด polling ทันที — ไม่ schedule tick รอบถัดไป
    }

    try {
      const orderRes = await ez.getOrder(ezTransactionId);
      if (orderRes.status === 'COMPLETED') {
        const { redeemCode } = await ez.getCodes(ezTransactionId);
        if (redeemCode) {
          store.updateLocalOrder(localOrderId, 'COMPLETED', redeemCode);
          return;
        }
      }
    } catch (_) {
      // retry next tick — EZ API error จะลองใหม่รอบถัดไป
    }

    setTimeout(tick, POLL_INTERVAL_MS); // schedule รอบถัดไป
  };

  setTimeout(tick, POLL_INTERVAL_MS); // เริ่ม poll ครั้งแรกหลัง POLL_INTERVAL_MS
}

/**
 * Get Order (สถานะ + redeemCode) — อ่านจาก store โดยตรง ไม่เรียก EZ
 * - CANCELLED -> status=CANCELLED, redeemCode=null
 * - PROCESSING -> คืน PROCESSING (ไม่ refresh)
 * - COMPLETED -> status=COMPLETED, redeemCode มีค่า
 * @param {string} localOrderId
 * @returns {{ id: string, status: 'PROCESSING'|'COMPLETED'|'CANCELLED', redeemCode: string|null }}
 */
export function getOrder(localOrderId) {
  const order = store.getLocalOrder(localOrderId);
  if (!order) {
    return null;
  }

  if (order.localStatus === 'CANCELLED') {
    return { id: order.localOrderId, status: 'CANCELLED', redeemCode: null };
  }

  if (order.localStatus === 'COMPLETED') {
    return {
      id: order.localOrderId,
      status: 'COMPLETED',
      redeemCode: order.redeemCode ?? null,
    };
  }

  // PROCESSING
  return {
    id: order.localOrderId,
    status: 'PROCESSING',
    redeemCode: null,
  };
}

/**
 * Get Order with optional EZ refresh for PROCESSING (ตาม spec: เรียก EZ status/codes แล้วอาจ set COMPLETED)
 * ใช้สำหรับ GET /orders/:id ที่ต้องการอัปเดตจาก EZ ถ้ายัง PROCESSING
 */
export async function getOrderWithRefresh(localOrderId) {
  const order = store.getLocalOrder(localOrderId);
  if (!order) return null;

  if (order.localStatus === 'CANCELLED') {
    return { id: order.localOrderId, status: 'CANCELLED', redeemCode: null };
  }

  if (order.localStatus === 'COMPLETED') {
    return {
      id: order.localOrderId,
      status: 'COMPLETED',
      redeemCode: order.redeemCode ?? null,
    };
  }

  // PROCESSING: เช็ค timeout ก่อน — ถ้าเกินแล้ว mark CANCELLED
  const createdAt = new Date(order.createdAt).getTime();
  const elapsed = (Date.now() - createdAt) / 1000;
  const stillInTimeout = elapsed < config.orderFulfillmentTimeoutSeconds;

  if (!stillInTimeout) {
    store.updateLocalOrder(localOrderId, 'CANCELLED', null);
    return { id: order.localOrderId, status: 'CANCELLED', redeemCode: null };
  }

  try {
    const orderRes = await ez.getOrder(order.ezTransactionId);
    if (orderRes.status === 'COMPLETED') {
      const { redeemCode } = await ez.getCodes(order.ezTransactionId);
      if (redeemCode) {
        store.updateLocalOrder(localOrderId, 'COMPLETED', redeemCode);
        return { id: order.localOrderId, status: 'COMPLETED', redeemCode };
      }
    }
  } catch (_) {
    // keep PROCESSING — EZ error ไม่เปลี่ยนสถานะ
  }

  return { id: order.localOrderId, status: 'PROCESSING', redeemCode: null };
}
