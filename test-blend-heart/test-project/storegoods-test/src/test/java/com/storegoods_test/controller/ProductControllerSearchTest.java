package com.storegoods_test.controller;

import com.storegoods_test.service.HotProductService;
import com.storegoods_test.service.ProductService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = ProductController.class)
class ProductControllerSearchTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private ProductService productService;

    @MockBean
    private HotProductService hotProductService;

    @Test
    void searchReturnsRows() throws Exception {
        when(productService.search("可乐")).thenReturn(List.of(row(1L, "可口可乐", 12)));

        mockMvc.perform(get("/api/products/search").param("keyword", "可乐"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("可口可乐"))
                .andExpect(jsonPath("$[0].quantity").value(12));
    }

    @Test
    void searchRejectsBlankKeyword() throws Exception {
        when(productService.search(""))
                .thenThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST, "keyword is required"));

        mockMvc.perform(get("/api/products/search"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void searchRouteIsNotShadowedByPathVariable() throws Exception {
        when(productService.search("search")).thenReturn(List.of());

        mockMvc.perform(get("/api/products/search").param("keyword", "search"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
    }

    private static Map<String, Object> row(Long id, String name, Integer quantity) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", id);
        map.put("name", name);
        map.put("quantity", quantity);
        return map;
    }
}
