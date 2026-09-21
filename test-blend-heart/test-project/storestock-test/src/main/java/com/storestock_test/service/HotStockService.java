package com.storestock_test.service;

import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class HotStockService {

    /** productId -> quantity，插入序即升序（模拟数据，不查库）。 */
    private static final Map<Long, Integer> HOT_STOCKS = new LinkedHashMap<>();

    static {
        HOT_STOCKS.put(1L, 88);
        HOT_STOCKS.put(2L, 156);
        HOT_STOCKS.put(3L, 42);
        HOT_STOCKS.put(4L, 230);
        HOT_STOCKS.put(5L, 17);
    }

    public List<Map<String, Object>> listHot(int limit) {
        int effective = (limit <= 0) ? HOT_STOCKS.size() : Math.min(limit, HOT_STOCKS.size());
        List<Map<String, Object>> result = new ArrayList<>(effective);
        int i = 0;
        for (Map.Entry<Long, Integer> entry : HOT_STOCKS.entrySet()) {
            if (i >= effective) {
                break;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("productId", entry.getKey());
            row.put("quantity", entry.getValue());
            result.add(row);
            i++;
        }
        return result;
    }
}
