package com.storegoods_test.service;

import com.storegoods_test.client.MallstockClient;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class HotProductServiceTest {

    @Test
    void shouldMergeNameAndQuantity() {
        MallstockClient client = mock(MallstockClient.class);
        when(client.listHotStocksBestEffort(5)).thenReturn(List.of(row(1L, 88), row(2L, 156)));

        HotProductService service = new HotProductService(client);
        List<Map<String, Object>> rows = service.listHot(0);

        assertEquals(5, rows.size());
        assertEquals("苹果手机", rows.get(0).get("name"));
        assertEquals(88, rows.get(0).get("quantity"));
        assertEquals("无线耳机", rows.get(1).get("name"));
        assertEquals(156, rows.get(1).get("quantity"));
    }

    @Test
    void shouldKeepNameAndNullQuantityWhenClientReturnsEmpty() {
        MallstockClient client = mock(MallstockClient.class);
        when(client.listHotStocksBestEffort(5)).thenReturn(List.of());

        HotProductService service = new HotProductService(client);
        List<Map<String, Object>> rows = service.listHot(0);

        assertEquals(5, rows.size());
        assertEquals("苹果手机", rows.get(0).get("name"));
        assertNull(rows.get(0).get("quantity"));
    }

    @Test
    void shouldTrimByLimit() {
        MallstockClient client = mock(MallstockClient.class);
        when(client.listHotStocksBestEffort(2)).thenReturn(List.of());

        HotProductService service = new HotProductService(client);
        assertEquals(2, service.listHot(2).size());
    }

    private static Map<String, Object> row(Long productId, Integer quantity) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("productId", productId);
        map.put("quantity", quantity);
        return map;
    }
}
