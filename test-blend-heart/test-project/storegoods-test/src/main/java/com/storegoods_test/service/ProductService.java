package com.storegoods_test.service;

import com.storegoods_test.client.MallstockClient;
import com.storegoods_test.entity.Brand;
import com.storegoods_test.entity.Category;
import com.storegoods_test.entity.Product;
import com.storegoods_test.mapper.BrandMapper;
import com.storegoods_test.mapper.CategoryMapper;
import com.storegoods_test.mapper.ProductMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class ProductService {

    private final ProductMapper productMapper;
    private final BrandMapper brandMapper;
    private final CategoryMapper categoryMapper;
    private final MallstockClient mallstockClient;

    public ProductService(ProductMapper productMapper,
                          BrandMapper brandMapper,
                          CategoryMapper categoryMapper,
                          MallstockClient mallstockClient) {
        this.productMapper = productMapper;
        this.brandMapper = brandMapper;
        this.categoryMapper = categoryMapper;
        this.mallstockClient = mallstockClient;
    }

    public List<Map<String, Object>> list() {
        List<Product> products = productMapper.findAll();
        List<Map<String, Object>> result = new ArrayList<>(products.size());
        for (Product product : products) {
            Integer quantity = mallstockClient.getQuantityBestEffort(product.getId());
            result.add(toResponse(product, quantity));
        }
        return result;
    }

    /**
     * 名称关键字模糊搜索：过滤下推数据库，响应与 list() 同构（含 best-effort quantity）。
     */
    public List<Map<String, Object>> search(String keyword) {
        String kw = optionalString(keyword, null);
        if (kw == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "keyword is required");
        }
        List<Product> products = productMapper.searchByName(kw);
        List<Map<String, Object>> result = new ArrayList<>(products.size());
        for (Product product : products) {
            Integer quantity = mallstockClient.getQuantityBestEffort(product.getId());
            result.add(toResponse(product, quantity));
        }
        return result;
    }

    /**
     * 低库存商品：storestock-test /api/stocks/alerts → 关联本仓商品主数据。
     */
    public List<Map<String, Object>> listLowStock(int threshold) {
        if (threshold < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "threshold must be >= 0");
        }
        List<Map<String, Object>> alerts = mallstockClient.listLowStockAlertsBestEffort(threshold);
        List<Map<String, Object>> result = new ArrayList<>();
        for (Map<String, Object> alert : alerts) {
            Long productId = optionalLong(alert.get("productId"));
            if (productId == null) {
                continue;
            }
            Product product = productMapper.findById(productId);
            if (product == null) {
                continue;
            }
            Integer quantity = optionalInteger(alert.get("quantity"));
            result.add(toResponse(product, quantity));
        }
        return result;
    }

    public Map<String, Object> get(Long id) {
        Product product = requireProduct(id);
            Integer quantity = mallstockClient.getQuantityBestEffort(product.getId());
        return toResponse(product, quantity);
    }

    public Map<String, Object> create(Map<String, Object> body) {
        String name = requiredString(body.get("name"), "name");
        Long brandId = requiredLong(body.get("brandId"), "brandId");
        Long categoryId = requiredLong(body.get("categoryId"), "categoryId");
        BigDecimal price = requiredDecimal(body.get("price"), "price");
        String status = optionalString(body.get("status"), "ON");
        Integer initialQty = optionalInteger(body.get("initialQty"));

        requireBrand(brandId);
        requireCategory(categoryId);

        Product product = new Product();
        product.setName(name);
        product.setBrandId(brandId);
        product.setCategoryId(categoryId);
        product.setPrice(price);
        product.setStatus(status);
        productMapper.insert(product);

        try {
            mallstockClient.createStock(product.getId(), initialQty != null ? initialQty : 0);
        } catch (RestClientException ex) {
            productMapper.deleteById(product.getId());
            throw new ResponseStatusException(
                    HttpStatus.BAD_GATEWAY,
                    "failed to create stock in storestock-test: " + ex.getMessage());
        }

        Integer quantity = mallstockClient.getQuantityBestEffort(product.getId());
        return toResponse(productMapper.findById(product.getId()), quantity);
    }

    public Map<String, Object> update(Long id, Map<String, Object> body) {
        Product product = requireProduct(id);

        if (body.containsKey("name")) {
            product.setName(requiredString(body.get("name"), "name"));
        }
        if (body.containsKey("brandId")) {
            Long brandId = requiredLong(body.get("brandId"), "brandId");
            requireBrand(brandId);
            product.setBrandId(brandId);
        }
        if (body.containsKey("categoryId")) {
            Long categoryId = requiredLong(body.get("categoryId"), "categoryId");
            requireCategory(categoryId);
            product.setCategoryId(categoryId);
        }
        if (body.containsKey("price")) {
            product.setPrice(requiredDecimal(body.get("price"), "price"));
        }
        if (body.containsKey("status")) {
            product.setStatus(requiredString(body.get("status"), "status"));
        }

        productMapper.update(product);

        Integer quantity = optionalInteger(body.get("quantity"));
        if (quantity == null) {
            quantity = optionalInteger(body.get("initialQty"));
        }
        if (quantity != null) {
            try {
                mallstockClient.upsertStock(id, quantity);
            } catch (RestClientException ex) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_GATEWAY,
                        "failed to update stock in storestock-test: " + ex.getMessage());
            }
        }

        Integer enrichedQty = mallstockClient.getQuantityBestEffort(id);
        return toResponse(productMapper.findById(id), enrichedQty);
    }

    public void delete(Long id) {
        requireProduct(id);
        productMapper.deleteById(id);
        mallstockClient.deleteStock(id);
    }

    private Product requireProduct(Long id) {
        Product product = productMapper.findById(id);
        if (product == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "product not found: " + id);
        }
        return product;
    }

    private void requireBrand(Long brandId) {
        Brand brand = brandMapper.findById(brandId);
        if (brand == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "brand not found: " + brandId);
        }
    }

    private void requireCategory(Long categoryId) {
        Category category = categoryMapper.findById(categoryId);
        if (category == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "category not found: " + categoryId);
        }
    }

    private static Map<String, Object> toResponse(Product product, Integer quantity) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", product.getId());
        map.put("name", product.getName());
        map.put("brandId", product.getBrandId());
        map.put("categoryId", product.getCategoryId());
        map.put("price", product.getPrice());
        map.put("status", product.getStatus());
        map.put("quantity", quantity);
        map.put("createdAt", product.getCreatedAt());
        map.put("updatedAt", product.getUpdatedAt());
        return map;
    }

    private static String requiredString(Object value, String field) {
        if (value == null || value.toString().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
        }
        return value.toString().trim();
    }

    private static String optionalString(Object value, String defaultValue) {
        if (value == null || value.toString().isBlank()) {
            return defaultValue;
        }
        return value.toString().trim();
    }

    private static Long requiredLong(Object value, String field) {
        Long parsed = optionalLong(value);
        if (parsed == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
        }
        return parsed;
    }

    private static Long optionalLong(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.longValue();
        }
        String text = value.toString().trim();
        if (text.isEmpty()) {
            return null;
        }
        return Long.parseLong(text);
    }

    private static Integer optionalInteger(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof Number number) {
            return number.intValue();
        }
        String text = value.toString().trim();
        if (text.isEmpty()) {
            return null;
        }
        return Integer.parseInt(text);
    }

    private static BigDecimal requiredDecimal(Object value, String field) {
        if (value == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is required");
        }
        try {
            if (value instanceof BigDecimal decimal) {
                return decimal;
            }
            if (value instanceof Number number) {
                return BigDecimal.valueOf(number.doubleValue());
            }
            return new BigDecimal(value.toString().trim());
        } catch (NumberFormatException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, field + " is invalid");
        }
    }
}
