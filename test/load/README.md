# MoneyHunter K6 Load Test Suite

Thư mục chứa các kịch bản load test cho MoneyHunter API theo yêu cầu từ tài liệu `MoneyHunter_Yeu_cau_va_Bao_cao_test_tai.docx`.

## Cấu trúc file

```
test/load/
├── config.js           # Cấu hình chung (base URL, thresholds)
├── thresholds.js       # Định nghĩa các ngưỡng hiệu năng
├── support.js          # Hàm hỗ trợ API (healthCheck, spin, trigger...)
├── tc-01-baseline.js   # Test cơ sở (50 CCU, 10 phút)
├── tc-02-load.js       # Load test (200 → 2000 CCU)
├── tc-03-stress.js     # Stress test (1000 → 8000 CCU)
├── tc-04a-spike.js     # Spike test (500 → 4000 CCU đột ngột)
├── tc-04b-happy-hour.js # Happy Hour test (8500 users, 1000 TPS)
├── tc-05-soak.js       # Soak test (1500 CCU trong 4-8 giờ)
├── tc-06-concurrency.js # Concurrency test (race condition)
└── README.md           # Tài liệu này
```

## Cài đặt K6

```bash
# macOS
brew install k6

# Linux
curl https://github.com/grafana/k6/releases/download/v0.49.0/k6-v0.49.0-linux-amd64.tar.gz -L | tar xvz
sudo mv k6-*/k6 /usr/local/bin/

# Verify
k6 version
```

## Cấu hình

Chỉnh sửa `config.js` để thay đổi:

```javascript
export const CONFIG = {
  baseUrl: 'https://moneyhunter.edu-verse.id.vn',  // URL server
  partnerApiKey: 'YOUR_PARTNER_KEY',               // API key
  // ...
};
```

Hoặc sử dụng biến môi trường:

```bash
export K6_BASE_URL=https://moneyhunter.edu-verse.id.vn
export K6_API_KEY=your_api_key
```

## Thực thi các test case

### TC-01: Baseline Test
```bash
k6 run tc-01-baseline.js
```
- **Mục đích:** Thiết lập baseline hiệu năng
- **CCU:** 50 users
- **Thời gian:** 10 phút
- **Ngưỡng:** p95 < 800ms

### TC-02: Load Test
```bash
k6 run tc-02-load.js
```
- **Mục đích:** Tải tăng dần đến giới thiệu thiết kế
- **CCU:** 200 → 500 → 1000 → 2000
- **Thời gian:** 60 phút
- **Ngưỡng:** p95 < 800ms, fail rate < 1%

### TC-03: Stress Test
```bash
k6 run tc-03-stress.js
```
- **Mục đích:** Tìm điểm gãy hệ thống
- **CCU:** 1000 → 8000
- **Thời gian:** 35 phút
- **Ngưỡng:** Quan sát hành vi lỗi

### TC-04A: Spike Test
```bash
k6 run tc-04a-spike.js
```
- **Mục đích:** Mô phỏng burst traffic (push notification)
- **CCU:** 500 → 4000 trong 3 phút, 3 lần lặp
- **Thời gian:** 35 phút
- **Ngưỡng:** p95 < 1.5s

### TC-04B: Happy Hour Test
```bash
k6 run tc-04b-happy-hour.js
```
- **Mục đích:** Mô phỏng sự kiện viral/happy hour
- **CCU:** 8500 users, claim rate cao
- **TPS:** 1000+ claim/second
- **Thời gian:** 23 phút

### TC-05: Soak Test
```bash
# Mặc định 4 giờ
k6 run tc-05-soak.js

# Hoặc 8 giờ
SOAK_DURATION=8h k6 run tc-05-soak.js
```
- **Mục đích:** Kiểm tra ổn định dài hạn, memory leak
- **CCU:** 1500 concurrent
- **Thời gian:** 4-8 giờ
- **Ngưỡng:** p95 < 1s, steady error rate

### TC-06: Concurrency Test
```bash
k6 run tc-06-concurrency.js
```
- **Mục đích:** Phát hiện race condition, data corruption
- **Scenarios:** Concurrent entry, concurrent spin, idempotency
- **Thời gian:** 18 phút

## Xuất báo cáo

### JUnit XML (cho CI/CD)
```bash
k6 run --out junit=test-results.xml tc-01-baseline.js
```

### JSON Report
```bash
k6 run --summary-export=summary.json tc-01-baseline.js
```

### InfluxDB + Grafana ( visualization)
```bash
k6 run --out influxdb=http://localhost:8086/k6 tc-02-load.js
```

## Chạy tất cả test case

```bash
# Script runner
for test in tc-01 tc-02 tc-03 tc-04a tc-04b tc-05 tc-06; do
  echo "Running ${test}..."
  k6 run ${test}-*.js --out json=results/${test}.json
done
```

## Ngưỡng hiệu năng theo yêu cầu

| Endpoint | Target TPS | p95 Latency | Max Fail Rate |
|----------|------------|-------------|---------------|
| POST /v1/spin | ≥50 | ≤800ms | <0.1% @ target |
| POST /v1/trigger | ≥30 | ≤800ms | <1% @ 2x load |
| Happy Hour claim | ≥1000 | ≤2000ms | <5% during event |

## Kết quả mong đợi

### Pass criteria
- ✅ p95 latency < ngưỡng qui định
- ✅ Error rate < ngưỡng qui định  
- ✅ System stability (no crash)
- ✅ Graceful degradation under stress

### Fail criteria
- ❌ System crash/unavailable
- ❌ p95 latency > 2x threshold
- ❌ Error rate > 5% at target load
- ❌ Data inconsistency

## Triển khai trên server

Server đã được deploy tại:
```
URL: https://moneyhunter.edu-verse.id.vn
Host: ubuntu@54.245.214.248
Key: ~/.ssh/lightsail-key-us-west-2.pem
Database: PostgreSQL 14 (localhost:5432)
```

### Kiểm tra trạng thái server
```bash
ssh -i ~/.ssh/lightsail-key-us-west-2.pem ubuntu@54.245.214.248 'pm2 status'
```

### Check logs
```bash
ssh -i ~/.ssh/lightsail-key-us-west-2.pem ubuntu@54.245.214.248 'pm2 logs moneyhunter --lines 100'
```

## Lưu ý quan trọng

1. **API Key**: Cần partner API key để gọi các API trigger, deeplink
2. **Rate limiting**: Server có thể có rate limit, điều chỉnh ramp rate
3. **Database**: Monitor PostgreSQL connections và cache hit ratio
4. **Cloudflare Tunnel**: Traffic đi qua tunnel, có thể thêm latency
5. **Memory**: Theo dõi memory leak trong soak test

## Liên hệ

- Repository: https://github.com/anhluufromVietnam/moneyhunter
- Deploy branch: `anhluufromvietnam-curly-train`
