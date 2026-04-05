import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer } from 'http';
import { db, initDb } from './src/db/index';

async function startServer() {
  const app = express();
  const PORT = 3000;
  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  app.use(express.json());

  // Initialize DB
  initDb();

  // WebSocket connections
  const clients = new Set<WebSocket>();
  wss.on('connection', (ws) => {
    console.log('New WebSocket client connected');
    clients.add(ws);
    ws.on('close', () => {
      console.log('WebSocket client disconnected');
      clients.delete(ws);
    });
    ws.on('error', (err) => console.error('WebSocket error:', err));
  });

  const broadcastUpdate = (type: string, payload?: any) => {
    const message = JSON.stringify({ type, payload });
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  };

  // --- API Routes ---

  // Categories
  app.get('/api/categories', (req, res) => {
    const categories = db.prepare('SELECT * FROM categories').all();
    res.json(categories);
  });

  app.post('/api/categories', (req, res) => {
    const { name } = req.body;
    const stmt = db.prepare('INSERT INTO categories (name) VALUES (?)');
    const info = stmt.run(name);
    broadcastUpdate('categories_updated');
    res.json({ id: info.lastInsertRowid, name });
  });

  app.put('/api/categories/:id', (req, res) => {
    const { id } = req.params;
    const { name } = req.body;
    const stmt = db.prepare('UPDATE categories SET name = ? WHERE id = ?');
    stmt.run(name, id);
    broadcastUpdate('categories_updated');
    res.json({ success: true });
  });

  app.delete('/api/categories/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM categories WHERE id = ?').run(id);
    broadcastUpdate('categories_updated');
    res.json({ success: true });
  });

  // Menu Items
  app.get('/api/menu-items', (req, res) => {
    const items = db.prepare('SELECT * FROM menu_items').all();
    res.json(items);
  });

  app.post('/api/menu-items', (req, res) => {
    const { category_id, name, price, image_url } = req.body;
    const stmt = db.prepare('INSERT INTO menu_items (category_id, name, price, image_url) VALUES (?, ?, ?, ?)');
    const info = stmt.run(category_id, name, price, image_url);
    broadcastUpdate('menu_updated');
    res.json({ id: info.lastInsertRowid });
  });

  app.put('/api/menu-items/:id', (req, res) => {
    const { id } = req.params;
    const { category_id, name, price, image_url } = req.body;
    const stmt = db.prepare('UPDATE menu_items SET category_id = ?, name = ?, price = ?, image_url = ? WHERE id = ?');
    stmt.run(category_id, name, price, image_url, id);
    broadcastUpdate('menu_updated');
    res.json({ success: true });
  });

  app.delete('/api/menu-items/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM menu_items WHERE id = ?').run(id);
    broadcastUpdate('menu_updated');
    res.json({ success: true });
  });

  // Tables
  app.get('/api/tables', (req, res) => {
    const tables = db.prepare('SELECT * FROM tables').all();
    res.json(tables);
  });

  app.post('/api/tables', (req, res) => {
    const { name } = req.body;
    const stmt = db.prepare('INSERT INTO tables (name, status) VALUES (?, ?)');
    const info = stmt.run(name, 'available');
    broadcastUpdate('tables_updated');
    res.json({ id: info.lastInsertRowid, name, status: 'available' });
  });

  app.put('/api/tables/:id', (req, res) => {
    const { id } = req.params;
    const { name } = req.body;
    db.prepare('UPDATE tables SET name = ? WHERE id = ?').run(name, id);
    broadcastUpdate('tables_updated');
    res.json({ success: true });
  });

  app.put('/api/tables/:id/status', (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    db.prepare('UPDATE tables SET status = ? WHERE id = ?').run(status, id);
    broadcastUpdate('tables_updated');
    res.json({ success: true });
  });

  app.delete('/api/tables/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM tables WHERE id = ?').run(id);
    broadcastUpdate('tables_updated');
    res.json({ success: true });
  });

  // Orders
  app.get('/api/orders/active', (req, res) => {
    const orders = db.prepare(`
      SELECT orders.*, staff.name as staff_name 
      FROM orders 
      LEFT JOIN staff ON orders.staff_id = staff.id 
      WHERE status != 'completed' AND status != 'cancelled'
    `).all();
    const orderItems = db.prepare('SELECT * FROM order_items').all();
    
    const ordersWithItems = orders.map((o: any) => ({
      ...o,
      items: orderItems.filter((i: any) => i.order_id === o.id)
    }));
    res.json(ordersWithItems);
  });

  app.get('/api/orders/history', (req, res) => {
    const orders = db.prepare(`
      SELECT orders.*, staff.name as staff_name 
      FROM orders 
      LEFT JOIN staff ON orders.staff_id = staff.id 
      ORDER BY created_at DESC
    `).all();
    const orderItems = db.prepare('SELECT * FROM order_items').all();
    
    const ordersWithItems = orders.map((o: any) => ({
      ...o,
      items: orderItems.filter((i: any) => i.order_id === o.id)
    }));
    res.json(ordersWithItems);
  });

  app.post('/api/orders', (req, res) => {
    const { table_id, staff_id, items, total } = req.body;
    
    const insertOrder = db.transaction(() => {
      // Find active shift for this staff
      const activeShift = db.prepare('SELECT id FROM shifts WHERE staff_id = ? AND end_time IS NULL').get(staff_id) as { id: number } | undefined;
      const shift_id = activeShift ? activeShift.id : null;
      
      // Calculate next shift_order_id
      let shift_order_id = 1;
      if (shift_id) {
        const lastOrder = db.prepare('SELECT MAX(shift_order_id) as max_id FROM orders WHERE shift_id = ?').get(shift_id) as { max_id: number | null };
        shift_order_id = (lastOrder.max_id || 0) + 1;
      }

      const orderStmt = db.prepare('INSERT INTO orders (table_id, staff_id, shift_id, shift_order_id, status, total, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      const orderInfo = orderStmt.run(table_id, staff_id, shift_id, shift_order_id, 'completed', total, new Date().toISOString());
      const orderId = orderInfo.lastInsertRowid;

      const itemStmt = db.prepare('INSERT INTO order_items (order_id, menu_item_id, quantity, price) VALUES (?, ?, ?, ?)');
      for (const item of items) {
        itemStmt.run(orderId, item.menu_item_id, item.quantity, item.price);
      }

      if (table_id) {
        db.prepare("UPDATE tables SET status = 'occupied' WHERE id = ?").run(table_id);
      }
      
      return { orderId, shift_order_id };
    });

    const { orderId, shift_order_id } = insertOrder();
    broadcastUpdate('orders_updated');
    broadcastUpdate('tables_updated');
    res.json({ id: orderId, shift_order_id });
  });

  app.put('/api/orders/:id/status', (req, res) => {
    const { id } = req.params;
    const { status, table_id } = req.body;
    
    db.transaction(() => {
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
      if (status === 'completed' || status === 'cancelled') {
        if (table_id) {
          db.prepare("UPDATE tables SET status = 'available' WHERE id = ?").run(table_id);
        }
      }
    })();
    
    broadcastUpdate('orders_updated');
    broadcastUpdate('tables_updated');
    res.json({ success: true });
  });

  // Staff & Shifts
  app.get('/api/staff', (req, res) => {
    const staff = db.prepare('SELECT * FROM staff').all();
    res.json(staff);
  });

  app.post('/api/staff', (req, res) => {
    const { name, role, hourly_rate, pin } = req.body;
    const stmt = db.prepare('INSERT INTO staff (name, role, hourly_rate, pin) VALUES (?, ?, ?, ?)');
    const info = stmt.run(name, role, hourly_rate, pin || '0000');
    broadcastUpdate('staff_updated');
    res.json({ id: info.lastInsertRowid });
  });

  app.put('/api/staff/:id', (req, res) => {
    const { id } = req.params;
    const { name, role, hourly_rate, pin } = req.body;
    const stmt = db.prepare('UPDATE staff SET name = ?, role = ?, hourly_rate = ?, pin = ? WHERE id = ?');
    stmt.run(name, role, hourly_rate, pin || '0000', id);
    broadcastUpdate('staff_updated');
    res.json({ success: true });
  });

  app.put('/api/staff/:id/pin', (req, res) => {
    const { id } = req.params;
    const { pin } = req.body;
    if (!pin || !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ error: 'Invalid PIN. Must be 4 digits.' });
    }
    const stmt = db.prepare('UPDATE staff SET pin = ? WHERE id = ?');
    stmt.run(pin, id);
    broadcastUpdate('staff_updated');
    res.json({ success: true });
  });

  app.delete('/api/staff/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM staff WHERE id = ?').run(id);
    broadcastUpdate('staff_updated');
    res.json({ success: true });
  });

  app.get('/api/shifts/active/:staffId', (req, res) => {
    const { staffId } = req.params;
    console.log(`Checking active shift for staff: ${staffId}`);
    try {
      const shift = db.prepare('SELECT * FROM shifts WHERE staff_id = ? AND end_time IS NULL').get(staffId);
      console.log(`Active shift found:`, shift);
      res.json(shift || null);
    } catch (err) {
      console.error('Error fetching active shift:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  app.get('/api/shifts/:id/orders', (req, res) => {
    const { id } = req.params;
    const shift = db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) as any;
    if (!shift) return res.status(404).json({ error: 'Shift not found' });

    const orders = db.prepare(`
      SELECT orders.*, staff.name as staff_name 
      FROM orders 
      LEFT JOIN staff ON orders.staff_id = staff.id 
      WHERE orders.staff_id = ? 
      AND orders.created_at BETWEEN ? AND ?
      AND orders.status = 'completed'
    `).all(shift.staff_id, shift.start_time, shift.end_time || new Date().toISOString());

    const orderItems = db.prepare('SELECT * FROM order_items').all();
    
    const ordersWithItems = orders.map((o: any) => ({
      ...o,
      items: orderItems.filter((i: any) => i.order_id === o.id)
    }));

    res.json(ordersWithItems);
  });

  app.get('/api/shifts', (req, res) => {
    const shifts = db.prepare(`
      SELECT shifts.*, staff.name as staff_name, staff.hourly_rate 
      FROM shifts 
      JOIN staff ON shifts.staff_id = staff.id
      ORDER BY shifts.start_time DESC
    `).all();
    res.json(shifts);
  });

  app.post('/api/shifts/open', (req, res) => {
    const { staff_id } = req.body;
    const stmt = db.prepare('INSERT INTO shifts (staff_id, start_time) VALUES (?, ?)');
    const info = stmt.run(staff_id, new Date().toISOString());
    broadcastUpdate('shifts_updated');
    res.json({ id: info.lastInsertRowid });
  });

  app.put('/api/shifts/:id/close', (req, res) => {
    const { id } = req.params;
    db.prepare('UPDATE shifts SET end_time = ? WHERE id = ?').run(new Date().toISOString(), id);
    broadcastUpdate('shifts_updated');
    res.json({ success: true });
  });

  // Staff Payments (Advances & Salaries)
  app.get('/api/staff/payments', (req, res) => {
    const payments = db.prepare(`
      SELECT staff_payments.*, staff.name as staff_name 
      FROM staff_payments 
      JOIN staff ON staff_payments.staff_id = staff.id
      ORDER BY staff_payments.created_at DESC
    `).all();
    res.json(payments);
  });

  app.post('/api/staff/payments', (req, res) => {
    const { staff_id, amount, type, description } = req.body;
    const stmt = db.prepare('INSERT INTO staff_payments (staff_id, amount, type, description, created_at) VALUES (?, ?, ?, ?, ?)');
    const info = stmt.run(staff_id, amount, type, description, new Date().toISOString());
    broadcastUpdate('staff_payments_updated');
    res.json({ id: info.lastInsertRowid });
  });

  app.delete('/api/staff/payments/:id', (req, res) => {
    const { id } = req.params;
    db.prepare('DELETE FROM staff_payments WHERE id = ?').run(id);
    broadcastUpdate('staff_payments_updated');
    res.json({ success: true });
  });

  app.delete('/api/orders/:id', (req, res) => {
    const { id } = req.params;
    console.log(`Deleting order: ${id}`);
    const result = db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    console.log(`Delete result:`, result);
    broadcastUpdate('orders_updated');
    res.json({ success: true });
  });

  app.delete('/api/orders/:orderId/items/:itemId', (req, res) => {
    const { orderId, itemId } = req.params;
    console.log(`Deleting item ${itemId} from order ${orderId}`);
    
    // Get the item to adjust the total
    const item = db.prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ?').get(itemId, orderId) as any;
    if (item) {
      const amountToRemove = item.price * item.quantity;
      db.prepare('UPDATE orders SET total = total - ? WHERE id = ?').run(amountToRemove, orderId);
      db.prepare('DELETE FROM order_items WHERE id = ?').run(itemId);
      
      // If no items left, delete the order
      const remainingItems = db.prepare('SELECT COUNT(*) as count FROM order_items WHERE order_id = ?').get(orderId) as { count: number };
      if (remainingItems.count === 0) {
        db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
      }
    }
    
    broadcastUpdate('orders_updated');
    res.json({ success: true });
  });

  // Reports
  app.get('/api/reports/revenue', (req, res) => {
    const { date } = req.query; // YYYY-MM-DD
    let query = "SELECT * FROM orders WHERE status = 'completed'";
    let params: any[] = [];
    
    if (date) {
      query += ' AND date(created_at) = ?';
      params.push(date);
    }
    
    const orders = db.prepare(query).all(...params);
    res.json(orders);
  });

  app.get('/api/reports/top-items', (req, res) => {
    const items = db.prepare(`
      SELECT m.name, SUM(oi.quantity) as total_sold
      FROM order_items oi
      JOIN orders o ON oi.order_id = o.id
      JOIN menu_items m ON oi.menu_item_id = m.id
      WHERE o.status = 'completed'
      GROUP BY m.id
      ORDER BY total_sold DESC
      LIMIT 5
    `).all();
    res.json(items);
  });

  // Settings
  app.get('/api/settings', (req, res) => {
    const settings = db.prepare('SELECT * FROM settings').all();
    const settingsMap = settings.reduce((acc: any, s: any) => {
      acc[s.key] = s.value;
      return acc;
    }, {});
    res.json(settingsMap);
  });

  app.post('/api/settings', (req, res) => {
    const settings = req.body;
    const updateStmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    
    db.transaction(() => {
      for (const [key, value] of Object.entries(settings)) {
        updateStmt.run(key, String(value));
      }
    })();
    
    broadcastUpdate('settings_updated');
    res.json({ success: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
