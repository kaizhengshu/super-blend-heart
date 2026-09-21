package com.storegoods_test.controller;

import com.storegoods_test.service.HotProductService;
import com.storegoods_test.service.ProductService;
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

@WebMvcTest(controllers = ProductController.class)
class ProductControllerHotTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private ProductService productService;

    @MockBean
    private HotProductService hotProductService;

    @Test
    void hotReturnsMergedRows() throws Exception {
        when(hotProductService.listHot(0)).thenReturn(rows());

        mockMvc.perform(get("/api/products/hot"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].productId").value(1))
                .andExpect(jsonPath("$[0].name").value("苹果手机"))
                .andExpect(jsonPath("$[0].quantity").value(88));
    }

    @Test
    void hotPassesLimitParam() throws Exception {
        when(hotProductService.listHot(2)).thenReturn(List.of());

        mockMvc.perform(get("/api/products/hot").param("limit", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    private static List<Map<String, Object>> rows() {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("productId", 1L);
        row.put("name", "苹果手机");
        row.put("quantity", 88);
        List<Map<String, Object>> list = new ArrayList<>();
        list.add(row);
        return list;
    }
}
