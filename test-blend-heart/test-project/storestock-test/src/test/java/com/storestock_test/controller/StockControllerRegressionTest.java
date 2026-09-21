package com.storestock_test.controller;

import com.storestock_test.entity.Stock;
import com.storestock_test.service.HotStockService;
import com.storestock_test.service.MockStockService;
import com.storestock_test.service.StockService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = StockController.class)
class StockControllerRegressionTest {

    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private StockService stockService;

    @MockBean
    private HotStockService hotStockService;

    @MockBean
    private MockStockService mockStockService;

    /** AC1：存量链路测试端点契约不变——mock 端点合入后仍返回字符串 bmad。 */
    @Test
    void testStillReturnsBmad() throws Exception {
        mockMvc.perform(get("/api/stocks/test"))
                .andExpect(status().isOk())
                .andExpect(content().string("bmad"));
    }

    /** AC2：hot 端点 web 契约不变——limit=0 返回全部 5 行（JSON 形状与行数；名单真实语义由 HotStockServiceTest 承接）。 */
    @Test
    void hotStillReturnsFiveRows() throws Exception {
        when(hotStockService.listHot(0)).thenReturn(hotRows());

        mockMvc.perform(get("/api/stocks/hot").param("limit", "0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(5))
                .andExpect(jsonPath("$[0].productId").value(1))
                .andExpect(jsonPath("$[0].quantity").value(88))
                .andExpect(jsonPath("$[4].productId").value(5))
                .andExpect(jsonPath("$[4].quantity").value(17));
    }

    /** AC3：路由消歧——mock 命中 mock 端点而非被 {productId} 通配误捕（以 service 调用证据验证路由归属）。 */
    @Test
    void mockNotCapturedByWildcard() throws Exception {
        when(mockStockService.getMock()).thenReturn(mockBody());

        mockMvc.perform(get("/api/stocks/mock"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(1))
                .andExpect(jsonPath("$.quantity").value(10));

        verify(stockService, never()).getByProductId(any());
    }

    /** AC3：{productId} 对有效 ID 的行为保持不变。 */
    @Test
    void wildcardBehaviorUnchanged() throws Exception {
        when(stockService.getByProductId(9L)).thenReturn(new Stock(9L, 66));

        mockMvc.perform(get("/api/stocks/9"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(9))
                .andExpect(jsonPath("$.quantity").value(66));
    }

    /** 5 行固定热门名单，键序 productId→quantity，值与 HotStockService.HOT_STOCKS 一致。 */
    private static List<Map<String, Object>> hotRows() {
        long[] ids = {1L, 2L, 3L, 4L, 5L};
        int[] quantities = {88, 156, 42, 230, 17};
        List<Map<String, Object>> rows = new ArrayList<>(ids.length);
        for (int i = 0; i < ids.length; i++) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("productId", ids[i]);
            row.put("quantity", quantities[i]);
            rows.add(row);
        }
        return rows;
    }

    /** 键序与值类型对齐既有 toResponse 结构（productId Long / quantity Integer）。 */
    private static Map<String, Object> mockBody() {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("productId", 1L);
        body.put("quantity", 10);
        return body;
    }
}
