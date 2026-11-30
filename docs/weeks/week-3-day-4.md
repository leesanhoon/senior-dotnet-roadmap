# Tuần 3 · Ngày 4 – Transaction

::: info Hôm nay học gì
Transaction là lời hứa "tất cả hoặc không gì cả" của database. Hiểu isolation level, các hiện tượng đọc bất thường và deadlock giúp bạn viết code đúng khi nhiều người cùng thao tác — và trả lời tự tin câu hỏi "chuyển tiền giữa hai tài khoản thì làm sao cho an toàn". Bài cũng giải thích vì sao transaction phân tán nên tránh trong hệ thống hiện đại. Thời lượng: ~85 phút.
:::

## Checklist hôm nay

<Task id="w3-10">ACID, isolation level: Read Uncommitted → Serializable, Snapshot/RCSI</Task>

<Task id="w3-11">Dirty/non-repeatable/phantom read, deadlock và cách giảm</Task>

<Task id="w3-12">Transaction trong EF Core, <code>TransactionScope</code>, transaction phân tán (vì sao nên tránh)</Task>

## 1. ACID, isolation level, Snapshot/RCSI

### 1.1 ACID

**Transaction** là một nhóm thao tác được xử lý như một đơn vị. ACID là bốn bảo đảm:

| Chữ | Ý nghĩa | SQL Server làm bằng |
|---|---|---|
| **A**tomicity | Tất cả hoặc không gì cả | Transaction log, rollback |
| **C**onsistency | Từ trạng thái hợp lệ sang trạng thái hợp lệ (ràng buộc, FK, CHECK) | Constraint, trigger |
| **I**solation | Các transaction đồng thời không thấy "nửa vời" của nhau | Lock hoặc row versioning |
| **D**urability | Đã commit thì không mất dù mất điện | Ghi log xuống đĩa trước (WAL) |

Ví dụ kinh điển — chuyển tiền:

```sql
BEGIN TRAN;
    UPDATE Accounts SET Balance = Balance - 100 WHERE Id = 1;
    UPDATE Accounts SET Balance = Balance + 100 WHERE Id = 2;
COMMIT;   -- nếu lỗi giữa chừng → ROLLBACK, không ai mất/được 100 "từ hư không"
```

Phần khó nhất và hay bị hỏi nhất là **I – Isolation**: mức cô lập càng cao, càng ít bất thường nhưng càng nhiều khoá/chờ.

### 1.2 Lock cơ bản trong SQL Server

- **Shared lock (S)**: khi đọc. Nhiều S cùng tồn tại được.
- **Exclusive lock (X)**: khi ghi. Xung đột với mọi lock khác. Giữ đến khi transaction kết thúc.
- **Update lock (U)**: đọc với ý định ghi; tránh deadlock kiểu "hai bên cùng giữ S rồi cùng muốn nâng lên X".
- Độ hạt: row → page → table. Quá nhiều row lock (~5.000) trên một đối tượng có thể **lock escalation** lên cả bảng.

Isolation level khác nhau chủ yếu ở việc: lock S giữ bao lâu, có khoá cả "khoảng" (range) hay không, hay dùng phiên bản dòng thay vì lock.

### 1.3 Các isolation level

| Level | Đọc làm gì | Ngăn được |
|---|---|---|
| Read Uncommitted | Không lấy S lock, đọc cả dữ liệu chưa commit | Không gì |
| Read Committed (mặc định) | S lock, nhả ngay sau khi đọc xong dòng | Dirty read |
| Repeatable Read | Giữ S lock đến hết transaction | + Non-repeatable read |
| Serializable | Giữ range lock trên khoảng khoá đã đọc | + Phantom |
| Snapshot | Đọc phiên bản đã commit lúc transaction bắt đầu | Cả ba, không chặn ghi |

`WITH (NOLOCK)` = Read Uncommitted cho một bảng. Hay bị lạm dụng để "hết blocking" nhưng có thể đọc dữ liệu chưa commit (sau đó bị rollback), **đọc trùng hoặc sót dòng** khi page split xảy ra trong lúc scan. Với báo cáo tài chính thì không chấp nhận được.

### 1.4 Row versioning: Snapshot và RCSI

Thay vì khoá người đọc, SQL Server có thể giữ **phiên bản cũ** của dòng trong **version store** (tempdb). Khi một dòng bị sửa, bản cũ được chép vào version store, người đọc đọc bản đã commit phù hợp → **đọc không chặn ghi, ghi không chặn đọc**.

Có hai chế độ, rất hay bị nhầm:

| | RCSI | Snapshot Isolation |
|---|---|---|
| Bật bằng | `READ_COMMITTED_SNAPSHOT ON` | `ALLOW_SNAPSHOT_ISOLATION ON` + `SET TRANSACTION ISOLATION LEVEL SNAPSHOT` |
| Ảnh hưởng | Thay đổi hành vi mặc định của Read Committed cho mọi query | Chỉ transaction xin Snapshot |
| Snapshot tại | Đầu **mỗi câu lệnh** | Đầu **transaction** |
| Xung đột ghi | Chờ lock như bình thường | Lỗi update conflict (3960) nếu dòng đã bị sửa sau khi bắt đầu |

```sql
ALTER DATABASE Shop SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
ALTER DATABASE Shop SET ALLOW_SNAPSHOT_ISOLATION ON;
```

RCSI là mặc định trên **Azure SQL Database** và được khuyến nghị cho hầu hết hệ OLTP. Chi phí: tempdb tăng tải, mỗi dòng bị sửa thêm 14 byte thông tin phiên bản.

::: warning Bẫy RCSI
Với RCSI, code kiểu "đọc số dư → kiểm tra đủ tiền → trừ tiền" trong hai câu lệnh riêng có thể sai: hai transaction cùng đọc số dư cũ (không bị chặn) rồi cùng trừ. Hãy dùng câu UPDATE có điều kiện (`WHERE Balance >= @amount`), hoặc `WITH (UPDLOCK)` khi đọc, hoặc optimistic concurrency.
:::

## 2. Dirty/non-repeatable/phantom read, deadlock

### 2.1 Ba hiện tượng đọc bất thường

**Dirty read** — đọc dữ liệu chưa commit:

```
T1: UPDATE Products SET Price = 0 WHERE Id = 1   (chưa commit)
T2: SELECT Price FROM Products WHERE Id = 1      → 0   (Read Uncommitted)
T1: ROLLBACK
T2 đã dùng giá 0 – một giá trị chưa từng tồn tại chính thức.
```

**Non-repeatable read** — đọc lại cùng dòng trong một transaction thấy giá trị khác:

```
T1: SELECT Balance FROM Accounts WHERE Id = 1   → 500
T2: UPDATE Accounts SET Balance = 100 WHERE Id = 1; COMMIT
T1: SELECT Balance FROM Accounts WHERE Id = 1   → 100   (Read Committed)
```

**Phantom read** — chạy lại cùng điều kiện thấy thêm/bớt dòng:

```
T1: SELECT COUNT(*) FROM Bookings WHERE RoomId = 5 AND Date = '2026-12-01'  → 0
T2: INSERT Bookings (RoomId, Date) VALUES (5, '2026-12-01'); COMMIT
T1: SELECT COUNT(*) ... → 1   (Repeatable Read vẫn bị, vì lock chỉ trên dòng đã có)
T1: INSERT Bookings ... → đặt trùng phòng!
```

Tổng hợp:

| Level | Dirty | Non-repeatable | Phantom |
|---|---|---|---|
| Read Uncommitted | Có | Có | Có |
| Read Committed | Không | Có | Có |
| Repeatable Read | Không | Không | Có |
| Serializable | Không | Không | Không |
| Snapshot | Không | Không | Không |

Thực tế, chống đặt trùng tốt nhất là **unique constraint** (`UNIQUE (RoomId, Date)`) — database đảm bảo dù isolation nào. Hãy nói điều này khi phỏng vấn: ràng buộc dữ liệu là tuyến phòng thủ cuối cùng.

### 2.2 Deadlock

**Deadlock** xảy ra khi hai (hoặc nhiều) transaction chờ nhau theo vòng tròn:

```
T1: giữ X trên Account 1 ──── chờ X trên Account 2
                     ▲                   │
                     │                   ▼
T2: chờ X trên Account 1 ──── giữ X trên Account 2
```

SQL Server có **deadlock monitor** chạy định kỳ (mặc định 5 giây, nhanh hơn khi phát hiện deadlock liên tục), chọn một **nạn nhân** (transaction rẻ nhất để rollback) và ném lỗi **1205**. Phía .NET nhận `SqlException` với `Number == 1205`.

Ví dụ trong code chuyển tiền: A chuyển cho B, đồng thời B chuyển cho A, mỗi bên update tài khoản của mình trước → deadlock.

### 2.3 Cách giảm deadlock

1. **Truy cập tài nguyên theo cùng thứ tự**: luôn update tài khoản có Id nhỏ trước.
2. **Transaction ngắn**: không gọi HTTP, không chờ người dùng trong transaction.
3. **Index tốt**: không có index → scan → khoá nhiều dòng hơn cần thiết → dễ chồng lấn.
4. **RCSI**: loại bỏ phần lớn deadlock đọc–ghi.
5. Dùng **UPDLOCK** khi đọc-để-ghi, tránh mẫu "S rồi nâng lên X".
6. **Retry** khi gặp 1205 — deadlock là chuyện bình thường ở hệ tải cao, code phải chịu được.

```csharp
// Chuyển tiền: khoá theo thứ tự Id tăng dần để tránh deadlock
public async Task TransferAsync(int fromId, int toId, decimal amount, CancellationToken ct)
{
    var (firstId, secondId) = fromId < toId ? (fromId, toId) : (toId, fromId);

    await using var tx = await db.Database.BeginTransactionAsync(ct);

    // UPDLOCK: khoá update ngay khi đọc, giữ đến hết transaction
    var accounts = await db.Accounts
        .FromSql($"SELECT * FROM Accounts WITH (UPDLOCK, ROWLOCK) WHERE Id IN ({firstId}, {secondId}) ORDER BY Id")
        .ToListAsync(ct);

    var from = accounts.Single(a => a.Id == fromId);
    var to   = accounts.Single(a => a.Id == toId);
    if (from.Balance < amount) throw new InvalidOperationException("Không đủ số dư");

    from.Balance -= amount;
    to.Balance   += amount;
    await db.SaveChangesAsync(ct);
    await tx.CommitAsync(ct);
}
```

Retry deadlock: EF Core có **execution strategy** cho SQL Server (`EnableRetryOnFailure`) — danh sách lỗi tạm thời của nó đã bao gồm deadlock 1205 và timeout kết nối:

```csharp
services.AddDbContext<ShopDbContext>(o => o.UseSqlServer(conn, sql =>
    sql.EnableRetryOnFailure(maxRetryCount: 5,
                             maxRetryDelay: TimeSpan.FromSeconds(10),
                             errorNumbersToAdd: null)));
```

Điều tra deadlock: Extended Events session `system_health` mặc định lưu **deadlock graph** (XML) — cho biết hai câu lệnh, tài nguyên và ai là nạn nhân.

## 3. Transaction trong EF Core, TransactionScope, transaction phân tán

### 3.1 Transaction ngầm định của SaveChanges

Mỗi lần `SaveChanges()` EF Core **tự bọc** mọi lệnh INSERT/UPDATE/DELETE trong một transaction. Nên trong đa số trường hợp — load aggregate, sửa, `SaveChanges` một lần — bạn **không cần** transaction tường minh.

Cần transaction tường minh khi:

- Gọi `SaveChanges` nhiều lần nhưng muốn tất cả cùng thành công/thất bại.
- Trộn `SaveChanges` với `ExecuteUpdate`, raw SQL, hoặc Dapper trên cùng connection.
- Cần isolation level khác mặc định.

```csharp
await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);
try
{
    var order = new Order { CustomerId = 1, Total = 500 };
    db.Orders.Add(order);
    await db.SaveChangesAsync(ct);                       // có order.Id

    await db.Products.Where(p => p.Id == 10)
        .ExecuteUpdateAsync(s => s.SetProperty(p => p.Stock, p => p.Stock - 1), ct);

    db.OutboxMessages.Add(new OutboxMessage { Type = "OrderCreated", Payload = $"{order.Id}" });
    await db.SaveChangesAsync(ct);

    await tx.CommitAsync(ct);
}
catch
{
    await tx.RollbackAsync(ct);   // thực ra Dispose cũng rollback nếu chưa commit
    throw;
}
```

**Savepoint** (EF Core 5+): `SaveChanges` trong transaction tường minh tự tạo savepoint; bạn cũng có thể `await tx.CreateSavepointAsync("before-items")` và `RollbackToSavepointAsync` để quay lại một phần.

### 3.2 Transaction + retry strategy

Khi bật `EnableRetryOnFailure`, mở transaction tường minh trực tiếp sẽ bị lỗi: *"The configured execution strategy does not support user-initiated transactions"*. Lý do: nếu lỗi giữa chừng, strategy không biết replay phần nào. Cách đúng là bọc **toàn bộ** khối trong `CreateExecutionStrategy().ExecuteAsync` để retry cả khối:

```csharp
var strategy = db.Database.CreateExecutionStrategy();
await strategy.ExecuteAsync(async () =>
{
    // Toàn bộ khối có thể bị chạy lại → phải idempotent, không side effect bên ngoài DB
    await using var tx = await db.Database.BeginTransactionAsync(ct);
    db.ChangeTracker.Clear();     // lần retry bắt đầu sạch
    // ... thao tác ...
    await db.SaveChangesAsync(ct);
    await tx.CommitAsync(ct);
});
```

### 3.3 Dùng chung transaction với Dapper

```csharp
using Dapper;
using Microsoft.EntityFrameworkCore.Storage;

await using var tx = await db.Database.BeginTransactionAsync(ct);
var conn = db.Database.GetDbConnection();
await conn.ExecuteAsync(
    "UPDATE Products SET Stock = Stock - @q WHERE Id = @id",
    new { q = 1, id = 10 },
    transaction: tx.GetDbTransaction());   // bắt buộc truyền transaction
db.Orders.Add(new Order { CustomerId = 1, Total = 100 });
await db.SaveChangesAsync(ct);             // EF dùng cùng transaction
await tx.CommitAsync(ct);
```

### 3.4 TransactionScope

`System.Transactions.TransactionScope` là transaction **ngầm định** theo ngữ cảnh: mọi connection mở trong scope tự "enlist" vào transaction.

```csharp
using System.Transactions;

using (var scope = new TransactionScope(
    TransactionScopeOption.Required,
    new TransactionOptions { IsolationLevel = IsolationLevel.ReadCommitted, Timeout = TimeSpan.FromSeconds(30) },
    TransactionScopeAsyncFlowOption.Enabled))      // BẮT BUỘC khi dùng async/await
{
    await repoA.SaveAsync();   // connection 1
    await repoB.SaveAsync();   // connection 2 (cùng DB)
    scope.Complete();          // không gọi → rollback khi Dispose
}
```

Những điểm cần biết:

- Thiếu `TransactionScopeAsyncFlowOption.Enabled` → transaction không đi theo `await`, lỗi khó hiểu.
- Isolation mặc định của `TransactionScope` là **Serializable** (không phải Read Committed!) — dễ gây blocking/deadlock nếu quên chỉnh.
- Nếu trong scope có **hai connection** đến hai server/DB khác nhau (hoặc ở .NET Framework, đôi khi cả hai connection cùng DB), transaction bị **nâng cấp (escalate)** thành transaction phân tán.
- .NET Core/.NET 5+ chỉ hỗ trợ distributed transaction trên Windows từ **.NET 7** (`TransactionManager.ImplicitDistributedTransactions = true`); Linux/container không có MSDTC → ném `PlatformNotSupportedException`.

| | `BeginTransaction` | `TransactionScope` |
|---|---|---|
| Kiểu | Tường minh, trên 1 connection | Ngầm định, theo ngữ cảnh |
| Isolation mặc định | Read Committed | Serializable |
| Async | Tự nhiên | Cần `AsyncFlowOption.Enabled` |
| Rủi ro | Phải truyền transaction cho Dapper | Leo thang thành phân tán |

Khuyến nghị: trong ứng dụng .NET hiện đại, ưu tiên transaction tường minh của EF Core.

### 3.5 Transaction phân tán — vì sao nên tránh

**Distributed transaction** dùng giao thức **two-phase commit (2PC)** qua một coordinator (MSDTC):

```
Coordinator ── Phase 1: "PREPARE?" ──► DB A, DB B   (mỗi bên ghi log, giữ lock, trả lời YES/NO)
Coordinator ── Phase 2: "COMMIT"   ──► DB A, DB B   (nếu tất cả YES)
```

Vì sao nên tránh:

- **Blocking**: giữa phase 1 và 2, mọi bên giữ lock. Coordinator chết lúc này → tài nguyên bị treo ("in-doubt transaction").
- **Hiệu năng & khả dụng**: độ trễ cộng dồn, khả dụng của hệ thống = tích khả dụng các bên.
- **Không hỗ trợ**: message broker (Kafka, RabbitMQ), HTTP API, hầu hết dịch vụ cloud không tham gia 2PC; Linux không có MSDTC.
- Đi ngược nguyên tắc microservices: mỗi service sở hữu dữ liệu riêng.

Thay thế:

- **Transactional Outbox**: ghi dữ liệu nghiệp vụ và message "cần gửi" vào **cùng DB trong cùng transaction local**; một worker đọc bảng outbox và publish lên broker (at-least-once) → consumer phải **idempotent**.
- **Saga**: chuỗi transaction local, mỗi bước có **hành động bù trừ** (compensation) nếu bước sau thất bại (chi tiết ở Tuần 5).
- Thiết kế lại ranh giới để thao tác cần nhất quán tức thời nằm trong một DB/aggregate.

```csharp
// Outbox: cùng 1 SaveChanges → cùng 1 transaction local
db.Orders.Add(order);
db.OutboxMessages.Add(new OutboxMessage
{
    Id = Guid.NewGuid(),
    Type = "OrderCreated",
    Payload = JsonSerializer.Serialize(new { order.Id, order.Total }),
    OccurredAt = DateTime.UtcNow
});
await db.SaveChangesAsync(ct);   // hoặc cả hai, hoặc không gì
// Worker (BackgroundService) quét OutboxMessages chưa gửi → publish → đánh dấu đã gửi
```

## Tự kiểm tra

<details class="qa"><summary>Giải thích ACID. Chữ nào khó đảm bảo nhất khi có nhiều người dùng đồng thời?</summary>

Atomicity (tất cả hoặc không), Consistency (ràng buộc luôn đúng), Isolation (transaction đồng thời không thấy trạng thái dở dang của nhau), Durability (đã commit thì bền vững, nhờ ghi log trước). Isolation khó nhất vì là đánh đổi giữa tính đúng và khả năng đồng thời — mức càng cao càng nhiều lock/blocking.

</details>

<details class="qa"><summary>Phân biệt dirty read, non-repeatable read, phantom read và isolation level ngăn được từng loại.</summary>

Dirty: đọc dữ liệu chưa commit (ngăn từ Read Committed). Non-repeatable: đọc lại cùng dòng thấy giá trị khác do người khác update/commit (ngăn từ Repeatable Read). Phantom: chạy lại cùng điều kiện thấy dòng mới/mất do insert/delete (ngăn bởi Serializable bằng range lock, hoặc Snapshot).

</details>

<details class="qa"><summary>RCSI và Snapshot Isolation khác nhau thế nào? Khi nào nên bật RCSI?</summary>

Cả hai dùng row versioning trong tempdb nên đọc không chặn ghi. RCSI thay hành vi của Read Committed: snapshot tại đầu mỗi câu lệnh, áp dụng cho mọi query, không lỗi update conflict. Snapshot Isolation phải xin tường minh, snapshot tại đầu transaction (đọc nhất quán cả transaction) và có thể lỗi 3960 khi ghi xung đột. Nên bật RCSI cho hầu hết hệ OLTP có nhiều blocking đọc–ghi, chú ý tải tempdb và mẫu "đọc rồi kiểm tra rồi ghi".

</details>

<details class="qa"><summary>Deadlock là gì? Bạn xử lý và phòng tránh thế nào?</summary>

Hai transaction giữ lock mà bên kia cần, chờ nhau vòng tròn; SQL Server chọn nạn nhân rollback với lỗi 1205. Phòng: truy cập tài nguyên theo cùng thứ tự, transaction ngắn, index đúng để khoá ít dòng, RCSI, UPDLOCK khi đọc-để-ghi. Xử lý: retry (EF `EnableRetryOnFailure` hoặc Polly), điều tra deadlock graph trong `system_health`.

</details>

<details class="qa"><summary>Khi nào cần transaction tường minh trong EF Core? Lỗi gì xảy ra khi kết hợp với retry strategy?</summary>

`SaveChanges` đã tự có transaction. Cần tường minh khi nhiều `SaveChanges`, trộn `ExecuteUpdate`/raw SQL/Dapper, hoặc cần isolation khác. Với `EnableRetryOnFailure`, mở transaction trực tiếp sẽ ném lỗi "execution strategy does not support user-initiated transactions" → phải bọc cả khối trong `db.Database.CreateExecutionStrategy().ExecuteAsync(...)` và đảm bảo khối idempotent.

</details>

<details class="qa"><summary>Vì sao nên tránh transaction phân tán? Thay thế bằng gì?</summary>

2PC giữ lock suốt hai phase, coordinator lỗi gây in-doubt transaction, tăng độ trễ, giảm khả dụng; broker/HTTP/cloud service không hỗ trợ; Linux không có MSDTC. Thay bằng Transactional Outbox (ghi dữ liệu + message trong cùng transaction local, worker publish, consumer idempotent), Saga với compensation, hoặc vẽ lại ranh giới để nhất quán tức thời chỉ cần trong một DB.

</details>

## Nhớ nhanh

- ACID; Isolation là đánh đổi đúng đắn ↔ đồng thời.
- Mặc định SQL Server: Read Committed; RCSI biến nó thành đọc theo phiên bản (mặc định trên Azure SQL).
- Dirty → RC chặn; Non-repeatable → RR chặn; Phantom → Serializable/Snapshot chặn.
- `NOLOCK` có thể đọc trùng/sót dòng, không chỉ "dữ liệu chưa commit".
- Deadlock 1205: khoá theo thứ tự, transaction ngắn, index tốt, RCSI, retry.
- `SaveChanges` đã là transaction; retry strategy + transaction tường minh → bọc trong `ExecutionStrategy`.
- `TransactionScope`: mặc định Serializable, cần `AsyncFlowOption.Enabled`, dễ leo thang phân tán.
- Tránh 2PC: dùng Outbox + consumer idempotent, Saga; unique constraint là tuyến phòng thủ cuối.

[← Về Tuần 3](/weeks/week-3)
