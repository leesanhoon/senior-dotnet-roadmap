# Tuần 3 · Ngày 3 – SQL Server: index

::: info Hôm nay học gì
Index là đòn bẩy hiệu năng lớn nhất của database: cùng một câu SQL có thể chạy 2 giây hoặc 2 mili-giây tùy index. Hôm nay bạn hiểu index được lưu thế nào (B-tree), đọc execution plan để biết SQL Server đã làm gì, và giải thích hiện tượng "query đột nhiên chậm" do parameter sniffing và statistics. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w3-7">Clustered vs non-clustered, covering index (<code>INCLUDE</code>), composite index & thứ tự cột</Task>

<Task id="w3-8">Đọc execution plan: seek vs scan, key lookup, SARGable</Task>

<Task id="w3-9">Parameter sniffing, statistics</Task>

Bảng mẫu dùng trong bài:

```sql
CREATE TABLE dbo.Orders (
    Id          INT IDENTITY(1,1) NOT NULL,
    CustomerId  INT            NOT NULL,
    Status      TINYINT        NOT NULL,   -- 0 Draft, 1 Submitted, 2 Paid, 3 Cancelled
    Total       DECIMAL(18,2)  NOT NULL,
    CreatedAt   DATETIME2      NOT NULL,
    Note        NVARCHAR(500)  NULL,
    CONSTRAINT PK_Orders PRIMARY KEY CLUSTERED (Id)
);
-- Giả sử có ~5 triệu dòng, 200.000 khách hàng.
```

## 1. Clustered vs non-clustered, covering index, composite index

### 1.1 Cấu trúc B-tree và page

SQL Server lưu dữ liệu theo **page** 8 KB. Index là một cây **B-tree** (balanced tree):

```
                 [Root page]
               /      |      \
        [Intermediate pages ...]        ← chỉ chứa khoá + con trỏ xuống
        /     |      |      \
  [Leaf] [Leaf] [Leaf] [Leaf] ...       ← mức lá, liên kết đôi theo thứ tự khoá
```

Tìm một khoá đi từ root xuống lá: với 5 triệu dòng, cây thường chỉ sâu 3–4 tầng → đọc 3–4 page. Đó là **seek**. Đọc toàn bộ lá từ đầu đến cuối là **scan**.

### 1.2 Clustered index

**Clustered index** quyết định **thứ tự lưu dữ liệu**: mức lá của nó **chính là dòng dữ liệu** đầy đủ. Vì dữ liệu chỉ sắp xếp được một cách, mỗi bảng chỉ có **tối đa một** clustered index. Bảng không có clustered index gọi là **heap**.

Mặc định `PRIMARY KEY` tạo clustered index, nhưng hai thứ không bắt buộc trùng nhau. Tiêu chí chọn khoá clustered tốt (viết tắt "NUSE"):

- **N**arrow – hẹp (INT/BIGINT), vì khoá clustered được chép vào **mọi** non-clustered index.
- **U**nique – duy nhất (nếu không, SQL Server thêm 4 byte "uniquifier").
- **S**tatic – không đổi (đổi khoá clustered = di chuyển dòng + cập nhật mọi index).
- **E**ver-increasing – tăng dần, để insert luôn ghi vào cuối, tránh **page split** và phân mảnh.

::: warning GUID làm khoá clustered
`Guid.NewGuid()` ngẫu nhiên → mỗi insert rơi vào một page ngẫu nhiên → page split, phân mảnh, IO tăng. Nếu cần GUID: dùng GUID tuần tự (`NEWSEQUENTIALID()`, hoặc `Guid.CreateVersion7()` trong .NET 9 — UUID v7 có tiền tố thời gian), hoặc giữ `BIGINT IDENTITY` làm clustered và GUID là cột unique non-clustered để lộ ra ngoài.
:::

### 1.3 Non-clustered index

**Non-clustered index** là một B-tree **riêng**, mức lá chứa: các cột khoá của index + **row locator** — với bảng có clustered index, locator chính là **khoá clustered** (ở heap là RID – địa chỉ vật lý). Một bảng có thể có nhiều non-clustered index (tối đa 999).

```sql
CREATE NONCLUSTERED INDEX IX_Orders_CustomerId ON dbo.Orders (CustomerId);
-- Lá: (CustomerId, Id)  ← Id là khoá clustered được chép kèm
```

Query `SELECT Id, Total FROM Orders WHERE CustomerId = 42`:

1. **Index Seek** trên `IX_Orders_CustomerId` tìm các dòng CustomerId = 42 → có `Id`.
2. Cột `Total` không có trong index → với mỗi dòng phải nhảy sang clustered index tìm theo `Id` để lấy `Total`. Bước này là **Key Lookup**.

Nếu khách 42 có 30 đơn → 30 key lookup, chấp nhận được. Nếu có 300.000 dòng thỏa → 300.000 lookup (mỗi lookup 3–4 page đọc ngẫu nhiên) → optimizer sẽ thà **scan cả bảng** còn hơn. Đây là lý do index "có mà không được dùng".

### 1.4 Covering index với INCLUDE

**Covering index** chứa **đủ mọi cột** query cần → không cần key lookup.

```sql
CREATE NONCLUSTERED INDEX IX_Orders_CustomerId_CreatedAt
ON dbo.Orders (CustomerId, CreatedAt DESC)   -- cột khoá: dùng để seek/sắp xếp
INCLUDE (Total, Status);                     -- cột phụ: chỉ lưu ở mức lá
```

Khác biệt giữa cột **khoá** và cột **INCLUDE**:

| | Cột khoá | Cột `INCLUDE` |
|---|---|---|
| Nằm ở | Mọi tầng B-tree | Chỉ mức lá |
| Dùng để seek/sắp xếp | Có | Không |
| Giới hạn | 16 cột, 1.700 byte | Rộng hơn nhiều (kể cả `nvarchar(max)`) |
| Mục đích | Lọc, JOIN, ORDER BY | Tránh key lookup |

Chi phí của index: mỗi INSERT/UPDATE/DELETE phải cập nhật **mọi** index liên quan, tốn dung lượng, tốn thời gian bảo trì. Đừng tạo index cho từng query — gộp và dùng lại. Bảng OLTP thường 5–10 index là nhiều.

### 1.5 Composite index và thứ tự cột

Index `(A, B, C)` được sắp theo A, trong cùng A theo B, trong cùng B theo C — giống danh bạ sắp theo Họ, rồi Tên.

| Điều kiện WHERE | Seek trên `(A, B, C)`? |
|---|---|
| `A = 1` | Có |
| `A = 1 AND B = 2` | Có |
| `A = 1 AND B > 2 AND C = 3` | Seek theo A, B; C chỉ lọc thêm (residual) |
| `B = 2` | Không (thiếu cột đầu) → scan |
| `A > 1 AND B = 2` | Seek theo A, B chỉ là residual |

Quy tắc chọn thứ tự cột:

1. **Cột so sánh bằng (`=`) trước, cột khoảng (`>`, `<`, `BETWEEN`) sau.** Sau cột so sánh khoảng, các cột tiếp theo không còn giúp seek.
2. Cột phục vụ `ORDER BY` đặt ngay sau các cột `=` để SQL Server khỏi phải sort.
3. Trong các cột `=`, ưu tiên cột hay được dùng một mình (để index dùng lại được cho nhiều query). Câu "cột chọn lọc cao nhất đặt trước" chỉ đúng một phần — quan trọng hơn là cách các query dùng index.

Ví dụ query phổ biến: "đơn của khách X, trạng thái Y, mới nhất trước":

```sql
SELECT TOP (20) Id, Total, CreatedAt
FROM dbo.Orders
WHERE CustomerId = @cid AND Status = @st
ORDER BY CreatedAt DESC;

-- Index tối ưu: 2 cột "=" trước, cột ORDER BY sau, INCLUDE phần còn lại
CREATE INDEX IX_Orders_Cust_Status_Created
ON dbo.Orders (CustomerId, Status, CreatedAt DESC) INCLUDE (Total);
```

Ngoài ra nên biết: **filtered index** (`WHERE Status = 0` – chỉ index đơn nháp, nhỏ gọn), **unique index** (ràng buộc + giúp optimizer), **columnstore** (cho báo cáo/phân tích hàng trăm triệu dòng).

Khai báo index trong EF Core:

```csharp
modelBuilder.Entity<Order>(e =>
{
    e.HasIndex(o => new { o.CustomerId, o.Status, o.CreatedAt })
     .IsDescending(false, false, true)                    // EF Core 7+
     .IncludeProperties(o => o.Total)                     // SQL Server: INCLUDE
     .HasDatabaseName("IX_Orders_Cust_Status_Created");

    e.HasIndex(o => o.Status).HasFilter("[Status] = 0");   // filtered index
});
```

## 2. Đọc execution plan: seek vs scan, key lookup, SARGable

### 2.1 Execution plan là gì

Khi nhận câu SQL, SQL Server: parse → **optimizer** sinh nhiều phương án, ước lượng chi phí dựa trên **statistics** → chọn phương án rẻ nhất → **plan** được cache để dùng lại. Execution plan là cây toán tử (operator) mô tả cách thực thi.

- **Estimated plan** (Ctrl+L trong SSMS): chưa chạy, chỉ ước lượng.
- **Actual plan** (Ctrl+M rồi chạy): có số dòng thực tế. So **Estimated vs Actual Number of Rows** chênh lệch lớn (gấp 10 lần trở lên) là dấu hiệu statistics sai hoặc parameter sniffing.

Đọc plan từ **phải sang trái**, từ trên xuống: dữ liệu chảy từ các toán tử lá bên phải sang toán tử SELECT bên trái. Mũi tên càng to = càng nhiều dòng.

Luôn bật đo IO khi tối ưu:

```sql
SET STATISTICS IO, TIME ON;
SELECT Id, Total FROM dbo.Orders WHERE CustomerId = 42;
-- Messages: Table 'Orders'. Scan count 1, logical reads 4, ...
-- "logical reads" = số page 8KB đọc (từ bộ nhớ) – thước đo chính để so sánh trước/sau.
```

### 2.2 Các toán tử quan trọng

| Toán tử | Ý nghĩa | Tốt/xấu |
|---|---|---|
| Index Seek | Đi thẳng tới khoảng khoá | Thường tốt |
| Index Scan / Clustered Index Scan | Đọc toàn bộ index/bảng | Xấu nếu bảng lớn và chỉ cần ít dòng |
| Key Lookup (Clustered) | Lấy cột thiếu từ clustered | Xấu khi số dòng lớn |
| Nested Loops | Với mỗi dòng ngoài, tìm bên trong | Tốt khi bên ngoài ít dòng |
| Hash Match | Dựng bảng băm để JOIN/aggregate | Tốt cho tập lớn, tốn memory |
| Sort | Sắp xếp | Tốn; có thể "spill" ra tempdb |

Scan không phải lúc nào cũng xấu: lấy 80% bảng thì scan rẻ hơn seek + lookup. Seek cũng không luôn tốt: "seek" trên khoảng quá rộng thực chất đọc gần hết index.

Cách sửa key lookup: thêm các cột thiếu vào `INCLUDE` (di chuột vào toán tử Key Lookup, mục **Output List** cho biết cột nào đang thiếu), hoặc bớt cột trong SELECT (đừng `SELECT *`).

### 2.3 SARGable

**SARGable** (Search ARGument-able) = điều kiện viết sao cho SQL Server **dùng được index để seek**. Nguyên tắc: **để cột "trần" một bên**, không bọc hàm hay phép tính lên cột.

| Không SARGable (scan) | SARGable (seek được) |
|---|---|
| `WHERE YEAR(CreatedAt) = 2026` | `WHERE CreatedAt >= '2026-01-01' AND CreatedAt < '2027-01-01'` |
| `WHERE Total * 1.1 > 1000` | `WHERE Total > 1000 / 1.1` |
| `WHERE LEFT(Name, 3) = 'Ngu'` | `WHERE Name LIKE 'Ngu%'` |
| `WHERE Name LIKE '%an'` | Full-text search / cột đảo ngược |
| `WHERE ISNULL(Note,'') = ''` | `WHERE Note IS NULL OR Note = ''` |
| `WHERE CAST(CreatedAt AS DATE) = @d` | Khoảng `>= @d AND < @d+1` (dù SQL Server có xử lý riêng case này) |

**Implicit conversion** là bẫy ẩn: so sánh cột `VARCHAR` với tham số `NVARCHAR` → SQL Server phải convert **cột** sang `NVARCHAR` (vì NVARCHAR có độ ưu tiên kiểu cao hơn) → mất seek. Plan sẽ có cảnh báo vàng `CONVERT_IMPLICIT`. Trong EF Core, string mặc định map `nvarchar`; nếu cột là `varchar`, hãy cấu hình `.IsUnicode(false)` hoặc `HasColumnType("varchar(50)")` để tham số có đúng kiểu.

Với EF Core, những biểu thức C# sau sinh SQL không SARGable:

```csharp
// Không SARGable: DATEPART(year, [o].[CreatedAt]) = 2026
db.Orders.Where(o => o.CreatedAt.Year == 2026);

// SARGable: dùng khoảng
var from = new DateTime(2026, 1, 1); var to = from.AddYears(1);
db.Orders.Where(o => o.CreatedAt >= from && o.CreatedAt < to);

// Contains trên string → LIKE '%x%' (không seek); StartsWith → LIKE 'x%' (seek được)
db.Customers.Where(c => c.Name.StartsWith(prefix));
```

### 2.4 Thực hành: từ scan đến seek

```sql
-- 1) Không có index phù hợp
SET STATISTICS IO ON;
SELECT TOP (20) Id, Total, CreatedAt
FROM dbo.Orders
WHERE CustomerId = 42 AND Status = 2
ORDER BY CreatedAt DESC;
-- Plan: Clustered Index Scan + Sort. logical reads ≈ 30.000+

-- 2) Index chỉ có CustomerId
CREATE INDEX IX_Orders_CustomerId ON dbo.Orders (CustomerId);
-- Plan: Index Seek + Key Lookup + Sort. logical reads giảm mạnh, còn lookup

-- 3) Covering index đúng thứ tự
CREATE INDEX IX_Orders_Cust_Status_Created
ON dbo.Orders (CustomerId, Status, CreatedAt DESC) INCLUDE (Total);
-- Plan: chỉ Index Seek + Top. Không Sort, không Lookup. logical reads ≈ 3–4
DROP INDEX IX_Orders_CustomerId ON dbo.Orders; -- index cũ giờ thừa (index mới có cùng cột đầu)
```

**Kết quả mong đợi**: số logical reads giảm hàng nghìn lần, plan chỉ còn Seek. Ghi lại số đo trước/sau — đây là câu chuyện hay để kể khi phỏng vấn.

Gợi ý tìm index thiếu/thừa trong production: DMV `sys.dm_db_missing_index_details` (gợi ý index thiếu – chỉ tham khảo, đừng tạo máy móc) và `sys.dm_db_index_usage_stats` (index nào chỉ bị ghi mà không bao giờ được đọc → ứng viên xoá).

## 3. Parameter sniffing, statistics

### 3.1 Statistics

**Statistics** là bảng thống kê phân bố dữ liệu của một cột (hoặc cột đầu của index): một **histogram** tối đa 200 bước, mỗi bước cho biết khoảng giá trị và số dòng ước tính. Optimizer dựa vào đó để ước lượng "điều kiện này trả về bao nhiêu dòng" (**cardinality estimation**) → quyết định seek hay scan, Nested Loops hay Hash Join, cấp bao nhiêu memory.

```sql
-- Xem statistics của index
DBCC SHOW_STATISTICS ('dbo.Orders', 'IX_Orders_Cust_Status_Created');

-- Cập nhật thủ công (FULLSCAN chính xác nhưng tốn với bảng lớn)
UPDATE STATISTICS dbo.Orders WITH FULLSCAN;
```

SQL Server tự cập nhật statistics (`AUTO_UPDATE_STATISTICS` bật mặc định) khi số dòng thay đổi vượt ngưỡng (từ SQL Server 2016, ngưỡng động ≈ căn bậc hai của 1000 × số dòng). Với bảng rất lớn, ngưỡng vẫn có thể chưa đạt trong khi dữ liệu mới (ví dụ đơn hôm nay) nằm ngoài histogram → ước lượng 1 dòng trong khi thực tế 100.000 → plan tệ. Đây là bài toán **ascending key**. Giải pháp: job bảo trì cập nhật statistics định kỳ (ví dụ hằng đêm), sample lớn hơn cho bảng quan trọng.

### 3.2 Plan cache và parameter sniffing

Biên dịch plan tốn CPU nên SQL Server **cache plan** cho câu lệnh có tham số (stored procedure, `sp_executesql` – EF Core và Dapper đều dùng cách này). Lần **đầu** biên dịch, optimizer "ngửi" (sniff) giá trị tham số thực tế để ước lượng. Plan đó được dùng lại cho **mọi** giá trị sau.

Vấn đề khi dữ liệu **lệch** (skew):

```
CustomerId = 7      → 3 đơn        → plan tối ưu: Seek + Key Lookup (Nested Loops)
CustomerId = 1      → 800.000 đơn  → plan tối ưu: Scan (+ Hash)

Nếu lần đầu chạy với 7 → cache plan Seek+Lookup
→ gọi với 1: 800.000 key lookup → cực chậm.
```

Triệu chứng: "query lúc nhanh lúc chậm", "chạy trong SSMS thì nhanh mà app thì chậm" (SSMS có `SET ARITHABORT ON` khác app → khác cache key → có plan riêng), "sau khi restart/deploy thì đột nhiên chậm" (plan cache bị xoá, ai gọi đầu tiên quyết định plan).

### 3.3 Cách xử lý parameter sniffing

| Cách | Cơ chế | Đánh đổi |
|---|---|---|
| `OPTION (RECOMPILE)` | Biên dịch mỗi lần với giá trị thật | Tốn CPU; hợp query chạy không quá thường xuyên |
| `OPTIMIZE FOR (@p = x)` / `UNKNOWN` | Plan theo giá trị đại diện/trung bình | Ổn định nhưng không tối ưu cho mọi giá trị |
| Query Store force plan | Ép dùng plan tốt đã biết | Cần theo dõi khi dữ liệu thay đổi |
| Index covering | Bớt chênh lệch giữa các plan | Tốn dung lượng/ghi |
| Tách nhánh query | Code khác nhau cho khách "lớn"/"nhỏ" | Phức tạp hơn |

SQL Server 2022 có **Parameter Sensitive Plan optimization** (PSP, compatibility level 160): tự giữ nhiều plan cho các dải giá trị tham số khác nhau — giảm đáng kể vấn đề này.

Thêm hint từ EF Core khi thực sự cần (dùng interceptor hoặc raw SQL):

```csharp
// Raw SQL có tham số an toàn (FormattableString → tham số hoá, không SQL injection)
var orders = await db.Orders
    .FromSql($"SELECT * FROM dbo.Orders WHERE CustomerId = {customerId} OPTION (RECOMPILE)")
    .AsNoTracking()
    .ToListAsync();
```

```csharp
// Interceptor gắn OPTION (RECOMPILE) cho query được TagWith("RECOMPILE")
using System.Data.Common;
using Microsoft.EntityFrameworkCore.Diagnostics;

public sealed class RecompileInterceptor : DbCommandInterceptor
{
    public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
        DbCommand command, CommandEventData eventData,
        InterceptionResult<DbDataReader> result, CancellationToken ct = default)
    {
        if (command.CommandText.StartsWith("-- RECOMPILE"))
            command.CommandText += " OPTION (RECOMPILE)";
        return base.ReaderExecutingAsync(command, eventData, result, ct);
    }
}
// Đăng ký: options.AddInterceptors(new RecompileInterceptor());
// Dùng: db.Orders.TagWith("RECOMPILE").Where(...)
```

::: danger Chống chỉ định
Đừng "sửa" parameter sniffing bằng cách nối chuỗi giá trị vào SQL (mỗi giá trị một plan riêng) — vừa gây SQL injection, vừa làm phình plan cache. Cũng đừng chạy `DBCC FREEPROCCACHE` trên production như một "cách sửa" — nó xoá toàn bộ plan cache, mọi query phải biên dịch lại, và vấn đề sẽ quay lại.
:::

### 3.4 Quy trình điều tra "query đột nhiên chậm"

1. Xác định query: APM/log thời gian, Query Store → *Top Resource Consuming Queries*, *Regressed Queries*.
2. So sánh plan hiện tại với plan trước đây trong Query Store (cùng query có nhiều plan?).
3. Actual plan: estimated vs actual rows lệch lớn? → statistics hoặc sniffing.
4. Kiểm tra blocking/chờ: `sys.dm_exec_requests` (cột `wait_type`, `blocking_session_id`).
5. Xử lý: cập nhật statistics, force plan, thêm/sửa index, hint; rồi đo lại.

## Tự kiểm tra

<details class="qa"><summary>Clustered và non-clustered index khác nhau thế nào? Vì sao khoá clustered nên hẹp và tăng dần?</summary>

Clustered index: mức lá là chính dữ liệu, quyết định thứ tự lưu, mỗi bảng tối đa 1. Non-clustered: B-tree riêng, lá chứa cột khoá index + khoá clustered (để tra ngược). Khoá clustered được chép vào mọi non-clustered index nên phải hẹp; tăng dần để insert vào cuối, tránh page split; duy nhất và không đổi để tránh uniquifier và di chuyển dòng.

</details>

<details class="qa"><summary>Key lookup là gì? Khi nào nó là vấn đề và sửa thế nào?</summary>

Khi seek non-clustered index tìm được dòng nhưng thiếu cột SELECT cần → phải tra clustered index theo khoá cho từng dòng. Vấn đề khi số dòng lớn (hàng nghìn trở lên): mỗi lookup là vài page đọc ngẫu nhiên, optimizer có thể bỏ index chuyển sang scan. Sửa: thêm cột thiếu vào `INCLUDE` (covering index), bớt cột SELECT.

</details>

<details class="qa"><summary>Index <code>(CustomerId, CreatedAt)</code> có giúp query <code>WHERE CreatedAt &gt; @d</code> không? Còn <code>WHERE CustomerId = @c ORDER BY CreatedAt</code>?</summary>

Câu 1: không seek được vì thiếu cột đầu `CustomerId` — chỉ có thể scan index (nếu index hẹp hơn bảng thì scan index rẻ hơn scan bảng). Câu 2: rất tốt — seek theo `CustomerId` và dữ liệu trong cùng CustomerId đã sắp theo `CreatedAt` nên không cần Sort.

</details>

<details class="qa"><summary>SARGable là gì? Cho ví dụ và cách sửa.</summary>

Điều kiện cho phép dùng index để seek: cột để nguyên, không bọc hàm/phép tính, kiểu dữ liệu khớp. Ví dụ không SARGable: `YEAR(CreatedAt) = 2026`, `LIKE '%abc'`, `ISNULL(col, ...)`, so sánh `varchar` với tham số `nvarchar` (implicit conversion). Sửa: chuyển thành khoảng `CreatedAt >= '2026-01-01' AND < '2027-01-01'`, `LIKE 'abc%'`, khớp kiểu tham số (`IsUnicode(false)` trong EF Core).

</details>

<details class="qa"><summary>Parameter sniffing là gì? Vì sao query chạy trong SSMS nhanh mà app chậm?</summary>

Plan được biên dịch theo giá trị tham số của lần gọi đầu và cache cho mọi lần sau; khi dữ liệu lệch, plan tốt cho giá trị nhỏ lại tệ cho giá trị lớn (và ngược lại). SSMS dùng `SET` option khác (vd `ARITHABORT ON`) → không dùng chung plan cache với app → biên dịch plan mới theo giá trị đang thử, nên nhanh. Xử lý: `OPTION (RECOMPILE)`, `OPTIMIZE FOR`, force plan qua Query Store, covering index, PSP (SQL Server 2022).

</details>

<details class="qa"><summary>Statistics là gì và statistics cũ gây ra vấn đề gì?</summary>

Histogram phân bố giá trị (tối đa 200 bước) mà optimizer dùng để ước lượng số dòng. Statistics cũ (đặc biệt với cột tăng dần như ngày tạo) khiến ước lượng sai → chọn Nested Loops cho tập lớn, cấp thiếu memory làm Sort/Hash spill ra tempdb. Dấu hiệu: estimated vs actual rows lệch nhiều. Sửa: `UPDATE STATISTICS`, job bảo trì định kỳ.

</details>

## Nhớ nhanh

- Clustered = dữ liệu sắp xếp vật lý, 1/bảng, khoá hẹp–duy nhất–tĩnh–tăng dần; tránh GUID ngẫu nhiên.
- Non-clustered lá = khoá index + khoá clustered; thiếu cột → key lookup.
- Covering index: khoá để seek/sort, `INCLUDE` để tránh lookup.
- Composite: cột `=` trước, cột ORDER BY, cột khoảng sau cùng; thiếu cột đầu → không seek.
- Đọc plan phải → trái; so estimated vs actual rows; đo bằng `SET STATISTICS IO ON` (logical reads).
- SARGable: không bọc hàm lên cột, khớp kiểu dữ liệu (`varchar` vs `nvarchar`).
- Parameter sniffing: plan theo giá trị đầu tiên; xử lý bằng RECOMPILE / OPTIMIZE FOR / Query Store / PSP.
- Statistics cũ → ước lượng sai → plan tệ; cập nhật định kỳ.

[← Về Tuần 3](/weeks/week-3)
