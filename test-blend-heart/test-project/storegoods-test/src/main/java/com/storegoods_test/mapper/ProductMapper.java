package com.storegoods_test.mapper;

import com.storegoods_test.entity.Product;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface ProductMapper {

    @Select("""
            SELECT id, name, brand_id, category_id, price, status, created_at, updated_at
            FROM product
            ORDER BY id
            """)
    List<Product> findAll();

    @Select("""
            SELECT id, name, brand_id, category_id, price, status, created_at, updated_at
            FROM product
            WHERE id = #{id}
            """)
    Product findById(Long id);

    @Select("""
            SELECT id, name, brand_id, category_id, price, status, created_at, updated_at
            FROM product
            WHERE name LIKE CONCAT('%', #{keyword}, '%')
            ORDER BY id
            """)
    List<Product> searchByName(String keyword);

    @Insert("""
            INSERT INTO product (name, brand_id, category_id, price, status)
            VALUES (#{name}, #{brandId}, #{categoryId}, #{price}, #{status})
            """)
    @Options(useGeneratedKeys = true, keyProperty = "id")
    int insert(Product product);

    @Update("""
            UPDATE product
            SET name = #{name},
                brand_id = #{brandId},
                category_id = #{categoryId},
                price = #{price},
                status = #{status}
            WHERE id = #{id}
            """)
    int update(Product product);

    @Delete("DELETE FROM product WHERE id = #{id}")
    int deleteById(Long id);
}
