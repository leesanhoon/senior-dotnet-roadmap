# Tuần 3 · Ngày 2 – Hiệu năng EF Core

::: info Hôm nay học gì
Ba vấn đề hiệu năng/đúng đắn gặp ở hầu hết dự án EF Core: **N+1 query**, cập nhật hàng loạt bằng cách load từng entity, và **lost update** khi hai người sửa cùng lúc. Phỏng vấn Senior gần như chắc chắn hỏi ít nhất một trong ba. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w3-4">Lỗi N+1, <code>Include</code> vs projection <code>Select</code>, split query</Task>

<Task id="w3-5">Compiled query, <code>ExecuteUpdate</code>/<code>ExecuteDelete</code>, bulk operations</Task>

<Task id="w3-6">Optimistic concurrency với <code>RowVersion</code>, xử lý <code>DbUpdateConcurrencyException</code></Task>

Mô hình: `Customer` 1–n `Order` 1–n `OrderItem`, `Order` n–1 `Customer` (giống bài Ngày 1, thêm `OrderItem { Id, OrderId, ProductId, Quantity, UnitPrice }` và `Order.Items`).

## 1. Lỗi N+1, Include vs projection Select, split query

### 1.1 N+1 là gì

**N+1** là khi bạn chạy **1** query lấy danh sách N bản ghi, rồi với **mỗi** bản ghi lại chạy thêm một query để lấy dữ liệu liên quan → tổng N+1 round-trip tới DB. Với N = 500 và mỗi round-trip 2 ms, bạn mất 1 giây chỉ vì độ trễ mạng, dù mỗi query đều "nhanh".

Hai nguồn gây N+1 phổ biến trong EF Core:

```csharp
// Nguồn 1: lazy loading (UseLazyLoadingProxies + navigation virtual)
var orders = await db.Orders.Where(o => o.CreatedAt >= from).ToListAsync(); // 1 query
foreach (var o in orders)
    Console.WriteLine(o.Customer.Name); // mỗi lần truy cập Customer → 1 query nữa

// Nguồn 2: tự gọi DB trong vòng lặp (không cần lazy loading vẫn bị)
foreach (var o in orders)
{
    var count = await db.OrderItems.CountAsync(i => i.OrderId == o.Id); // N query
}
```

Cách phát hiện: bật log `Database.Command` (bài Ngày 1) và đếm số dòng `Executed DbCommand` trong một request; APM (Application Insights, OpenTelemetry) hiển thị hàng trăm span SQL giống nhau; hoặc dùng interceptor đếm lệnh trong integration test để chặn regression.

::: tip Quan điểm Senior
Không bật lazy loading trong Web API. Nó biến lỗi hiệu năng thành "vô hình" — code trông vô hại nhưng mỗi dòng truy cập property có thể là một round-trip. Ngoài ra serialize entity ra JSON với lazy loading còn có thể kéo cả đồ thị dữ liệu.
:::

### 1.2 Sửa bằng Include (eager loading)

`Include` bảo EF JOIN dữ liệu liên quan trong cùng query:

```csharp
var orders = await db.Orders
    .Where(o => o.CreatedAt >= from)
    .Include(o => o.Customer)          // n–1: JOIN, không nhân bản dòng
    .Include(o => o.Items)             // 1–n: LEFT JOIN, mỗi item một dòng
    .AsNoTracking()
    .ToListAsync();
```

Nhược điểm: `Include` lấy **toàn bộ cột** của entity liên quan, và với nhiều collection gây **cartesian explosion**.

### 1.3 Cartesian explosion và split query

Giả sử mỗi Order có 20 Items và 10 Payments. `Include(o => o.Items).Include(o => o.Payments)` sinh một SQL JOIN cả hai collection → mỗi Order trả về 20 × 10 = **200 dòng**, mỗi dòng lặp lại toàn bộ cột của Order. 1.000 đơn → 200.000 dòng đi qua mạng.

```
Order 1 | Item A | Payment X
Order 1 | Item A | Payment Y      ← cột Order lặp lại, Item lặp lại
Order 1 | Item B | Payment X
...  (Items × Payments dòng cho mỗi Order)
```

**Split query** chia thành nhiều câu SQL: một câu lấy Orders, một câu lấy Items, một câu lấy Payments (mỗi câu JOIN lại với bộ lọc Order), rồi EF ghép trong bộ nhớ:

```csharp
var orders = await db.Orders
    .Where(o => o.CreatedAt >= from)
    .Include(o => o.Items)
    .Include(o => o.Payments)
    .AsSplitQuery()      // 3 câu SQL thay vì 1 câu khổng lồ
    .ToListAsync();

// Hoặc đặt mặc định toàn context, rồi dùng AsSingleQuery() khi muốn ngược lại
options.UseSqlServer(conn, sql => sql.UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery));
```

| | Single query | Split query |
|---|---|---|
| Số round-trip | 1 | 1 + số collection |
| Dữ liệu trùng lặp | Cao với nhiều collection | Thấp |
| Nhất quán | Một snapshot | Có thể lệch nếu dữ liệu đổi giữa các câu |
| Phân trang (`Skip/Take`) | Ổn | Cần `OrderBy` ổn định (khoá duy nhất) |

::: warning
Split query không chạy trong cùng snapshot trừ khi bạn mở transaction với isolation Snapshot/Serializable. Nếu có người insert Item giữa câu 1 và câu 2, kết quả có thể lệch nhẹ. Với màn hình đọc, điều này thường chấp nhận được.
:::

### 1.4 Projection Select — lựa chọn mặc định cho đọc

Projection chỉ lấy đúng cột bạn cần và để database làm việc tổng hợp:

```csharp
public record OrderSummary(int Id, string CustomerName, decimal Total, int ItemCount, DateTime CreatedAt);

var list = await db.Orders
    .Where(o => o.CreatedAt >= from)
    .OrderByDescending(o => o.CreatedAt)
    .Select(o => new OrderSummary(
        o.Id,
        o.Customer.Name,              // EF tự JOIN, không cần Include
        o.Items.Sum(i => i.Quantity * i.UnitPrice),
        o.Items.Count(),              // thành subquery COUNT trong SQL
        o.CreatedAt))
    .Take(50)
    .ToListAsync();
```

SQL sinh ra chỉ SELECT 5 giá trị, có subquery tổng hợp — không entity nào bị track, không cột thừa. Với projection có collection lồng (`Items = o.Items.Select(...).ToList()`) EF Core cũng hỗ trợ, và có thể kết hợp `AsSplitQuery()`.

| Cách | Ưu | Nhược | Dùng khi |
|---|---|---|---|
| Lazy loading | Code ngắn | N+1 ẩn | Hầu như không nên |
| `Include` | Có entity đầy đủ để sửa | Lấy mọi cột, cartesian | Load aggregate để ghi |
| `Select` DTO | Nhanh, ít dữ liệu | Không sửa/lưu được | Mọi màn hình đọc, API GET |
| Batch `Contains` | Kiểm soát rõ | Nhiều code hơn | Ghép dữ liệu từ nguồn khác |

Batch load thủ công khi không có navigation:

```csharp
var orderIds = orders.Select(o => o.Id).ToList();
var itemsByOrder = (await db.OrderItems
        .Where(i => orderIds.Contains(i.OrderId))   // 1 query với IN (...)
        .ToListAsync())
    .ToLookup(i => i.OrderId);
```

## 2. Compiled query, ExecuteUpdate/ExecuteDelete, bulk operations

### 2.1 Compiled query

Mỗi lần chạy LINQ, EF phải dịch expression tree sang SQL. EF có cache query plan nội bộ theo "hình dạng" expression nên lần hai rẻ hơn nhiều, nhưng vẫn phải tính hash của expression để tra cache. **Compiled query** bỏ qua bước đó: bạn biên dịch một lần thành delegate rồi gọi lại.

```csharp
public static class OrderQueries
{
    // Biên dịch một lần, lưu trong static field
    public static readonly Func<ShopDbContext, int, Task<Order?>> ById =
        EF.CompileAsyncQuery((ShopDbContext db, int id) =>
            db.Orders.AsNoTracking().FirstOrDefault(o => o.Id == id));

    // Truy vấn trả về nhiều dòng: IAsyncEnumerable
    public static readonly Func<ShopDbContext, int, IAsyncEnumerable<Order>> ByCustomer =
        EF.CompileAsyncQuery((ShopDbContext db, int customerId) =>
            db.Orders.Where(o => o.CustomerId == customerId));
}

// Sử dụng
var order = await OrderQueries.ById(db, 42);
await foreach (var o in OrderQueries.ByCustomer(db, 7)) { /* ... */ }
```

Khi nào đáng dùng: hot path gọi hàng nghìn lần/giây với query đơn giản, đã đo và thấy chi phí dịch query đáng kể. Lợi ích thường vài micro-giây mỗi lần — không cứu được query SQL chậm. Hạn chế: tham số phải truyền qua delegate, không ghép điều kiện động được.

::: tip
EF Core 8+ có thêm hướng **compiled model** (`dotnet ef dbcontext optimize`) giảm thời gian khởi động với model rất lớn (hàng trăm entity) — khác với compiled query. Đừng nhầm hai khái niệm này khi phỏng vấn.
:::

### 2.2 ExecuteUpdate / ExecuteDelete (EF Core 7+)

Cách cũ để huỷ mọi đơn nháp quá 30 ngày:

```csharp
// Cách cũ: SELECT toàn bộ → track → N câu UPDATE (EF có batch nhưng vẫn phải load hết)
var old = await db.Orders.Where(o => o.Status == OrderStatus.Draft && o.CreatedAt < cutoff).ToListAsync();
foreach (var o in old) o.Status = OrderStatus.Cancelled;
await db.SaveChangesAsync();
```

Cách mới — **một** câu SQL, không load gì vào bộ nhớ:

```csharp
int affected = await db.Orders
    .Where(o => o.Status == OrderStatus.Draft && o.CreatedAt < cutoff)
    .ExecuteUpdateAsync(s => s
        .SetProperty(o => o.Status, OrderStatus.Cancelled)
        .SetProperty(o => o.UpdatedAt, DateTime.UtcNow));
// UPDATE [o] SET [o].[Status] = 3, [o].[UpdatedAt] = @p
// FROM [Orders] AS [o] WHERE [o].[Status] = 0 AND [o].[CreatedAt] < @cutoff

// Tăng giá dựa trên giá trị hiện tại
await db.Products
    .Where(p => p.CategoryId == 5)
    .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, p => p.Price * 1.1m));

// Xoá hàng loạt
await db.AuditLogs.Where(l => l.CreatedAt < DateTime.UtcNow.AddYears(-1)).ExecuteDeleteAsync();
```

Những điều phải nhớ:

- Chạy **ngay lập tức**, không đợi `SaveChanges`, và **bỏ qua ChangeTracker**: entity đang được track trong context sẽ không tự cập nhật (dữ liệu trong bộ nhớ thành cũ).
- Không chạy interceptor `SaveChanges`, không kích hoạt logic audit/soft delete/domain event bạn cài trong `SaveChanges` → nếu dự án dựa vào đó, phải tự xử lý.
- Không kiểm tra concurrency token tự động.
- Muốn chung transaction với `SaveChanges` khác: mở transaction tường minh (`BeginTransactionAsync`).

### 2.3 Bulk insert

`AddRange` + `SaveChanges` của EF Core đã **batch** nhiều câu INSERT vào một round-trip (SQL Server mặc định tối đa 42 câu/batch, chỉnh bằng `MaxBatchSize`). Với vài nghìn dòng là đủ. Với hàng trăm nghìn dòng, dùng **`SqlBulkCopy`** (giao thức bulk của SQL Server, nhanh hơn hàng chục lần):

```csharp
using System.Data;
using Microsoft.Data.SqlClient;

public static async Task BulkInsertOrdersAsync(string connStr, IEnumerable<Order> orders, CancellationToken ct)
{
    // Dựng DataTable có cột khớp bảng đích
    var table = new DataTable();
    table.Columns.Add("CustomerId", typeof(int));
    table.Columns.Add("Total", typeof(decimal));
    table.Columns.Add("CreatedAt", typeof(DateTime));
    table.Columns.Add("Status", typeof(int));
    foreach (var o in orders)
        table.Rows.Add(o.CustomerId, o.Total, o.CreatedAt, (int)o.Status);

    await using var conn = new SqlConnection(connStr);
    await conn.OpenAsync(ct);
    using var bulk = new SqlBulkCopy(conn)
    {
        DestinationTableName = "dbo.Orders",
        BatchSize = 5_000,          // gửi theo lô
        BulkCopyTimeout = 120
    };
    foreach (DataColumn c in table.Columns) bulk.ColumnMappings.Add(c.ColumnName, c.ColumnName);
    await bulk.WriteToServerAsync(table, ct);
}
```

Các lựa chọn khác: thư viện bên thứ ba (EFCore.BulkExtensions, Entity Framework Extensions – bản thương mại) hỗ trợ bulk insert/update/merge từ entity; hoặc bulk vào bảng staging rồi `MERGE` bằng SQL.

| Kỹ thuật | Số dòng phù hợp | Đi qua ChangeTracker |
|---|---|---|
| `AddRange` + `SaveChanges` | Đến vài nghìn | Có |
| `ExecuteUpdate/Delete` | Bất kỳ (set-based) | Không |
| `SqlBulkCopy` | Hàng trăm nghìn+ | Không |
| Staging + `MERGE` | Upsert lớn | Không |

## 3. Optimistic concurrency với RowVersion, xử lý DbUpdateConcurrencyException

### 3.1 Vấn đề: lost update

Hai nhân viên cùng mở đơn #42 (Total = 100). A sửa thành 120 và lưu. B (vẫn đang thấy 100) sửa thành 90 và lưu → thay đổi của A **mất âm thầm**. Đây là **lost update**.

Hai hướng:

- **Pessimistic**: khoá dòng khi đọc (`SELECT ... WITH (UPDLOCK, ROWLOCK)`), người khác phải chờ. An toàn nhưng giảm đồng thời, không phù hợp khi người dùng mở form vài phút (không thể giữ transaction suốt thời gian đó).
- **Optimistic**: không khoá; khi ghi kiểm tra "dữ liệu có bị ai đổi kể từ lúc tôi đọc không". Nếu có → từ chối. Phù hợp web vì xung đột hiếm.

### 3.2 RowVersion trong SQL Server

Cột kiểu `rowversion` (tên cũ `timestamp`) là số 8 byte SQL Server **tự tăng mỗi khi dòng bị UPDATE**. EF Core dùng nó làm **concurrency token**:

```csharp
public class Order
{
    public int Id { get; set; }
    public decimal Total { get; set; }
    // ...
    [Timestamp]                       // = IsRowVersion() trong Fluent API
    public byte[] RowVersion { get; set; } = null!;
}

// Hoặc Fluent API:
modelBuilder.Entity<Order>().Property(o => o.RowVersion).IsRowVersion();
```

Khi `SaveChanges`, EF sinh:

```sql
UPDATE [Orders] SET [Total] = @p0
OUTPUT INSERTED.[RowVersion]
WHERE [Id] = @p1 AND [RowVersion] = @p2;   -- @p2 = giá trị gốc lúc đọc
```

Nếu số dòng bị ảnh hưởng = 0 (vì RowVersion đã đổi) → EF ném `DbUpdateConcurrencyException`.

Với DB không có rowversion (PostgreSQL dùng cột hệ thống `xmin`), hoặc muốn chỉ kiểm tra một vài cột, dùng `IsConcurrencyToken()` trên property thường, và bạn tự cập nhật giá trị (ví dụ một `Guid Version` gán mới mỗi lần lưu).

### 3.3 Luồng hoàn chỉnh trong Web API

Client phải **mang RowVersion đã đọc** gửi lại khi cập nhật — thường qua header `ETag`/`If-Match` hoặc trường trong body. Nếu server load lại entity rồi mới áp thay đổi, RowVersion gốc sẽ là bản mới nhất và việc kiểm tra mất ý nghĩa — đây là lỗi rất hay gặp.

```csharp
public record UpdateOrderRequest(decimal Total, string RowVersion); // base64

app.MapPut("/orders/{id:int}", async (int id, UpdateOrderRequest req, ShopDbContext db) =>
{
    var order = await db.Orders.FindAsync(id);
    if (order is null) return Results.NotFound();

    // QUAN TRỌNG: đặt OriginalValue = phiên bản client đã thấy,
    // để WHERE RowVersion = <bản client> chứ không phải bản vừa load.
    db.Entry(order).Property(o => o.RowVersion).OriginalValue = Convert.FromBase64String(req.RowVersion);

    order.Total = req.Total;
    try
    {
        await db.SaveChangesAsync();
        return Results.Ok(new { order.Id, RowVersion = Convert.ToBase64String(order.RowVersion) });
    }
    catch (DbUpdateConcurrencyException)
    {
        // Có người khác đã sửa trước – trả 409 để client tải lại
        return Results.Problem(statusCode: StatusCodes.Status409Conflict,
            title: "Đơn hàng đã bị người khác thay đổi. Vui lòng tải lại.");
    }
});
```

(Dùng `If-Match` header + `412 Precondition Failed` cũng là cách chuẩn REST; chọn một và nhất quán.)

### 3.4 Các chiến lược xử lý xung đột

```csharp
catch (DbUpdateConcurrencyException ex)
{
    foreach (var entry in ex.Entries)
    {
        var current  = entry.CurrentValues;                 // giá trị tôi muốn ghi
        var database = await entry.GetDatabaseValuesAsync(); // giá trị hiện có trong DB
        if (database is null)
        {
            // Dòng đã bị xoá
            throw new InvalidOperationException("Bản ghi đã bị xoá");
        }

        // Chiến lược 1 – "Database wins": bỏ thay đổi của tôi
        // entry.CurrentValues.SetValues(database);

        // Chiến lược 2 – "Client wins": ghi đè, cập nhật original để lần lưu sau vượt kiểm tra
        entry.OriginalValues.SetValues(database);

        // Chiến lược 3 – merge theo từng property (vd: chỉ cột tôi sửa)
    }
    await db.SaveChangesAsync(); // thử lại (nên giới hạn số lần)
}
```

| Chiến lược | Khi dùng |
|---|---|
| Báo người dùng (409) | Form sửa thủ công – mặc định an toàn |
| Database wins | Dữ liệu phụ, không quan trọng |
| Client wins | Hiếm; cẩn thận vì quay lại lost update |
| Merge / retry tự động | Thao tác cộng dồn (tồn kho, điểm) |

::: tip Cập nhật cộng dồn
Với tồn kho, thay vì đọc–sửa–ghi, viết một câu atomic: `ExecuteUpdateAsync(s => s.SetProperty(p => p.Stock, p => p.Stock - qty))` kèm `Where(p => p.Id == id && p.Stock >= qty)`; kiểm tra số dòng bị ảnh hưởng = 1. Không cần concurrency token mà vẫn không oversell.
:::

### 3.5 Thực hành: mô phỏng hai người sửa

```csharp
// Hai context = hai "người dùng"
await using var db1 = new ShopDbContext(options);
await using var db2 = new ShopDbContext(options);

var a = await db1.Orders.FirstAsync(o => o.Id == 1);
var b = await db2.Orders.FirstAsync(o => o.Id == 1);

a.Total = 120; await db1.SaveChangesAsync();          // thành công, RowVersion tăng
b.Total = 90;
try { await db2.SaveChangesAsync(); }
catch (DbUpdateConcurrencyException) { Console.WriteLine("Xung đột – đúng như mong đợi"); }
```

Kết quả mong đợi: dòng "Xung đột – đúng như mong đợi"; DB giữ Total = 120. (Trên SQLite, `rowversion` không tự sinh — dùng SQL Server/LocalDB hoặc Testcontainers để thử đúng hành vi.)

## Tự kiểm tra

<details class="qa"><summary>Bạn phát hiện và sửa N+1 như thế nào trong dự án thực tế?</summary>

Phát hiện: log `Microsoft.EntityFrameworkCore.Database.Command` đếm số lệnh/request, APM thấy nhiều span SQL giống nhau, hoặc test đếm lệnh qua interceptor. Sửa: tắt lazy loading; màn hình đọc dùng projection `Select` sang DTO; cần entity để sửa thì `Include` (nhiều collection thì `AsSplitQuery`); ghép dữ liệu thủ công bằng một query `Contains(ids)` rồi `ToLookup`.

</details>

<details class="qa"><summary>Cartesian explosion là gì? Split query có nhược điểm gì?</summary>

`Include` nhiều collection cùng cấp tạo JOIN nhân dòng: mỗi bản ghi cha trả về (số item × số payment) dòng, lặp dữ liệu cha → dữ liệu truyền tăng vọt. `AsSplitQuery` tách thành nhiều câu SQL. Nhược điểm: nhiều round-trip hơn, không cùng snapshot nên có thể không nhất quán nếu dữ liệu đổi giữa các câu, phân trang cần `OrderBy` ổn định.

</details>

<details class="qa"><summary><code>ExecuteUpdateAsync</code> khác gì load entity rồi <code>SaveChanges</code>? Có rủi ro gì?</summary>

`ExecuteUpdateAsync` sinh một câu `UPDATE ... WHERE` set-based chạy ngay, không load dữ liệu, không qua ChangeTracker → nhanh với nhiều dòng. Rủi ro: entity đang track không được cập nhật (stale), bỏ qua logic trong `SaveChanges`/interceptor (audit, soft delete, domain event), không tự kiểm tra concurrency token, cần transaction tường minh nếu muốn chung với thao tác khác.

</details>

<details class="qa"><summary>Optimistic concurrency với RowVersion hoạt động thế nào và lỗi hay gặp khi làm qua API?</summary>

Cột `rowversion` tự tăng mỗi lần UPDATE. EF đưa giá trị gốc vào `WHERE RowVersion = @original`; 0 dòng bị ảnh hưởng → `DbUpdateConcurrencyException` → trả 409/412. Lỗi hay gặp: server load lại entity rồi áp thay đổi mà không gán `OriginalValue` của RowVersion bằng giá trị client gửi lên → luôn so với bản mới nhất, không bao giờ phát hiện xung đột.

</details>

<details class="qa"><summary>Khi nào dùng compiled query? Nó có làm query SQL chạy nhanh hơn không?</summary>

Compiled query (`EF.CompileAsyncQuery`) bỏ bước dịch/tra cache LINQ → tiết kiệm CPU phía ứng dụng cho query đơn giản gọi rất nhiều lần. Nó **không** làm SQL nhanh hơn trên server. Chỉ dùng khi đã profile và thấy overhead dịch query đáng kể; không hỗ trợ điều kiện động.

</details>

<details class="qa"><summary>Cần insert 500.000 dòng từ file CSV, bạn làm thế nào?</summary>

Không dùng `Add` từng entity trong một context. Dùng `SqlBulkCopy` (stream từ `IDataReader` hoặc `DataTable` theo lô), tắt/hoãn index phụ nếu cần, có thể bulk vào bảng staging rồi `MERGE`/validate bằng SQL. Nếu buộc dùng EF: chia batch 1–5 nghìn, `ChangeTracker.Clear()` mỗi batch, `AutoDetectChangesEnabled = false`.

</details>

## Nhớ nhanh

- N+1 = 1 query danh sách + N query con; phát hiện bằng log/APM; tắt lazy loading.
- Đọc → `Select` DTO; ghi → `Include` entity cần thiết; nhiều collection → `AsSplitQuery`.
- Split query: ít trùng lặp, nhưng nhiều round-trip và không cùng snapshot.
- `ExecuteUpdate/Delete`: set-based, chạy ngay, bỏ qua ChangeTracker & interceptor `SaveChanges`.
- Bulk lớn → `SqlBulkCopy`; vài nghìn dòng → `AddRange` (EF đã batch).
- Compiled query giảm overhead LINQ, không tăng tốc SQL.
- RowVersion: `WHERE RowVersion = @original`; client phải gửi lại version → 409/412 khi xung đột.
- Cập nhật cộng dồn: UPDATE atomic có điều kiện thay vì đọc–sửa–ghi.

[← Về Tuần 3](/weeks/week-3)
