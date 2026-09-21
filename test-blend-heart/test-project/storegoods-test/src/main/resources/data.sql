INSERT INTO brand (id, name) VALUES (1, 'Acme')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO brand (id, name) VALUES (2, 'Northwind')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO category (id, name) VALUES (1, 'Electronics')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO category (id, name) VALUES (2, 'Home')
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- 演示用商品（库存见 storestock-test data.sql，ID 对齐）
INSERT INTO product (id, name, brand_id, category_id, price, status) VALUES
(1, '演示·低库存耳机', 1, 1, 199.00, 'ON'),
(2, '演示·低库存水杯', 2, 2, 39.90, 'ON'),
(3, '演示·充足库存键盘', 1, 1, 299.00, 'ON')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  brand_id = VALUES(brand_id),
  category_id = VALUES(category_id),
  price = VALUES(price),
  status = VALUES(status);
