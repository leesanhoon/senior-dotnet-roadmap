# System Design

## Khung trả lời 45 phút

1. **Làm rõ yêu cầu (5 phút)** — chức năng chính, người dùng, quy mô, yêu cầu phi chức năng (latency, availability, consistency). *Đừng nhảy vào vẽ ngay.*
2. **Ước lượng (5 phút)** — QPS đọc/ghi, dung lượng lưu trữ, băng thông.
3. **API & mô hình dữ liệu (5 phút)** — các endpoint chính, bảng/collection chính.
4. **Thiết kế tổng thể (10 phút)** — client → LB → service → cache → DB → queue.
5. **Đi sâu (15 phút)** — 1–2 phần khó nhất: scale DB, cache, nhất quán, xử lý lỗi.
6. **Tổng kết (5 phút)** — điểm nghẽn, giám sát, hướng mở rộng, đánh đổi đã chọn.

## Checklist tự chấm

- [ ] Hỏi làm rõ yêu cầu và quy mô trước khi thiết kế
- [ ] Có con số ước lượng
- [ ] Service stateless, scale ngang được
- [ ] Có chiến lược cache và invalidation
- [ ] Giải thích lựa chọn DB và cách scale (replica/shard)
- [ ] Xử lý lỗi: timeout, retry, idempotency, queue
- [ ] Có giám sát (metrics, logs, traces, alert)
- [ ] Nêu rõ đánh đổi và phương án thay thế

## Đề luyện tập

| Đề | Trọng tâm |
|---|---|
| URL shortener | sinh ID, cache, đọc ≫ ghi |
| Rate limiter phân tán | thuật toán, Redis, atomic |
| Hệ thống thông báo | queue, retry, ưu tiên, template, nhiều kênh |
| Thanh toán / ví điện tử | idempotency, ledger, đối soát, nhất quán |
| Chat realtime | WebSocket/SignalR, presence, lưu tin nhắn, fan-out |
| News feed | fan-out on write vs read, cache timeline |
| Đặt vé / flash sale | chống bán vượt, khoá tồn kho, hàng đợi |
| Upload & xử lý file | pre-signed URL, xử lý bất đồng bộ, CDN |

## Lời giải của tôi

> Thêm file vào `docs/interview/` cho mỗi đề đã luyện và liên kết tại đây.
