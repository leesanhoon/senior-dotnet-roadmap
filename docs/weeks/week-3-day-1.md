# Tuần 3 · Ngày 1 – EF Core cơ bản sâu

::: info Hôm nay học gì
EF Core rất dễ dùng ở mức "chạy được", nhưng phần lớn lỗi hiệu năng và bug dữ liệu trong dự án thật đến từ việc không hiểu **change tracking** và **vòng đời `DbContext`**. Senior phải giải thích được EF Core đang theo dõi gì, sinh SQL gì và vì sao `DbContext` không được dùng chung giữa các thread. Thời lượng: ~75 phút.
:::

## Checklist hôm nay

<Task id="w3-1">Change tracking, <code>AsNoTracking</code>, <code>AsNoTrackingWithIdentityResolution</code></Task>

<Task id="w3-2">Vòng đời <code>DbContext</code>, <code>DbContextPool</code>, <code>IDbContextFactory</code></Task>

<Task id="w3-3">Xem SQL sinh ra: <code>LogTo</code>, <code>ToQueryString()</code></Task>

Mô hình dùng xuyên suốt bài:

```csharp
public class Customer
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public List<Order> Orders { get; set; } = new();
}

public class Order
{
    public int Id { get; set; }
    public int CustomerId { get; set; }
    public Customer Customer { get; set; } = null!;
    public decimal Total { get; set; }
    public DateTime CreatedAt { get; set; }
    public OrderStatus Status { get; set; }
}

public enum OrderStatus { Draft, Submitted, Paid, Cancelled }

public class ShopDbContext(DbContextOptions<ShopDbContext> options) : DbContext(options)
{
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Order> Orders => Set<Order>();
}
```

## 1. Change tracking, AsNoTracking, AsNoTrackingWithIdentityResolution

### 1.1 Change tracking là gì

**Change tracking** là cơ chế EF Core ghi nhớ mọi entity mà một `DbContext` đã nạp (hoặc được `Add`/`Attach`), kèm theo **bản chụp giá trị gốc** (original values snapshot). Khi gọi `SaveChanges()`, EF so sánh giá trị hiện tại với bản chụp để biết cột nào đã đổi và sinh đúng câu `UPDATE` chỉ cho các cột đó.

Vấn đề nó giải quyết: bạn viết code như thao tác với object bình thường (`order.Status = Paid`), không phải tự viết SQL `UPDATE`. Đây chính là mẫu **Unit of Work**: gom mọi thay đổi trong một phiên làm việc rồi ghi xuống một lần, trong một transaction.

### 1.2 Bên trong hoạt động thế nào

Mỗi `DbContext` có một `ChangeTracker`. Với mỗi entity được theo dõi, EF giữ một `EntityEntry` gồm:

- **State**: `Detached`, `Unchanged`, `Added`, `Modified`, `Deleted`.
- **Original values**: giá trị lúc nạp từ DB.
- **Identity map**: bảng tra theo khoá chính → đảm bảo trong một context, cùng một dòng DB chỉ có **một instance** object.

```
             Add()                SaveChanges()
Detached ───────────► Added ───────────────────► Unchanged
    │                                                 │ sửa property
    │ query (tracking)                                ▼
    └──────────────► Unchanged ◄── SaveChanges ── Modified
                          │ Remove()
                          ▼
                       Deleted ── SaveChanges ──► Detached
```

Phát hiện thay đổi mặc định dùng **snapshot**: lúc `SaveChanges()` (hoặc khi bạn truy cập `ChangeTracker.Entries()`), EF gọi `DetectChanges()` duyệt toàn bộ entity đang theo dõi và so sánh từng property. Nếu context đang theo dõi 50.000 entity, mỗi lần `DetectChanges` đều tốn CPU — đó là lý do context sống lâu, ôm nhiều entity sẽ chậm dần.

```csharp
using var db = new ShopDbContext(options);

// Query tracking (mặc định): entity được đưa vào ChangeTracker ở trạng thái Unchanged
var order = await db.Orders.FirstAsync(o => o.Id == 42);
Console.WriteLine(db.Entry(order).State);   // Unchanged

order.Status = OrderStatus.Paid;             // chỉ đổi giá trị trên object
// EF chưa "biết" cho tới khi DetectChanges chạy
db.ChangeTracker.DetectChanges();
Console.WriteLine(db.Entry(order).State);   // Modified
Console.WriteLine(db.Entry(order).Property(o => o.Status).IsModified); // True

await db.SaveChangesAsync();
// SQL sinh ra chỉ cập nhật cột Status:
// UPDATE [Orders] SET [Status] = @p0 WHERE [Id] = @p1;
```

**Identity resolution** thể hiện rõ khi query hai lần:

```csharp
var a = await db.Orders.FirstAsync(o => o.Id == 42);
var b = await db.Orders.FirstAsync(o => o.Id == 42);
Console.WriteLine(ReferenceEquals(a, b)); // True – cùng một instance trong identity map
// Lưu ý: query thứ hai VẪN chạy SQL xuống DB, nhưng EF bỏ qua dữ liệu mới
// và trả về instance cũ (giá trị trong bộ nhớ thắng giá trị DB).
```

::: warning Bẫy hay gặp
Nhiều người nghĩ identity map là "cache" nên query lần hai không xuống DB. Sai: `First`/`Where` luôn chạy SQL. Chỉ `Find`/`FindAsync` mới kiểm tra ChangeTracker trước và có thể không chạm DB.
:::

### 1.3 AsNoTracking

`AsNoTracking()` bảo EF: đọc xong thì **không** đưa vào ChangeTracker. Kết quả:

- Không tạo snapshot, không đưa vào identity map → nhanh hơn, ít bộ nhớ hơn (thường 20–40% với tập kết quả lớn).
- Sửa entity rồi `SaveChanges()` sẽ **không** có tác dụng (trừ khi bạn `Update`/`Attach` lại).
- Không có identity resolution: nếu 10 đơn cùng thuộc một Customer và bạn `Include(o => o.Customer)`, bạn nhận **10 object Customer khác nhau** có cùng dữ liệu.

```csharp
// Màn hình danh sách – chỉ đọc
var orders = await db.Orders
    .AsNoTracking()
    .Where(o => o.CreatedAt >= DateTime.UtcNow.AddDays(-7))
    .Include(o => o.Customer)
    .ToListAsync();

// Có thể đặt mặc định cho cả context (hợp với read model / API chỉ đọc)
services.AddDbContext<ShopDbContext>(o => o
    .UseSqlServer(conn)
    .UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking));
// Khi cần ghi thì bật lại cho query cụ thể: db.Orders.AsTracking()
```

::: tip
Nếu bạn dùng projection `Select(o => new OrderDto(...))` trả về DTO (không phải entity) thì EF **không track** DTO, nên `AsNoTracking()` là thừa. Tracking chỉ áp dụng cho kiểu entity xuất hiện trong kết quả.
:::

### 1.4 AsNoTrackingWithIdentityResolution

Có từ EF Core 5. Không track (không snapshot, không lưu lại sau query), nhưng **trong phạm vi một query** vẫn dùng một identity map tạm để gộp các bản ghi trùng khoá thành cùng một instance. Sau khi query xong, map đó bị bỏ.

```csharp
var orders = await db.Orders
    .AsNoTrackingWithIdentityResolution()
    .Include(o => o.Customer)
    .ToListAsync();

// 10 đơn của cùng khách → cùng 1 instance Customer, và
// customer.Orders chứa đủ các đơn đó (navigation fix-up hoạt động).
```

| Chế độ | Snapshot / SaveChanges | Gộp instance trùng | Dùng khi |
|---|---|---|---|
| Tracking (mặc định) | Có | Có (cả context) | Đọc để sửa rồi lưu |
| `AsNoTracking` | Không | Không | Đọc thuần, DTO, danh sách |
| `...WithIdentityResolution` | Không | Có (trong 1 query) | Đọc đồ thị object có quan hệ lặp, serialize ra JSON |

### 1.5 Khi nào dùng gì & lỗi thường gặp

- **Command (ghi)**: tracking — load aggregate, gọi method nghiệp vụ, `SaveChanges`.
- **Query (đọc)**: projection DTO; nếu cần entity thì `AsNoTracking`.
- Lỗi 1: dùng `AsNoTracking` rồi sửa và `SaveChanges` → không có gì xảy ra, không báo lỗi.
- Lỗi 2: `Attach` một entity có cùng khoá với entity đang được track → `InvalidOperationException: The instance of entity type 'Order' cannot be tracked because another instance with the same key value...`. Thường gặp khi context sống quá lâu hoặc trộn object từ request trước.
- Lỗi 3: vòng lặp import hàng chục nghìn bản ghi trong một context → chậm dần do `DetectChanges`. Sửa: chia batch, mỗi batch một context mới hoặc gọi `db.ChangeTracker.Clear()` sau mỗi batch.

```csharp
// Import theo batch, giữ ChangeTracker nhỏ
foreach (var chunk in rows.Chunk(1000))
{
    db.Orders.AddRange(chunk.Select(Map));
    await db.SaveChangesAsync();
    db.ChangeTracker.Clear(); // bỏ theo dõi để lần sau DetectChanges không phải duyệt lại
}
```

## 2. Vòng đời DbContext, DbContextPool, IDbContextFactory

### 2.1 DbContext là gì và sống bao lâu

`DbContext` là một **unit of work ngắn hạn**: một phiên làm việc gồm nạp dữ liệu, sửa, lưu. Nó **không thread-safe**: hai thao tác async song song trên cùng context sẽ ném `InvalidOperationException: A second operation was started on this context instance before a previous operation completed`.

Nó cũng tương đối nhẹ để tạo: chi phí chủ yếu nằm ở việc build **model** (metadata), nhưng model được cache theo kiểu context nên chỉ build lần đầu. Mỗi instance mới chỉ tốn khởi tạo vài service nội bộ.

Trong ASP.NET Core, `AddDbContext` đăng ký context với lifetime **Scoped** = một instance mỗi HTTP request:

```
Request 1 ──► scope 1 ──► DbContext #1 ──► Dispose khi request kết thúc
Request 2 ──► scope 2 ──► DbContext #2 ──► Dispose
```

```csharp
builder.Services.AddDbContext<ShopDbContext>(o =>
    o.UseSqlServer(builder.Configuration.GetConnectionString("Shop")));

// Controller / handler nhận qua constructor – cùng instance trong cả request
public class OrderService(ShopDbContext db)
{
    public async Task PayAsync(int id, CancellationToken ct)
    {
        var order = await db.Orders.FirstAsync(o => o.Id == id, ct);
        order.Status = OrderStatus.Paid;
        await db.SaveChangesAsync(ct);
    }
}
```

::: danger Bẫy phỏng vấn kinh điển
Inject `DbContext` (Scoped) vào một service **Singleton** hoặc `BackgroundService` → context bị "giữ" suốt đời ứng dụng (captive dependency), dùng chung giữa các thread, ChangeTracker phình to. Môi trường Development sẽ báo lỗi scope validation; Production có thể chạy "bình thường" rồi hỏng ngẫu nhiên. Cách đúng: `IServiceScopeFactory` tạo scope, hoặc `IDbContextFactory`.
:::

Ngoài ra không được chạy song song nhiều query trên cùng context:

```csharp
// SAI: hai query đồng thời trên một DbContext
var t1 = db.Orders.CountAsync();
var t2 = db.Customers.CountAsync();
await Task.WhenAll(t1, t2); // InvalidOperationException

// ĐÚNG: tuần tự, hoặc mỗi tác vụ song song dùng context riêng (factory)
```

### 2.2 DbContext pooling

`AddDbContextPool` giữ một **pool** các instance đã khởi tạo. Hết request, context không bị huỷ mà được **reset trạng thái** (xoá ChangeTracker, reset các option) rồi trả về pool để request sau dùng lại. Lợi ích: bớt chi phí khởi tạo service nội bộ và GC — có ý nghĩa ở API throughput rất cao (hàng nghìn request/giây). Kích thước pool mặc định 1024 (EF Core 6+).

```csharp
builder.Services.AddDbContextPool<ShopDbContext>(o =>
    o.UseSqlServer(conn), poolSize: 256);
```

Ràng buộc khi dùng pooling:

- Context về bản chất trở thành **singleton được tái sử dụng**: constructor chỉ chạy một lần, nên **không** được inject service scoped (như `ICurrentUser`, tenant id) vào constructor của context. Mọi field tự thêm vào context phải được reset thủ công (override `ResetState`/khởi tạo lại).
- Constructor chỉ được nhận `DbContextOptions`.
- Với multi-tenant cần tenant id theo request: dùng pooled factory + gán tenant sau khi lấy context ra, hoặc không dùng pooling.

::: tip Đo trước khi tối ưu
Pooling giúp giảm vài micro-giây mỗi request. Nếu API của bạn mất 30 ms cho query SQL, pooling gần như không thay đổi gì. Hãy nói điều này khi phỏng vấn — thể hiện tư duy "đo rồi mới tối ưu".
:::

### 2.3 IDbContextFactory

`AddDbContextFactory` đăng ký `IDbContextFactory<TContext>` (Singleton) — bạn **tự tạo và tự dispose** context khi cần. Dùng khi không có "request scope" tự nhiên hoặc cần nhiều context:

- Blazor Server (một circuit sống rất lâu, nhiều thao tác song song).
- `BackgroundService`, hosted worker, consumer message queue.
- Chạy song song nhiều query độc lập.

```csharp
builder.Services.AddDbContextFactory<ShopDbContext>(o => o.UseSqlServer(conn));
// Hoặc bản có pooling: AddPooledDbContextFactory<ShopDbContext>(...)

public class OutboxWorker(IDbContextFactory<ShopDbContext> factory,
                          ILogger<OutboxWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            // Mỗi vòng lặp một context mới, ngắn hạn → ChangeTracker luôn sạch
            await using var db = await factory.CreateDbContextAsync(ct);
            var pending = await db.Orders
                .Where(o => o.Status == OrderStatus.Submitted)
                .Take(100)
                .ToListAsync(ct);
            foreach (var o in pending) o.Status = OrderStatus.Paid;
            await db.SaveChangesAsync(ct);
            await Task.Delay(TimeSpan.FromSeconds(5), ct);
        }
    }
}

// Chạy song song: mỗi task một context riêng
async Task<(int, int)> CountBothAsync(IDbContextFactory<ShopDbContext> f)
{
    async Task<int> CountOrders() { await using var db = await f.CreateDbContextAsync(); return await db.Orders.CountAsync(); }
    async Task<int> CountCustomers() { await using var db = await f.CreateDbContextAsync(); return await db.Customers.CountAsync(); }
    var t1 = CountOrders(); var t2 = CountCustomers();
    await Task.WhenAll(t1, t2);
    return (t1.Result, t2.Result);
}
```

| Cách đăng ký | Lifetime | Ai dispose | Dùng khi |
|---|---|---|---|
| `AddDbContext` | Scoped | DI container | Web API/MVC thông thường |
| `AddDbContextPool` | Scoped (tái sử dụng) | Trả về pool | API throughput rất cao |
| `AddDbContextFactory` | Factory Singleton | Bạn (`using`) | Worker, Blazor, song song |
| `AddPooledDbContextFactory` | Factory + pool | Bạn (`using`) | Worker hiệu năng cao |

## 3. Xem SQL sinh ra: LogTo, ToQueryString()

Senior không đoán EF sinh SQL gì — Senior **xem**. Có ba cách chính.

### 3.1 ToQueryString() — xem SQL của một query cụ thể

Có từ EF Core 5, gọi trên `IQueryable` (không chạy query):

```csharp
var query = db.Orders
    .Where(o => o.Status == OrderStatus.Paid && o.Total > 1_000_000m)
    .OrderByDescending(o => o.CreatedAt)
    .Select(o => new { o.Id, o.Total, CustomerName = o.Customer.Name });

Console.WriteLine(query.ToQueryString());
```

Kết quả (SQL Server) đại loại:

```sql
SELECT [o].[Id], [o].[Total], [c].[Name] AS [CustomerName]
FROM [Orders] AS [o]
INNER JOIN [Customers] AS [c] ON [o].[CustomerId] = [c].[Id]
WHERE [o].[Status] = 2 AND [o].[Total] > 1000000.0
ORDER BY [o].[CreatedAt] DESC
```

Nếu có biến C# trong query, `ToQueryString()` in kèm khai báo `DECLARE @__min_0 decimal(18,2) = 1000000.0;` để bạn copy dán thẳng vào SSMS chạy và xem execution plan. Hạn chế: chỉ dùng cho query trả về tập (không dùng sau `FirstAsync`, `CountAsync` vì đó đã là thực thi).

### 3.2 LogTo — log mọi lệnh ra console/logger

`LogTo` là "simple logging" có từ EF Core 5, cấu hình trong `OnConfiguring` hoặc lúc đăng ký:

```csharp
builder.Services.AddDbContext<ShopDbContext>(o => o
    .UseSqlServer(conn)
    // Chỉ log lệnh SQL đã thực thi, mức Information
    .LogTo(Console.WriteLine,
           new[] { DbLoggerCategory.Database.Command.Name },
           LogLevel.Information)
    // Hiện giá trị tham số – CHỈ bật ở môi trường dev vì có thể lộ dữ liệu nhạy cảm
    .EnableSensitiveDataLogging(builder.Environment.IsDevelopment())
    // Thông báo lỗi chi tiết hơn khi map dữ liệu thất bại
    .EnableDetailedErrors(builder.Environment.IsDevelopment()));
```

Output mẫu:

```
info: Microsoft.EntityFrameworkCore.Database.Command[20101]
      Executed DbCommand (3ms) [Parameters=[@__id_0='42'], CommandType='Text', CommandTimeout='30']
      SELECT TOP(1) [o].[Id], [o].[CreatedAt], ...
      FROM [Orders] AS [o]
      WHERE [o].[Id] = @__id_0
```

Dòng `Executed DbCommand (3ms)` cho biết thời gian từng lệnh — đếm số dòng này trong một request là cách nhanh nhất phát hiện **N+1** (bài ngày mai).

### 3.3 Qua hệ thống logging của ASP.NET Core

Thay vì `LogTo`, EF Core tự dùng `ILoggerFactory` của host. Chỉ cần chỉnh level trong `appsettings.Development.json`:

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.EntityFrameworkCore.Database.Command": "Information"
    }
  }
}
```

Production thường để `Warning` và dựa vào APM/OpenTelemetry (instrumentation cho EF Core/SqlClient tạo span cho từng câu SQL) để xem query chậm.

### 3.4 Gắn tag cho query — TagWith

Khi DBA gửi bạn một câu SQL chậm từ Query Store, làm sao biết nó từ đâu trong code? Dùng `TagWith`:

```csharp
var top = await db.Orders
    .TagWith("OrderReport.GetTopOrders – màn hình báo cáo")
    .OrderByDescending(o => o.Total)
    .Take(10)
    .ToListAsync();
// SQL sinh ra có dòng comment ở đầu:
// -- OrderReport.GetTopOrders – màn hình báo cáo
// SELECT TOP(@__p_0) ...
```

### 3.5 Thực hành: tự kiểm chứng tracking và SQL

Tạo console app, dùng SQLite in-memory để không cần SQL Server:

```bash
dotnet new console -n EfLab && cd EfLab
dotnet add package Microsoft.EntityFrameworkCore.Sqlite
```

```csharp
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

var conn = new SqliteConnection("DataSource=:memory:");
conn.Open(); // giữ kết nối mở để DB in-memory không mất

var options = new DbContextOptionsBuilder<ShopDbContext>()
    .UseSqlite(conn)
    .LogTo(Console.WriteLine, new[] { DbLoggerCategory.Database.Command.Name }, LogLevel.Information)
    .Options;

using (var db = new ShopDbContext(options))
{
    db.Database.EnsureCreated();
    var c = new Customer { Name = "An" };
    db.Customers.Add(c);
    for (int i = 0; i < 3; i++)
        db.Orders.Add(new Order { Customer = c, Total = 100 * (i + 1), CreatedAt = DateTime.UtcNow });
    db.SaveChanges();
}

using (var db = new ShopDbContext(options))
{
    var tracked = db.Orders.Include(o => o.Customer).ToList();
    Console.WriteLine($"Tracked: {db.ChangeTracker.Entries().Count()} entries"); // 4 (3 order + 1 customer)
    Console.WriteLine(ReferenceEquals(tracked[0].Customer, tracked[1].Customer)); // True

    var noTrack = db.Orders.AsNoTracking().Include(o => o.Customer).ToList();
    Console.WriteLine(ReferenceEquals(noTrack[0].Customer, noTrack[1].Customer)); // False

    var idRes = db.Orders.AsNoTrackingWithIdentityResolution().Include(o => o.Customer).ToList();
    Console.WriteLine(ReferenceEquals(idRes[0].Customer, idRes[1].Customer)); // True

    tracked[0].Total = 999;
    db.SaveChanges(); // xem console: UPDATE chỉ cột Total

    Console.WriteLine(db.Orders.Where(o => o.Total > 150).ToQueryString());
}
// (Dán các class Customer/Order/ShopDbContext ở đầu bài vào cuối file.)
```

**Kết quả mong đợi**: thấy log `CREATE TABLE`, `INSERT`, `SELECT ... INNER JOIN`, đếm 4 entries, ba dòng `True/False/True`, một câu `UPDATE "Orders" SET "Total" = @p0 WHERE "Id" = @p1` và cuối cùng là SQL của query lọc `Total > 150`.

## Tự kiểm tra

<details class="qa"><summary>Change tracking của EF Core hoạt động như thế nào? Chi phí của nó là gì?</summary>

Mỗi entity được query (tracking) hoặc `Add/Attach` được đưa vào `ChangeTracker` với state và bản chụp giá trị gốc; identity map đảm bảo mỗi khoá chính chỉ một instance. Khi `SaveChanges`, EF gọi `DetectChanges` so sánh giá trị hiện tại với snapshot để sinh `INSERT/UPDATE/DELETE` cho đúng cột đã đổi, gói trong một transaction.

Chi phí: bộ nhớ cho snapshot, CPU cho `DetectChanges` (tỉ lệ với số entity đang track), thời gian fix-up navigation. Với query chỉ đọc nên dùng projection hoặc `AsNoTracking`.

</details>

<details class="qa"><summary>Khác nhau giữa <code>AsNoTracking</code> và <code>AsNoTrackingWithIdentityResolution</code>?</summary>

Cả hai đều không đưa entity vào ChangeTracker (không lưu được bằng `SaveChanges`). `AsNoTracking` không gộp bản ghi trùng: `Include` một Customer cho 10 Order → 10 object Customer. `AsNoTrackingWithIdentityResolution` dùng identity map tạm trong phạm vi một query → 1 object Customer, navigation được nối đúng; chậm hơn `AsNoTracking` một chút nhưng vẫn nhẹ hơn tracking.

</details>

<details class="qa"><summary>Vì sao không inject <code>DbContext</code> vào Singleton? Xử lý thế nào trong <code>BackgroundService</code>?</summary>

`DbContext` là Scoped và không thread-safe. Inject vào Singleton tạo captive dependency: một context sống suốt đời app, bị nhiều thread dùng đồng thời (lỗi "second operation started"), ChangeTracker phình to, dữ liệu cũ (stale). Trong `BackgroundService` dùng `IDbContextFactory` (`await using var db = await factory.CreateDbContextAsync()`) hoặc `IServiceScopeFactory.CreateScope()` cho mỗi đơn vị công việc.

</details>

<details class="qa"><summary><code>AddDbContextPool</code> giúp gì và có hạn chế nào?</summary>

Tái sử dụng instance context thay vì tạo mới mỗi request → giảm chi phí khởi tạo và áp lực GC, có ích khi throughput rất cao. Hạn chế: constructor chỉ chạy một lần nên không được inject service scoped hay giữ state theo request trong context (vd tenant id, current user); state tự thêm phải reset. Lợi ích nhỏ nếu thời gian chủ yếu nằm ở SQL — cần đo trước.

</details>

<details class="qa"><summary>Làm sao biết EF Core sinh ra SQL gì và query nào đang chậm?</summary>

- Dev: `ToQueryString()` cho một query cụ thể; `LogTo` hoặc logging category `Microsoft.EntityFrameworkCore.Database.Command` để thấy mọi lệnh kèm thời gian; `EnableSensitiveDataLogging` chỉ ở dev.
- Truy vết nguồn: `TagWith("...")` để SQL có comment.
- Production: OpenTelemetry/APM span cho từng lệnh SQL, Query Store bên SQL Server.

</details>

## Nhớ nhanh

- ChangeTracker = state + snapshot + identity map; `SaveChanges` gọi `DetectChanges` rồi sinh SQL cho cột đã đổi.
- Query đọc: projection DTO (tự không track) hoặc `AsNoTracking`; cần gộp instance trùng thì `AsNoTrackingWithIdentityResolution`.
- `First/Where` luôn chạy SQL; chỉ `Find` mới tra ChangeTracker trước.
- `DbContext`: Scoped, ngắn hạn, không thread-safe, không chạy query song song.
- Worker/Blazor/song song → `IDbContextFactory`; throughput cực cao → pooling (không giữ state theo request).
- Import lớn: chia batch + `ChangeTracker.Clear()`.
- Xem SQL: `ToQueryString()`, `LogTo`, `TagWith`; `EnableSensitiveDataLogging` chỉ ở dev.

[← Về Tuần 3](/weeks/week-3)
