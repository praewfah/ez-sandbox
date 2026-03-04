/**
 * Data Storage: In-memory 
 * เก็บครบ 3 อย่าง:
 * - Local orders (localOrderId -> ezTransactionId, localStatus, timestamps, redeemCode)
 * - Available pool ของ ezTransactionId (สำหรับ reuse)
 * - Used/reserved transactionIds (enforce one-to-one)
 * Single-process: ไม่ใช้ distributed locking
 */

/** @typedef {'PROCESSING'|'COMPLETED'|'CANCELLED'} LocalStatus */

/**
 * @typedef {Object} LocalOrder
 * @property {string} localOrderId
 * @property {LocalStatus} localStatus
 * @property {string} ezTransactionId
 * @property {string} createdAt - ISO string
 * @property {string} [updatedAt] - ISO string
 * @property {string|null} [redeemCode]
 */

const orders = new Map(); /** @type {Map<string, LocalOrder>} — key: localOrderId, value: LocalOrder */
const usedEzTransactionIds = new Set(); /** @type {Set<string>} — ezTransactionId ที่เคยใช้ทำให้ Local COMPLETED แล้ว (ไม่ reuse ตัวนี้) */
/** Pool = คลัง ezTransactionId ที่พร้อม reuse — EZ order completed + มี redeem code แต่ Local order ที่เคยใช้ถูก CANCELLED ไป */
const availablePool = new Set(); /** @type {Set<string>} */

/**
 * @param {string} localOrderId
 * @returns {LocalOrder|undefined}
 */
export function getLocalOrder(localOrderId) {
  return orders.get(localOrderId);
}

/**
 * @returns {LocalOrder[]}
 */
export function getAllLocalOrders() {
  return Array.from(orders.values());
}

/**
 * @returns {Set<string>} used ezTransactionIds (read-only view)
 */
export function getUsedEzTransactionIds() {
  return usedEzTransactionIds;
}

/**
 * สร้าง Local Order ใหม่
 * @param {Object} p
 * @param {string} p.localOrderId
 * @param {LocalStatus} p.localStatus
 * @param {string} p.ezTransactionId
 * @param {string|null} [p.redeemCode]
 * @returns {LocalOrder}
 */
export function createLocalOrder({ localOrderId, localStatus, ezTransactionId, redeemCode = null }) {
  const now = new Date().toISOString();
  const order = {
    localOrderId,
    localStatus,
    ezTransactionId,
    createdAt: now,
    updatedAt: now,
    redeemCode: redeemCode ?? null,
  };
  orders.set(localOrderId, order);
  if (localStatus === 'COMPLETED') {
    usedEzTransactionIds.add(ezTransactionId); // ถ้า COMPLETED ต้อง mark ว่าใช้ ezTransactionId นี้แล้ว
  }
  return order;
}

/**
 * อัปเดตสถานะ (และ redeemCode ถ้ามี)
 * @param {string} localOrderId
 * @param {LocalStatus} localStatus
 * @param {string|null} [redeemCode]
 */
export function updateLocalOrder(localOrderId, localStatus, redeemCode = undefined) {
  const order = orders.get(localOrderId);
  if (!order) return;
  order.localStatus = localStatus;
  order.updatedAt = new Date().toISOString();
  if (redeemCode !== undefined) order.redeemCode = redeemCode;
  if (localStatus === 'COMPLETED') {
    usedEzTransactionIds.add(order.ezTransactionId); // mark ว่าใช้ transaction นี้แล้ว
  }
}

/**
 * คืนรายการ ezTransactionId ที่เป็น candidate สำหรับ reuse (จาก Local Orders ที่ CANCELLED และยังไม่เคยใช้ทำให้ COMPLETED)
 */
export function getCandidateEzIdsForReuse() {
  const used = usedEzTransactionIds;
  const candidates = [];
  for (const order of orders.values()) {
    // CANCELLED = ลูกค้ายกเลิก/ timeout — EZ order อาจยัง completed อยู่ จึง reuse ได้
    if (order.localStatus === 'CANCELLED' && order.ezTransactionId && !used.has(order.ezTransactionId)) {
      candidates.push(order.ezTransactionId);
    }
  }
  return [...new Set(candidates)]; // dedupe
}

/**
 * ใส่ ezTransactionId เข้า available pool (เมื่อค้นพบว่า EZ order AVAILABLE แล้ว)
 * ไม่ใส่ถ้าอยู่ใน used แล้ว
 */
export function addToAvailablePool(ezTransactionId) {
  if (usedEzTransactionIds.has(ezTransactionId)) return;
  availablePool.add(ezTransactionId);
}

/**
 * ดึงหนึ่งตัวจาก pool แล้วลบออก (กันใช้ซ้ำ)
 * @returns {string|null} ezTransactionId หรือ null ถ้า pool ว่าง
 */
export function takeFromAvailablePool() {
  const first = availablePool.values().next().value; // ดึง element แรกจาก Set
  if (first !== undefined) {
    availablePool.delete(first);
    return first;
  }
  return null;
}
