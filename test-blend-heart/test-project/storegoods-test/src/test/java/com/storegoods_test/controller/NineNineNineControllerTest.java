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
 * {@link NineNineNineController} 的 Web 切片测试：GET /api/test/999。
 * 接口无状态，不依赖数据库与下游服务。
 */
@WebMvcTest(NineNineNineController.class)
class NineNineNineControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void fixed999ShouldReturnBare999() throws Exception {
        mockMvc.perform(get("/api/test/999"))
                .andExpect(status().isOk())
                .andExpect(content().string("999"));
    }

    @Test
    void fixed999ShouldReturnJsonContentType() throws Exception {
        mockMvc.perform(get("/api/test/999"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON));
    }
}
