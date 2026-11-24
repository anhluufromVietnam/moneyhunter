# Money Hunter: flow và giao diện web

Nguồn: Phụ lục 01 (thể lệ) và mockup màn vòng quay. Phạm vi: chỉ frontend `public/wheel.html`; backend và API giữ nguyên.

## Ranh giới

- **My Green**: home app, giao dịch, tích Điểm Xanh, đóng góp, gọi `POST /v1/trigger` cấp lượt.
- **Web này**: vòng quay, kết quả, thể lệ, quà của tôi, hướng dẫn nhận quà.

## Luồng

```
My Green (đóng góp ≥ 100 điểm) → /entry → /wheel
  ├─ còn lượt   → Săn quà ngay → quay → Kết quả + mã → Hướng dẫn nhận quà → Quà của tôi
  │                                      └─ Quay tiếp
  ├─ hết lượt   → Thêm lượt quay (hoặc nút + ở ô lượt, kể cả khi còn lượt) → Bottom Sheet → đóng góp ngay trong sheet
  ├─ hết phiên  → Xem cách tham gia → Thể lệ
  ├─ bất kỳ lúc nào (trừ khi đang quay) → Về My Green làm nhiệm vụ
  └─ mất mạng   → đối chiếu /v1/session; có quà mới thì trả kết quả, không thì cho thử lại
Quay lại từ My Green → tự cập nhật lượt
```

## Màn hình

| Màn | URL | Dữ liệu |
|---|---|---|
| Vòng quay | `/wheel` | `GET /v1/session`, `POST /v1/spin` |
| Thể lệ 2 chặng | `/wheel#the-le` | tĩnh, theo Phụ lục 01 |
| Đổi lượt quay (Bottom Sheet) | `/wheel#doi-luot` | `MoneyHunterHost` (My Green), `/v1/demo/*` (không có ở production) |
| Quà của tôi | `/wheel#qua-cua-toi` | `availableTurns`, `gifts` |
| Kết quả | hộp thoại sau khi quay | `gift` |
| Hướng dẫn nhận quà | `/wheel#huong-dan` | theo `prizeId` (vé / voucher) |

## Ô vòng quay (theo chiều kim đồng hồ từ đỉnh)

Vé concert · be 50K · May mắn lần sau · Green SM 50K · WinMart 100K · Vé concert · May mắn lần sau · Green SM 50K

## Chênh lệch giữa thể lệ và backend (chưa sửa)

1. `/v1/spin` luôn trả quà; ô "Chúc bạn may mắn lần sau" không bao giờ trúng.
2. Chưa giới hạn 02 cặp vé / 01 voucher mỗi loại cho một thuê bao.
3. Chưa quản lý kho 500 cặp vé và 100 voucher mỗi loại.
4. Chưa chặn theo thời gian 05/12–15/12/2026; `expiresAt` là 15/12 00:00 UTC (07:00 giờ VN), sớm hơn hết ngày 15/12.
5. Chưa gửi SMS mã vé; dữ liệu ở bộ nhớ, mất khi khởi động lại.
6. `GET /token-demo` công khai cấp token admin cho bất kỳ ai; phải khóa trước khi go-live.

## Chờ cung cấp

`MYGREEN_URL` và `SUPPORT_CONTACT` ở đầu script trong `wheel.html`. Tên chặng 2 trong bảng Phụ lục ("Tài chính xanh; Thanh toán xanh") khác mockup ("Tiêu dùng xanh"); web dùng theo bảng.

## Đóng góp trong Bottom Sheet khi chạy thật

My Green gắn vào webview trước khi mở trang:

```js
window.MoneyHunterHost = {
  getPoints: async () => 900,            // số Điểm Xanh hiện có
  contribute: async (points) => { ... }  // trừ điểm, backend My Green gọi /v1/trigger; lỗi thì throw
};
```

Chưa có bridge thì web dẫn về My Green. Trên localhost, điểm là giả lập riêng từng user, lưu ở server. Trước khi go-live, đặt `MYGREEN_API_KEY` khác giá trị test mặc định.
