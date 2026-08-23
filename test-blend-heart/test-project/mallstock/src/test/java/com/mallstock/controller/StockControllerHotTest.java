package com.mallstock.controller;

import com.mallstock.service.HotStockService;
import com.mallstock.service.StockService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = StockController.class)
class StockControllerHotTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private StockService stockService;

    @MockBean
    private HotStockService hotStockService;

    @Test
    void hotReturnsQuantityRows() throws Exception {
        when(hotStockService.listHot(0)).thenReturn(rows(1L, 88));

        mockMvc.perform(get("/api/stocks/hot"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].productId").value(1))
                .andExpect(jsonPath("$[0].quantity").value(88));
    }

    @Test
    void hotPassesLimitParam() throws Exception {
        when(hotStockService.listHot(2)).thenReturn(List.of());

        mockMvc.perform(get("/api/stocks/hot").param("limit", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    private static List<Map<String, Object>> rows(Long productId, Integer quantity) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("productId", productId);
        row.put("quantity", quantity);
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(row);
        return list;
    }
}
