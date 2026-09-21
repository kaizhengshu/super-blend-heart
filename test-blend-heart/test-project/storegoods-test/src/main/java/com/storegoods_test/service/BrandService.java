package com.storegoods_test.service;

import com.storegoods_test.entity.Brand;
import com.storegoods_test.mapper.BrandMapper;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class BrandService {

    private final BrandMapper brandMapper;

    public BrandService(BrandMapper brandMapper) {
        this.brandMapper = brandMapper;
    }

    public List<Brand> list() {
        return brandMapper.findAll();
    }
}
