package com.storegoods_test.client;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Component
public class MallstockClient {

    private static final Logger log = LoggerFactory.getLogger(MallstockClient.class);

    private final RestClient storestockRestClient;

    public MallstockClient(@Qualifier("storestockRestClient") RestClient storestockRestClient) {
        this.storestockRestClient = storestockRestClient;
    }

    public Integer getQuantityBestEffort(Long productId) {
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = storestockRestClient.get()
                    .uri("/api/stocks/{productId}", productId)
                    .retrieve()
                    .body(Map.class);
            if (body == null || body.get("quantity") == null) {
                return null;
            }
            Object quantity = body.get("quantity");
            if (quantity instanceof Number number) {
                return number.intValue();
            }
            return Integer.parseInt(quantity.toString());
        } catch (RestClientException ex) {
            log.warn("storestock-test GET stock failed for productId={}: {}", productId, ex.getMessage());
            return null;
        }
    }

    /**
     * 拉取 quantity &lt;= threshold 的库存行；失败时返回空列表（best-effort）。
     */
    public List<Map<String, Object>> listLowStockAlertsBestEffort(int threshold) {
        try {
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> body = storestockRestClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .path("/api/stocks/alerts")
                            .queryParam("threshold", threshold)
                            .build())
                    .retrieve()
                    .body(List.class);
            if (body == null) {
                return Collections.emptyList();
            }
            List<Map<String, Object>> result = new ArrayList<>(body.size());
            for (Object row : body) {
                if (row instanceof Map<?, ?> map) {
                    Map<String, Object> copy = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> e : map.entrySet()) {
                        copy.put(String.valueOf(e.getKey()), e.getValue());
                    }
                    result.add(copy);
                }
            }
            return result;
        } catch (RestClientException ex) {
            log.warn("storestock-test GET low-stock alerts failed: {}", ex.getMessage());
            return Collections.emptyList();
        }
    }

    /**
     * 拉取热门库存模拟数据（storestock-test 不查库）；失败时返回空列表（best-effort）。
     */
    public List<Map<String, Object>> listHotStocksBestEffort(int limit) {
        try {
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> body = storestockRestClient.get()
                    .uri(uriBuilder -> uriBuilder
                            .path("/api/stocks/hot")
                            .queryParam("limit", limit)
                            .build())
                    .retrieve()
                    .body(List.class);
            if (body == null) {
                return Collections.emptyList();
            }
            List<Map<String, Object>> result = new ArrayList<>(body.size());
            for (Object row : body) {
                if (row instanceof Map<?, ?> map) {
                    Map<String, Object> copy = new LinkedHashMap<>();
                    for (Map.Entry<?, ?> e : map.entrySet()) {
                        copy.put(String.valueOf(e.getKey()), e.getValue());
                    }
                    result.add(copy);
                }
            }
            return result;
        } catch (RestClientException ex) {
            log.warn("storestock-test GET hot stocks failed: {}", ex.getMessage());
            return Collections.emptyList();
        }
    }

    /**
     * 调 storestock-test 链路测试接口；失败时返回 null（best-effort）。
     */
    public String getTestMessageBestEffort() {
        try {
            return storestockRestClient.get()
                    .uri("/api/stocks/test")
                    .retrieve()
                    .body(String.class);
        } catch (RestClientException ex) {
            log.warn("storestock-test GET test failed: {}", ex.getMessage());
            return null;
        }
    }

    public void createStock(Long productId, Integer quantity) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("productId", productId);
        payload.put("quantity", quantity != null ? quantity : 0);
        storestockRestClient.post()
                .uri("/api/stocks")
                .body(payload)
                .retrieve()
                .toBodilessEntity();
    }

    public void upsertStock(Long productId, Integer quantity) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("quantity", quantity);
        storestockRestClient.put()
                .uri("/api/stocks/{productId}", productId)
                .body(payload)
                .retrieve()
                .toBodilessEntity();
    }

    public void deleteStock(Long productId) {
        try {
            storestockRestClient.delete()
                    .uri("/api/stocks/{productId}", productId)
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException ex) {
            log.warn("storestock-test DELETE stock failed for productId={}: {}", productId, ex.getMessage());
        }
    }
}
