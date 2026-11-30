# Tuần 6 – System Design & Hiệu năng

::: tip Mục tiêu tuần
Trình bày được một bài system design có cấu trúc trong 45 phút và biết đo – tìm – sửa vấn đề hiệu năng của app .NET.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – Khung trả lời system design

👉 [**Vào học bài Ngày 1**](/weeks/week-6-day-1)


<Task id="w6-1">Học khung 6 bước (xem trang [System Design](/interview/system-design))</Task>

<Task id="w6-2">Ước lượng nhanh: QPS, dung lượng, băng thông (back-of-the-envelope)</Task>

<Task id="w6-3">Scale dọc vs ngang, stateless service, load balancer</Task>


### Ngày 2 – Các khối xây dựng

👉 [**Vào học bài Ngày 2**](/weeks/week-6-day-2)


<Task id="w6-4">Cache nhiều tầng, CDN</Task>

<Task id="w6-5">Sharding, replication, read replica, consistent hashing</Task>

<Task id="w6-6">Queue, rate limiter (token bucket, sliding window)</Task>


### Ngày 3 – Luyện đề 1 & 2

👉 [**Vào học bài Ngày 3**](/weeks/week-6-day-3)


<Task id="w6-7">Đề: URL shortener (vẽ sơ đồ + nói 45 phút)</Task>

<Task id="w6-8">Đề: Rate limiter phân tán</Task>

<Task id="w6-9">Tự ghi âm và nghe lại cách trình bày</Task>


### Ngày 4 – Luyện đề 3 & 4

👉 [**Vào học bài Ngày 4**](/weeks/week-6-day-4)


<Task id="w6-10">Đề: Hệ thống thông báo (email/SMS/push)</Task>

<Task id="w6-11">Đề: Hệ thống thanh toán / ví điện tử (idempotency, ledger, đối soát)</Task>

<Task id="w6-12">So sánh lời giải của mình với tài liệu tham khảo</Task>


### Ngày 5 – Đo hiệu năng .NET

👉 [**Vào học bài Ngày 5**](/weeks/week-6-day-5)


<Task id="w6-13"><code>dotnet-counters</code>, <code>dotnet-trace</code>, <code>dotnet-dump</code>, <code>dotnet-gcdump</code></Task>

<Task id="w6-14">Đọc flame graph (PerfView / Speedscope)</Task>

<Task id="w6-15">Load test với k6 hoặc NBomber</Task>


### Ngày 6 – Tối ưu

👉 [**Vào học bài Ngày 6**](/weeks/week-6-day-6)


<Task id="w6-16">Giảm cấp phát: pooling, <code>Span</code>, tránh LINQ trên hot path</Task>

<Task id="w6-17">Async I/O, connection pool, batch, pagination keyset</Task>

<Task id="w6-18">Tối ưu startup & bộ nhớ: Native AOT, trimming (biết khi nào nên dùng)</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-6-day-7)


<Task id="w6-19">Luyện lại 1 đề system design có bấm giờ</Task>

<Task id="w6-20">Ôn flashcard System design</Task>

<Task id="w6-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### Ước lượng nhanh (nhớ thuộc)
- 1 ngày ≈ 86.400 giây ≈ **10⁵ s**. 1 triệu request/ngày ≈ **12 QPS** trung bình; peak ≈ ×2–×5.
- Đọc RAM ~100 ns · SSD ~100 µs · mạng trong DC ~0,5 ms · DB query ~1–10 ms · liên lục địa ~150 ms.
- 1 instance ASP.NET Core đơn giản: vài nghìn – vài chục nghìn RPS (tuỳ I/O).

### Building blocks
- **Load balancer** (L4/L7), service **stateless** → scale ngang dễ.
- **Cache**: client → CDN → API (in-memory) → Redis → DB.
- **DB**: read replica cho đọc nhiều; **sharding** theo key khi ghi vượt 1 node; consistent hashing giảm di chuyển dữ liệu khi thêm node.
- **Queue**: san tải đột biến, tách xử lý chậm.
- **Rate limiter**: token bucket (cho phép burst), sliding window (chính xác hơn) — phân tán thì dùng Redis + Lua.

### Quy trình xử lý vấn đề hiệu năng
1. **Đo trước khi tối ưu** — có số liệu baseline (p50/p95/p99, RPS, CPU, GC).
2. Xác định nút thắt: CPU? I/O? lock? GC? thread pool?
3. Công cụ: `dotnet-counters monitor` (GC, thread pool queue, exception rate) → `dotnet-trace` (CPU sampling, flame graph) → `dotnet-gcdump` (heap) → APM.
4. Sửa một chỗ, đo lại, ghi kết quả.

```bash
dotnet-counters monitor -n MyApi --counters System.Runtime,Microsoft.AspNetCore.Hosting
dotnet-trace collect -n MyApi --profile cpu-sampling --duration 00:00:30
```

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Thiết kế URL shortener cho 100 triệu URL mới/tháng.</summary>

Yêu cầu: tạo link ngắn, redirect nhanh, đọc ≫ ghi (vd 100:1). Ước lượng: ~40 ghi/s, ~4.000 đọc/s; 5 năm ~6 tỷ bản ghi × ~500B ≈ 3TB. Sinh mã: base62 7 ký tự (62⁷ ≈ 3,5 nghìn tỷ) từ ID tăng dần (Snowflake/range cấp phát trước) hoặc hash + xử lý trùng. Lưu: KV store/NoSQL hoặc SQL shard theo mã. Redirect 301 (cache trình duyệt) vs 302 (đếm được click). Cache Redis + CDN cho link hot. Thống kê click qua queue → analytics store. Chống lạm dụng: rate limit, kiểm tra URL độc hại.

</details>

<details class="qa"><summary>Thiết kế rate limiter phân tán.</summary>

Đặt ở API gateway hoặc middleware. Thuật toán: token bucket (cho burst) hoặc sliding window counter. Trạng thái lưu Redis, thao tác atomic bằng Lua script/`INCR`+`EXPIRE`. Key theo user/API key/IP. Trả 429 + `Retry-After`. Cân nhắc: độ trễ thêm (Redis gần), Redis lỗi thì fail-open hay fail-closed, giới hạn cục bộ trong memory để giảm round-trip.

</details>

<details class="qa"><summary>Thiết kế hệ thống thanh toán/ví — điểm mấu chốt là gì?</summary>

Tính đúng quan trọng hơn tốc độ: **idempotency key** cho mọi API thanh toán; **sổ cái kép (double-entry ledger)** bất biến, chỉ thêm không sửa; transaction ACID trong ledger; trạng thái thanh toán là state machine; giao tiếp cổng thanh toán bất đồng bộ + webhook + **đối soát (reconciliation)** định kỳ; outbox cho event; audit log; mã hoá & tuân thủ PCI DSS; không dùng float cho tiền (`decimal`).

</details>

<details class="qa"><summary>API p99 latency tăng đột biến — bạn xử lý thế nào?</summary>

1) Xác định phạm vi: endpoint nào, từ khi nào, có deploy/tăng tải không. 2) Xem dashboard: CPU, memory, GC pause, thread pool queue length, DB latency, dependency latency (tracing). 3) Giả thuyết hay gặp: thread pool starvation do sync-over-async, GC Gen2 do cấp phát lớn, query chậm/lock, dependency chậm không có timeout, connection pool cạn. 4) Thu `dotnet-trace`/`dotnet-dump` khi sự cố đang xảy ra. 5) Giảm thiểu trước (rollback, scale, bật cache), tìm nguyên nhân gốc sau, viết postmortem.

</details>

<details class="qa"><summary>Sharding là gì? Chọn shard key thế nào?</summary>

Chia dữ liệu ra nhiều DB theo key. Shard key tốt: phân bố đều, truy vấn chính chỉ chạm 1 shard, ít thay đổi (vd `TenantId`, `UserId`). Tránh key tăng dần theo thời gian (dồn hết vào shard mới → hot spot). Khó khăn: query/transaction chéo shard, rebalancing (consistent hashing, virtual node), unique toàn cục.

</details>

<details class="qa"><summary>Thread pool starvation là gì, dấu hiệu và cách sửa?</summary>

Thread pool hết thread rảnh vì thread bị chặn đồng bộ (`.Result`, `Thread.Sleep`, I/O đồng bộ), pool chỉ thêm thread chậm (~1–2 thread/giây) → request xếp hàng, latency tăng vọt dù CPU thấp. Dấu hiệu: `ThreadPool Queue Length` cao, `Thread Count` tăng dần. Sửa: async xuyên suốt, bỏ sync-over-async; tạm thời có thể tăng `MinThreads` nhưng không phải giải pháp gốc.

</details>

<details class="qa"><summary>Keyset pagination khác offset pagination thế nào?</summary>

Offset (`OFFSET 100000 FETCH 20`) DB vẫn phải duyệt bỏ 100.000 dòng → càng về sau càng chậm, và dữ liệu thay đổi giữa các trang gây trùng/sót. Keyset (`WHERE (CreatedAt, Id) < (@lastCreatedAt, @lastId) ORDER BY ... FETCH 20`) dùng index seek → tốc độ ổn định, nhưng không nhảy thẳng tới trang N được. Hợp với infinite scroll / API cursor.

</details>

<details class="qa"><summary>Khi nào dùng Native AOT?</summary>

Khi cần khởi động nhanh, bộ nhớ thấp, image nhỏ: serverless, CLI, microservice scale-to-zero, container mật độ cao. Hạn chế: không reflection động/`Emit`, nhiều thư viện chưa tương thích (EF Core còn giới hạn), phải dùng source generator (JSON), build lâu hơn, throughput đỉnh có thể thấp hơn JIT có PGO.

</details>

## Bài thực hành

1. Viết tài liệu thiết kế 1–2 trang cho **URL shortener** và **notification system** (sơ đồ bằng Mermaid hoặc Excalidraw) — đưa lên mục [System Design](/interview/system-design).
2. Load test API capstone bằng **k6** (50 → 500 VU), ghi p95/p99.
3. Cố ý chèn `.Result` vào một endpoint, chạy load test, quan sát starvation bằng `dotnet-counters`, rồi sửa và đo lại.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [System Design Primer](https://github.com/donnemartin/system-design-primer)
- [ByteByteGo](https://bytebytego.com/) — *System Design Interview* Vol 1 & 2 (Alex Xu)
- [.NET diagnostic tools](https://learn.microsoft.com/dotnet/core/diagnostics/)
- [Performance improvements in .NET (blog Stephen Toub hằng năm)](https://devblogs.microsoft.com/dotnet/tag/performance/)
