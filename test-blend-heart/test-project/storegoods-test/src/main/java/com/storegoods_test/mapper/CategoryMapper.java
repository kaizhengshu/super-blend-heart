package com.storegoods_test.mapper;

import com.storegoods_test.entity.Category;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface CategoryMapper {

    @Select("SELECT id, name, created_at FROM category ORDER BY id")
    List<Category> findAll();

    @Select("SELECT id, name, created_at FROM category WHERE id = #{id}")
    Category findById(Long id);
}
