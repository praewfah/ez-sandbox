# B2C Digital Gift Card — EZ Sandbox Integration

ระบบขนาดเล็กสำหรับจำลองการ **ซื้อ Digital Gift Card แบบเร่งด่วน (B2C)** โดยใช้ EZ Sandbox API เป็น Supplier

## คุณสมบัติหลัก

- **Local Order**: สร้าง/เก็บ/จัดการออเดอร์ในระบบเอง (`localOrderId`, `localStatus`, `ezTransactionId`)
- **สถานะ Local**: `PROCESSING` | `COMPLETED` | `CANCELLED` เท่านั้น
- **Timeout**: `ORDER_FULFILLMENT_TIMEOUT_SECONDS` (default 60) — เกินแล้ว mark CANCELLED และหยุด polling
- **Reuse**: พยายามนำ EZ Order ที่ AVAILABLE กลับมาใช้ก่อน (ไม่ซื้อใหม่โดยไม่จำเป็น)
- **One-to-one**: 1 `ezTransactionId` ใช้ทำให้ Local Order เป็น COMPLETED ได้เพียง 1 ครั้ง

## ความต้องการระบบ

- Node.js >= 18

## การติดตั้ง

```bash
npm install
```

## การรัน

```bash
npm start
# หรือ development แบบ watch
npm run dev
```

## ตัวแปรสภาพแวดล้อม

คัดลอก `.env.example` เป็น `.env` แล้วใส่ค่าตามด้านล่าง

| ตัวแปร | บังคับ | Default | คำอธิบาย |
|--------|--------|--------|----------|
| **EZ_BASE_URL** | ไม่ | `https://sandboxapi.ezcards.io` | Base URL ของ EZ API (ไม่มี trailing slash) |
| **EZ_API_KEY** | ใช่ | — | API Key สำหรับ EZ Sandbox (ใช้ใน header `x-api-key`) |
| **EZ_ACCESS_TOKEN** | ใช่ | — | Bearer token สำหรับ EZ Sandbox (ใช้ใน header `Authorization: Bearer ...`) |
| **EZ_SKU** | ใช่ | — | Stock Keeping Unit ของสินค้า — ต้องอ่านจาก env เท่านั้น (ห้าม hardcode ในโค้ด) |
| **ORDER_FULFILLMENT_TIMEOUT_SECONDS** | ไม่ | `60` | เวลารอผล (วินาที) — ถ้าออเดอร์ยังไม่ completed ภายในเวลานี้ จะ mark Local Order เป็น CANCELLED และหยุด polling |
| **POLL_INTERVAL_SECONDS** | ไม่ | `2` | ช่วงเวลา (วินาที) ที่ใช้ polling ตรวจสถานะ EZ order ที่ยัง PROCESSING |


## API

- **POST /orders** — สร้างออเดอร์ (ไม่ต้องส่ง body); คืน `id`, `status`
- **GET /orders/:id** — ดูสถานะและ redeem code; คืน `id`, `status`, `redeemCode`

#### ตัวอย่าง flow สั้น ๆ (curl)

```bash
# 1) สร้างออเดอร์
curl -X POST http://localhost:3000/orders

# 2)  copy ค่า "id" จาก response แล้วยิง GET (แทน YOUR_ORDER_ID)
curl http://localhost:3000/orders/YOUR_ORDER_ID
```

# สถาปัตยกรรมระบบ B2C Digital Gift Card

## แนวคิดหลัก

- **Local Order**: ออเดอร์ในระบบของเรา (สร้าง/เก็บ/จัดการเอง) ประกอบด้วย `localOrderId`, `localStatus`, `ezTransactionId`, timestamps
- **EZ Order**: ออเดอร์ฝั่ง Supplier (EZ Sandbox) อ้างอิงด้วย `transactionId`
- **Status (Local)**: เฉพาะ 3 สถานะ — `PROCESSING` | `COMPLETED` | `CANCELLED`

## Timeout

- `ORDER_FULFILLMENT_TIMEOUT_SECONDS` (default 60): ถ้าออเดอร์ยังไม่ completed ภายในเวลานี้ ระบบจะ mark Local Order เป็น `CANCELLED` และหยุด polling
- Local `CANCELLED` ไม่ได้แปลว่ายกเลิก EZ Order — แปลว่า "ระบบเลิกรอภายในเวลาที่กำหนด"

## Available EZ Order (สำหรับ reuse)

EZ Order ถือว่า **AVAILABLE สำหรับ reuse** เมื่อครบทุกข้อ:

1. EZ Get Orders แสดงสถานะ Completed (หรือเทียบเท่า)
2. EZ Get Codes ดึง redeem code ได้อย่างน้อย 1 โค้ด
3. `ezTransactionId` นั้นยังไม่เคยถูกนำไปใช้ทำให้ Local Order ใด ๆ เป็น COMPLETED

## กติกา One-to-one

- 1 `ezTransactionId` ใช้ทำให้ Local Order เป็น COMPLETED ได้เพียง 1 ครั้ง
- หลังใช้แล้วห้าม reuse `ezTransactionId` เดิมอีก

## Reuse (ธุรกิจ)

- เมื่อ Local Order timeout → CANCELLED แต่ EZ order อาจ complete ทีหลังและ code ยังใช้ได้
- การสร้าง Local Order ใหม่: ระบบจะพยายามนำ EZ Order ที่ AVAILABLE กลับมาใช้ก่อน (ไม่ซื้อ EZ order ใหม่โดยไม่จำเป็น)

## โครงสร้างโค้ด

- `src/config.js` — อ่าน env (EZ_BASE_URL, EZ_API_KEY, EZ_ACCESS_TOKEN, EZ_SKU, ORDER_FULFILLMENT_TIMEOUT_SECONDS, POLL_INTERVAL_SECONDS)
- `src/retry.js` — Retry ด้วย exponential backoff (เฉพาะ transient / 5xx)
- `src/ezClient.js` — EZ Sandbox API (Create Instant Order, Get Orders, Get Codes) ใช้ retry
- `src/orderStore.js` — Local Orders, used EZ IDs (One-to-one), available pool + candidates สำหรับ reuse
- `src/ordersService.js` — Create Order (refresh pool → reuse จาก pool → ซื้อใหม่), Polling ตาม POLL_INTERVAL/TIMEOUT, Get Order with refresh
- `src/routes/orders.js` — POST /orders, GET /orders/:id
- `src/server.js` — Express server

# Data Storage (คุม scope)

- **In-memory**
- **ตำแหน่งในโค้ด:** `src/orderStore.js`
- **โครงสร้างจริง:**
  - **Local orders:** `Map<localOrderId, LocalOrder>` โดย `LocalOrder` มี `localOrderId`, `ezTransactionId`, `localStatus`, `createdAt`, `updatedAt`, `redeemCode`
  - **Available pool:** `Set<ezTransactionId>`
  - **Used / reserved:** `Set<ezTransactionId>` (ใช้เมื่อสร้าง/อัปเดต Local Order เป็น COMPLETED)

หมายเหตุ: Single-process runtime — ไม่ใช้ distributed locking; การกันใช้ซ้ำทำผ่านการลบออกจาก pool ทันทีเมื่อเลือกใช้ และ mark used เมื่อ COMPLETED
