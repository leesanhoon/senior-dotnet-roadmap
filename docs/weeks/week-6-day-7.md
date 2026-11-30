# Tuần 6 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Ngày tổng hợp Tuần 6 – System Design & Hiệu năng. Trọng tâm là **luyện lại một đề có bấm giờ** để biến khung 6 bước thành phản xạ, ôn các khối xây dựng bằng flashcard, và viết nhật ký để biết mình còn yếu ở đâu trước hai tuần cuối. Thời lượng: ~100 phút (45 phút luyện đề + 15 phút tự chấm + 20 phút flashcard + 20 phút nhật ký).
:::

## Checklist hôm nay

<Task id="w6-19">Luyện lại 1 đề system design có bấm giờ</Task>

<Task id="w6-20">Ôn flashcard System design</Task>

<Task id="w6-21">Nhật ký tuần</Task>

## 1. Luyện lại một đề system design có bấm giờ

### 1.1. Bảng tóm tắt cả tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | Khung trả lời | 6 bước + phân bổ thời gian; 1 ngày ≈ 10⁵ s; scale dọc vs ngang; stateless; L4/L7 LB |
| 2 | Khối xây dựng | Cache nhiều tầng, CDN; replication + lag; sharding + shard key; consistent hashing; queue; token bucket / sliding window |
| 3 | Đề 1 & 2 | URL shortener: base62, range allocation, 302, cache; Rate limiter: Redis + Lua, fail-open, hot key |
| 4 | Đề 3 & 4 | Notification: queue theo ưu tiên, chống trùng, nhà cung cấp dự phòng; Ví: double-entry ledger, khoá có thứ tự, Unknown ≠ Failed, đối soát |
| 5 | Đo hiệu năng | counters → trace → gcdump → dump; flame graph; k6/NBomber open model |
| 6 | Tối ưu | Span, pooling, tránh LINQ hot path; async, pool, batch, keyset; Native AOT/trimming/R2R |

### 1.2. Chọn đề

Chọn **một đề bạn chưa làm** trong danh sách ở trang [System Design](/interview/system-design) — ưu tiên đề có liên quan tới công ty mục tiêu:

| Đề | Gợi ý phần khó để đi sâu |
|---|---|
| Chat realtime | WebSocket/SignalR scale-out (backplane), presence, lưu & đồng bộ tin nhắn, thứ tự |
| News feed | Fan-out on write vs on read, người nổi tiếng (hybrid), cache timeline |
| Đặt vé / flash sale | Chống bán vượt (atomic decrement, reservation có hạn), hàng đợi phòng chờ |
| Upload & xử lý file | Pre-signed URL, xử lý bất đồng bộ, CDN, virus scan |

Nếu muốn làm lại đề cũ, **đổi một ràng buộc**: URL shortener ×100 tải và đa vùng; ví điện tử đa tiền tệ; thông báo có yêu cầu "đúng một lần" cho giao dịch.

### 1.3. Kịch bản 45 phút (dán lên góc bàn)

```
00:00  Đọc đề. Hỏi 5–7 câu làm rõ, viết GIẢ ĐỊNH lên bảng.             mốc 05:00
05:00  Ước lượng: QPS đọc/ghi + đỉnh, lưu trữ, băng thông, cache.
       → Nói 1–2 KẾT LUẬN từ số ("đọc nhiều → cache", "ghi ít → 1 DB").  mốc 10:00
10:00  API (3–5 endpoint) + bảng/collection chính + khoá/index.          mốc 15:00
15:00  Sơ đồ tổng thể. Đi qua 1 luồng ghi + 1 luồng đọc.                 mốc 25:00
25:00  "Phần khó nhất là X" → 2 phương án, so sánh, chọn.
       Xử lý lỗi: timeout, retry, idempotency, nhân bản, hot spot.      mốc 40:00
40:00  Tổng kết: điểm nghẽn, giám sát (3 metric), ×10 tải, đánh đổi.     mốc 45:00
```

### 1.4. Lời giải khung mẫu: Đặt vé / flash sale (để đối chiếu sau khi làm)

Chỉ đọc **sau khi** bạn đã tự làm 45 phút.

**Yêu cầu:** bán 10.000 vé concert mở bán 20:00; 1 triệu người truy cập trong 5 phút đầu; **không bán vượt**; mỗi người tối đa 4 vé; giữ chỗ 10 phút để thanh toán.

**Ước lượng:** 1M người × ~10 request trong 5 phút ≈ 10⁷ / 300 s ≈ **33.000 RPS** đỉnh — nhưng chỉ 10.000 vé → 99% request sẽ thất bại; mục tiêu là **từ chối rẻ và công bằng**.

**Thiết kế:**

```
Người dùng ─> CDN (trang tĩnh, đếm ngược) ─> [Phòng chờ ảo / Queue-it style]
                                               │ cấp token theo tốc độ (vd 500 người/s)
                                               ▼
                                      [Booking API (stateless)]
                                       │ 1. Redis: DECRBY stock (Lua: kiểm tra >= qty)
                                       │ 2. Thành công → tạo Reservation (Pending, hết hạn 10')
                                       │    ghi DB + outbox
                                       ▼
                                   [SQL: Reservations, Orders] ──> [Payment saga]
                                       ▲
                       [Expiry worker] ─┘ hết 10' chưa trả tiền → INCRBY stock, huỷ giữ chỗ
```

**Đi sâu — chống bán vượt:**

```csharp
// Lua nguyên tử: chỉ trừ khi còn đủ, đồng thời giới hạn 4 vé/người
const string ReserveScript = """
    local stock = tonumber(redis.call('GET', KEYS[1]) or '0')
    local qty = tonumber(ARGV[1])
    local bought = tonumber(redis.call('HGET', KEYS[2], ARGV[2]) or '0')
    if bought + qty > 4 then return -2 end      -- vượt hạn mức mỗi người
    if stock < qty then return -1 end           -- hết vé
    redis.call('DECRBY', KEYS[1], qty)
    redis.call('HINCRBY', KEYS[2], ARGV[2], qty)
    return stock - qty
    """;
// KEYS: {event:42}:stock, {event:42}:per-user  (cùng hash tag → cùng slot trên Redis Cluster)
```

Redis là "cổng" nhanh; **DB là nguồn sự thật**: bảng vé có ràng buộc (vd `UPDATE Events SET Sold = Sold + @q WHERE Id=@id AND Sold + @q <= Capacity`) để nếu Redis lệch (mất dữ liệu khi failover) thì DB vẫn chặn bán vượt. Đối soát Redis ↔ DB định kỳ.

**Đánh đổi:** phòng chờ làm người dùng phải chờ nhưng bảo vệ hệ thống và công bằng; Redis cho tốc độ nhưng cần DB constraint làm lưới an toàn; giữ chỗ 10 phút có thể làm vé "ảo hết" rồi nhả lại.

### 1.5. Tự chấm sau khi luyện

Dùng phiếu 16 điểm ở [Ngày 3](/weeks/week-6-day-3) và checklist trang System Design. Ghi lại:
- Tổng điểm lần này: …/16 (so với lần trước: …).
- Mốc thời gian bị lệch nhiều nhất: …
- Một câu nói hay nhất (để dùng lại) và một câu cần sửa.

::: tip Biến điểm yếu thành mẫu câu
Nếu luôn quên giám sát ở bước 6, hãy thuộc mẫu: "Tôi sẽ theo dõi ba chỉ số: p99 latency của [luồng chính], tỷ lệ lỗi, và [chỉ số nghiệp vụ, vd số vé bán/phút]; alert theo burn rate SLO." Một mẫu câu thuộc lòng giải quyết một lỗi lặp lại.
:::

## 2. Ôn flashcard System design

Vào trang [Flashcard](/flashcards), chọn chủ đề **System design**:

1. Tự trả lời thành tiếng trước khi lật thẻ; với thẻ về ước lượng, **nhẩm số ra giấy**.
2. Chấm thật lòng; thẻ chưa thuộc sẽ quay lại sớm.
3. Sau đó ôn nhanh chủ đề **Phân tán** (tuần 5) — các đề system design luôn dùng outbox, idempotency, saga, resilience.

Các câu tự luyện nhanh (không có trong flashcard, nhẩm trong 30 giây mỗi câu):

| Câu | Đáp án gọn |
|---|---|
| 1 triệu request/ngày ≈ ? QPS | ≈ 12 |
| 62⁷ ≈ ? | ≈ 3,5 × 10¹² |
| Thêm node thứ 5 vào 4 node, `hash % N` dời bao nhiêu key? | ≈ 80% |
| Consistent hashing dời bao nhiêu? | ≈ 1/5 = 20% |
| SLO 99,9% / 30 ngày cho phép hỏng bao lâu? | ≈ 43 phút |
| Round-trip trong datacenter? Đọc RAM? | ~0,5 ms; ~100 ns |
| 10.000 QPS × 1 KB response = ? | 10 MB/s ≈ 80 Mbps |

## 3. Nhật ký tuần

Ghi vào trang [Nhật ký](/journal/). Mẫu điền sẵn ví dụ — thay bằng nội dung thật của bạn:

```md
## Nhật ký Tuần 6 – System Design & Hiệu năng (ngày ...)

### Đã hoàn thành
- [x] Học khung 6 bước, thuộc mốc thời gian
- [x] Luyện 4 đề: URL shortener (11/16), rate limiter (12/16), notification (10/16), ví (9/16)
- [x] Luyện lại đề flash sale có bấm giờ: 13/16
- [x] Chạy dotnet-counters/trace trên SickApi, tìm ra 3/4 lỗi
- [ ] Load test capstone bằng k6 (dời sang tuần 7, gắn vào CI)

### 3 điều hiểu sâu nhất
1. Con số ước lượng phải dẫn tới quyết định, không chỉ để trình diễn
2. Ví điện tử: timeout khi gọi ngân hàng là trạng thái Unknown, không phải Failed
3. Flame graph CPU không thấy thời gian chờ — chậm mà CPU thấp thì nghi starvation/I/O

### Điểm yếu cần luyện
1. Hay hết giờ ở bước 4 vì vẽ quá chi tiết → vẽ khối lớn trước
2. Quên nói giám sát ở bước 6 → thuộc mẫu câu "ba chỉ số"
3. Lúng túng khi bị hỏi "nếu tải ×10" → chuẩn bị sẵn: cache, replica, shard, queue

### Số liệu
- Tổng giờ học: 12 giờ
- Điểm system design trung bình: 11/16 → mục tiêu 13/16 ở mock tuần 8
- Flashcard System design: thuộc 5/7

### Kế hoạch tuần 7 (Testing & DevOps)
- Mỗi sáng nhẩm 1 bài ước lượng (5 phút)
- Đưa k6 threshold vào pipeline CI của capstone
- Cuối tuần 7 luyện thêm 1 đề: chat realtime
```

Câu hỏi phản tư:
- Đề nào tôi sợ nhất nếu gặp ngày mai? Vì sao? Phần nào trong đề đó tôi chưa có "mẫu câu"?
- Tôi đã thực sự chạy công cụ đo hiệu năng nào trên code của mình? Có số liệu trước/sau nào đưa được vào CV không?
- Nếu người phỏng vấn yêu cầu "tối ưu API này", tôi sẽ bắt đầu bằng câu gì? (Gợi ý: "Trước tiên tôi đo…")

## Tự kiểm tra

<details class="qa"><summary>Nêu 6 bước system design và thời lượng từng bước.</summary>

Làm rõ yêu cầu (5') → ước lượng (5') → API + mô hình dữ liệu (5') → thiết kế tổng thể, đi qua luồng đọc/ghi (10') → đi sâu 1–2 phần khó, so sánh phương án (15') → tổng kết: điểm nghẽn, giám sát, mở rộng, đánh đổi (5').

</details>

<details class="qa"><summary>Thiết kế chống bán vượt trong flash sale.</summary>

Phòng chờ ảo cấp quyền vào theo tốc độ; trừ tồn kho nguyên tử trên Redis bằng Lua (kiểm tra đủ hàng + hạn mức mỗi người); tạo giữ chỗ có hạn, hết hạn thì trả lại tồn kho; DB có ràng buộc `Sold + q <= Capacity` làm lưới an toàn cuối; đối soát Redis ↔ DB. Mọi request đặt chỗ mang idempotency key.

</details>

<details class="qa"><summary>Khi được hỏi "hệ thống của bạn chịu tải ×10 thế nào?", bạn trả lời theo trình tự nào?</summary>

Xác định thành phần nghẽn đầu tiên dựa trên ước lượng; tầng app stateless → thêm instance/autoscale; đọc → cache nhiều tầng + CDN + read replica; ghi → batch, queue san tải, tách DB theo chức năng, cuối cùng shard theo khoá phù hợp; kiểm chứng bằng load test open model và theo dõi SLO.

</details>

<details class="qa"><summary>API chậm sau khi deploy. Quy trình từ đo đến sửa?</summary>

So sánh metric trước/sau deploy (p99, RPS, CPU, allocation, GC, thread pool) → trace phân tán tìm span chậm → nếu CPU: `dotnet-trace` + flame graph; nếu bộ nhớ: `dotnet-gcdump`; nếu treo/chờ: `dotnet-dump`, kiểm tra starvation/pool → sửa một thứ → load test cùng kịch bản đo lại → rollback nếu cần trong lúc điều tra.

</details>

## Nhớ nhanh

- System design = yêu cầu → số → API/data → sơ đồ → đi sâu → đánh đổi; luôn nói giả định thành tiếng.
- Mỗi con số phải kết thúc bằng một quyết định thiết kế.
- Khối xây dựng: cache/CDN, replica, shard + consistent hashing, queue, rate limiter.
- Tiền và tồn kho: nguyên tử + idempotent + ràng buộc DB làm lưới an toàn + đối soát.
- Hiệu năng: đo trước (counters/trace/dump), sửa một thứ, đo lại bằng load test open model.
- Tối ưu hot path: ít cấp phát, async đúng, batch, keyset; AOT chỉ khi cold start là vấn đề.
- Luyện có bấm giờ + ghi âm + phiếu chấm; biến lỗi lặp lại thành mẫu câu.

[← Về Tuần 6](/weeks/week-6)
