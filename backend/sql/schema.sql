CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  price NUMERIC(10,2) NOT NULL CHECK (price > 0),
  stock INTEGER NOT NULL DEFAULT 100 CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  customer_name TEXT NOT NULL,
  item_id INTEGER NOT NULL REFERENCES items(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  total NUMERIC(12,2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','COMPLETED','FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO items (id, name, price, stock) VALUES
  (1, 'Mechanical Keyboard', 2499.00, 30),
  (2, 'Wireless Mouse', 899.00, 50),
  (3, 'USB-C Hub', 1599.00, 20)
ON CONFLICT (id) DO NOTHING;
SELECT setval(pg_get_serial_sequence('items','id'), GREATEST((SELECT MAX(id) FROM items), 1));
