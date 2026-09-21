package com.storegoods_test.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 无状态测试接口：GET /api/test/stock 固定返回 {"status":"ok","stock":10}。
 * 不依赖数据库与下游服务（对应实施计划 2026-08-24-库存10测试接口.md）。
 */
@RestController
public class StockValueController {

    /** 固定库存值。 */
    private static final int STOCK = 10;

    @GetMapping("/api/test/stock")
    public Map<String, Object> stock() {
        return Map.of("status", "ok", "stock", STOCK);
    }
}
