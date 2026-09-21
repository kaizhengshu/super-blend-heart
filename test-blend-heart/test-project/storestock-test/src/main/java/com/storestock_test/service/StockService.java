package com.storestock_test.service;

import com.storestock_test.entity.Stock;
import com.storestock_test.mapper.StockMapper;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Service
public class StockService {

    private final StockMapper stockMapper;

    public StockService(StockMapper stockMapper) {
        this.stockMapper = stockMapper;
    }

    public Stock getByProductId(Long productId) {
        Stock stock = stockMapper.findByProductId(productId);
        if (stock == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "stock not found for productId=" + productId);
        }
        return stock;
    }

    public Stock create(Long productId, Integer quantity) {
        if (productId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "productId is required");
        }
        if (quantity == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "quantity is required");
        }
        if (quantity < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "quantity must be >= 0");
        }
        Stock existing = stockMapper.findByProductId(productId);
        if (existing != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "stock already exists for productId=" + productId);
        }
        Stock stock = new Stock(productId, quantity);
        stockMapper.insert(stock);
        return stockMapper.findByProductId(productId);
    }

    public Stock upsert(Long productId, Integer quantity) {
        if (quantity == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "quantity is required");
        }
        if (quantity < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "quantity must be >= 0");
        }
        stockMapper.upsert(productId, quantity);
        return stockMapper.findByProductId(productId);
    }

    public void delete(Long productId) {
        int rows = stockMapper.deleteByProductId(productId);
        if (rows == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "stock not found for productId=" + productId);
        }
    }

    public List<Stock> listLowStock(int threshold) {
        if (threshold < 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "threshold must be >= 0");
        }
        return stockMapper.findByQuantityAtMost(threshold);
    }
}
