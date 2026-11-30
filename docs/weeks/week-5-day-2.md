# Tuần 5 · Ngày 2 – Outbox & Inbox

::: info Hôm nay học gì
"Lưu đơn hàng vào DB rồi publish event" — hai dòng code tưởng vô hại nhưng là nguồn gốc của rất nhiều lỗi lệch dữ liệu trong microservice. Hôm nay bạn hiểu tận gốc vấn đề dual write, tự cài Transactional Outbox + Inbox bằng EF Core, biết dùng outbox có sẵn của MassTransit và nắm khái niệm CDC/Debezium. Đây là câu hỏi gần như chắc chắn xuất hiện ở vòng phỏng vấn Senior backend. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w5-4">Vấn đề dual write (ghi DB + publish message)</Task>

<Task id="w5-5">Transactional Outbox, Inbox/idempotent consumer</Task>

<Task id="w5-6">Change Data Capture (Debezium) — biết ở mức khái niệm</Task>

## 1. Vấn đề dual write

### 1.1. Định nghĩa

**Dual write** là khi một thao tác nghiệp vụ phải ghi vào **hai hệ thống lưu trữ khác nhau** (vd SQL Server và RabbitMQ, hoặc DB và Elasticsearch, DB và Redis) mà **không có transaction chung** bao cả hai. Vì không có nguyên tử (atomicity), luôn tồn tại khả năng một bên thành công, một bên thất bại.

```csharp
// ❌ Code "ngây thơ" xuất hiện trong rất nhiều dự án
public async Task<Guid> PlaceOrderAsync(PlaceOrderCommand cmd, CancellationToken ct)
{
    var order = Order.Create(cmd.CustomerId, cmd.Items);
    db.Orders.Add(order);
    await db.SaveChangesAsync(ct);                       // (1) ghi DB

    await bus.Publish(new OrderPlaced(order.Id, order.Total), ct); // (2) publish
    return order.Id;
}
```

### 1.2. Các kịch bản hỏng

| Kịch bản | Kết quả |
|---|---|
| (1) OK, process crash trước (2) | Đơn có trong DB, **không ai biết** → không trừ kho, không gửi email |
| (1) OK, broker down ở (2) | Như trên, hoặc API trả lỗi dù đơn đã tạo → client tạo lại → đơn trùng |
| Đảo thứ tự: (2) trước, (1) lỗi | Event "ma": các service khác xử lý đơn **không tồn tại** |
| Bọc trong `TransactionScope` | Không có tác dụng: RabbitMQ không tham gia transaction của SQL |

```
Thời gian ──────────────────────────────────────────>
API:   [BEGIN][INSERT order][COMMIT] 💥 crash
Broker:                                  (không có gì)
Inventory: chờ mãi event OrderPlaced → kho không bị trừ
```

### 1.3. Vì sao không "chỉ cần try/catch rồi retry"?

- Process crash (OOM, deploy, pod bị kill) thì không có `catch` nào chạy.
- Retry publish trong bộ nhớ sẽ mất khi process chết.
- Publish trước trong transaction rồi commit sau: commit vẫn có thể lỗi → event ma.
- Distributed transaction (2PC/MSDTC) giữa DB và broker: phần lớn broker hiện đại không hỗ trợ, và 2PC có nhiều nhược điểm (xem Ngày 3).

Kết luận: cần một cơ chế biến hai lần ghi thành **một lần ghi nguyên tử vào DB**, rồi đẩy sang broker **một cách đáng tin cậy, có thể lặp lại**. Đó chính là Outbox.

::: tip Nhận diện dual write trong phỏng vấn
Bất cứ khi nào thấy "ghi DB rồi gửi message/gọi API/cập nhật cache/index search" → nói ngay: "đây là dual write, cần outbox hoặc CDC".
:::

## 2. Transactional Outbox và Inbox

### 2.1. Ý tưởng Outbox

1. Trong **cùng transaction** với thay đổi nghiệp vụ, insert một dòng vào bảng `OutboxMessages` chứa event đã serialize.
2. Transaction commit → hoặc cả hai cùng có, hoặc cả hai cùng không. Hết dual write.
3. Một **relay/dispatcher** (background worker) đọc các dòng chưa gửi, publish lên broker, đánh dấu đã gửi.
4. Relay có thể crash sau khi publish nhưng trước khi đánh dấu → publish lại → **at-least-once** → consumer phải idempotent (Inbox).

```
┌──────────── 1 transaction ────────────┐
│ INSERT Orders(...)                    │
│ INSERT OutboxMessages(Id, Type, Body) │
└───────────────────────────────────────┘
          │ COMMIT
          ▼
[Outbox relay] ── poll ──> publish ──> [Broker] ──> [Consumer + Inbox]
          └── UPDATE ProcessedOn = now
```

### 2.2. Tự cài Outbox bằng EF Core (từng bước)

**Bước 1 – entity outbox:**

```csharp
public class OutboxMessage
{
    public Guid Id { get; set; }                 // dùng làm MessageId để consumer dedup
    public string Type { get; set; } = default!;  // tên CLR type hoặc tên event
    public string Payload { get; set; } = default!;
    public DateTime OccurredOnUtc { get; set; }
    public DateTime? ProcessedOnUtc { get; set; }
    public int Attempts { get; set; }
    public string? Error { get; set; }
}

public class AppDbContext(DbContextOptions<AppDbContext> o) : DbContext(o)
{
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OutboxMessage> OutboxMessages => Set<OutboxMessage>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<OutboxMessage>(e =>
        {
            e.ToTable("OutboxMessages");
            // Index lọc: relay chỉ quét các dòng chưa xử lý → nhanh dù bảng lớn
            e.HasIndex(x => x.OccurredOnUtc).HasFilter("[ProcessedOnUtc] IS NULL");
        });
    }
}
```

**Bước 2 – ghi event vào outbox cùng transaction.** Cách gọn: aggregate gom domain event, một `SaveChangesInterceptor` chuyển chúng thành `OutboxMessage` ngay trước khi lưu.

```csharp
public interface IDomainEvent;
public record OrderPlaced(Guid OrderId, decimal Total) : IDomainEvent;

public abstract class AggregateRoot
{
    private readonly List<IDomainEvent> _events = [];
    public IReadOnlyList<IDomainEvent> DomainEvents => _events;
    protected void Raise(IDomainEvent e) => _events.Add(e);
    public void ClearEvents() => _events.Clear();
}

public sealed class OutboxInterceptor : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData data, InterceptionResult<int> result, CancellationToken ct = default)
    {
        var db = data.Context!;
        var aggregates = db.ChangeTracker.Entries<AggregateRoot>()
            .Select(e => e.Entity).Where(a => a.DomainEvents.Count > 0).ToList();

        foreach (var agg in aggregates)
        {
            foreach (var evt in agg.DomainEvents)
            {
                db.Set<OutboxMessage>().Add(new OutboxMessage
                {
                    Id = Guid.NewGuid(),
                    Type = evt.GetType().AssemblyQualifiedName!,
                    Payload = JsonSerializer.Serialize(evt, evt.GetType()),
                    OccurredOnUtc = DateTime.UtcNow
                });
            }
            agg.ClearEvents();
        }
        // Outbox được thêm vào ChangeTracker → SaveChanges lưu chung 1 transaction
        return base.SavingChangesAsync(data, result, ct);
    }
}

// Đăng ký
builder.Services.AddSingleton<OutboxInterceptor>();
builder.Services.AddDbContext<AppDbContext>((sp, o) => o
    .UseSqlServer(builder.Configuration.GetConnectionString("Default"))
    .AddInterceptors(sp.GetRequiredService<OutboxInterceptor>()));
```

**Bước 3 – relay chạy nền:**

```csharp
public sealed class OutboxRelay(IServiceScopeFactory scopes, ILogger<OutboxRelay> log)
    : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stop))
        {
            try { await ProcessBatchAsync(stop); }
            catch (Exception ex) { log.LogError(ex, "Outbox relay lỗi"); }
        }
    }

    private async Task ProcessBatchAsync(CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var bus = scope.ServiceProvider.GetRequiredService<IPublishEndpoint>();

        // UPDLOCK + READPAST: nhiều instance relay chạy song song không lấy trùng dòng
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        var batch = await db.OutboxMessages
            .FromSqlRaw("""
                SELECT TOP (50) * FROM OutboxMessages WITH (UPDLOCK, READPAST, ROWLOCK)
                WHERE ProcessedOnUtc IS NULL AND Attempts < 10
                ORDER BY OccurredOnUtc
                """)
            .ToListAsync(ct);

        foreach (var m in batch)
        {
            try
            {
                var evt = JsonSerializer.Deserialize(m.Payload, Type.GetType(m.Type)!)!;
                // Truyền Id outbox làm MessageId → consumer dedup được
                await bus.Publish(evt, evt.GetType(), c => c.MessageId = m.Id, ct);
                m.ProcessedOnUtc = DateTime.UtcNow;
            }
            catch (Exception ex)
            {
                m.Attempts++;
                m.Error = ex.Message;
            }
        }
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
    }
}
```

**Bước 4 – dọn dẹp:** job định kỳ xoá dòng `ProcessedOnUtc < now - 7 ngày` để bảng không phình.

**Kết quả mong đợi:** tắt RabbitMQ, gọi API tạo đơn → API vẫn thành công, dòng outbox nằm chờ. Bật RabbitMQ lại → trong vài giây event được publish, `ProcessedOnUtc` được điền.

### 2.3. Đánh đổi khi dùng Outbox

| Ưu | Nhược |
|---|---|
| Nguyên tử với dữ liệu nghiệp vụ | Thêm độ trễ (polling interval) |
| Broker chết không ảnh hưởng ghi | Tải thêm lên DB (poll, index) |
| Đơn giản, không cần hạ tầng mới | At-least-once → cần idempotent |
| Thứ tự theo `OccurredOnUtc` | Nhiều relay song song có thể đảo thứ tự |

Nếu cần giữ thứ tự nghiêm ngặt theo aggregate: chỉ cho một relay xử lý (leader election/lock) hoặc partition theo `AggregateId`.

### 2.4. Dùng outbox có sẵn của MassTransit

Không nên tự viết khi thư viện đã làm tốt. MassTransit 8 có **Bus Outbox** (cho publish từ controller/API) và **Consumer Outbox/Inbox** (cho consumer), dùng EF Core:

```csharp
builder.Services.AddMassTransit(x =>
{
    x.AddEntityFrameworkOutbox<AppDbContext>(o =>
    {
        o.UseSqlServer();          // khoá phù hợp SQL Server
        o.UseBusOutbox();          // IPublishEndpoint trong request sẽ ghi vào outbox
        o.QueryDelay = TimeSpan.FromSeconds(1);
        o.DuplicateDetectionWindow = TimeSpan.FromMinutes(30); // inbox dedup
    });
    x.AddConsumer<ReserveStockConsumer>();
    x.AddConfigureEndpointsCallback((ctx, name, cfg) =>
        cfg.UseEntityFrameworkOutbox<AppDbContext>(ctx)); // inbox + outbox cho consumer
    x.UsingRabbitMq((ctx, cfg) => cfg.ConfigureEndpoints(ctx));
});

// Trong DbContext.OnModelCreating:
// modelBuilder.AddInboxStateEntity(); modelBuilder.AddOutboxMessageEntity(); modelBuilder.AddOutboxStateEntity();
```

Với Bus Outbox, `await publish.Publish(evt)` **không** gửi ngay mà ghi vào bảng; chỉ khi `SaveChangesAsync` commit thì message mới được giao bởi delivery service chạy nền.

### 2.5. Inbox / idempotent consumer

Phía nhận đối xứng với outbox: bảng `InboxMessages` (hoặc `ProcessedMessages`) lưu `MessageId` đã xử lý, **primary key** trên `(MessageId, Consumer)`. Ghi inbox và thay đổi nghiệp vụ trong **cùng transaction**.

```csharp
public class ProcessedMessage
{
    public Guid MessageId { get; set; }
    public string Consumer { get; set; } = default!;
    public DateTime ProcessedOnUtc { get; set; }
}
// OnModelCreating: b.Entity<ProcessedMessage>().HasKey(x => new { x.MessageId, x.Consumer });

public class ReserveStockConsumer(AppDbContext db) : IConsumer<OrderPlaced>
{
    private const string Name = nameof(ReserveStockConsumer);

    public async Task Consume(ConsumeContext<OrderPlaced> ctx)
    {
        var messageId = ctx.MessageId ?? throw new InvalidOperationException("Thiếu MessageId");

        // Kiểm nhanh: đã xử lý thì bỏ qua (tối ưu, không phải chốt chặn chính)
        if (await db.Set<ProcessedMessage>().AnyAsync(
                p => p.MessageId == messageId && p.Consumer == Name, ctx.CancellationToken))
            return;

        await using var tx = await db.Database.BeginTransactionAsync(ctx.CancellationToken);

        var stock = await db.Stocks.SingleAsync(s => s.Sku == "SKU-1", ctx.CancellationToken);
        stock.Reserve(1);

        db.Add(new ProcessedMessage { MessageId = messageId, Consumer = Name, ProcessedOnUtc = DateTime.UtcNow });
        try
        {
            await db.SaveChangesAsync(ctx.CancellationToken);
            await tx.CommitAsync(ctx.CancellationToken);
        }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        {
            // Hai bản trùng chạy song song: bản thua rollback, coi như đã xử lý
            await tx.RollbackAsync(ctx.CancellationToken);
        }
    }

    private static bool IsUniqueViolation(DbUpdateException ex) =>
        ex.InnerException is Microsoft.Data.SqlClient.SqlException { Number: 2627 or 2601 };
}
```

Điểm mấu chốt: **chốt chặn thật sự là primary key**, không phải câu `AnyAsync` (vì hai message trùng có thể chạy song song, cả hai đều thấy "chưa có").

::: warning Inbox không cứu được side effect ngoài DB
Nếu consumer gọi API bên ngoài (gửi SMS, trừ tiền cổng thanh toán), inbox trong DB của bạn không rollback được lời gọi đó. Hãy truyền **idempotency key** (vd `MessageId`) sang API bên ngoài, hoặc tách lời gọi ngoài thành bước riêng có trạng thái.
:::

## 3. Change Data Capture (Debezium)

### 3.1. CDC là gì?

**Change Data Capture** là kỹ thuật đọc **transaction log** của database (binlog của MySQL, WAL của PostgreSQL, transaction log của SQL Server) để bắt mọi thay đổi INSERT/UPDATE/DELETE gần như realtime, rồi phát thành stream sự kiện. Ứng dụng không cần sửa code.

**Debezium** là nền tảng CDC mã nguồn mở, thường chạy như các connector trên **Kafka Connect**: mỗi bảng → một Kafka topic, mỗi thay đổi → một record có `before`, `after`, `op` (c/u/d), vị trí log.

```
[App] ──INSERT──> [PostgreSQL] ── WAL ──> [Debezium connector] ──> Kafka topic
                                          (Kafka Connect)          db.public.orders
                                                                        │
                                       ┌──────────────┬─────────────────┤
                                  [Search index]  [Cache invalidator] [Data lake]
```

### 3.2. CDC + Outbox: "Outbox Event Router"

Thay vì relay polling, Debezium theo dõi **bảng outbox** và đẩy mỗi dòng mới thành event lên topic tương ứng (Debezium có sẵn SMT – Single Message Transform – tên `EventRouter` cho mẫu này). Ưu điểm: độ trễ thấp (ms), không poll DB, thứ tự đúng theo log commit.

| Tiêu chí | Polling relay | CDC (Debezium) |
|---|---|---|
| Độ trễ | Theo chu kỳ poll | Gần realtime |
| Tải DB | Query định kỳ | Đọc log, nhẹ |
| Hạ tầng | Chỉ app + DB | Kafka + Connect + connector |
| Độ phức tạp vận hành | Thấp | Cao |
| Thứ tự | Phải tự xử lý | Theo thứ tự commit |

### 3.3. Khi nào dùng / không dùng CDC

Dùng khi:
- Đồng bộ dữ liệu sang hệ thống khác (search, cache, data warehouse) mà không muốn sửa ứng dụng cũ (legacy).
- Đã có Kafka, cần outbox throughput cao, độ trễ thấp.
- Strangler pattern: tách dần monolith, dữ liệu cũ vẫn cần chảy sang service mới.

Cẩn thận:
- Phát thẳng thay đổi bảng thô ra ngoài = **lộ schema nội bộ** (bảng đổi cột → consumer gãy). Vì vậy nên CDC **bảng outbox** (event có thiết kế) thay vì CDC bảng nghiệp vụ.
- Cần quyền đọc log, cấu hình DB (`wal_level=logical`, bật CDC trên SQL Server), theo dõi độ trễ connector, xử lý snapshot ban đầu.
- Vẫn là at-least-once (connector restart có thể phát lại) → consumer vẫn idempotent.

SQL Server có CDC tích hợp, bật như sau (biết để nói, không cần thuộc):

```sql
EXEC sys.sp_cdc_enable_db;
EXEC sys.sp_cdc_enable_table
    @source_schema = N'dbo',
    @source_name   = N'OutboxMessages',
    @role_name     = NULL;
```

## Tự kiểm tra

<details class="qa"><summary>Giải thích dual write problem bằng một ví dụ cụ thể.</summary>

Service Order lưu đơn vào SQL rồi publish `OrderPlaced` lên RabbitMQ. Hai hệ thống không chung transaction. Nếu process crash sau khi commit DB nhưng trước khi publish → đơn tồn tại nhưng Inventory/Email không bao giờ biết. Đảo thứ tự thì có thể sinh event cho đơn không tồn tại. `try/catch` hay `TransactionScope` không giải quyết được vì crash không chạy catch và broker không tham gia transaction SQL.

</details>

<details class="qa"><summary>Outbox đảm bảo mức giao nhận nào? Vì sao?</summary>

At-least-once. Event chắc chắn được lưu cùng dữ liệu (không mất), relay retry tới khi publish được. Nhưng relay có thể crash sau khi publish và trước khi đánh dấu `ProcessedOnUtc` → lần sau publish lại → trùng. Do đó consumer phải idempotent (Inbox với unique `MessageId`).

</details>

<details class="qa"><summary>Nhiều instance của service cùng chạy outbox relay thì sao?</summary>

Chúng có thể lấy cùng dòng và publish trùng. Giải pháp: khoá dòng khi đọc (`UPDLOCK, READPAST` trên SQL Server, `FOR UPDATE SKIP LOCKED` trên PostgreSQL), hoặc chỉ một instance làm relay (distributed lock/leader election), hoặc partition theo khoá. Dù vậy vẫn giữ consumer idempotent. Nếu cần thứ tự theo aggregate thì phải đảm bảo một aggregate chỉ do một relay xử lý tuần tự.

</details>

<details class="qa"><summary>Inbox pattern hoạt động thế nào và chốt chặn thật sự nằm ở đâu?</summary>

Consumer ghi `MessageId` (+ tên consumer) vào bảng Inbox **trong cùng transaction** với thay đổi nghiệp vụ. Lần giao trùng sẽ vi phạm primary key → rollback → bỏ qua. Câu kiểm tra `EXISTS` trước chỉ để tối ưu; chốt chặn thật là **unique constraint** vì hai bản trùng có thể chạy song song.

</details>

<details class="qa"><summary>CDC (Debezium) khác polling outbox thế nào? Khi nào chọn?</summary>

CDC đọc transaction log của DB nên độ trễ thấp, không tạo query poll, giữ thứ tự commit; nhưng cần Kafka Connect, cấu hình DB và vận hành phức tạp hơn. Chọn CDC khi đã có hạ tầng Kafka, cần throughput/độ trễ tốt, hoặc đồng bộ dữ liệu từ hệ thống legacy không sửa được code. Nên CDC bảng outbox thay vì bảng nghiệp vụ để không lộ schema nội bộ.

</details>

## Nhớ nhanh

- Dual write = ghi 2 hệ thống không chung transaction → chắc chắn có lúc lệch.
- Outbox: ghi event vào bảng outbox **cùng transaction** với dữ liệu; relay publish sau.
- Outbox cho at-least-once → consumer bắt buộc idempotent.
- Inbox: lưu `MessageId` đã xử lý, **unique key** là chốt chặn, ghi cùng transaction nghiệp vụ.
- Nhiều relay: `UPDLOCK, READPAST` / `SKIP LOCKED`; dọn bảng outbox định kỳ.
- MassTransit có sẵn `AddEntityFrameworkOutbox` (bus outbox + consumer inbox).
- CDC/Debezium: đọc transaction log → Kafka; nên dùng với bảng outbox; độ trễ thấp nhưng vận hành nặng.

[← Về Tuần 5](/weeks/week-5)
