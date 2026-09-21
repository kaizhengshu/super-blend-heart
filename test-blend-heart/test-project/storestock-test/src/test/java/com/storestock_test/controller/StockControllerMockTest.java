package com.storestock_test.controller;

import com.storestock_test.service.HotStockService;
import com.storestock_test.service.MockStockService;
import com.storestock_test.service.StockService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Story 1.1：GET /api/stocks/mock 固定应答端点契约测试。
 * 覆盖 AC1（裸 JSON 契约）、AC2（幂等）、AC5（只读、无参数变体）。
 */
@WebMvcTest(controllers = StockController.class)
class StockControllerMockTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private StockService stockService;

    @MockBean
    private HotStockService hotStockService;

    @MockBean
    private MockStockService mockStockService;

    /** AC1：200 + 裸 JSON {"productId":1,"quantity":10}，数值类型非字符串。 */
    @Test
    void mockReturnsFixedBody() throws Exception {
        when(mockStockService.getMock()).thenReturn(fixedBody());

        mockMvc.perform(get("/api/stocks/mock"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(1))
                .andExpect(jsonPath("$.quantity").value(10));
    }

    /** AC2：任意次数重复调用应答完全一致。 */
    @Test
    void mockIsIdempotent() throws Exception {
        when(mockStockService.getMock()).thenReturn(fixedBody());

        MvcResult first = mockMvc.perform(get("/api/stocks/mock"))
                .andExpect(status().isOk())
                .andReturn();
        MvcResult second = mockMvc.perform(get("/api/stocks/mock"))
                .andExpect(status().isOk())
                .andReturn();

        assertThat(second.getResponse().getContentAsString())
                .isEqualTo(first.getResponse().getContentAsString());
        assertThat(first.getResponse().getContentAsString())
                .contains("\"productId\":1")
                .contains("\"quantity\":10");
    }

    /** AC5：仅提供 GET 映射；写方法一律 405。 */
    @Test
    void mockRejectsWriteMethods() throws Exception {
        mockMvc.perform(post("/api/stocks/mock")).andExpect(status().isMethodNotAllowed());
        mockMvc.perform(put("/api/stocks/mock/1")).andExpect(status().isMethodNotAllowed());
        mockMvc.perform(delete("/api/stocks/mock/1")).andExpect(status().isMethodNotAllowed());
    }

    /** AC5：GET 不接受查询参数变体——附加任意参数仍返回同一固定应答。 */
    @Test
    void mockIgnoresQueryParams() throws Exception {
        when(mockStockService.getMock()).thenReturn(fixedBody());

        mockMvc.perform(get("/api/stocks/mock").param("productId", "999").param("quantity", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(1))
                .andExpect(jsonPath("$.quantity").value(10));
    }

    /** 与 MockStockService 常量一致的应答体（键序 productId→quantity，值 1L/10）。 */
    private static Map<String, Object> fixedBody() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("productId", 1L);
        body.put("quantity", 10);
        return body;
    }
}
