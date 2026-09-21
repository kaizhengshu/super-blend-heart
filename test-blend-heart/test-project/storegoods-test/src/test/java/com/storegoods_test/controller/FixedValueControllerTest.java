package com.storegoods_test.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@link FixedValueController} 的 Web 切片测试：GET /api/test/88。
 * 接口无状态，不依赖数据库与下游服务（对应设计文档 2026-08-24-测试skill-design.md）。
 */
@WebMvcTest(FixedValueController.class)
class FixedValueControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void fixedValueShouldReturnBare88() throws Exception {
        mockMvc.perform(get("/api/test/88"))
                .andExpect(status().isOk())
                .andExpect(content().string("88"));
    }

    @Test
    void fixedValueShouldReturnJsonContentType() throws Exception {
        mockMvc.perform(get("/api/test/88"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON));
    }
}
