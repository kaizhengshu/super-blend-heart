package com.storegoods_test.controller;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.web.servlet.MockMvc;

import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@link TestEchoController} 的 Web 切片测试：GET /api/echo。
 * 接口无状态，不依赖数据库与下游服务（对应设计文档 2026-08-21-测试接口1-design.md）。
 */
@WebMvcTest(TestEchoController.class)
class TestEchoControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void echoShouldReturnProvidedMessage() throws Exception {
        mockMvc.perform(get("/api/echo").param("msg", "hi"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.echo").value("hi"))
                .andExpect(jsonPath("$.time").isNotEmpty());
    }

    @Test
    void echoShouldUseDefaultWhenMsgMissing() throws Exception {
        mockMvc.perform(get("/api/echo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.echo").value("pong"))
                .andExpect(jsonPath("$.time").isNotEmpty());
    }

    @Test
    void echoShouldUseDefaultWhenMsgEmpty() throws Exception {
        mockMvc.perform(get("/api/echo").param("msg", ""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.echo").value("pong"));
    }

    @Test
    void echoShouldUseDefaultWhenMsgBlank() throws Exception {
        mockMvc.perform(get("/api/echo").param("msg", "   "))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.echo").value("pong"));
    }

    @Test
    void timeShouldBeIsoInstantFormat() throws Exception {
        mockMvc.perform(get("/api/echo").param("msg", "x"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.time",
                        matchesPattern("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z")));
    }
}
