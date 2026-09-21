package com.storegoods_test.service;

import com.storegoods_test.client.MallstockClient;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
public class HotProductService {

    /** productId -> name，插入序即升序（与 storestock-test 热门名单对齐）。 */
    private static final Map<Long, String> HOT_PRODUCTS = new LinkedHashMap<>();

    static {
        HOT_PRODUCTS.put(1L, "苹果手机");
        HOT_PRODUCTS.put(2L, "无线耳机");
        HOT_PRODUCTS.put(3L, "机械键盘");
        HOT_PRODUCTS.put(4L, "智能手表");
        HOT_PRODUCTS.put(5L, "蓝牙音箱");
    }

    private final MallstockClient mallstockClient;

    public HotProductService(MallstockClient mallstockClient) {
        this.mallstockClient = mallstockClient;
    }

    public List<Map<String, Object>> listHot(int limit) {
        int effective = (limit <= 0) ? HOT_PRODUCTS.size() : Math.min(limit, HOT_PRODUCTS.size());
        List<Map<String, Object>> stocks = mallstockClient.listHotStocksBestEffort(effective);

        Map<Long, Integer> quantityById = new HashMap<>();
        for (Map<String, Object> stock : stocks) {
            Object productId = stock.get("productId");
            Object quantity = stock.get("quantity");
            if (productId instanceof Number number) {
                quantityById.put(number.longValue(), quantity == null ? null : ((Number) quantity).intValue());
            }
        }

        List<Map<String, Object>> result = new ArrayList<>(effective);
        int i = 0;
        for (Map.Entry<Long, String> entry : HOT_PRODUCTS.entrySet()) {
            if (i >= effective) {
                break;
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("productId", entry.getKey());
            row.put("name", entry.getValue());
            row.put("quantity", quantityById.get(entry.getKey()));
            result.add(row);
            i++;
        }
        return result;
    }
}
