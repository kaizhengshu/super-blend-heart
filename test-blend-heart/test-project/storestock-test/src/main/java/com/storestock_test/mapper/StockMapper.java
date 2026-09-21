package com.storestock_test.mapper;

import com.storestock_test.entity.Stock;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.util.List;

@Mapper
public interface StockMapper {

    @Select("SELECT id, product_id, quantity, updated_at FROM stock WHERE product_id = #{productId}")
    Stock findByProductId(@Param("productId") Long productId);

    @Insert("INSERT INTO stock (product_id, quantity) VALUES (#{productId}, #{quantity})")
    @Options(useGeneratedKeys = true, keyProperty = "id")
    int insert(Stock stock);

    @Update("UPDATE stock SET quantity = #{quantity} WHERE product_id = #{productId}")
    int updateQuantity(@Param("productId") Long productId, @Param("quantity") Integer quantity);

    @Insert("""
            INSERT INTO stock (product_id, quantity) VALUES (#{productId}, #{quantity})
            ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)
            """)
    int upsert(@Param("productId") Long productId, @Param("quantity") Integer quantity);

    @Delete("DELETE FROM stock WHERE product_id = #{productId}")
    int deleteByProductId(@Param("productId") Long productId);

    @Select("""
            SELECT id, product_id, quantity, updated_at
            FROM stock
            WHERE quantity <= #{threshold}
            ORDER BY quantity ASC, product_id ASC
            """)
    List<Stock> findByQuantityAtMost(@Param("threshold") int threshold);
}
