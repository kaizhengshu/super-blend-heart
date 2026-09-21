package com.storestock_test.service;

import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class MockStockService {

    /** 固定应答体：键序 productId -> quantity，值类型对齐 StockController#toResponse（模拟数据，不查库）。 */
    private static final Map<String, Object> MOCK_STOCK = new LinkedHashMap<>();

    static {
        MOCK_STOCK.put("productId", 1L);
        MOCK_STOCK.put("quantity", 10);
    }

    public Map<String, Object> getMock() {
        return MOCK_STOCK;
    }
}
