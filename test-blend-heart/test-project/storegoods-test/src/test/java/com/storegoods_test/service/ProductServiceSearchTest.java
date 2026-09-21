package com.storegoods_test.service;

import com.storegoods_test.client.MallstockClient;
import com.storegoods_test.entity.Product;
import com.storegoods_test.mapper.BrandMapper;
import com.storegoods_test.mapper.CategoryMapper;
import com.storegoods_test.mapper.ProductMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ProductServiceSearchTest {

    private final ProductMapper productMapper = mock(ProductMapper.class);
    private final BrandMapper brandMapper = mock(BrandMapper.class);
    private final CategoryMapper categoryMapper = mock(CategoryMapper.class);
    private final MallstockClient mallstockClient = mock(MallstockClient.class);
    private final ProductService service =
            new ProductService(productMapper, brandMapper, categoryMapper, mallstockClient);

    @Test
    void shouldRejectBlankKeyword() {
        ResponseStatusException ex =
                assertThrows(ResponseStatusException.class, () -> service.search("   "));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void shouldReturnMatchesWithEnrichedQuantity() {
        when(productMapper.searchByName("可乐"))
                .thenReturn(List.of(product(1L, "可口可乐"), product(2L, "百事可乐")));
        when(mallstockClient.getQuantityBestEffort(1L)).thenReturn(12);
        when(mallstockClient.getQuantityBestEffort(2L)).thenReturn(null);

        List<Map<String, Object>> rows = service.search("可乐");

        assertEquals(2, rows.size());
        assertEquals("可口可乐", rows.get(0).get("name"));
        assertEquals(12, rows.get(0).get("quantity"));
        assertEquals("百事可乐", rows.get(1).get("name"));
        assertNull(rows.get(1).get("quantity"));
    }

    @Test
    void shouldTrimKeywordBeforeQuery() {
        when(productMapper.searchByName("可乐")).thenReturn(List.of());

        assertTrue(service.search("  可乐  ").isEmpty());
    }

    @Test
    void shouldReturnEmptyWhenNoMatch() {
        when(productMapper.searchByName("不存在")).thenReturn(List.of());

        assertTrue(service.search("不存在").isEmpty());
    }

    private static Product product(Long id, String name) {
        Product p = new Product();
        p.setId(id);
        p.setName(name);
        p.setBrandId(1L);
        p.setCategoryId(1L);
        p.setPrice(new BigDecimal("3.50"));
        p.setStatus("ON");
        return p;
    }
}
