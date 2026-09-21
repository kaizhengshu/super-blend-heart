package com.storegoods_test.controller;

import com.storegoods_test.service.HotProductService;
import com.storegoods_test.service.ProductService;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import org.springframework.web.bind.annotation.RequestParam;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/products")
public class ProductController {

    private final ProductService productService;
    private final HotProductService hotProductService;

    public ProductController(ProductService productService, HotProductService hotProductService) {
        this.productService = productService;
        this.hotProductService = hotProductService;
    }

    @GetMapping
    public List<Map<String, Object>> list() {
        return productService.list();
    }

    /** 低库存列表（须在 /{id} 之前注册） */
    @GetMapping("/low-stock")
    public List<Map<String, Object>> lowStock(@RequestParam(defaultValue = "10") int threshold) {
        return productService.listLowStock(threshold);
    }

    /** 热门商品库存（模拟，不查库）：storestock-test 取量 + 本地富化 name（须在 /{id} 之前注册） */
    @GetMapping("/hot")
    public List<Map<String, Object>> hot(@RequestParam(defaultValue = "0") int limit) {
        return hotProductService.listHot(limit);
    }

    /** 名称关键字搜索（须在 /{id} 之前注册） */
    @GetMapping("/search")
    public List<Map<String, Object>> search(@RequestParam(defaultValue = "") String keyword) {
        return productService.search(keyword);
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable Long id) {
        return productService.get(id);
    }

    @PostMapping
    public Map<String, Object> create(@RequestBody Map<String, Object> body) {
        return productService.create(body);
    }

    @PutMapping("/{id}")
    public Map<String, Object> update(@PathVariable Long id, @RequestBody Map<String, Object> body) {
        return productService.update(id, body);
    }

    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable Long id) {
        productService.delete(id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("id", id);
        result.put("deleted", true);
        return result;
    }
}
