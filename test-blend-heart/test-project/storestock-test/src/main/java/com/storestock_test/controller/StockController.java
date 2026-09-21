package com.storestock_test.controller;

import com.storestock_test.entity.Stock;
import com.storestock_test.service.HotStockService;
import com.storestock_test.service.MockStockService;
import com.storestock_test.service.StockService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import org.springframework.web.bind.annotation.RequestParam;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class StockController {

    private final StockService stockService;
    private final HotStockService hotStockService;
    private final MockStockService mockStockService;

    public StockController(StockService stockService, HotStockService hotStockService, MockStockService mockStockService) {
        this.stockService = stockService;
        this.hotStockService = hotStockService;
        this.mockStockService = mockStockService;
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "ok");
    }

    /** 低库存告警：quantity <= threshold（须在 /stocks/{id} 之前） */
    @GetMapping("/stocks/alerts")
    public List<Map<String, Object>> alerts(@RequestParam(defaultValue = "10") int threshold) {
        List<Stock> stocks = stockService.listLowStock(threshold);
        List<Map<String, Object>> result = new ArrayList<>(stocks.size());
        for (Stock stock : stocks) {
            result.add(toResponse(stock));
        }
        return result;
    }

    /** 链路测试接口：固定返回 bmad（须在 /stocks/{productId} 之前） */
    @GetMapping("/stocks/test")
    public String stockTest() {
        return "bmad";
    }

    /** 热门库存模拟接口：固定名单，不查库（须在 /stocks/{productId} 之前注册） */
    @GetMapping("/stocks/hot")
    public List<Map<String, Object>> hot(@RequestParam(defaultValue = "0") int limit) {
        return hotStockService.listHot(limit);
    }

    /** 固定库存测试接口：常量应答，不查库（须在 /stocks/{productId} 之前注册） */
    @GetMapping("/stocks/mock")
    public Map<String, Object> stockMock() {
        return mockStockService.getMock();
    }

    @GetMapping("/stocks/{productId}")
    public Map<String, Object> get(@PathVariable Long productId) {
        return toResponse(stockService.getByProductId(productId));
    }

    @PostMapping("/stocks")
    public Map<String, Object> create(@RequestBody Map<String, Object> body) {
        Long productId = toLong(body.get("productId"));
        Integer quantity = toInteger(body.get("quantity"));
        return toResponse(stockService.create(productId, quantity));
    }

    @PutMapping("/stocks/{productId}")
    public Map<String, Object> upsert(@PathVariable Long productId, @RequestBody Map<String, Object> body) {
        Integer quantity = toInteger(body.get("quantity"));
        return toResponse(stockService.upsert(productId, quantity));
    }

    @DeleteMapping("/stocks/{productId}")
    public Map<String, Object> delete(@PathVariable Long productId) {
        stockService.delete(productId);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("productId", productId);
        result.put("deleted", true);
        return result;
    }

    private static Map<String, Object> toResponse(Stock stock) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("productId", stock.getProductId());
        result.put("quantity", stock.getQuantity());
        return result;
    }

    private static Long toLong(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.longValue();
        }
        return Long.parseLong(value.toString());
    }

    private static Integer toInteger(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.intValue();
        }
        return Integer.parseInt(value.toString());
    }
}
