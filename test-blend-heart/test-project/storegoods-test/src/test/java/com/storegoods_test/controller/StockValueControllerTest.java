package com.storegoods_test.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@link StockValueController} 的 Web 切片测试：GET /api/test/stock。
 * 接口无状态，不依赖数据库与下游服务（对应实施计划 2026-08-24-库存10测试接口.md）。
 */
@WebMvcTest(StockValueController.class)
class StockValueControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void stockShouldReturnFixedJson() throws Exception {
        mockMvc.perform(get("/api/test/stock"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.status").value("ok"))
                .andExpect(jsonPath("$.stock").value(10));
    }
}
