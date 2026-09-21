package com.storegoods_test.service;

import com.storegoods_test.client.MallstockClient;
import com.storegoods_test.entity.Product;
import com.storegoods_test.mapper.BrandMapper;
import com.storegoods_test.mapper.CategoryMapper;
import com.storegoods_test.mapper.ProductMapper;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@link ProductService#delete(Long)} 的行为测试。
 *
 * <p>锁住仓库约定「删除商品时删库存」：商品存在则删主数据并删下游库存；
 * 商品不存在则 404，且不触碰主数据与下游库存。
 * 下游库存是 storestock-test 的 HTTP 边界，故 mock {@link MallstockClient} 观察该副作用。
 */
class ProductServiceDeleteTest {

    private final ProductMapper productMapper = mock(ProductMapper.class);
    private final BrandMapper brandMapper = mock(BrandMapper.class);
    private final CategoryMapper categoryMapper = mock(CategoryMapper.class);
    private final MallstockClient mallstockClient = mock(MallstockClient.class);
    private final ProductService service =
            new ProductService(productMapper, brandMapper, categoryMapper, mallstockClient);

    @Test
    void deleteShouldRemoveProductAndItsStock() {
        when(productMapper.findById(1L)).thenReturn(product(1L, "可口可乐"));

        service.delete(1L);

        verify(productMapper).deleteById(1L);
        verify(mallstockClient).deleteStock(1L);
    }

    @Test
    void deleteShouldRejectMissingProduct() {
        when(productMapper.findById(9L)).thenReturn(null);

        ResponseStatusException ex =
                assertThrows(ResponseStatusException.class, () -> service.delete(9L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        verify(productMapper, never()).deleteById(anyLong());
        verifyNoInteractions(mallstockClient);
    }

    private static Product product(Long id, String name) {
        Product p = new Product();
        p.setId(id);
        p.setName(name);
        p.setBrandId(1L);
        p.setCategoryId(1L);
        p.setPrice(new BigDecimal("3.50"));
        p.setStatus("ON");
        return p;
    }
}
