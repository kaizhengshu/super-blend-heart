package com.storegoods_test.controller;

import com.storegoods_test.entity.Brand;
import com.storegoods_test.service.BrandService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/brands")
public class BrandController {

    private final BrandService brandService;

    public BrandController(BrandService brandService) {
        this.brandService = brandService;
    }

    @GetMapping
    public List<Map<String, Object>> list() {
        return brandService.list().stream().map(this::toMap).collect(Collectors.toList());
    }

    private Map<String, Object> toMap(Brand brand) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", brand.getId());
        map.put("name", brand.getName());
        return map;
    }
}
