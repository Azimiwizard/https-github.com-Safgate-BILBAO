import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dbPath = path.join(process.cwd(), 'bilbao.db');
export const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      image_url TEXT,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' -- available, occupied
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_id INTEGER,
      staff_id INTEGER,
      shift_id INTEGER,
      shift_order_id INTEGER DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending', -- pending, completed, cancelled
      total REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (table_id) REFERENCES tables(id) ON DELETE SET NULL,
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE SET NULL,
      FOREIGN KEY (shift_id) REFERENCES shifts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      menu_item_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      price REAL NOT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      hourly_rate REAL NOT NULL,
      pin TEXT DEFAULT '0000'
    );

    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT,
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS staff_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      type TEXT NOT NULL, -- advance, salary, bonus
      description TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Seed default settings
  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM settings').get() as { count: number };
  if (settingsCount.count === 0) {
    const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    insertSetting.run('receipt_name', 'BILBAO COFFEE');
    insertSetting.run('receipt_address', '123 Coffee Street, Bilbao');
    insertSetting.run('receipt_phone', '+123 456 789');
    insertSetting.run('receipt_wifi_network', 'Bilbao_Guest');
    insertSetting.run('receipt_wifi_password', 'coffee2024');
    insertSetting.run('receipt_footer', 'Thank you for choosing Bilbao Coffee!\nFollow us @bilbaocoffee');
  }

  const staffColumns = db.prepare('PRAGMA table_info(staff)').all() as any[];
  if (!staffColumns.find(c => c.name === 'pin')) {
    db.exec("ALTER TABLE staff ADD COLUMN pin TEXT DEFAULT '0000'");
  }

  const orderColumns = db.prepare('PRAGMA table_info(orders)').all() as any[];
  if (!orderColumns.find(c => c.name === 'staff_id')) {
    db.exec("ALTER TABLE orders ADD COLUMN staff_id INTEGER REFERENCES staff(id) ON DELETE SET NULL");
  }
  if (!orderColumns.find(c => c.name === 'shift_id')) {
    db.exec("ALTER TABLE orders ADD COLUMN shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL");
  }
  if (!orderColumns.find(c => c.name === 'shift_order_id')) {
    db.exec("ALTER TABLE orders ADD COLUMN shift_order_id INTEGER DEFAULT 1");
  }

  // Seed initial data if empty
  const categoriesCount = db.prepare('SELECT COUNT(*) as count FROM categories').get() as { count: number };
  if (categoriesCount.count === 0) {
    const insertCategory = db.prepare('INSERT INTO categories (name) VALUES (?)');
    const coffeeId = insertCategory.run('Coffee').lastInsertRowid;
    const pastryId = insertCategory.run('Pastries').lastInsertRowid;

    const insertMenuItem = db.prepare('INSERT INTO menu_items (category_id, name, price, image_url) VALUES (?, ?, ?, ?)');
    insertMenuItem.run(coffeeId, 'Espresso', 2.50, 'https://picsum.photos/seed/espresso/200/200');
    insertMenuItem.run(coffeeId, 'Latte', 4.00, 'https://picsum.photos/seed/latte/200/200');
    insertMenuItem.run(coffeeId, 'Cappuccino', 4.50, 'https://picsum.photos/seed/cappuccino/200/200');
    insertMenuItem.run(pastryId, 'Croissant', 3.00, 'https://picsum.photos/seed/croissant/200/200');
    insertMenuItem.run(pastryId, 'Muffin', 3.50, 'https://picsum.photos/seed/muffin/200/200');

    const insertTable = db.prepare('INSERT INTO tables (name, status) VALUES (?, ?)');
    insertTable.run('Table 1', 'available');
    insertTable.run('Table 2', 'available');
    insertTable.run('Table 3', 'available');
    insertTable.run('Table 4', 'available');
    insertTable.run('Table 5', 'available');
    insertTable.run('Table 6', 'available');
  }

  const staffCount = db.prepare('SELECT COUNT(*) as count FROM staff').get() as { count: number };
  if (staffCount.count === 0) {
    const insertStaff = db.prepare('INSERT INTO staff (name, role, hourly_rate, pin) VALUES (?, ?, ?, ?)');
    insertStaff.run('Alice', 'Manager', 25.00, '1234');
    insertStaff.run('Bob', 'Barista', 18.00, '5678');
    insertStaff.run('Charlie', 'Barista', 18.00, '9012');
  }
}
