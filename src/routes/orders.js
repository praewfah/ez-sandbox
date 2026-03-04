/**
 * API Routes
 * - POST /orders — Create Order
 * - GET /orders/:id — Get Order (status + redeemCode)
 */
import * as ordersService from '../ordersService.js';

/**
 * ลงทะเบียน routes สำหรับ orders กับ Express app
 * @param {import('express').Express} app
 */
export function register(app) {
  /**
   * async คืออะไร
   * async เป็น keyword ใน JavaScript ที่ใช้ประกาศ ฟังก์ชันแบบ asynchronous (ทำงานแบบไม่รอให้จบทันที)
   * ฟังก์ชันที่ประกาศด้วย async จะคืน Promise กลับมา ไม่ใช่ค่าจริงๆ
   * ต้องใช้ await เพื่อรอให้ Promise จบก่อน จึงจะได้ค่ากลับมา
   * ถ้าไม่มี await โค้ดจะไม่หยุดรอ และจะได้ Promise กลับมาแทนค่าจริง
   * 
   * ดังนั้น ตรงนี้ใช้ async เพื่อประกาศฟังก์ชันที่จะทำงานแบบ asynchronous
   * และใช้ await เพื่อรอให้ createOrder() ทำงานเสร็จก่อน จึงจะได้ค่ากลับมา
   * แล้วค่อยเอา result ไปใส่ใน response ส่งกลับให้ client
   * 
   * ถ้าไม่ใช้ async ตรงนี้ โค้ดจะไม่หยุดรอ และจะได้ Promise กลับมาแทนค่าจริง
   * ดังนั้น โค้ดจะทำงานแบบ synchronous แทน
   * ซึ่งจะทำให้โค้ดทำงานไม่อย่างที่คาดหวัง
   * 
   * await เป็น keyword ใน JavaScript ที่ใช้กับ Promise เพื่อรอให้งานแบบ async เสร็จก่อน แล้วค่อยได้ค่ากลับมา
   */

  // POST /orders — สร้าง order ใหม่ (reuse pool ก่อน, ไม่มีค่อยซื้อ EZ)
  app.post('/orders', async (req, res) => {
    try {
      const result = await ordersService.createOrder();
      res.status(201).json({
        id: result.id,
        status: result.status,
      });
    } catch (err) {
      console.error('POST /orders error:', err);
      res.status(500).json({ error: 'Create order failed', message: err.message });
    }
  });

  // GET /orders/:id — ดึงสถานะ order + redeemCode (refresh จาก EZ ถ้ายัง PROCESSING)
  app.get('/orders/:id', async (req, res) => {
    const id = req.params.id;
    try {
      const result = await ordersService.getOrderWithRefresh(id);
      if (!result) {
        return res.status(404).json({ error: 'Order not found', id });
      }
      res.json({
        id: result.id,
        status: result.status,
        redeemCode: result.redeemCode ?? null,
      });
    } catch (err) {
      console.error('GET /orders/:id error:', err);
      res.status(500).json({ error: 'Get order failed', message: err.message });
    }
  });
}
