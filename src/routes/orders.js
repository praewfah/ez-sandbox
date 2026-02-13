/**
 * API Routes
 * - POST /orders — Create Order
 * - GET /orders/:id — Get Order (status + redeemCode)
 */
import * as ordersService from '../ordersService.js';

/**
 * @param {import('express').Express} app
 */
export function register(app) {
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
