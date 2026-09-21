package com.storegoods_test.mapper;

import com.storegoods_test.entity.Brand;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface BrandMapper {

    @Select("SELECT id, name, created_at FROM brand ORDER BY id")
    List<Brand> findAll();

    @Select("SELECT id, name, created_at FROM brand WHERE id = #{id}")
    Brand findById(Long id);
}
