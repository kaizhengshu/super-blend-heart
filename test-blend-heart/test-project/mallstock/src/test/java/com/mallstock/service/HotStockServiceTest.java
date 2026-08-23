package com.mallstock.service;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class HotStockServiceTest {

    private final HotStockService service = new HotStockService();

    @Test
    void shouldReturnAllWhenLimitZero() {
        List<Map<String, Object>> rows = service.listHot(0);
        assertEquals(5, rows.size());
        assertEquals(1L, rows.get(0).get("productId"));
        assertEquals(88, rows.get(0).get("quantity"));
        assertEquals(17, rows.get(4).get("quantity"));
    }

    @Test
    void shouldReturnAllWhenLimitNegative() {
        assertEquals(5, service.listHot(-1).size());
    }

    @Test
    void shouldReturnAllWhenLimitExceedsSize() {
        assertEquals(5, service.listHot(99).size());
    }

    @Test
    void shouldTrimToLimit() {
        List<Map<String, Object>> rows = service.listHot(2);
        assertEquals(2, rows.size());
        assertEquals(1L, rows.get(0).get("productId"));
        assertEquals(2L, rows.get(1).get("productId"));
    }

    @Test
    void shouldKeepAscendingProductIdOrder() {
        List<Map<String, Object>> rows = service.listHot(0);
        for (int i = 0; i < rows.size(); i++) {
            assertEquals(Long.valueOf(i + 1), rows.get(i).get("productId"));
        }
    }
}
