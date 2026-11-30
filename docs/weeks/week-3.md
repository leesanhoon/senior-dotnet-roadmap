# Tuần 3 – Dữ liệu: EF Core, SQL, Cache

::: tip Mục tiêu tuần
Viết truy vấn nhanh và đúng: hiểu EF Core sinh SQL gì, index hoạt động ra sao, transaction/isolation, và chiến lược cache.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – EF Core cơ bản sâu

👉 [**Vào học bài Ngày 1**](/weeks/week-3-day-1)


<Task id="w3-1">Change tracking, <code>AsNoTracking</code>, <code>AsNoTrackingWithIdentityResolution</code></Task>

<Task id="w3-2">Vòng đời <code>DbContext</code>, <code>DbContextPool</code>, <code>IDbContextFactory</code></Task>

<Task id="w3-3">Xem SQL sinh ra: <code>LogTo</code>, <code>ToQueryString()</code></Task>


### Ngày 2 – Hiệu năng EF Core

👉 [**Vào học bài Ngày 2**](/weeks/week-3-day-2)


<Task id="w3-4">Lỗi N+1, <code>Include</code> vs projection <code>Select</code>, split query</Task>

<Task id="w3-5">Compiled query, <code>ExecuteUpdate</code>/<code>ExecuteDelete</code>, bulk operations</Task>

<Task id="w3-6">Optimistic concurrency với <code>RowVersion</code>, xử lý <code>DbUpdateConcurrencyException</code></Task>


### Ngày 3 – SQL Server: index

👉 [**Vào học bài Ngày 3**](/weeks/week-3-day-3)


<Task id="w3-7">Clustered vs non-clustered, covering index (<code>INCLUDE</code>), composite index & thứ tự cột</Task>

<Task id="w3-8">Đọc execution plan: seek vs scan, key lookup, SARGable</Task>

<Task id="w3-9">Parameter sniffing, statistics</Task>


### Ngày 4 – Transaction

👉 [**Vào học bài Ngày 4**](/weeks/week-3-day-4)


<Task id="w3-10">ACID, isolation level: Read Uncommitted → Serializable, Snapshot/RCSI</Task>

<Task id="w3-11">Dirty/non-repeatable/phantom read, deadlock và cách giảm</Task>

<Task id="w3-12">Transaction trong EF Core, <code>TransactionScope</code>, transaction phân tán (vì sao nên tránh)</Task>


### Ngày 5 – Dapper & thiết kế DB

👉 [**Vào học bài Ngày 5**](/weeks/week-3-day-5)


<Task id="w3-13">Dapper: khi nào chọn thay EF Core, multi-mapping</Task>

<Task id="w3-14">Chuẩn hoá vs phi chuẩn hoá, soft delete, audit column, partitioning</Task>

<Task id="w3-15">Migration an toàn khi deploy không downtime (expand/contract)</Task>


### Ngày 6 – Cache

👉 [**Vào học bài Ngày 6**](/weeks/week-3-day-6)


<Task id="w3-16">Cache-aside, write-through, write-behind; TTL & invalidation</Task>

<Task id="w3-17"><code>IMemoryCache</code>, <code>IDistributedCache</code>/Redis, <code>HybridCache</code> (.NET 9)</Task>

<Task id="w3-18">Cache stampede, hot key; Redis data structures cơ bản</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-3-day-7)


<Task id="w3-19">Trả lời thành tiếng câu hỏi tuần 3</Task>

<Task id="w3-20">Ôn flashcard Dữ liệu</Task>

<Task id="w3-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### N+1 và cách sửa
```csharp
// N+1: 1 query lấy orders + N query lấy Customer (lazy loading)
foreach (var o in db.Orders.ToList()) Console.WriteLine(o.Customer.Name);

// Sửa: projection – chỉ lấy cột cần, 1 query, không tracking
var rows = await db.Orders
    .Where(o => o.CreatedAt >= from)
    .Select(o => new { o.Id, CustomerName = o.Customer.Name, o.Total })
    .ToListAsync(ct);
```
- `Include` nhiều collection → **cartesian explosion**; dùng `AsSplitQuery()`.
- Truy vấn chỉ đọc: `AsNoTracking()`.
- Cập nhật hàng loạt: `ExecuteUpdateAsync` (không load entity).

### Index
- **Clustered**: sắp xếp vật lý dữ liệu, 1 bảng chỉ 1.
- **Non-clustered**: cấu trúc riêng trỏ về clustered key; thiếu cột → **key lookup**. Dùng `INCLUDE` để thành covering index.
- Composite index `(A, B)` dùng được cho `WHERE A = ?` và `A = ? AND B = ?`, **không** cho `WHERE B = ?` đơn lẻ.
- Không SARGable: `WHERE YEAR(CreatedAt) = 2026`, `LIKE '%abc'`, hàm trên cột → scan.

### Isolation level
| Level | Dirty read | Non-repeatable | Phantom |
|---|---|---|---|
| Read Uncommitted | có | có | có |
| Read Committed (mặc định) | không | có | có |
| Repeatable Read | không | không | có |
| Serializable | không | không | không |
| Snapshot | không | không | không (dùng row version, không khoá đọc) |

**RCSI** (Read Committed Snapshot) giảm blocking giữa đọc và ghi — thường bật cho hệ OLTP.

### Cache
- **Cache-aside**: đọc cache → miss thì đọc DB rồi ghi cache. Phổ biến nhất.
- Khó nhất là **invalidation**: TTL ngắn + xoá key khi ghi.
- **Stampede**: key hết hạn, nghìn request cùng đập DB → dùng lock/single-flight (`HybridCache` có sẵn), TTL ngẫu nhiên (jitter).

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>N+1 là gì, phát hiện và khắc phục thế nào trong EF Core?</summary>

Lấy danh sách N bản ghi rồi mỗi bản ghi lại truy vấn thêm quan hệ → N+1 query. Phát hiện: log SQL (`LogTo`), MiniProfiler, APM thấy nhiều query giống nhau. Khắc phục: projection `Select`, `Include` (cẩn thận cartesian → `AsSplitQuery`), tắt lazy loading, batch load bằng `Where(x => ids.Contains(x.Id))`.

</details>

<details class="qa"><summary>Optimistic vs pessimistic concurrency? Làm optimistic trong EF Core thế nào?</summary>

Pessimistic: khoá bản ghi khi đọc (`UPDLOCK`, `SELECT ... FOR UPDATE`) — an toàn nhưng giảm đồng thời. Optimistic: không khoá, khi ghi kiểm phiên bản. EF Core: thêm `[Timestamp] byte[] RowVersion` hoặc `IsConcurrencyToken()`, UPDATE kèm `WHERE RowVersion = @old`; 0 dòng bị ảnh hưởng → `DbUpdateConcurrencyException` → reload, merge hoặc báo người dùng (HTTP 409/412).

</details>

<details class="qa"><summary>Clustered và non-clustered index khác nhau? Covering index là gì?</summary>

Clustered quyết định thứ tự lưu dữ liệu (lá chính là dữ liệu), mỗi bảng 1 cái. Non-clustered là cấu trúc B-tree riêng, lá chứa key + con trỏ về clustered key. Nếu query cần cột không có trong index → key lookup tốn kém. Covering index chứa đủ mọi cột query cần (qua key hoặc `INCLUDE`) → chỉ seek index là xong.

</details>

<details class="qa"><summary>Truy vấn đột nhiên chậm dù không đổi code — bạn điều tra thế nào?</summary>

1) Xem execution plan thực tế (Query Store) so với trước. 2) Nghi **parameter sniffing**: plan cache tối ưu cho giá trị tham số lệch. 3) Statistics cũ → `UPDATE STATISTICS`. 4) Index bị phân mảnh/thiếu, dữ liệu tăng đột biến. 5) Blocking/deadlock (`sys.dm_exec_requests`, `sp_WhoIsActive`). Cách xử lý: force plan trong Query Store, `OPTION (RECOMPILE)`, thêm/sửa index.

</details>

<details class="qa"><summary>Giải thích các isolation level và Snapshot isolation.</summary>

Xem bảng ở phần lý thuyết. Ý chính: level càng cao càng an toàn nhưng càng nhiều khoá/blocking. Snapshot và RCSI dùng row versioning trong tempdb: người đọc thấy bản đã commit tại thời điểm bắt đầu, **đọc không chặn ghi**. Snapshot có thể gây update conflict khi 2 transaction sửa cùng dòng.

</details>

<details class="qa"><summary>Khi nào chọn Dapper thay vì EF Core?</summary>

Dapper: truy vấn đọc phức tạp/báo cáo, SQL tay đã tối ưu, hot path cần hiệu năng tối đa, stored procedure. EF Core: CRUD nghiệp vụ, change tracking, migration, LINQ an toàn kiểu, unit of work. Thực tế thường kết hợp: EF Core cho write side, Dapper cho read side (hợp với CQRS).

</details>

<details class="qa"><summary>Làm sao deploy thay đổi schema mà không downtime?</summary>

Pattern **expand/contract** (parallel change): 1) Expand: thêm cột/bảng mới, nullable, code cũ vẫn chạy. 2) Deploy code ghi cả 2, backfill dữ liệu. 3) Chuyển đọc sang cột mới. 4) Contract: bỏ cột cũ ở lần deploy sau. Không đổi tên/xoá cột trong cùng lần deploy với code; migration chạy riêng (bundle/script) chứ không chạy lúc app khởi động trên nhiều instance.

</details>

<details class="qa"><summary>Cache stampede là gì và chống thế nào?</summary>

Key nóng hết hạn → nhiều request đồng thời miss và cùng truy vấn DB → DB quá tải. Chống: khoá/single-flight để chỉ 1 request nạp lại (`HybridCache` làm sẵn), TTL có jitter, làm mới trước khi hết hạn (refresh-ahead), trả dữ liệu cũ trong lúc nạp (stale-while-revalidate).

</details>

## Bài thực hành

1. Tạo DB mẫu (Order/Customer/OrderItem ~100k dòng). Viết truy vấn bị N+1, đo số query & thời gian, rồi sửa bằng projection.
2. Mở execution plan cho truy vấn tìm đơn theo `CustomerId` + khoảng ngày; tạo covering index và so sánh logical reads (`SET STATISTICS IO ON`).
3. Thêm `RowVersion` cho `Order`, viết test mô phỏng 2 người sửa cùng lúc → trả 409.
4. Thêm Redis cache-aside cho API lấy sản phẩm, có invalidation khi cập nhật.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [EF Core – Performance](https://learn.microsoft.com/ef/core/performance/)
- [Use The Index, Luke](https://use-the-index-luke.com/)
- [Brent Ozar – How to think like the SQL Server engine](https://www.brentozar.com/training/think-like-sql-server-engine/)
- [HybridCache library](https://learn.microsoft.com/aspnet/core/performance/caching/hybrid)
