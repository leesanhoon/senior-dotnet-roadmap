# Tuần 3 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Ngày tổng hợp: nhìn lại toàn bộ mảng **Dữ liệu** (EF Core, SQL Server, transaction, Dapper, thiết kế DB, cache), luyện trả lời thành tiếng các câu hỏi tổng hợp, ôn flashcard và viết nhật ký tuần. Mục tiêu không phải học thêm mà là **nói trôi chảy** những gì đã học, kèm ví dụ thực tế. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w3-19">Trả lời thành tiếng câu hỏi tuần 3</Task>

<Task id="w3-20">Ôn flashcard Dữ liệu</Task>

<Task id="w3-21">Nhật ký tuần</Task>

## 1. Trả lời thành tiếng câu hỏi tuần 3

### 1.1 Bảng tóm tắt cả tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | EF Core cơ bản sâu | ChangeTracker (state, snapshot, identity map); `AsNoTracking`; `DbContext` Scoped, không thread-safe; factory cho worker; xem SQL bằng `LogTo`/`ToQueryString` |
| 2 | Hiệu năng EF Core | N+1 → projection/`Include`; cartesian → split query; `ExecuteUpdate/Delete`; `SqlBulkCopy`; RowVersion → 409 |
| 3 | Index SQL Server | Clustered vs non-clustered; covering `INCLUDE`; thứ tự cột composite; seek/scan/key lookup; SARGable; parameter sniffing; statistics |
| 4 | Transaction | ACID; isolation level & 3 hiện tượng đọc; RCSI; deadlock 1205; transaction EF + retry strategy; tránh 2PC → outbox |
| 5 | Dapper & thiết kế DB | Dapper cho read/báo cáo; multi-mapping; chuẩn hoá vs phi chuẩn hoá; soft delete + filtered unique; audit interceptor; partitioning; expand/contract |
| 6 | Cache | Cache-aside/write-through/write-behind; TTL & invalidation; `IMemoryCache`/`IDistributedCache`/`HybridCache`; stampede; hot key; Redis data structures |

### 1.2 Cách luyện nói

Mỗi câu hỏi bên dưới:

1. Đọc câu hỏi, **đóng màn hình hoặc nhìn đi chỗ khác**, bấm đồng hồ.
2. Trả lời thành tiếng **60–120 giây** theo khung: **Định nghĩa → Vì sao/cơ chế → Ví dụ thực tế → Đánh đổi/lỗi thường gặp**.
3. Ghi âm bằng điện thoại. Nghe lại: có ậm ừ nhiều không, có thiếu ý "đánh đổi" không, có ví dụ cụ thể không.
4. Mở đáp án, đánh dấu ý còn thiếu, nói lại lần hai.

::: tip Mẹo nói như Senior
- Luôn kết thúc bằng **đánh đổi**: "...nhưng đổi lại thì ..." hoặc "tuỳ trường hợp: nếu A thì..., nếu B thì...".
- Gắn với **số đo**: "giảm logical reads từ 30.000 xuống 4", "p95 từ 800 ms xuống 60 ms".
- Kể **sự cố thật** đã gặp (hoặc đã đọc kỹ): N+1 ở màn hình danh sách, deadlock lúc cao điểm, cache stale sau deploy.
:::

### 1.3 Câu hỏi tổng hợp tuần 3

<details class="qa"><summary>Một API danh sách đơn hàng p95 = 2 giây. Bạn điều tra và tối ưu theo trình tự nào?</summary>

1. **Đo**: APM/OpenTelemetry xem thời gian nằm ở đâu (SQL? serialize? gọi ngoài?), đếm số câu SQL mỗi request.
2. **N+1**: nhiều câu SQL giống nhau → projection `Select` sang DTO, tắt lazy loading.
3. **Lấy thừa**: bỏ `Include` không cần, chỉ lấy cột cần, phân trang (keyset nếu bảng lớn).
4. **SQL chậm**: lấy SQL (`ToQueryString`/log) chạy trong SSMS với actual plan; tìm scan/key lookup/sort; thêm covering index đúng thứ tự cột; sửa điều kiện không SARGable.
5. **Tracking**: `AsNoTracking` cho đọc.
6. **Cache** nếu dữ liệu chấp nhận cũ vài giây và đọc nhiều (`HybridCache`).
7. Đo lại, so sánh p95 trước/sau, thêm test đếm số query để chống regression.

</details>

<details class="qa"><summary>Giải thích change tracking và khi nào bạn tắt nó.</summary>

EF giữ mỗi entity đã nạp trong ChangeTracker với state, snapshot giá trị gốc và identity map; `SaveChanges` gọi `DetectChanges` để sinh UPDATE đúng cột. Tắt (`AsNoTracking`, hoặc mặc định `NoTracking` cho read context) với mọi query chỉ đọc; projection DTO thì vốn không track. Cần gộp instance trùng khi không track → `AsNoTrackingWithIdentityResolution`. Import lớn → batch + `ChangeTracker.Clear()`.

</details>

<details class="qa"><summary>Hai người cùng sửa một đơn hàng. Làm sao để không mất dữ liệu của người sửa trước?</summary>

Optimistic concurrency: cột `rowversion` (`[Timestamp]`), client nhận version khi GET (ETag), gửi lại khi PUT (`If-Match`); server gán `OriginalValue` = version client gửi; EF sinh `WHERE RowVersion = @v`; 0 dòng → `DbUpdateConcurrencyException` → 409/412, client tải lại. Với thao tác cộng dồn (tồn kho) dùng UPDATE atomic có điều kiện. Pessimistic (`UPDLOCK`) chỉ cho đoạn ngắn trong transaction, không giữ khoá trong lúc người dùng suy nghĩ.

</details>

<details class="qa"><summary>Thiết kế index cho query: lọc theo <code>TenantId</code>, <code>Status</code>, khoảng <code>CreatedAt</code>, sắp xếp <code>CreatedAt DESC</code>, lấy 5 cột.</summary>

Composite `(TenantId, Status, CreatedAt DESC)` — hai cột so sánh bằng trước, cột khoảng/sắp xếp sau — và `INCLUDE` các cột còn lại trong SELECT để covering, tránh key lookup và sort. Kiểm tra bằng actual plan: Index Seek + Top, không Sort/Lookup; đo `logical reads`. Cân nhắc chi phí ghi và gộp với index hiện có cùng tiền tố.

</details>

<details class="qa"><summary>Query nhanh hôm qua, hôm nay chậm, không ai đổi code. Bạn nghĩ đến những nguyên nhân nào?</summary>

Parameter sniffing (plan cache tạo theo giá trị lệch, sau restart/recompile), statistics cũ (đặc biệt dữ liệu mới vượt histogram), dữ liệu tăng làm plan cũ không còn phù hợp, blocking/deadlock (job nặng chạy cùng lúc), index bị xoá/phân mảnh, tài nguyên server (tempdb, IO). Công cụ: Query Store (regressed queries, so plan), `sys.dm_exec_requests`, actual plan so estimated vs actual rows. Xử lý: force plan, `UPDATE STATISTICS`, `OPTION (RECOMPILE)`, sửa index.

</details>

<details class="qa"><summary>Isolation level nào bạn dùng cho hệ OLTP và vì sao? RCSI có rủi ro gì?</summary>

Thường Read Committed + bật RCSI: đọc theo phiên bản nên đọc không chặn ghi, giảm blocking/deadlock. Rủi ro: tải tempdb (version store), và mẫu "đọc giá trị → kiểm tra → ghi" ở hai câu lệnh có thể sai vì hai transaction cùng đọc bản cũ → dùng UPDATE có điều kiện, `UPDLOCK`, optimistic concurrency hoặc unique constraint. Cần đọc nhất quán cả transaction (báo cáo nhiều câu) → Snapshot isolation.

</details>

<details class="qa"><summary>Tạo đơn hàng xong cần publish sự kiện lên message broker. Làm sao để không mất sự kiện và không publish sự kiện của đơn bị rollback?</summary>

Transactional outbox: trong cùng `SaveChanges` (cùng transaction local) ghi `Order` và một dòng `OutboxMessage`. Worker nền đọc outbox chưa gửi, publish, đánh dấu đã gửi; lỗi thì thử lại → at-least-once nên consumer phải idempotent (lưu message id đã xử lý). Không dùng distributed transaction (2PC) vì broker không hỗ trợ, giữ lock lâu, MSDTC không có trên Linux.

</details>

<details class="qa"><summary>EF Core hay Dapper cho dự án mới? Bảo vệ lựa chọn của bạn.</summary>

Mặc định EF Core cho write side: aggregate, change tracking, migration, LINQ an toàn kiểu, năng suất cao; hiệu năng đọc đủ tốt với projection + `AsNoTracking`. Thêm Dapper (hoặc `SqlQuery<T>` của EF 8+) cho báo cáo/truy vấn phức tạp, hot path cần SQL tay. Đây là cách phân chia tự nhiên theo CQRS. Quyết định dựa trên kỹ năng team và loại workload, không phải "Dapper nhanh hơn" chung chung.

</details>

<details class="qa"><summary>Cần đổi kiểu cột <code>Phone</code> từ <code>int</code> sang <code>varchar(20)</code> trên bảng lớn, hệ thống chạy 24/7. Kế hoạch?</summary>

Expand/contract: thêm cột `PhoneText varchar(20) NULL` → deploy code ghi cả hai → backfill theo lô `UPDATE TOP (5000)` có nghỉ → deploy code đọc cột mới → ngừng ghi cột cũ → release sau xoá cột cũ (và đổi tên nếu cần cũng theo cùng cách). Migration chạy bằng script idempotent/bundle trong pipeline; mỗi bước tương thích ngược để rollback code an toàn; theo dõi lock/log trong lúc backfill.

</details>

<details class="qa"><summary>Trang chủ thương mại điện tử chịu 20.000 request/giây. Bạn thiết kế cache thế nào?</summary>

`HybridCache`: L1 in-memory mỗi instance (TTL ngắn ~30–60 s) + L2 Redis (TTL vài phút); cache-aside qua `GetOrCreateAsync` (single-flight chống stampede trong instance); TTL jitter; tag để invalidate theo danh mục; khi sản phẩm đổi giá → xoá key + publish event để các instance xoá L1. Hot key (sản phẩm flash sale) → L1 gánh phần lớn, có thể nhân bản key trên Redis. Negative caching cho id không tồn tại. Theo dõi hit ratio, latency Redis, eviction.

</details>

## 2. Ôn flashcard Dữ liệu

Trang [Flashcard](/flashcards) có bộ thẻ ôn ngắt quãng (spaced repetition).

Cách làm hôm nay:

1. Vào [/flashcards](/flashcards), ở ô chọn chủ đề chọn **"Dữ liệu"**.
2. Với mỗi thẻ: tự trả lời **thành tiếng** trước khi lật — không chỉ "nghĩ là biết".
3. Đánh giá trung thực: nếu trả lời thiếu ý chính (ví dụ nói "covering index" mà không nhắc key lookup), chấm là chưa thuộc để thẻ quay lại sớm.
4. Ôn đến khi hết thẻ đến hạn. Thẻ nào sai ≥2 lần → mở lại bài ngày tương ứng (bảng ở mục 1.1) đọc lại phần đó.
5. Tự viết thêm 3–5 thẻ của riêng bạn vào sổ tay cho những điểm hay quên, ví dụ:
   - "`TransactionScope` isolation mặc định?" → Serializable.
   - "Lỗi deadlock của SQL Server?" → 1205, nạn nhân bị rollback, cần retry.
   - "`ExecuteUpdate` có chạy `SaveChangesInterceptor` không?" → Không.

## 3. Nhật ký tuần

Nhật ký giúp bạn thấy tiến bộ và — quan trọng hơn — tích luỹ **câu chuyện** để kể trong phỏng vấn. Ghi vào trang [Nhật ký](/journal/) hoặc sổ tay riêng, 15–20 phút.

### 3.1 Mẫu nhật ký tuần 3

```md
## Nhật ký Tuần 3 – Dữ liệu (ngày ..../..../....)

### Đã hoàn thành
- [ ] 6 bài học + bài ôn tập
- [ ] Bài thực hành: N+1 → projection (số query trước/sau: ... / ...)
- [ ] Covering index (logical reads trước/sau: ... / ...)
- [ ] RowVersion + test 409
- [ ] Redis cache-aside / HybridCache

### 3 điều quan trọng nhất học được
1.
2.
3.

### Điều còn mơ hồ (cần ôn lại)
- Ví dụ: khác biệt RCSI và Snapshot khi ghi xung đột
-

### Câu chuyện thực tế có thể kể (STAR ngắn)
- Situation: màn hình ... chậm ... giây
- Task: tôi được giao ...
- Action: bật log SQL, phát hiện ..., thêm index ..., đổi sang projection ...
- Result: p95 từ ... ms xuống ... ms, số query từ ... xuống ...

### Tự chấm (1–5)
- EF Core: _ / 5
- Index & execution plan: _ / 5
- Transaction & concurrency: _ / 5
- Thiết kế DB & migration: _ / 5
- Cache & Redis: _ / 5

### Kế hoạch tuần sau
- Ôn lại phần điểm thấp nhất: ...
- Chuẩn bị cho Tuần 4 (Kiến trúc): ...
```

### 3.2 Gợi ý điền phần "câu chuyện"

Nếu bạn chưa gặp sự cố tương tự trong công việc, hãy **tự tạo** từ bài thực hành: "Tôi dựng DB 100.000 đơn, màn hình danh sách gây 101 query (N+1), mất 1,8 s; sau khi đổi sang projection còn 1 query, 40 ms; thêm covering index giảm logical reads từ 12.000 xuống 6." Con số do chính bạn đo sẽ thuyết phục hơn mọi định nghĩa.

## Tự kiểm tra

<details class="qa"><summary>Nói trong 30 giây: ba nguyên nhân phổ biến nhất khiến ứng dụng EF Core chậm.</summary>

N+1 (lazy loading hoặc query trong vòng lặp), lấy thừa dữ liệu (`Include` cả đồ thị, tracking cho query đọc, cartesian explosion), và thiếu index / điều kiện không SARGable phía SQL. Sửa bằng projection, `AsNoTracking`, split query, covering index — và luôn đo bằng log SQL + execution plan.

</details>

<details class="qa"><summary>Nói trong 30 giây: vì sao <code>NOLOCK</code> không phải giải pháp cho blocking?</summary>

`NOLOCK` = Read Uncommitted: đọc dữ liệu chưa commit có thể bị rollback, và có thể đọc trùng/sót dòng khi page split xảy ra lúc scan — sai số liệu âm thầm. Giải pháp đúng cho blocking đọc–ghi là RCSI (đọc theo phiên bản), transaction ngắn và index tốt.

</details>

<details class="qa"><summary>Nói trong 30 giây: chọn TTL cho cache thế nào?</summary>

Bắt đầu từ nghiệp vụ: dữ liệu được phép cũ tối đa bao lâu. Đặt absolute expiration theo đó, thêm jitter để tránh hết hạn đồng loạt, L1 ngắn hơn L2 để giảm lệch giữa các instance, và vẫn xoá key chủ động khi ghi — TTL chỉ là lưới an toàn.

</details>

<details class="qa"><summary>Nói trong 30 giây: expand/contract là gì?</summary>

Kỹ thuật thay đổi schema không downtime: chia thay đổi phá vỡ thành các bước tương thích ngược — thêm cấu trúc mới, ghi song song, backfill, chuyển đọc, ngừng dùng cấu trúc cũ, rồi mới xoá ở release sau. Nhờ đó code cũ và mới cùng chạy được trong lúc rolling deploy và luôn rollback được.

</details>

## Nhớ nhanh

- Trả lời theo khung: định nghĩa → cơ chế → ví dụ → đánh đổi.
- Luôn có số đo: số query, logical reads, p95.
- EF: projection + `AsNoTracking` cho đọc; `DbContext` ngắn hạn; RowVersion cho concurrency.
- SQL: covering index đúng thứ tự cột, SARGable, nghi parameter sniffing khi "đột nhiên chậm".
- Transaction: RCSI cho OLTP, khoá theo thứ tự + retry deadlock, outbox thay 2PC.
- Thiết kế: 3NF mặc định, soft delete có filtered unique index, expand/contract khi migrate.
- Cache: cache-aside + TTL + xoá key khi ghi; `HybridCache` chống stampede.

[← Về Tuần 3](/weeks/week-3)
