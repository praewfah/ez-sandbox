# B2C Digital Gift Card — EZ Sandbox Integration

## ภาพรวม
ระบบขนาดเล็กสำหรับจำลองการ **ซื้อ Digital Gift Card แบบเร่งด่วน (B2C)** โดยใช้ EZ Sandbox API เป็น Supplier

| ส่วน | คำอธิบาย |
|------|----------|
| B2C | Business-to-Consumer — ขายให้ลูกค้าทั่วไป |
| Digital Gift Card | บัตรของขวัญดิจิทัล มี redeem code สำหรับนำไปใช้ |
| EZ Sandbox | API ของ supplier ที่ขาย gift card |

## ระบบทำอะไรบ้าง
- **รับคำสั่งซื้อ** — Client ส่ง `POST /orders` เพื่อสร้าง order ใหม่
- **จัดหาสินค้า** — ระบบไปซื้อ gift card จาก EZ Sandbox API
- **คืน redeem code** — Client ใช้ `GET /orders/:id` เพื่อดูสถานะและรับ redeem code

## Flow หลัก (แบบสั้น)

```
ลูกค้า → POST /orders → ระบบสร้าง order
                    → ถ้ามีของใน pool (reuse) → คืน COMPLETED ทันที
                    → ถ้าไม่มี → ซื้อจาก EZ Sandbox
                    → ถ้า EZ completed ทันที → คืน COMPLETED
                    → ถ้า EZ ยัง processing → คืน PROCESSING แล้ว poll ในพื้นหลัง

ลูกค้า → GET /orders/:id → ดูสถานะและ redeem code
```

## คุณสมบัติสำคัญ
| คุณสมบัติ | ความหมาย |
|----------|----------|
| Local Order | สร้าง/เก็บ/จัดการออเดอร์ในระบบเอง (`localOrderId`, `localStatus`, `ezTransactionId`) |
| สถานะ | `PROCESSING`, `COMPLETED`, `CANCELLED` |
| Reuse (Pool) | ใช้ EZ order ที่เคย CANCELLED แต่ยังมี code อยู่ แทนการซื้อใหม่ |
| Timeout | เกิน 60 วินาที (ปรับได้) → CANCELLED |
| One-to-one | 1 ezTransactionId ใช้กับ 1 Local Order COMPLETED ได้ครั้งเดียว |

## สรุปสั้น ๆ
ระบบรับคำสั่งซื้อ gift card จาก client แล้วไปซื้อจาก EZ Sandbox API แล้วคืน redeem code ให้ client ใช้ โดยพยายาม reuse ของที่มีอยู่ก่อน ถ้าไม่มีค่อยซื้อใหม่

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

| ตัวแปร  | บังคับ   | Default | คำอธิบาย  |
|--------|--------|---------|----------|
| **EZ_BASE_URL** | ไม่ | `https://sandboxapi.ezcards.io` | Base URL ของ EZ API (ไม่มี trailing slash) |
| **EZ_API_KEY** | ใช่ | — | API Key สำหรับ EZ Sandbox (ใช้ใน header `x-api-key`) |
| **EZ_ACCESS_TOKEN** | ใช่ | — | Bearer token สำหรับ EZ Sandbox (ใช้ใน header `Authorization: Bearer ...`) |
| **EZ_SKU** | ใช่ | — | Stock Keeping Unit ของสินค้า — ต้องอ่านจาก env เท่านั้น (ห้าม hardcode ในโค้ด) |
| **ORDER_FULFILLMENT_TIMEOUT_SECONDS** | ไม่ | `60` | เวลารอผล (วินาที) — ถ้าออเดอร์ยังไม่ completed ภายในเวลานี้ จะ mark Local Order เป็น CANCELLED และหยุด polling |
| **POLL_INTERVAL_SECONDS** | ไม่ | `2` | ช่วงเวลา (วินาที) ที่ใช้ polling ตรวจสถานะ EZ order ที่ยัง PROCESSING |


## API

- **POST /orders** — สร้างออเดอร์ (ไม่ต้องส่ง body); คืน `id`, `status`
- **GET /orders/:id** — ดูสถานะและ redeem code; คืน `id`, `status`, `redeemCode`

### ตัวอย่างการใช้งาน (curl)

```bash
# 1) สร้างออเดอร์
curl -X POST http://localhost:3000/orders

# 2)  copy ค่า "id" จาก response แล้วยิง GET (แทน YOUR_ORDER_ID)
curl http://localhost:3000/orders/YOUR_ORDER_ID
```

# Workflow ระบบ 

## ภาพรวม Flow หลัก

```
Client                    B2C API (Local)              EZ Sandbox (Supplier)
  |                              |                                    |
  |  POST /orders                |                                    |
  |----------------------------->|                                    |
  |                              | 1. refreshAvailablePool()          |
  |                              |    - scan CANCELLED orders         |
  |                              |    - เช็ค EZ ว่า completed+code      |
  |                              |    - ใส่ ezTransactionId เข้า pool   |
  |                              |                                    |
  |                              | 2a. pool มีของ?                     |
  |                              |     -> takeFromPool()              |
  |                              |     -> getCodes()                  |
  |                              |     -> createLocalOrder(COMPLETED) |
  |                              |     -> return COMPLETED            |
  |                              |                                    |
  |                              | 2b. pool ว่าง?                      |
  |                              |     -> createInstantOrder()        |
  |                              |----------------------------------->|
  |                              |     <- transactionId, status       |
  |                              |<-----------------------------------|
  |                              |                                    |
  |                              | 3a. EZ status=COMPLETED?           |
  |                              |     -> getCodes()                  |
  |                              |     -> createLocalOrder(COMPLETED) |
  |                              |     -> return COMPLETED            |
  |                              |                                    |
  |                              | 3b. EZ status=PROCESSING?          |
  |                              |     -> createLocalOrder(PROCESSING)|
  |                              |     -> startPolling() (background) |
  |                              |     -> return PROCESSING           |
  |<-----------------------------|                                    |
  |  { id, status }              |                                    |
  |                              |                                    |
  |  GET /orders/:id (polling)    |                                   |
  |----------------------------->| getOrderWithRefresh()              |
  |                              | - ถ้า PROCESSING: เรียก EZ           |
  |                              |----------------------------------->|
  |                              |<- getOrder, getCodes --------------|
  |                              | - อัปเดต COMPLETED ถ้า EZ done       |
  |<-----------------------------|                                    |
  |  { id, status, redeemCode }  |                                    |
```

---

## 1. Workflow: POST /orders (สร้าง Order)

### ขั้นตอนโดยละเอียด

| ขั้น | การกระทำ | รายละเอียด |
|------|----------|-------------|
| 1 | รับ request | Client ส่ง `POST /orders` (ไม่ต้องส่ง body) |
| 2 | **Refresh Pool** | เรียก `refreshAvailablePool()` |
| 2.1 | | ดึง `usedEzTransactionIds` (ezTransactionId ที่ใช้ไปแล้ว) |
| 2.2 | | ดึง `candidates` = ezTransactionId จาก Local Orders ที่ CANCELLED และยังไม่เคยใช้ |
| 2.3 | | สำหรับแต่ละ candidate: เรียก EZ `getOrder` + `getCodes` เช็คว่า completed + มี redeem code |
| 2.4 | | ถ้า AVAILABLE → ใส่ `ezTransactionId` เข้า `availablePool` |
| 3 | **ลอง Reuse จาก Pool** | เรียก `takeFromAvailablePool()` |
| 3a | ถ้ามีของใน pool | ดึง ezTransactionId ออก → เรียก `ez.getCodes()` → สร้าง Local Order เป็น COMPLETED → return `{ id, status: 'COMPLETED' }` |
| 3b | ถ้า pool ว่าง | ไปขั้น 4 |
| 4 | **ซื้อ EZ Instant ใหม่** | เรียก `ez.createInstantOrder(sku)` → POST `/v2/orders/instant` |
| 5 | **ประมวลผลผลลัพธ์ EZ** | |
| 5a | EZ status = COMPLETED | เรียก `ez.getCodes()` → สร้าง Local Order เป็น COMPLETED → return `{ id, status: 'COMPLETED' }` |
| 5b | EZ status = PROCESSING | สร้าง Local Order เป็น PROCESSING → เริ่ม `startPolling()` (background) → return `{ id, status: 'PROCESSING' }` |
| 6 | ส่ง response | `201` + `{ id, status }` |

---

## 2. Workflow: Polling (Background — เมื่อ EZ ยัง PROCESSING)

เมื่อ Local Order ถูกสร้างด้วย status PROCESSING ระบบจะเริ่ม polling ในพื้นหลัง:

| ขั้น | การกระทำ | รายละเอียด |
|------|----------|-------------|
| 1 | เริ่ม poll | `setTimeout(tick, POLL_INTERVAL_MS)` — ครั้งแรกรอ 2 วินาที (config ได้) |
| 2 | **tick() ถูกเรียก** | |
| 2.1 | เช็ค order | ถ้า order ไม่ใช่ PROCESSING หรือไม่มี → return (หยุด poll) |
| 2.2 | เช็ค timeout | `elapsed >= ORDER_FULFILLMENT_TIMEOUT_SECONDS` (default 60s) → mark CANCELLED → return (หยุด poll) |
| 2.3 | เรียก EZ | `ez.getOrder(ezTransactionId)` |
| 2.4 | ถ้า EZ COMPLETED | `ez.getCodes()` → `store.updateLocalOrder(COMPLETED, redeemCode)` → return (หยุด poll) |
| 2.5 | ถ้า EZ ยัง PROCESSING หรือ error | `setTimeout(tick, POLL_INTERVAL_MS)` — schedule รอบถัดไป |

---

## 3. Workflow: GET /orders/:id (ดูสถานะ + Redeem Code)

### ขั้นตอนโดยละเอียด

| ขั้น | การกระทำ | รายละเอียด |
|------|----------|-------------|
| 1 | รับ request | Client ส่ง `GET /orders/:id` |
| 2 | ดึง order | `store.getLocalOrder(id)` |
| 3 | **ถ้า order ไม่มี** | return `404` |
| 4 | **ถ้า CANCELLED** | return `{ id, status: 'CANCELLED', redeemCode: null }` |
| 5 | **ถ้า COMPLETED** | return `{ id, status: 'COMPLETED', redeemCode }` |
| 6 | **ถ้า PROCESSING** | เรียก `getOrderWithRefresh()` |
| 6.1 | เช็ค timeout | ถ้า elapsed > ORDER_FULFILLMENT_TIMEOUT_SECONDS → mark CANCELLED → return CANCELLED |
| 6.2 | เรียก EZ | `ez.getOrder(ezTransactionId)` |
| 6.3 | ถ้า EZ COMPLETED | `ez.getCodes()` → อัปเดต store เป็น COMPLETED → return `{ id, status: 'COMPLETED', redeemCode }` |
| 6.4 | ถ้า EZ ยัง PROCESSING หรือ error | return `{ id, status: 'PROCESSING', redeemCode: null }` |
| 7 | ส่ง response | `200` + `{ id, status, redeemCode }` |

---

## 4. Workflow: Pool (Available Pool) — สร้างและใช้งาน

### Pool คืออะไร

- **Pool** = คลัง `ezTransactionId` ที่พร้อม reuse
- มาจาก Local Orders ที่ **CANCELLED** (timeout/ยกเลิก) แต่ EZ order ฝั่ง supplier ยัง **COMPLETED** และมี redeem code อยู่

EZ Order ถือว่า **AVAILABLE** เมื่อ: (1) EZ status Completed, (2) Get Codes ได้ redeem code, (3) ยังไม่เคยใช้ทำให้ Local Order เป็น COMPLETED

### วงจรชีวิต Pool

```
1. Local Order A: ซื้อ EZ → PROCESSING → timeout (60s) → CANCELLED
   - EZ order ฝั่ง supplier อาจ complete ทีหลัง

2. refreshAvailablePool() ถูกเรียก (เมื่อมี POST /orders ใหม่)
   - scan Local Orders ที่ CANCELLED
   - สำหรับแต่ละ ezTransactionId: เช็ค EZ ว่า completed + มี code + ยังไม่เคยใช้
   - ถ้า AVAILABLE → addToAvailablePool(ezTransactionId)

3. Order B: createOrder()
   - takeFromAvailablePool() → ได้ ezTransactionId
   - getCodes() → ได้ redeemCode
   - createLocalOrder(COMPLETED) + mark used
   - return COMPLETED ทันที (ไม่ต้องซื้อ EZ ใหม่)
```

### กติกา One-to-one

- 1 `ezTransactionId` ใช้ทำให้ Local Order เป็น COMPLETED ได้ **เพียง 1 ครั้ง**
- หลังใช้แล้ว → ใส่ใน `usedEzTransactionIds` → ห้าม reuse อีก

---

## 5. สรุปสถานะและ Transition

```
                    POST /orders
                         |
         +---------------+---------------+
         |               |               |
    [pool มีของ]   [EZ COMPLETED]   [EZ PROCESSING]
         |               |               |
         v               v               v
    COMPLETED        COMPLETED      PROCESSING
         |               |               |
         |               |               +---> polling (background)
         |               |               |         |
         |               |               |    +----+----+
         |               |               |    |         |
         |               |               |    v         v
         |               |               | COMPLETED  CANCELLED
         |               |               | (timeout)
         |               |               |
         v               v               v
    GET /orders/:id → คืน id, status, redeemCode
```

---

# สถาปัตยกรรมระบบ B2C Digital Gift Card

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

### Single-process runtime — ไม่ใช้ distributed locking

**Single-process runtime** หมายถึง ระบบรันเป็น **process เดียว** (Node.js instance เดียว) — ไม่ได้ scale ออกเป็นหลาย instance/หลายเครื่อง

**Distributed locking** คือกลไกสำหรับระบบที่รันหลาย process/หลายเครื่อง เพื่อกันไม่ให้หลาย request แย่งใช้ resource เดียวกันพร้อมกัน (เช่น Redis lock, database lock)

**ทำไมระบบนี้ไม่ใช้ distributed locking**

- ระบบออกแบบให้รัน **process เดียว** เท่านั้น
- ข้อมูลเก็บใน memory (`Map`, `Set`) — ใช้ร่วมกันใน process เดียว
- JavaScript รันแบบ single-threaded — โค้ดใน event loop ทำงานทีละชิ้น ไม่มี race condition ระหว่างการอ่าน/เขียนใน memory เดียวกัน

**การกันใช้ซ้ำ (One-to-one) ทำอย่างไร**

- **takeFromAvailablePool()** — ดึง ezTransactionId ออกจาก pool ทันที (`delete`) ก่อนใช้ → request อื่นจะดึงตัวเดียวกันไม่ได้
- **createLocalOrder / updateLocalOrder (COMPLETED)** — ใส่ ezTransactionId เข้า `usedEzTransactionIds` ทันที → ห้าม reuse อีก

**ข้อจำกัดเมื่อ scale ออก**

ถ้าต้องการรันหลาย instance (เช่น load balancer กระจาย request ไปหลาย server) จะต้อง:
- เปลี่ยนจาก in-memory เป็น database หรือ Redis
- ใช้ distributed lock หรือ transaction/locking เพื่อกันการแย่งใช้ ezTransactionId ตัวเดียวกัน
