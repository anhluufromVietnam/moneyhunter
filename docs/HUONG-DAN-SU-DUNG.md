# Money Hunter × Loyalty Green — Hướng dẫn sử dụng (kèm ảnh chụp thực tế)

> Tài liệu này hướng dẫn **người chơi**, **quản trị viên (Admin)** và **đối tác kỹ thuật (Loyalty Green/My Green)** sử dụng Money Hunter. Ảnh chụp được lấy từ server local `http://localhost:8787` với dữ liệu minh hoạ `GUIDE_001` (đủ điểm, có vé + voucher) và `GUIDE_POOR` (ít điểm) và tài khoản Admin đã đăng nhập — **không chứa mật khẩu hay key thật**.
>
> - Tổng quan tích hợp + chạy local: [README.md](../README.md)
> - Bảng tổng kết toàn bộ API: [TONG-KET-API.md](TONG-KET-API.md) · Chi tiết từng endpoint: [API.md](API.md)
> - Ảnh gốc: [screenshots/guide/](screenshots/guide/) (24 ảnh PNG, đánh số theo luồng)

---

## Mục lục

- [1. Giới thiệu nhanh](#1-giới-thiệu-nhanh)
- [2. Cách vào game (người chơi)](#2-cách-vào-game-người-chơi)
- [3. Hướng dẫn người chơi — từng màn hình và từng nút](#3-hướng-dẫn-người-chơi--từng-màn-hình-và-từng-nút)
  - [3.1 Tab Vòng quay](#31-tab-vòng-quay--săn-quà-ngay)
  - [3.2 Kết quả quay: trúng lời chúc / trúng vé](#32-kết-quả-quay-trúng-lời-chúc--trúng-vé)
  - [3.3 Tab Happy Hour](#33-tab-happy-hour--săn-voucher-trong-khung-giờ)
  - [3.4 Quà của tôi](#34-quà-của-tôi--xem-sao-chép-mã-xem-cách-nhận)
  - [3.5 Thể lệ](#35-thể-lệ)
  - [3.6 Dialog Đóng góp Điểm Xanh (thêm lượt quay)](#36-dialog-đóng-góp-điểm-xanh-thêm-lượt-quay)
  - [3.7 Bảng tổng hợp nút bấm — người chơi](#37-bảng-tổng-hợp-nút-bấm--người-chơi)
- [4. Đăng nhập Admin](#4-đăng-nhập-admin)
- [5. Hướng dẫn Admin — từng tab và từng nút](#5-hướng-dẫn-admin--từng-tab-và-từng-nút)
  - [5.1 Tổng quan + luồng 7 bước](#51-tổng-quan--luồng-7-bước)
  - [5.2 Tab Người dùng](#52-tab-người-dùng)
  - [5.3 Chi tiết một người dùng (dialog)](#53-chi-tiết-một-người-dùng-dialog)
  - [5.4 Tab Sổ donate / trigger](#54-tab-sổ-donate--trigger)
  - [5.5 Tab Deeplink tokens](#55-tab-deeplink-tokens)
  - [5.6 Tab Thử API (Playground)](#56-tab-thử-api-playground)
  - [5.7 Tab Happy Hour (quản trị phiên + kho mã)](#57-tab-happy-hour-quản-trị-phiên--kho-mã)
  - [5.8 Tab Vòng quay & kho vé](#58-tab-vòng-quay--kho-vé)
  - [5.9 Tab Quà theo user](#59-tab-quà-theo-user)
  - [5.10 Bảng tổng hợp nút bấm — Admin](#510-bảng-tổng-hợp-nút-bấm--admin)
- [6. Luồng minh hoạ end-to-end](#6-luồng-minh-hoạ-end-to-end)
- [7. FAQ / lỗi thường gặp](#7-faq--lỗi-thường-gặp)
- [8. Danh sách ảnh đã chụp](#8-danh-sách-ảnh-đã-chụp)

---

## 1. Giới thiệu nhanh

Money Hunter là Wheel Provider (nhà cung cấp vòng quay) độc lập. Loyalty Green/My Green là đối tác: khi người dùng đóng góp (donate) thành công, đối tác gọi `POST /v1/trigger` để cộng **đúng 01 lượt chơi**, sau đó xin **deeplink dùng 1 lần (hạn 300 giây)** để mở game trong WebView.

Phần thưởng hiện tại:

| Nguồn | Quà |
| --- | --- |
| Vòng quay 12 ô | **01 cặp vé Concert Sao Nhập Ngũ 2026** (`concert_ticket`, có mã thật khi còn kho) hoặc **lời chúc** (`try_again`) |
| Happy Hour | **Voucher** theo từng phiên (đa phần `50.000đ`), tốn `costTurns` lượt quay, yêu cầu đủ **Điểm Xanh tích lũy** |
| Cộng dồn | Điểm Xanh = tổng `donate_points` đã ghi nhận qua `trigger` (+ điểm giả lập ở môi trường demo) |

> **Breaking change của spin:** `POST /v1/spin` **không còn trả** `voucher_50k`, `voucher_100k`, `voucher_be_50k`. Chi tiết: [TONG-KET-API.md §7](TONG-KET-API.md#7-breaking-change-của-spin).

---

## 2. Cách vào game (người chơi)

Người chơi **không tự gõ URL**. Luồng chuẩn:

1. Trên My Green, người dùng **Đóng góp Điểm Xanh** (từ 100 điểm/lần) → hệ thống đối tác gọi `POST /v1/trigger` cộng 01 lượt.
2. Đối tác gọi `POST /v1/session/deeplink` lấy deeplink; app mở WebView: `webView.loadUrl(deeplink)`.
3. Money Hunter kiểm tra token (1 lần, 300s, chỉ lưu hash), **set cookie phiên `mh_session`** (HttpOnly) rồi **`302 → /wheel`**. Token không còn nằm trên URL.
4. Trang `/wheel` tự đọc `GET /v1/wheel`, `GET /v1/session`, `GET /v1/happy-hours`, `GET /v1/gifts` bằng cookie.

Ảnh đầu tiên dưới đây là màn hình người chơi ngay khi mở vào `/wheel` thành công.

---

## 3. Hướng dẫn người chơi — từng màn hình và từng nút

### 3.1 Tab Vòng quay — "Săn quà ngay"

![Tab Vòng quay: vòng 12 ô (2 ô vé + 10 ô lời chúc) và nút Săn quà ngay](screenshots/guide/01-wheel-vong-quay.png)

Các thành phần trên màn hình:

- **Thanh tab chính** (trên cùng): `🎡 Vòng quay` · `⏰ Happy Hour` · `🎁 Quà của tôi` (có badge số quà).
- Badge **`Bạn còn 06 lượt quay`** + nút **`+`** (ở cạnh số lượt) → mở sheet đóng góp Điểm Xanh (xem [3.6](#36-dialog-đóng-góp-điểm-xanh-thêm-lượt-quay)).
- **Vòng quay 12 ô**: 2 ô xanh đậm là **01 cặp vé concert** (ô 0 và ô 5), 10 ô còn lại là **Lời chúc xanh**.
- Kim chỉ phía trên vòng: trạng thái mặc định khi có lượt là nút CTA **Săn quà ngay** ở dưới.

| Nút | Vị trí | Chức năng | Điều kiện bấm được | API được gọi |
| --- | --- | --- | --- | --- |
| `🎡 Vòng quay` | Thanh tab trên cùng | Quay lại tab vòng quay | Luôn bấm được | — (ẩn/hiện `#paneWheel`, load lại cấu hình qua `GET /v1/wheel` nếu cần) |
| `⏰ Happy Hour` | Thanh tab trên cùng | Mở tab Happy Hour | Luôn bấm được | `GET /v1/happy-hours` mỗi khi vào tab + tự refresh mỗi 30s |
| `🎁 Quà của tôi` (tab chính) | Thanh tab trên cùng, có badge số quà | Mở dialog Quà của tôi (pane quà) | Luôn bấm được; badge chỉ hiện khi có ≥1 quà | `GET /v1/gifts` |
| `Thể lệ` (`#navRules`) | Thanh điều hướng phụ (góc trái) | Mở dialog với tab **Thể lệ** đang chọn | Luôn bấm được (trừ lúc đang quay) | — |
| `Quà của tôi` (`#navGifts`) | Thanh điều hướng phụ (góc phải) | Mở dialog với tab **Quà của tôi** đang chọn | Luôn bấm được (trừ lúc đang quay) | `GET /v1/gifts` |
| `+` (`#plusBtn`, Thêm lượt quay) | Bên phải dòng "Bạn còn … lượt quay" | Mở sheet **Đóng góp Điểm Xanh** | Tắt khi đang tải lượt (`phase=loading`) hoặc đang quay | Khi mở sheet: `GET /v1/demo/points` (local) hoặc `MoneyHunterHost.getPoints()` (WebView thật) |
| `Săn quà ngay` (`#cta`) | Dưới vòng quay | Bắt đầu quay 1 lượt | Cần `phase=ready` và còn ≥1 lượt; khi **0 lượt** nhãn đổi thành **Thêm lượt quay** và bấm sẽ mở sheet đóng góp | `POST /v1/spin` (cookie phiên) |
| `< My Green` (`#backBtn`) | Dưới nút Săn quà ngay | Quay về My Green | Tắt khi đang quay; khi chưa cấu hình `MYGREEN_URL` thì chỉ hiện toast nhắc quay lại ứng dụng | — |

> Khi chưa có cookie phiên (mở `/wheel` trực tiếp), server trả `302 → /entry`; trang có thể hiện nút **Xem cách tham gia / Mở từ My Green để quay** thay vì cho quay.

### 3.2 Kết quả quay: trúng lời chúc / trúng vé

**Trúng lời chúc** (ô không có mã quà):

![Dialog kết quả: "Chúc bạn may mắn lần sau" + lời chúc](screenshots/guide/02-wheel-trung-loi-chuc.png)

Nhãn trong dialog: **"Chúc bạn may mắn lần sau"**, kèm nội dung lời chúc, ví dụ _"Cảm ơn bạn đã chọn sống xanh hôm nay!"_.

**Trúng vé concert** (ô vé còn kho/mã thật):

![Dialog kết quả: "Chúc mừng bạn!" trúng 01 cặp vé Concert Sao Nhập Ngũ 2026, có mã MG-SNN-…](screenshots/guide/03-wheel-trung-ve.png)

| Nút trong dialog kết quả | Chức năng | Điều kiện | API / hành động |
| --- | --- | --- | --- |
| `×` (đóng) | Đóng dialog kết quả | Luôn bấm được | — |
| `Quà của tôi` (trúng lời chúc) / `Hướng dẫn nhận quà` (trúng vé) (`#rMain`) | Lời chúc → mở **Quà của tôi**; Vé → mở dialog **Hướng dẫn nhận quà** | Luôn bấm được | `GET /v1/gifts` (khi vào Quà của tôi) |
| `Quay tiếp (còn XX lượt)` (`#rMore`) | Quay tiếp lượt nữa ngay | Chỉ hiện/chỉ qua được khi còn ≥1 lượt; nếu hết lượt, nhãn đổi thành **Thêm lượt quay** → mở sheet đóng góp | `POST /v1/spin` hoặc mở sheet `#doi-luot` |
| `Sao chép mã` (`#rCopy`, chỉ khi trúng vé/voucher) | Sao chép mã quà vào clipboard | Chỉ hiện khi kết quả có `code` | — (clipboard) |

> Nếu kho vé/mã vé thật đã hết, ô vé **tự động thành lời chúc** khi quay — user vẫn nhận được dialog lời chúc, không lỗi.

### 3.3 Tab Happy Hour — săn voucher trong khung giờ

![Tab Happy Hour: danh sách phiên với đầy đủ trạng thái đang mở / đã kết thúc / đã săn / hết quota](screenshots/guide/04-wheel-happy-hour.png)

Trang Happy Hour tự tải lại mỗi **30 giây** khi đang hiển thị. Mỗi thẻ phiên có: tên phiên, nhãn voucher, giờ (`Giờ: HH:MM–HH:MM`), `Quota hôm nay: còn/tổng`, `Điều kiện: từ X Điểm Xanh`, `Chi phí: N lượt quay`, dòng trạng thái và nút **Săn quà**.

Các trạng thái phiên (`status` từ `GET /v1/happy-hours`) và nút tương ứng:

| Trạng thái | Dòng trạng thái hiển thị | Nhãn nút | Bấm được? |
| --- | --- | --- | --- |
| `open` + đủ điểm + đủ lượt | `Đang mở — săn ngay!` | `Săn quà · tốn N lượt` | ✅ |
| `open` + thiếu Điểm Xanh | `Đang mở — săn ngay! (Bạn có …, cần …)` | `Chưa đủ Điểm Xanh` | ❌ (disabled) |
| `open` + thiếu lượt quay | `Đang mở — săn ngay! (Bạn còn …, cần …)` | `Chưa đủ lượt quay` | ❌ (disabled) |
| `upcoming` | `Sắp mở` | `Săn quà` | ❌ |
| `ended` | `Đã kết thúc hôm nay` | `Săn quà` | ❌ |
| `sold_out` | `Đã hết quota hôm nay` | `Săn quà` | ❌ |
| `claimed` / `claimedByMe` | `Bạn đã săn phiên này hôm nay` | `Đã săn phiên này` | ❌ |
| `disabled` | `Phiên đang tắt` | `Săn quà` | ❌ |

**Claim thành công** — toast _"Săn thành công! Mã: MH-HH-…"_, lượt quay trừ đúng `costTurns`:

![Sau khi săn thành công: toast hiển thị mã voucher](screenshots/guide/05-wheel-happy-hour-claim-thanh-cong.png)

![Ngay sau claim: lượt/quota của phiên cập nhật lại](screenshots/guide/06-wheel-happy-hour-sau-claim.png)

**Thiếu điểm** — user `GUIDE_POOR` chỉ có 50 Điểm Xanh, chưa đủ điều kiện phiên:

![Happy Hour khi thiếu Điểm Xanh: nút Săn quà bị vô hiệu, dòng trạng thái ghi rõ số điểm hiện có và số cần](screenshots/guide/11-wheel-happy-hour-thieu-diem.png)

| Nút / thành phần | Vị trí | Chức năng | Điều kiện bấm được | API được gọi |
| --- | --- | --- | --- | --- |
| `Săn quà · tốn N lượt` (trên từng thẻ phiên) | Dưới mỗi thẻ Happy Hour | Xác nhận săn voucher của phiên đó | Phiên `open`, user đủ Điểm Xanh, đủ lượt quay, chưa săn phiên này hôm nay, còn quota | `POST /v1/happy-hours/:sessionId/claim` (body `{userId}`) |
| `Săn quà` / `Chưa đủ Điểm Xanh` / `Chưa đủ lượt quay` / `Đã săn phiên này` | Dưới mỗi thẻ phiên | (chỉ hiển thị trạng thái) | Luôn disabled ở các trạng thái không phải `open` đủ điều kiện | — |

> **1 user chỉ săn tối đa 1 lần/phiên/ngày**. Quota tính theo ngày (giờ Việt Nam). Claim là **atomic**: không vượt quota và không trừ lượt 2 lần khi bấm đúp.

### 3.4 Quà của tôi — xem, sao chép mã, xem cách nhận

Tab này mở **dialog `#info`** với tab `Quà của tôi` đang chọn (`#paneGifts`). Danh sách hiển thị: **01 lượt chơi Money Hunter còn lại** (nếu còn lượt), các **vé vòng quay**, **voucher Happy Hour đã săn** và số **lời chúc đã nhận**.

![Quà của tôi khi cuộn xuống: thấy vé concert, voucher Happy Hour và tổng lời chúc đã nhận](screenshots/guide/07-wheel-qua-cua-toi.png)

![Dialog Quà của tôi ở đầu danh sách: thẻ "01 lượt chơi Money Hunter" kèm nút Quay ngay](screenshots/guide/09-wheel-dialog-qua-cua-toi.png)

| Nút | Vị trí | Chức năng | Điều kiện bấm được | API / hành động |
| --- | --- | --- | --- | --- |
| `Quay ngay` | Trên thẻ "01 lượt chơi Money Hunter" | Quay ngay 1 lượt (không cần quay lại tab vòng quay) | Chỉ hiển thị khi còn ≥1 lượt (`availableTurns > 0`) | `POST /v1/spin` |
| `Sao chép mã` | Trên từng thẻ vé/voucher | Sao chép mã quà/voucher | Chỉ hiển thị trên quà có `code` | — (clipboard) |
| `Cách nhận` | Trên thẻ vé | Mở dialog **Hướng dẫn nhận quà** (các bước + lưu ý) | Chỉ hiển thị trên quà vòng quay (vé) | — (mở dialog `#huong-dan`; nếu mở thẳng URL `#huong-dan` mà chưa chọn quà sẽ tự về `#qua-cua-toi`) |
| `Thực hiện giao dịch` (dưới cùng dialog) | Chân dialog Quà của tôi / Thể lệ | Quay về My Green để thực hiện giao dịch tích điểm | Luôn bấm được; nếu chưa cấu hình link thì hiện toast hướng dẫn | — |
| `×` (đóng dialog) | Góc trên phải dialog | Đóng dialog, quay về màn hình trước | Luôn bấm được | — |

### 3.5 Thể lệ

Mở bằng nút `Thể lệ` (thanh phụ) hoặc tab `Thể lệ` bên trong dialog. Nội dung (cuộn trong dialog để xem hết): nguyên tắc mỗi 100 Điểm Xanh → 01 lượt quay, thời gian chương trình **05/12/2026 – 15/12/2026**, Chặng 1 (Di chuyển xanh), Chặng 2 (Tài chính xanh / Thanh toán xanh), Cơ cấu quà tặng và Lưu ý; ở cuối có nút **Thực hiện giao dịch** để quay về My Green.

![Dialog Thể lệ: nguyên tắc chương trình và các bước của Chặng 1](screenshots/guide/08-wheel-the-le.png)

Từ dialog Thể lệ, người dùng có thể bấm tab `Quà của tôi` ngay trong dialog để chuyển qua xem quà (không cần đóng dialog).

### 3.6 Dialog Đóng góp Điểm Xanh (thêm lượt quay)

Mở bằng nút **`+`** bên cạnh số lượt, hoặc nút **Thêm lượt quay** khi hết lượt, hoặc **Thêm lượt quay** trong dialog kết quả quay.

![Sheet Đóng góp Điểm Xanh: chọn số điểm (mặc định 100), nút - / +, CTA Tích thêm Điểm Xanh / Đóng góp ngay](screenshots/guide/10-wheel-dong-gop-diem.png)

| Nút / ô nhập | Chức năng | Điều kiện | API / hành động |
| --- | --- | --- | --- |
| `−` / `+` (`#sMinus` / `#sPlus`) | Giảm/tăng số điểm (từng 1 điểm) | `−` tắt khi đang ở mức tối thiểu 100; `+` tắt khi đã bằng số dư | — |
| Ô nhập số điểm (`#sPoints`) | Nhập trực tiếp số điểm | Tối thiểu **100**, tối đa bằng số dư Điểm Xanh | — |
| `Đóng góp ngay` (`#sSubmit`, khi đủ điều kiện) | Xác nhận đóng góp, nhận 01 lượt quay | Đủ: đang ở phiên hợp lệ, đã tải được số dư, số điểm hợp lệ | Local: `POST /v1/demo/contribute`; WebView thật: `MoneyHunterHost.contribute(points)` → đối tác gọi `POST /v1/trigger`; sau đó trang đọc lại `GET /v1/session` |
| `Tích thêm Điểm Xanh` (`#sSubmit`, khi không đủ điểm) | Dẫn về My Green tích thêm điểm | Hiển thị khi số dư < 100 | — |
| `×` (đóng sheet) | Đóng sheet đóng góp | Luôn bấm được | — |

### 3.7 Bảng tổng hợp nút bấm — người chơi

| # | Tên nút | Vị trí | Chức năng | Điều kiện hiển thị/bấm được | API được gọi |
| --- | --- | --- | --- | --- | --- |
| 1 | `Săn quà ngay` (`#cta`) | Tab Vòng quay, dưới vòng | Quay 1 lượt | `phase=ready` + còn lượt; 0 lượt → thành `Thêm lượt quay` | `POST /v1/spin` |
| 2 | `+` Thêm lượt (`#plusBtn`) | Cạnh badge số lượt | Mở sheet đóng góp điểm | Không phải lúc đang tải/đang quay | `GET /v1/demo/points` (local) khi mở sheet |
| 3 | Tab `🎡 Vòng quay` | Thanh tab chính | Về tab vòng quay | Luôn bấm được | — |
| 4 | Tab `⏰ Happy Hour` | Thanh tab chính | Qua tab Happy Hour | Luôn bấm được | `GET /v1/happy-hours` |
| 5 | Tab/nút `🎁 Quà của tôi` (`#tabMine`, `#navGifts`, `#tabGifts`) | Thanh tab chính / phụ / dialog | Mở dialog Quà của tôi | Badge số quà chỉ hiện khi có quà | `GET /v1/gifts` |
| 6 | Nút `Thể lệ` (`#navRules`, `#tabRules`) | Thanh phụ / dialog | Mở dialog Thể lệ | Luôn bấm được (trừ lúc đang quay) | — |
| 7 | `Quay tiếp (còn XX lượt)` (`#rMore`) | Dialog kết quả quay | Quay tiếp | Còn ≥1 lượt; hết lượt → `Thêm lượt quay` (mở sheet) | `POST /v1/spin` |
| 8 | `Quà của tôi` / `Hướng dẫn nhận quà` (`#rMain`) | Dialog kết quả quay | Xem quà hoặc xem hướng dẫn nhận vé | Luôn bấm được | `GET /v1/gifts` nếu vào Quà của tôi |
| 9 | `Sao chép mã` (`#rCopy` + trên thẻ quà) | Dialog kết quả / thẻ quà | Copy mã vào clipboard | Chỉ khi quà có `code` | — |
| 10 | `Cách nhận` | Thẻ vé trong Quà của tôi | Mở Hướng dẫn nhận quà | Có trên thẻ vé vòng quay | — |
| 11 | `Quay ngay` | Thẻ "01 lượt chơi…" | Quay 1 lượt ngay trong dialog | Còn ≥1 lượt | `POST /v1/spin` |
| 12 | `Săn quà · tốn N lượt` | Từng thẻ phiên Happy Hour | Săn voucher của phiên | Phiên `open` + đủ điểm + đủ lượt + chưa săn + còn quota | `POST /v1/happy-hours/:sessionId/claim` |
| 13 | `−` / `+` / ô nhập điểm | Sheet Đóng góp Điểm Xanh | Chọn số điểm đóng góp | Điểm trong [100, số dư] | — |
| 14 | `Đóng góp ngay` / `Tích thêm Điểm Xanh` (`#sSubmit`) | Chân sheet đóng góp | Đóng góp nhận lượt / về My Green tích điểm | Tuỳ số dư | `POST /v1/demo/contribute` (local) / host bridge (WebView) |
| 15 | `< My Green` (`#backBtn`) / `Thực hiện giao dịch` | Dưới vòng quay / chân dialog | Quay về My Green | Tắt khi đang quay | — |
| 16 | `×` đóng dialog/sheet | Góc trên dialog | Đóng lớp phủ | Luôn bấm được | — |

---

## 4. Đăng nhập Admin

Mở `/login` (hoặc `/admin` khi chưa đăng nhập sẽ hiển thị form). Tài khoản lấy từ biến môi trường trên server: `ADMIN_USERNAME` (mặc định `admin`) và `ADMIN_PASSWORD` (do người vận hành đặt, **không có trong tài liệu này**).

![Trang đăng nhập quản trị Money Hunter](screenshots/guide/12-admin-login.png)

| Trường / nút | Chức năng | Ghi chú |
| --- | --- | --- |
| Tên đăng nhập | Username admin | Mặc định hiển thị `admin` |
| Mật khẩu | Mật khẩu admin | Trả `401 invalid credentials` khi sai; `503 ADMIN_PASSWORD not configured` khi server chưa cấu hình |
| `Đăng nhập` | Gửi `POST /admin/login`, nhận cookie `mh_admin` (HttpOnly, 8 giờ) | Sai liên tiếp 5 lần → khoá tạm 15 phút theo IP (`429`) |

Các nút trên header sau khi đã đăng nhập: **`Mở /wheel demo`** (mở vòng quay), **`Tải lại`** (tải lại toàn bộ dữ liệu Admin), **`Đăng xuất`** (`POST /admin/logout` xoá cookie).

---

## 5. Hướng dẫn Admin — từng tab và từng nút

Admin là một trang duy nhất `/admin`, gồm **khung Luồng 7 bước** cố định ở đầu trang, **thẻ Tổng quan** (6 chỉ số + Kho quà nếu có), rồi **7 tab**: Người dùng · Sổ donate / trigger · Deeplink tokens · Thử API (Playground) · Happy Hour · Vòng quay & kho vé · Quà theo user.

![Admin sau đăng nhập: luồng 7 bước + tổng quan 6 chỉ số](screenshots/guide/13-admin-tong-quan.png)

### 5.1 Tổng quan + luồng 7 bước

- **Luồng tích hợp Loyalty Green (7 bước)**: 1 Donate thành công → 2 `POST /v1/trigger` → 3 `POST /v1/session/deeplink` → 4 Tạo token (1 lần · 300s · lưu hash) → 5 WebView `loadUrl(deeplink)` → 6 `GET /entry` xác thực → 7 `/wheel` hiển thị game.
- **Thẻ chỉ số**: Người dùng · Lượt chưa dùng · Lượt đã quay · Quà đã phát · Tổng điểm donate đã lưu · Lượt trigger đã ghi. (Dữ liệu từ `GET /api/admin/overview`.)
- **Kho quà** (nếu có prize có kho): thanh tiến độ _Đã phát x/y, còn z_ cho từng giải (lấy từ `prizes` trong cùng payload overview).

### 5.2 Tab Người dùng

![Tab Người dùng: ô tìm kiếm, bộ lọc, bảng user và nút Chi tiết](screenshots/guide/14-admin-users.png)

| Nút / thành phần | Chức năng | Điều kiện / ghi chú | API |
| --- | --- | --- | --- |
| Ô `Tìm mã người dùng` | Lọc theo `userId` (không phân biệt hoa thường) | Lọc phía client trên dữ liệu overview | — |
| Select lọc (`Tất cả`, `Còn lượt`, `Hết lượt`, `Có quà`, `Chưa quay`) | Lọc nhanh theo điều kiện | — | — |
| `Xuất CSV` | Tải file `moneyhunter-users.csv` của danh sách đang lọc | Chặn injection CSV (ô bắt đầu bằng `= + - @`) | — |
| Click vào tiêu đề cột (`Mã người dùng`, `Lượt còn`, `Được cấp`, `Đã quay`, `Quà`, `Ngày tạo ↓/↑`) | Sắp xếp theo cột, bấm lại để đảo chiều | Cột số mặc định giảm dần | — |
| `Chi tiết` (mỗi dòng) | Mở dialog chi tiết user (xem [5.3](#53-chi-tiết-một-người-dùng-dialog)) | Gọi API mới mỗi lần mở | `GET /v1/users/:userId` |
| `Trước` / `Sau` | Phân trang 20 user/trang | `Trước` tắt ở trang 1; `Sau` tắt ở trang cuối | — |

### 5.3 Chi tiết một người dùng (dialog)

![Dialog chi tiết user: số lượt, form cộng/trừ lượt, quà đã nhận và lịch sử](screenshots/guide/23-admin-user-chi-tiet.png)

| Thành phần | Chức năng | API |
| --- | --- | --- |
| 4 chỉ số: Lượt còn / Được cấp / Đã quay / Quà | Xem nhanh trạng thái user | `GET /v1/users/:userId` |
| Ô nhập `Cộng / trừ lượt` + `Áp dụng` | Cộng (số dương) hoặc trừ (số âm) lượt; có hộp xác nhận `confirm()`; mỗi lần đều ghi vào lịch sử | `PATCH /v1/users/:userId/turns` body `{delta}` |
| Danh sách **Quà đã nhận** | Mã hiển thị dạng che (chỉ 4 ký tự cuối lộ), thời gian nhận | (trong cùng payload của user) |
| Danh sách **Lịch sử** | Dòng quay `Quay`, cấp lượt từ trigger (kèm `requestKey`, điểm donate), dữ liệu mẫu seed, quản trị điều chỉnh… kèm lượt sau mỗi giao dịch | (trong cùng payload của user) |
| `Đóng` | Đóng dialog | — |

### 5.4 Tab Sổ donate / trigger

![Tab Sổ donate / trigger: mỗi dòng là 1 lần cộng lượt hợp lệ kèm request_id](screenshots/guide/15-admin-so-donate-trigger.png)

Bảng **chỉ đọc**, các cột: Thời gian · Người dùng · `request_id` · Nguồn · Điểm donate · Lượt cộng · Lượt sau.

> Retry cùng `request_id` trả `idempotent: true` và **không cộng thêm**, cũng không tạo dòng mới. `donate_points` chỉ lưu để đối soát — không quyết định số lượt (luôn +1).

### 5.5 Tab Deeplink tokens

![Tab Deeplink tokens: token đã che, trạng thái active/used](screenshots/guide/16-admin-deeplink-tokens.png)

Bảng **chỉ đọc**: Token (đã che `…xxxxxx` từ hash) · Tài khoản · Tạo lúc · Hết hạn · Đã dùng · Trạng thái (`active` / `used` / `expired` / `revoked`). Token thật **không bao giờ hiển thị** — server chỉ lưu SHA-256 hash; hạn dùng **300 giây, dùng đúng 1 lần**.

### 5.6 Tab Thử API (Playground)

Playground gọi qua **proxy phía server** (`/api/admin/playground/*`, bắt buộc cookie admin) nên `PARTNER_API_KEY` **không lộ ra trình duyệt**.

![Playground: form Trigger (user, donate_points, request_id) + khung Request/Response + curl mẫu](screenshots/guide/17-admin-playground.png)

**Bước 1 — Trigger (cộng đúng 01 lượt):**

| Nút | Chức năng | API |
| --- | --- | --- |
| `Gửi trigger` | Gửi trigger với user + `donate_points` + `request_id` đang nhập | `POST /api/admin/playground/trigger` → server gọi `POST /v1/trigger` (cộng đúng 01 lượt) |
| `Gửi lại cùng request_id (retry)` | Gửi lại nguyên body lần trước để chứng minh idempotency | Cùng endpoint trên; response `idempotent: true`, **không cộng thêm** |
| `request_id mới` | Sinh lại `request_id` (định dạng `donate-YYYYMMDD-xxxxxx`) | — |

![Kết quả khi bấm Gửi trigger: response JSON success, added = 1](screenshots/guide/21-admin-playground-trigger.png)

**Bước 2 — Deeplink + Entry:**

| Nút | Chức năng | API |
| --- | --- | --- |
| `Cấp deeplink` | Cấp deeplink cho mã người dùng đang nhập | `POST /api/admin/playground/deeplink` → `POST /v1/session/deeplink` |
| `Mở link vào game (Entry → /wheel)` (link/nút xuất hiện sau khi cấp) | Mở deeplink trong tab mới: đi qua `GET /entry` (302) vào thẳng `/wheel` có cookie phiên | `GET /entry?token=…` |
| `Sao chép curl` | Sao chép bộ curl mẫu (trigger, deeplink, entry) ở khung bên phải | — |

![Sau khi cấp deeplink: khung Request/Response có deeplink và nút Mở link vào game hiện ra](screenshots/guide/22-admin-playground-deeplink.png)

**Bước 3 — Trạng thái & quay thử:**

| Nút | Chức năng | API |
| --- | --- | --- |
| `Xem trạng thái user` | Xem lượt/quà/lịch sử của user đang nhập | `GET /v1/users/:userId` |
| `Quay thử (spin qua session)` | Quay thử bằng cookie phiên **của trình duyệt hiện tại** (phải đã mở deeplink của đúng user trước) | `POST /v1/spin` |

> Nếu chưa mở deeplink, nút quay thử sẽ trả lỗi chưa có phiên/`userId must match session cookie` — đây là hành vi đúng.

### 5.7 Tab Happy Hour (quản trị phiên + kho mã)

![Admin tab Happy Hour (phần đầu trang)](screenshots/guide/18-admin-happy-hour.png)

| Nút / thành phần | Chức năng | Điều kiện | API |
| --- | --- | --- | --- |
| **Danh sách phiên** (nạp khi mở tab) | Mỗi phiên hiển thị tên, giờ, voucher, điểm tối thiểu, `cost`, trạng thái (`status`), số đã claim hôm nay | Tải lúc mở Admin và khi `Tải lại phiên` | `GET /api/admin/happy-hours` |
| `Lưu quota` (từng phiên) | Cập nhật `quota/ngày` của phiên | Nhập số ≥ 0 | `PATCH /api/admin/happy-hours/:sessionId` body `{quota}` |
| `Tắt phiên` / `Bật phiên` (toggle) | Bật/tắt `active` của phiên | — | `PATCH /api/admin/happy-hours/:sessionId` body `{active}` |
| Form **Tạo phiên mới**: `sessionId`, Tên phiên, Giờ bắt đầu, Giờ kết thúc, Quota/ngày, Điểm Xanh tối thiểu, Tốn lượt quay (`costTurns`), Nhãn voucher, Giá trị voucher | Khai báo phiên mới (áp dụng mỗi ngày theo giờ Việt Nam) | `sessionId` không trùng | `POST /api/admin/happy-hours` (201) |
| `Tạo phiên Happy Hour` | Gửi form tạo phiên | Form hợp lệ (lỗi hiển thị ở khung `hhOut`) | `POST /api/admin/happy-hours` |
| `Tải lại phiên` | Tải lại danh sách phiên | — | `GET /api/admin/happy-hours` |
| Form **Kho mã voucher**: `sessionId của kho mã` (để trống = mã chung) + textarea mỗi dòng 1 mã | Nạp kho mã voucher cho phiên hoặc mã chung | Mã phiên được ưu tiên trước, rồi mã chung, kho trống thì hệ thống **tự sinh mã** theo prefix của phiên | `POST /api/admin/happy-hours/codes` |
| `Nhập mã voucher` | Lưu các mã đã nhập vào kho | Textarea có ít nhất 1 mã | `POST /api/admin/happy-hours/codes` |
| `Xem số lượng kho mã` | Xem counts theo scope (sessionId hoặc chung) | Đọc ô sessionId bên trên | `GET /api/admin/happy-hours/codes?sessionId=…` |
| Khung `hhOut` | Hiển thị JSON kết quả/lỗi của mọi thao tác Happy Hour | — | — |

> Xoá một phiên ở tầng API là `DELETE /api/admin/happy-hours/:sessionId` (tắt phiên); giao diện hiện dùng nút bật/tắt `active` thay vì xoá cứng.

### 5.8 Tab Vòng quay & kho vé

![Tab Vòng quay & kho vé: tồn kho vé Concert + danh sách 12 ô và weight](screenshots/guide/19-admin-vong-quay-kho-ve.png)

- Dòng **Kho vé Concert: còn X/Y cặp (đã dùng Z)** — vé dùng chung kho `prizes/prize_codes` của `concert_ticket`.
- Danh sách 12 ô `Ô 0: VÉ`, `Ô 1..11: LỜI CHÚC` kèm `weight`. Ô vé hết kho/mã thật thì khi quay **tự thành lời chúc**.
- Dữ liệu từ `GET /api/admin/wheel`. Sửa từng ô bằng API `PATCH /api/admin/wheel/slots/:position` (giao diện hiện chỉ hiển thị; học sửa qua API — xem [TONG-KET-API.md](TONG-KET-API.md)).
- Nạp mã vé thật:

  ```bash
  npm run codes:import -- concert_ticket path/to/codes.txt
  ```

  User trúng vé vẫn bị giới hạn `max_per_user` của prize `concert_ticket`.

### 5.9 Tab Quà theo user

![Tab Quà theo user: nhập mã user để xem vé vòng quay, voucher Happy Hour và lời chúc](screenshots/guide/20-admin-qua-theo-user.png)

| Nút | Chức năng | API |
| --- | --- | --- |
| `Xem quà của user` | Tra cứu toàn bộ quà của **một user bất kỳ** (vé, voucher Happy Hour, số lời chúc) | `GET /api/admin/users/:userId/gifts` |
| `Đánh dấu đã dùng` (trên từng voucher Happy Hour) | Chuyển `status` voucher thành `used` | `PATCH /api/admin/gifts/:claimId` body `{status:"used"}` |
| `Huỷ voucher` (trên từng voucher Happy Hour) | Hỏi xác nhận rồi chuyển `status` thành `revoked` | `PATCH /api/admin/gifts/:claimId` body `{status:"revoked"}` |

![Quà của GUIDE_001: 01 cặp vé vòng quay + 01 voucher Happy Hour + 3 lời chúc](screenshots/guide/24-admin-qua-guide001.png)

### 5.10 Bảng tổng hợp nút bấm — Admin

| # | Tên nút | Vị trí | Chức năng | Điều kiện hiển thị/bấm được | API được gọi |
| --- | --- | --- | --- | --- | --- |
| 1 | `Đăng nhập` | `/login` | Đăng nhập admin | Khi chưa đăng nhập; sai 5 lần → khoá 15' | `POST /admin/login` |
| 2 | `Mở /wheel demo` | Header Admin | Mở vòng quay | Đã đăng nhập | `GET /wheel` (cần cookie phiên game riêng) |
| 3 | `Tải lại` | Header Admin | Tải lại overview + Happy Hour + vòng quay + quà | Đã đăng nhập | `GET /api/admin/overview` (+ các `GET` của tab) |
| 4 | `Đăng xuất` | Header Admin | Xoá cookie admin | Đã đăng nhập | `POST /admin/logout` |
| 5 | Tab `Người dùng` / `Sổ donate` / `Deeplink tokens` / `Thử API` / `Happy Hour` / `Vòng quay & kho vé` / `Quà theo user` | Thanh tab Admin | Chuyển pane | Đã đăng nhập | Chủ yếu chuyển UI; nạp dữ liệu tab qua các `GET /api/admin/*` |
| 6 | `Chi tiết` | Từng dòng bảng Người dùng | Mở dialog chi tiết user | Đã đăng nhập | `GET /v1/users/:userId` |
| 7 | `Áp dụng` (Cộng/trừ lượt) | Dialog chi tiết user | Cộng/trừ lượt cho user | Nhập số nguyên ≠ 0 + xác nhận | `PATCH /v1/users/:userId/turns` |
| 8 | `Xuất CSV` | Tab Người dùng | Tải CSV danh sách đang lọc | — | — |
| 9 | `Trước` / `Sau` | Chân bảng Người dùng | Phân trang 20/trang | Tắt ở trang đầu/cuối | — |
| 10 | `Gửi trigger` | Playground bước 1 | Cộng đúng 01 lượt qua proxy server | Đã đăng nhập admin | `POST /api/admin/playground/trigger` |
| 11 | `Gửi lại cùng request_id (retry)` | Playground bước 1 | Chứng minh idempotency (không cộng thêm) | Đã gửi trigger ít nhất 1 lần | `POST /api/admin/playground/trigger` |
| 12 | `request_id mới` | Playground bước 1 | Sinh `request_id` mới | — | — |
| 13 | `Cấp deeplink` | Playground bước 2 | Cấp deeplink cho user đang nhập | Đã đăng nhập admin | `POST /api/admin/playground/deeplink` |
| 14 | `Mở link vào game (Entry → /wheel)` | Playground bước 2 (ẩn mặc định) | Mở deeplink vào game | Chỉ hiện sau khi `Cấp deeplink` thành công | `GET /entry?token=…` |
| 15 | `Xem trạng thái user` | Playground bước 3 | Xem trạng thái user | — | `GET /v1/users/:userId` |
| 16 | `Quay thử (spin qua session)` | Playground bước 3 | Quay thử bằng cookie phiên hiện tại | Trình duyệt đã có cookie phiên của đúng user | `POST /v1/spin` |
| 17 | `Sao chép curl` | Playground phải | Copy curl mẫu | — | — |
| 18 | `Tạo phiên Happy Hour` | Tab Happy Hour | Tạo phiên mới | `sessionId` hợp lệ/không trùng | `POST /api/admin/happy-hours` |
| 19 | `Tải lại phiên` | Tab Happy Hour | Tải lại danh sách phiên | — | `GET /api/admin/happy-hours` |
| 20 | `Lưu quota` | Từng dòng phiên Happy Hour | Lưu quota/ngày mới | Số ≥ 0 | `PATCH /api/admin/happy-hours/:sessionId` |
| 21 | `Bật phiên` / `Tắt phiên` | Từng dòng phiên Happy Hour | Bật/tắt `active` | — | `PATCH /api/admin/happy-hours/:sessionId` |
| 22 | `Nhập mã voucher` | Tab Happy Hour, kho mã | Nạp mã voucher vào kho | Textarea có mã | `POST /api/admin/happy-hours/codes` |
| 23 | `Xem số lượng kho mã` | Tab Happy Hour, kho mã | Xem counts kho mã | — | `GET /api/admin/happy-hours/codes?sessionId=…` |
| 24 | `Xem quà của user` | Tab Quà theo user | Tra cứu quà của 1 user | Đã nhập mã user | `GET /api/admin/users/:userId/gifts` |
| 25 | `Đánh dấu đã dùng` | Từng voucher Happy Hour của user | Đặt `status=used` | Có trên voucher Happy Hour | `PATCH /api/admin/gifts/:claimId` |
| 26 | `Huỷ voucher` | Từng voucher Happy Hour của user | Đặt `status=revoked` (có xác nhận) | Có trên voucher Happy Hour | `PATCH /api/admin/gifts/:claimId` |

---

## 6. Luồng minh hoạ end-to-end (3 phút, dùng Playground)

1. Mở **`/admin` → tab Thử API**. Nhập mã người dùng (ví dụ `USR_001`), `donate_points = 500`, `request_id` đã tự sinh → bấm **Gửi trigger** → response có `added: 1, idempotent: false`.
2. Bấm **Gửi lại cùng request_id (retry)** → `idempotent: true`, số lượt **không tăng**. Bấm **request_id mới** rồi **Gửi trigger** → cộng thêm đúng 1 lượt.
3. Bấm **Cấp deeplink** → nhận `deeplink` → bấm **Mở link vào game** → trình duyệt qua `/entry` (302) vào `/wheel`, hiển thị số lượt vừa cộng.
4. Dùng lại **chính deeplink cũ** lần 2 → `401 invalid or expired token` (chứng minh token dùng 1 lần, hạn 300s).
5. Vào **tab Vòng quay**: bấm **Săn quà ngay** → xem dialog kết quả (lời chúc hoặc vé). Vào **tab Happy Hour**: chọn phiên `Đang mở` còn quota, bấm **Săn quà · tốn N lượt**.
6. Mở **Quà của tôi** kiểm tra vé/voucher vừa nhận, bấm **Sao chép mã** / **Cách nhận**.
7. Quay lại Admin kiểm tra **Sổ donate / trigger** và **Deeplink tokens** để đối soát; kiểm tra **Quà theo user** của user vừa chơi.

Luồng đầy đủ (kỹ thuật):

```mermaid
sequenceDiagram
    participant LG as Loyalty Green (server)
    participant MH as Money Hunter API
    participant WV as WebView
    participant W as /wheel
    LG->>MH: POST /v1/trigger {userId, donate_points, request_id}
    MH-->>LG: {success, added:1, idempotent:false}
    LG->>MH: POST /v1/session/deeplink {account_id}
    MH-->>LG: {success, deeplink, expires_in:300}
    LG->>WV: loadUrl(deeplink)
    WV->>MH: GET /entry?token=...
    MH-->>WV: Set-Cookie mh_session + 302 /wheel
    WV->>W: GET /wheel (cookie)
    W->>MH: GET /v1/wheel, /v1/happy-hours, /v1/gifts
    W->>MH: POST /v1/spin / POST /v1/happy-hours/:id/claim
```

---

## 7. FAQ / lỗi thường gặp

**Đăng nhập Admin báo `ADMIN_PASSWORD not configured`?** — Server chưa đặt `ADMIN_PASSWORD` trong `.env`/secret. Đặt xong khởi động lại server.

**Sai mật khẩu bao nhiêu lần thì bị khoá?** — 5 lần sai theo IP → khoá tạm 15 phút, API trả `429`.

**Trigger trả `idempotent: true` nhưng tưởng sẽ cộng thêm?** — Đó là retry cùng `request_id`, đúng thiết kế chống cộng trùng. Giao dịch mới phải dùng `request_id` mới.

**Deeplink mở ra 401?** — Token đã dùng, hết 300 giây, hoặc bị cắt thiếu khi truyền. Xin deeplink mới ngay trước khi mở WebView. Các lý do được **gộp chung** thành `invalid or expired token` để không lộ thông tin.

**`/wheel` bị chuyển hướng về trang lỗi / `/entry`?** — Chưa qua `/entry` (chưa có cookie `mh_session`) hoặc WebView chặn cookie. Mở deeplink ở top-level WebView bằng `loadUrl`, không nhúng iframe lạ.

**Nút `Săn quà ngay` không bấm được?** — Đang tải lượt (`phase=loading`), đang quay, hoặc chưa có phiên (chưa vào qua Entry). Hết lượt thì nhãn đổi thành **Thêm lượt quay** — bấm để đóng góp thêm điểm.

**Happy Hour báo `Chưa đủ Điểm Xanh` / `Chưa đủ lượt quay`?** — Điểm Xanh = tổng `donate_points` đã ghi qua trigger (+ điểm giả lập ở local). Kiểm tra số điểm và `minGreenPoints`/`costTurns` của phiên; Admin xem trong tab **Happy Hour**.

**Nút `Đã săn phiên này` không bấm được?** — Mỗi user chỉ săn 1 lần/phiên/ngày. Hôm sau phiên tự mở lại.

**Chạy local, tắt server mất dữ liệu?** — Đang ở chế độ in-memory (không có `DATABASE_URL`). Muốn giữ dữ liệu, chạy Postgres như [README §2](../README.md#2-chạy-local-nhanh-dev-in-memory).

**Spin trả prize cũ (`voucher_50k`…)?** — Bản mới **không còn** các prize đó ở spin (xem Breaking change ở [TONG-KET-API.md](TONG-KET-API.md#7-breaking-change-của-spin)). Nếu vẫn thấy, bạn đang chạy build cũ hoặc client cũ chưa cập nhật xử lý `concert_ticket`/`try_again`.

**Mã vé/voucher không sao chép được?** — Trình duyệt từ chối quyền clipboard. Hãy nhấn giữ (mobile) hoặc bôi chọn thủ công vào mã để chép.

---

## 8. Danh sách ảnh đã chụp

Tất cả ảnh nằm trong `docs/screenshots/guide/` (24 ảnh PNG). Người chơi ở viewport mobile 390×844, Admin ở viewport desktop 1440×900.

| # | File | Nội dung |
| --- | --- | --- |
| 01 | `01-wheel-vong-quay.png` | Tab Vòng quay: vòng 12 ô + nút Săn quà ngay |
| 02 | `02-wheel-trung-loi-chuc.png` | Kết quả quay trúng lời chúc |
| 03 | `03-wheel-trung-ve.png` | Kết quả quay trúng vé concert (có mã) |
| 04 | `04-wheel-happy-hour.png` | Tab Happy Hour: đầy đủ trạng thái phiên |
| 05 | `05-wheel-happy-hour-claim-thanh-cong.png` | Toast săn thành công + mã voucher |
| 06 | `06-wheel-happy-hour-sau-claim.png` | Happy Hour ngay sau claim (quota/lượt cập nhật) |
| 07 | `07-wheel-qua-cua-toi.png` | Quà của tôi (cuộn xuống: vé + voucher + lời chúc) |
| 08 | `08-wheel-the-le.png` | Dialog Thể lệ |
| 09 | `09-wheel-dialog-qua-cua-toi.png` | Dialog Quà của tôi (đầu danh sách, có nút Quay ngay) |
| 10 | `10-wheel-dong-gop-diem.png` | Sheet Đóng góp Điểm Xanh |
| 11 | `11-wheel-happy-hour-thieu-diem.png` | Happy Hour khi thiếu Điểm Xanh (GUIDE_POOR) |
| 12 | `12-admin-login.png` | Trang đăng nhập Admin |
| 13 | `13-admin-tong-quan.png` | Admin: luồng 7 bước + tổng quan |
| 14 | `14-admin-users.png` | Admin tab Người dùng |
| 15 | `15-admin-so-donate-trigger.png` | Admin tab Sổ donate / trigger |
| 16 | `16-admin-deeplink-tokens.png` | Admin tab Deeplink tokens |
| 17 | `17-admin-playground.png` | Admin tab Thử API (Playground) |
| 18 | `18-admin-happy-hour.png` | Admin tab Happy Hour (danh sách + form) |
| 19 | `19-admin-vong-quay-kho-ve.png` | Admin tab Vòng quay & kho vé |
| 20 | `20-admin-qua-theo-user.png` | Admin tab Quà theo user |
| 21 | `21-admin-playground-trigger.png` | Playground sau khi Gửi trigger (response) |
| 22 | `22-admin-playground-deeplink.png` | Playground sau khi Cấp deeplink + curl mẫu |
| 23 | `23-admin-user-chi-tiet.png` | Dialog chi tiết user (cộng/trừ lượt, lịch sử) |
| 24 | `24-admin-qua-guide001.png` | Quà của GUIDE_001 (vé + voucher + lời chúc) |
