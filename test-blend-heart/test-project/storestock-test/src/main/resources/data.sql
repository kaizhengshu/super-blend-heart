-- 与 storegoods-test 演示商品 ID 对齐：1/2 低库存，3 充足
INSERT INTO stock (product_id, quantity) VALUES (1, 3)
ON DUPLICATE KEY UPDATE quantity = VALUES(quantity);

INSERT INTO stock (product_id, quantity) VALUES (2, 8)
ON DUPLICATE KEY UPDATE quantity = VALUES(quantity);

INSERT INTO stock (product_id, quantity) VALUES (3, 100)
ON DUPLICATE KEY UPDATE quantity = VALUES(quantity);
