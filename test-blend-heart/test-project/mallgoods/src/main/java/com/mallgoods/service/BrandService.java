package com.mallgoods.service;

import com.mallgoods.entity.Brand;
import com.mallgoods.mapper.BrandMapper;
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
