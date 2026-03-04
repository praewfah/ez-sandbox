/**
 * B2C Digital Gift Card — Local Order API
 * เชื่อมต่อ EZ Sandbox เป็น Supplier
 */
import express from 'express';
import { register as registerOrders } from './routes/orders.js';
import { config } from './config.js';

const app = express();
app.use(express.json()); // parse JSON body ของ request อัตโนมัติ

/**
 * > registerOrders(app)
 * 1. ต้องอยู่ หลัง app.use(express.json()) เพื่อให้ทุก route ได้ใช้ JSON parser
 * 2. ต้องอยู่ ก่อน app.listen() เพื่อให้ routes พร้อมก่อนที่ server จะเริ่มรับ request
 */
registerOrders(app); // ลงทะเบียน routes: POST /orders, GET /orders/:id

const DEFAULT_PORT = 3000;
let PORT = parseInt(process.env.PORT, 10) || DEFAULT_PORT;

function start(port) {
  const server = app.listen(port, () => {
    console.log(`B2C Gift Card API listening on http://localhost:${server.address().port}`);
    console.log(`  ORDER_FULFILLMENT_TIMEOUT_SECONDS=${config.orderFulfillmentTimeoutSeconds}`);
    console.log(`  EZ_SKU=${config.ez.sku ? '[set]' : '[missing]'}`);
  });

  server.on('error', (err) => {
    // ถ้า port ถูกใช้ และไม่ได้ตั้ง PORT เอง — ลอง port ถัดไปอัตโนมัติ
    if (err.code === 'EADDRINUSE' && port === PORT && !process.env.PORT) {
      console.warn(`Port ${port} in use, trying ${port + 1}...`);
      start(port + 1);
      return;
    }
    // ถ้าตั้ง PORT เองแล้ว port ถูกใช้ — แจ้ง error และหยุด
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Free it or use: PORT=${port + 1} npm start`);
      process.exit(1);
    }
    throw err; // error อื่น ๆ — propagate ขึ้นไป
  });
}

start(PORT);
