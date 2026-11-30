# Tuần 3 · Ngày 5 – Dapper & thiết kế DB

::: info Hôm nay học gì
Senior không chỉ viết query mà còn **thiết kế schema** sống được nhiều năm và **thay đổi schema** mà không làm sập hệ thống đang chạy. Hôm nay: khi nào chọn Dapper thay EF Core, các quyết định thiết kế (chuẩn hoá, soft delete, audit, partitioning), và kỹ thuật migration expand/contract cho deploy không downtime. Thời lượng: ~85 phút.
:::

## Checklist hôm nay

<Task id="w3-13">Dapper: khi nào chọn thay EF Core, multi-mapping</Task>

<Task id="w3-14">Chuẩn hoá vs phi chuẩn hoá, soft delete, audit column, partitioning</Task>

<Task id="w3-15">Migration an toàn khi deploy không downtime (expand/contract)</Task>

## 1. Dapper: khi nào chọn thay EF Core, multi-mapping

### 1.1 Dapper là gì

**Dapper** là một **micro-ORM**: tập extension method trên `IDbConnection` (`QueryAsync`, `ExecuteAsync`...) làm đúng một việc — chạy SQL bạn viết và **map kết quả sang object** thật nhanh (nó sinh IL map cột → property một lần rồi cache). Không change tracking, không LINQ, không migration, không quản lý quan hệ.

```bash
dotnet add package Dapper
dotnet add package Microsoft.Data.SqlClient
```

```csharp
using Dapper;
using Microsoft.Data.SqlClient;

public record OrderRow(int Id, int CustomerId, decimal Total, DateTime CreatedAt);

public class OrderReadRepository(string connStr)
{
    public async Task<IReadOnlyList<OrderRow>> GetRecentAsync(int customerId, DateTime from, CancellationToken ct)
    {
        await using var conn = new SqlConnection(connStr);   // Dapper tự Open nếu connection đang đóng
        const string sql = """
            SELECT Id, CustomerId, Total, CreatedAt
            FROM dbo.Orders
            WHERE CustomerId = @customerId AND CreatedAt >= @from
            ORDER BY CreatedAt DESC
            """;
        // Tham số qua object ẩn danh → luôn được tham số hoá, không SQL injection
        var rows = await conn.QueryAsync<OrderRow>(
            new CommandDefinition(sql, new { customerId, from }, cancellationToken: ct));
        return rows.AsList();
    }

    public async Task<int> CancelAsync(int id, CancellationToken ct)
    {
        await using var conn = new SqlConnection(connStr);
        return await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE dbo.Orders SET Status = 3 WHERE Id = @id AND Status = 0",
            new { id }, cancellationToken: ct));    // trả về số dòng bị ảnh hưởng
    }
}
```

Một số API hữu ích:

- `QueryFirstOrDefaultAsync<T>`, `QuerySingleAsync<T>`, `ExecuteScalarAsync<T>`.
- `WHERE Id IN @ids` với `ids` là `int[]` → Dapper tự mở rộng thành `IN (@ids1, @ids2, ...)`.
- `QueryMultipleAsync` → đọc nhiều result set trong một round-trip.
- `DynamicParameters` cho tham số output/stored procedure; `commandType: CommandType.StoredProcedure`.
- Chuỗi `string` mặc định map `nvarchar`; với cột `varchar` dùng `new DbString { Value = code, IsAnsi = true, Length = 20 }` để tránh implicit conversion (bài Ngày 3).

### 1.2 Multi-mapping

Khi JOIN nhiều bảng, Dapper có thể map một dòng thành **nhiều object** và nối chúng lại. Tham số `splitOn` cho biết cột nào bắt đầu object tiếp theo (mặc định `"Id"`).

```csharp
public class Order
{
    public int Id { get; set; }
    public decimal Total { get; set; }
    public Customer Customer { get; set; } = null!;
    public List<OrderItem> Items { get; } = new();
}
public class Customer { public int Id { get; set; } public string Name { get; set; } = ""; }
public class OrderItem { public int Id { get; set; } public int ProductId { get; set; } public int Quantity { get; set; } }

// 1) Quan hệ n–1: mỗi dòng = 1 Order + 1 Customer
const string sql1 = """
    SELECT o.Id, o.Total, c.Id, c.Name
    FROM dbo.Orders o JOIN dbo.Customers c ON c.Id = o.CustomerId
    WHERE o.CreatedAt >= @from
    """;
var orders = await conn.QueryAsync<Order, Customer, Order>(
    sql1,
    (order, customer) => { order.Customer = customer; return order; },
    new { from },
    splitOn: "Id");          // cột "Id" thứ hai bắt đầu object Customer

// 2) Quan hệ 1–n: mỗi Order lặp lại theo số Item → gom bằng Dictionary
const string sql2 = """
    SELECT o.Id, o.Total, i.Id, i.ProductId, i.Quantity
    FROM dbo.Orders o LEFT JOIN dbo.OrderItems i ON i.OrderId = o.Id
    WHERE o.CustomerId = @customerId
    """;
var lookup = new Dictionary<int, Order>();
await conn.QueryAsync<Order, OrderItem, Order>(
    sql2,
    (o, item) =>
    {
        if (!lookup.TryGetValue(o.Id, out var existing))
            lookup.Add(o.Id, existing = o);
        if (item is not null) existing.Items.Add(item);   // LEFT JOIN: item có thể null
        return existing;
    },
    new { customerId },
    splitOn: "Id");
var result = lookup.Values.ToList();
```

Cách thay thế cho 1–n tránh dữ liệu cha lặp lại: `QueryMultipleAsync` với hai câu SELECT, rồi ghép trong bộ nhớ:

```csharp
using var multi = await conn.QueryMultipleAsync("""
    SELECT Id, Total FROM dbo.Orders WHERE Id = @id;
    SELECT Id, ProductId, Quantity FROM dbo.OrderItems WHERE OrderId = @id;
    """, new { id });
var order = await multi.ReadSingleAsync<Order>();
order.Items.AddRange(await multi.ReadAsync<OrderItem>());
```

### 1.3 EF Core hay Dapper?

| Tiêu chí | EF Core | Dapper |
|---|---|---|
| Viết CRUD nghiệp vụ | Nhanh, ít code | Phải viết SQL tay |
| Change tracking / Unit of Work | Có | Không |
| Migration schema | Có | Không (dùng công cụ khác) |
| Kiểm soát SQL | Gián tiếp (LINQ) | Hoàn toàn |
| Báo cáo phức tạp, CTE, window function | Hạn chế/khó đọc | Tự nhiên |
| Hiệu năng | Gần Dapper khi `AsNoTracking`/projection | Rất cao, overhead thấp |

Chọn Dapper khi: truy vấn đọc phức tạp/báo cáo, SQL đã được DBA tối ưu, stored procedure có sẵn, hot path cần kiểm soát từng câu SQL, hoặc DB legacy không hợp ORM. Kết hợp phổ biến theo **CQRS**: write side dùng EF Core (aggregate, tracking, migration), read side dùng Dapper/raw SQL trả DTO.

::: tip Không cần chọn "một trong hai"
EF Core 8+ có `SqlQuery<T>` để chạy SQL tay trả về kiểu không phải entity (`db.Database.SqlQuery<OrderRow>($"SELECT ...")`). Với nhiều trường hợp đọc đơn giản, bạn không cần thêm Dapper. Nói được điều này cho thấy bạn cập nhật kiến thức.
:::

## 2. Chuẩn hoá vs phi chuẩn hoá, soft delete, audit column, partitioning

### 2.1 Chuẩn hoá (normalization)

**Chuẩn hoá** là tổ chức bảng để mỗi sự kiện chỉ được lưu **một chỗ**, tránh bất thường khi cập nhật (update anomaly).

- **1NF**: mỗi ô một giá trị nguyên tử (không lưu "SĐT1, SĐT2" trong một cột).
- **2NF**: cột không khoá phụ thuộc **toàn bộ** khoá chính (với khoá ghép).
- **3NF**: cột không khoá không phụ thuộc vào cột không khoá khác (không lưu `CustomerName` trong `Orders` khi đã có `CustomerId`).

Lợi ích: không mâu thuẫn dữ liệu, ghi nhanh, bảng hẹp. Giá phải trả: đọc cần JOIN nhiều.

### 2.2 Phi chuẩn hoá (denormalization)

Cố ý lưu trùng để **đọc nhanh**. Phi chuẩn hoá có chủ đích là bình thường trong hệ thống thật:

- **Snapshot nghiệp vụ** — không phải "trùng lặp" mà là dữ liệu khác về ngữ nghĩa: `OrderItem.UnitPrice` là giá **tại thời điểm mua**, không phải JOIN sang `Products.Price` hiện tại. Địa chỉ giao hàng của đơn cũng vậy.
- **Cột tổng hợp**: `Orders.ItemCount`, `Posts.CommentCount` để khỏi COUNT mỗi lần hiển thị.
- **Read model riêng** (CQRS): bảng phẳng phục vụ màn hình tìm kiếm, cập nhật qua event.

| | Chuẩn hoá | Phi chuẩn hoá |
|---|---|---|
| Ghi | Đơn giản, một chỗ | Phải cập nhật nhiều chỗ |
| Đọc | Nhiều JOIN | Nhanh, ít JOIN |
| Nhất quán | Tự nhiên | Phải tự đồng bộ |
| Hợp với | OLTP, write side | Báo cáo, read model |

Nguyên tắc: bắt đầu chuẩn hoá (3NF), phi chuẩn hoá có đo đạc và có cơ chế đồng bộ rõ ràng (trong cùng transaction, trigger, hoặc event).

### 2.3 Soft delete

**Soft delete** = không xoá dòng, chỉ đánh dấu `IsDeleted = 1` (thường kèm `DeletedAt`, `DeletedBy`). Lý do: khôi phục, audit, ràng buộc pháp lý, tránh mất dữ liệu liên quan.

Trong EF Core, kết hợp **global query filter** và **interceptor**:

```csharp
public interface ISoftDelete
{
    bool IsDeleted { get; set; }
    DateTime? DeletedAt { get; set; }
}

// 1) Tự động loại bản ghi đã xoá khỏi mọi query
modelBuilder.Entity<Customer>().HasQueryFilter(c => !c.IsDeleted);
// Khi cần xem cả bản đã xoá: db.Customers.IgnoreQueryFilters()

// 2) Biến Remove() thành UPDATE
public sealed class SoftDeleteInterceptor : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken ct = default)
    {
        if (eventData.Context is null) return base.SavingChangesAsync(eventData, result, ct);

        foreach (var entry in eventData.Context.ChangeTracker.Entries<ISoftDelete>())
        {
            if (entry.State != EntityState.Deleted) continue;
            entry.State = EntityState.Modified;          // không DELETE nữa
            entry.Entity.IsDeleted = true;
            entry.Entity.DeletedAt = DateTime.UtcNow;
        }
        return base.SavingChangesAsync(eventData, result, ct);
    }
}
```

Các bẫy của soft delete:

- **Unique constraint**: email `a@x.com` đã soft delete vẫn chiếm chỗ → dùng **filtered unique index** `CREATE UNIQUE INDEX ... ON Customers(Email) WHERE IsDeleted = 0`.
- **Index**: mọi query giờ có thêm `IsDeleted = 0` → cân nhắc filtered index.
- `ExecuteDelete` **bỏ qua** interceptor → xoá cứng thật sự.
- Bảng phình to mãi → cần job lưu trữ (archive) hoặc xoá cứng sau N năm; chú ý luật bảo vệ dữ liệu cá nhân (yêu cầu xoá thật).
- Global filter với navigation bắt buộc có thể làm "mất" bản ghi cha/con bất ngờ — EF sẽ cảnh báo, cần cấu hình filter cho cả hai phía.

### 2.4 Audit column

Các cột `CreatedAt`, `CreatedBy`, `UpdatedAt`, `UpdatedBy` gần như bảng nghiệp vụ nào cũng cần. Đặt chúng một chỗ bằng interceptor, đừng gán tay khắp nơi:

```csharp
public interface IAuditable
{
    DateTime CreatedAt { get; set; }
    string? CreatedBy { get; set; }
    DateTime? UpdatedAt { get; set; }
    string? UpdatedBy { get; set; }
}

public sealed class AuditInterceptor(TimeProvider clock, ICurrentUser user) : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;     // TimeProvider (.NET 8) → dễ test
        foreach (var e in eventData.Context!.ChangeTracker.Entries<IAuditable>())
        {
            if (e.State == EntityState.Added)
            {
                e.Entity.CreatedAt = now;
                e.Entity.CreatedBy = user.UserName;
            }
            else if (e.State == EntityState.Modified)
            {
                e.Entity.UpdatedAt = now;
                e.Entity.UpdatedBy = user.UserName;
                e.Property(x => x.CreatedAt).IsModified = false;   // không cho sửa
            }
        }
        return base.SavingChangesAsync(eventData, result, ct);
    }
}

public interface ICurrentUser { string? UserName { get; } }

// Đăng ký: interceptor phụ thuộc service scoped → lấy từ DI
builder.Services.AddScoped<AuditInterceptor>();
builder.Services.AddDbContext<ShopDbContext>((sp, o) => o
    .UseSqlServer(conn)
    .AddInterceptors(sp.GetRequiredService<AuditInterceptor>()));
```

Audit column chỉ cho biết "ai sửa lần cuối". Cần lịch sử đầy đủ "ai đổi gì từ giá trị nào sang giá trị nào" thì dùng: **temporal table** của SQL Server (EF Core 6+ hỗ trợ `IsTemporal()` và query `TemporalAsOf`), bảng audit log ghi từ interceptor, hoặc event sourcing.

### 2.5 Partitioning

**Partitioning** chia một bảng lớn thành nhiều phần vật lý theo một cột (thường là ngày), nhưng vẫn là **một bảng logic** với ứng dụng.

```sql
-- 1) Hàm phân vùng: ranh giới theo tháng
CREATE PARTITION FUNCTION pf_OrderMonth (DATETIME2)
AS RANGE RIGHT FOR VALUES ('2026-01-01', '2026-02-01', '2026-03-01');

-- 2) Scheme: phân vùng nằm trên filegroup nào (ở đây gộp vào PRIMARY)
CREATE PARTITION SCHEME ps_OrderMonth
AS PARTITION pf_OrderMonth ALL TO ([PRIMARY]);

-- 3) Bảng tạo trên scheme; cột phân vùng phải nằm trong clustered key
CREATE TABLE dbo.OrderHistory (
    Id BIGINT IDENTITY NOT NULL,
    CreatedAt DATETIME2 NOT NULL,
    Total DECIMAL(18,2) NOT NULL,
    CONSTRAINT PK_OrderHistory PRIMARY KEY CLUSTERED (CreatedAt, Id)
) ON ps_OrderMonth (CreatedAt);
```

Lợi ích chính là **quản lý dữ liệu**: xoá/lưu trữ cả tháng cũ tức thì bằng `TRUNCATE TABLE ... WITH (PARTITIONS (1))` hoặc `ALTER TABLE ... SWITCH PARTITION` (thao tác metadata, không xoá từng dòng), rebuild index theo từng phần. Hiệu năng query chỉ tốt hơn khi query có lọc theo cột phân vùng (**partition elimination**); query không lọc theo cột đó có thể **chậm hơn**.

Phân biệt:

| Khái niệm | Ý nghĩa |
|---|---|
| Partitioning | Một DB, một bảng logic, nhiều phần vật lý |
| Sharding | Chia dữ liệu ra **nhiều DB/server** theo shard key (Tuần 6) |
| Archiving | Chuyển dữ liệu cũ sang bảng/kho khác |

## 3. Migration an toàn khi deploy không downtime (expand/contract)

### 3.1 Vấn đề

Khi deploy **rolling** (Kubernetes, nhiều instance), trong vài phút sẽ có **phiên bản cũ và mới của code chạy cùng lúc** trên **cùng một database**. Vì vậy mọi thay đổi schema phải **tương thích với cả hai phiên bản code**.

Ví dụ hỏng: đổi tên cột `Name` → `FullName` trong một lần deploy. Ngay khi migration chạy, các instance cũ (vẫn `SELECT Name`) lỗi hàng loạt. Nếu phải rollback code, code cũ cũng không chạy được với schema mới.

Các thay đổi **phá vỡ** (breaking): đổi tên/xoá cột hoặc bảng, đổi kiểu dữ liệu, thêm cột `NOT NULL` không có default, thêm ràng buộc mà dữ liệu hiện có vi phạm.

### 3.2 Expand / contract (parallel change)

Chia một thay đổi phá vỡ thành nhiều bước, mỗi bước tương thích ngược:

```
Bước 1 EXPAND     : thêm cột FullName (nullable)              ← code v1 vẫn chạy
Bước 2 DUAL WRITE : deploy v2: ghi cả Name và FullName, đọc Name
Bước 3 BACKFILL   : UPDATE theo lô: FullName = Name nơi NULL
Bước 4 SWITCH READ: deploy v3: đọc FullName, vẫn ghi cả hai
Bước 5 STOP OLD   : deploy v4: chỉ dùng FullName
Bước 6 CONTRACT   : migration xoá cột Name (deploy sau, khi chắc không rollback về v3)
```

Mỗi bước là một lần deploy riêng (có thể gộp một số bước nếu chấp nhận rủi ro). Mất nhiều thời gian hơn nhưng **luôn có đường lui**.

Backfill theo lô để không khoá bảng lớn và không phình transaction log:

```sql
-- Chạy lặp cho đến khi @@ROWCOUNT = 0
DECLARE @rows INT = 1;
WHILE @rows > 0
BEGIN
    UPDATE TOP (5000) dbo.Customers
    SET FullName = Name
    WHERE FullName IS NULL;
    SET @rows = @@ROWCOUNT;
    WAITFOR DELAY '00:00:00.200';   -- nhường tài nguyên cho tải thật
END
```

### 3.3 Các thay đổi thường gặp và cách làm an toàn

| Thay đổi | Cách an toàn |
|---|---|
| Thêm cột | Nullable hoặc có DEFAULT (SQL Server 2012+ thêm cột NOT NULL có default hằng là thao tác metadata, nhanh) |
| Đổi tên cột | Expand/contract như trên (không dùng rename trực tiếp) |
| Xoá cột | Code ngừng dùng trước → deploy → mới xoá cột |
| Thêm index bảng lớn | `CREATE INDEX ... WITH (ONLINE = ON)` (Enterprise/Azure SQL) |
| Thêm FK/CHECK | `WITH NOCHECK` rồi validate sau, hoặc làm sạch dữ liệu trước |
| Đổi kiểu dữ liệu | Cột mới + backfill + chuyển đổi (expand/contract) |

Trong EF Core, khi xoá property, **đừng** xoá luôn cột trong cùng migration. Bước trung gian: bỏ property khỏi entity nhưng giữ cột — EF sẽ sinh migration `DropColumn`; hãy xoá migration đó (hoặc tách sang release sau). Với cột vẫn tồn tại trong DB mà entity không có, EF không bận tâm (miễn cột nullable hoặc có default).

### 3.4 Chạy migration EF Core thế nào trong production

| Cách | Đánh giá |
|---|---|
| `db.Database.Migrate()` lúc app khởi động | Không nên: nhiều instance chạy đồng thời, app cần quyền DDL, lỗi migration làm app không lên |
| SQL script idempotent | Tốt: review được, DBA duyệt, chạy trong pipeline |
| Migration bundle | Tốt: file thực thi riêng, chạy như một bước CD |

```bash
# Script idempotent: mỗi migration kiểm tra __EFMigrationsHistory trước khi chạy
dotnet ef migrations script --idempotent -o migrate.sql

# Bundle: file thực thi tự chứa, chạy trong pipeline trước khi rollout app
dotnet ef migrations bundle --self-contained -r linux-x64 -o efbundle
./efbundle --connection "$SHOP_CONNECTION_STRING"
```

(EF Core 9 có thêm khoá ở mức database khi `Migrate()` để giảm rủi ro chạy đồng thời, nhưng chạy migration như một bước riêng của pipeline vẫn là cách được khuyến nghị.)

Pipeline điển hình: build → test → **chạy migration (chỉ phần expand)** → rolling deploy app → theo dõi → (release sau) contract.

::: warning Bẫy phỏng vấn
"Nếu deploy bản mới lỗi phải rollback, migration thì sao?" — Trả lời đúng: thiết kế migration **tương thích ngược** để code cũ chạy được trên schema mới, rollback chỉ là rollback code; **không** dựa vào `Down()` migration ở production vì có thể mất dữ liệu đã ghi vào cấu trúc mới.
:::

## Tự kiểm tra

<details class="qa"><summary>Khi nào bạn chọn Dapper thay vì EF Core? Có dùng chung được không?</summary>

Dapper: báo cáo/truy vấn đọc phức tạp (CTE, window function), SQL cần kiểm soát tuyệt đối, stored procedure có sẵn, hot path, DB legacy. EF Core: CRUD nghiệp vụ, aggregate, change tracking, migration. Dùng chung tốt theo CQRS: EF cho write, Dapper cho read; có thể dùng chung connection/transaction của `DbContext` (`GetDbConnection()`, `GetDbTransaction()`). EF Core 8+ còn có `SqlQuery<T>` cho SQL tay đơn giản.

</details>

<details class="qa"><summary>Multi-mapping trong Dapper là gì? <code>splitOn</code> dùng để làm gì?</summary>

Map một dòng kết quả JOIN thành nhiều object (vd Order + Customer) và nối chúng qua một hàm. `splitOn` chỉ tên cột bắt đầu object tiếp theo (mặc định "Id"). Với quan hệ 1–n, dòng cha bị lặp nên phải gom bằng `Dictionary` theo khoá; hoặc dùng `QueryMultipleAsync` với nhiều SELECT để tránh dữ liệu lặp.

</details>

<details class="qa"><summary>Soft delete có những vấn đề gì và bạn triển khai thế nào trong EF Core?</summary>

Triển khai: cột `IsDeleted/DeletedAt`, global query filter `HasQueryFilter(x => !x.IsDeleted)`, `SaveChangesInterceptor` đổi `Deleted` thành `Modified`. Vấn đề: unique constraint (dùng filtered unique index `WHERE IsDeleted = 0`), mọi index phải tính đến filter, `ExecuteDelete`/raw SQL bỏ qua interceptor, bảng phình to cần archive, quy định pháp lý có thể yêu cầu xoá thật.

</details>

<details class="qa"><summary>Khi nào nên phi chuẩn hoá? Cho ví dụ phi chuẩn hoá "đúng".</summary>

Khi đọc chiếm ưu thế và JOIN/tổng hợp tốn kém đã được đo. Ví dụ đúng: `OrderItem.UnitPrice` lưu giá tại thời điểm mua (thực ra là dữ liệu lịch sử khác ngữ nghĩa), cột đếm `CommentCount`, read model phẳng cho tìm kiếm. Luôn có cơ chế đồng bộ rõ ràng (cùng transaction, event) và chấp nhận chi phí ghi.

</details>

<details class="qa"><summary>Làm sao đổi tên một cột trên bảng 100 triệu dòng mà không downtime?</summary>

Expand/contract: thêm cột mới nullable → deploy code ghi cả hai cột → backfill theo lô (`UPDATE TOP (n)` lặp, có nghỉ) → deploy code đọc cột mới → ngừng ghi cột cũ → release sau mới xoá cột cũ. Migration chạy như bước riêng trong pipeline (script idempotent/bundle), không chạy lúc app khởi động; mỗi bước tương thích với cả code cũ và mới để rollback an toàn.

</details>

<details class="qa"><summary>Partitioning khác sharding thế nào? Partitioning có luôn làm query nhanh hơn không?</summary>

Partitioning chia một bảng trong cùng một DB thành nhiều phần vật lý theo cột (thường là ngày); sharding chia dữ liệu ra nhiều DB/server. Partitioning chủ yếu giúp quản lý dữ liệu (switch/truncate partition cũ tức thì, bảo trì index theo phần). Query chỉ nhanh hơn khi lọc theo cột phân vùng (partition elimination); không lọc theo cột đó có thể chậm hơn.

</details>

## Nhớ nhanh

- Dapper = micro-ORM: SQL tay + map nhanh; không tracking/migration. EF cho write, Dapper cho read.
- Multi-mapping: `splitOn`; 1–n gom bằng `Dictionary` hoặc dùng `QueryMultiple`.
- Chuẩn hoá đến 3NF mặc định; phi chuẩn hoá có đo đạc và cơ chế đồng bộ.
- Soft delete: query filter + interceptor + filtered unique index; `ExecuteDelete` bỏ qua interceptor.
- Audit column qua `SaveChangesInterceptor` + `TimeProvider`; lịch sử đầy đủ → temporal table.
- Partitioning để quản lý dữ liệu lớn; chỉ nhanh khi có partition elimination.
- Zero-downtime: expand → dual write → backfill theo lô → switch read → contract ở release sau.
- Migration production: script idempotent hoặc bundle trong pipeline, không `Migrate()` lúc startup, không dựa vào `Down()`.

[← Về Tuần 3](/weeks/week-3)
