# Tuần 5 · Ngày 1 – Messaging

::: info Hôm nay học gì
Khi hệ thống có nhiều service, gọi trực tiếp nhau (HTTP) làm chúng dính chặt về thời gian: một bên chết là bên kia chết theo. Messaging tách rời các service, san tải và cho phép xử lý bất đồng bộ — nhưng kéo theo câu hỏi "message có bị mất hay bị xử lý hai lần không?". Senior phải chọn đúng broker, hiểu đảm bảo giao nhận và cấu hình retry/DLQ cho đúng. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w5-1">Queue vs pub/sub; RabbitMQ (exchange, routing) vs Kafka (partition, offset, consumer group)</Task>

<Task id="w5-2">At-most-once, at-least-once, exactly-once (và vì sao thực tế là at-least-once + idempotent)</Task>

<Task id="w5-3">MassTransit: consumer, retry, dead-letter queue</Task>

## 1. Queue vs pub/sub; RabbitMQ vs Kafka

### 1.1. Vì sao cần messaging?

Giả sử service `Order` sau khi tạo đơn phải gọi `Email`, `Inventory`, `Loyalty` bằng HTTP. Vấn đề:

- **Coupling thời gian (temporal coupling)**: `Email` chết → tạo đơn lỗi, dù gửi email không phải việc sống còn.
- **Latency cộng dồn**: người dùng chờ tổng thời gian của cả 3 lời gọi.
- **Không chịu được tải đột biến**: flash sale 10× tải → mọi service phía sau phải chịu 10× ngay lập tức.

Messaging đặt một **broker** (trung gian) ở giữa: producer gửi message vào broker rồi đi làm việc khác; consumer lấy ra xử lý theo tốc độ của mình. Broker lưu bền (durable) message nên consumer chết một lúc cũng không mất.

### 1.2. Hai mô hình: queue (point-to-point) và pub/sub

```
Queue (competing consumers)          Pub/Sub (fan-out)
                                                     ┌──> [Email]
Producer ─> [ Q ] ─┬─> Worker A      Publisher ─> Topic ──> [Inventory]
                   └─> Worker B                      └──> [Loyalty]
Mỗi message chỉ 1 worker xử lý       Mỗi subscriber nhận 1 bản copy
```

| Tiêu chí | Queue | Pub/Sub |
|---|---|---|
| Số người nhận | 1 trong N worker | Mọi subscriber |
| Ý nghĩa | **Command**: "hãy làm X" | **Event**: "X đã xảy ra" |
| Ví dụ | `SendEmail`, `ResizeImage` | `OrderPlaced` |
| Scale | Thêm worker | Thêm subscriber/nhóm |

Quy ước đặt tên quan trọng trong phỏng vấn: **command** dùng động từ mệnh lệnh, gửi đến đúng một nơi; **event** dùng thì quá khứ, publisher không biết ai nghe.

### 1.3. RabbitMQ: exchange, binding, routing key

RabbitMQ triển khai giao thức AMQP 0-9-1. Producer **không** gửi thẳng vào queue mà gửi vào **exchange**; exchange dựa vào **binding** (luật nối exchange → queue) và **routing key** để quyết định chép message vào queue nào.

| Loại exchange | Cách định tuyến | Dùng khi |
|---|---|---|
| direct | routing key khớp chính xác | Phân loại theo kiểu việc |
| fanout | Chép vào mọi queue bind | Pub/sub đơn giản |
| topic | Khớp mẫu `order.*.vn`, `#` | Lọc theo nhiều chiều |
| headers | Khớp theo header | Hiếm dùng |

```
                    routing key = "order.created.vn"
Producer ──> [topic exchange "orders"]
                 │ bind "order.created.*"  ──> queue email-svc
                 │ bind "order.#"          ──> queue audit-svc
                 └ bind "payment.*"        ──> queue payment-svc (không nhận)
```

Cơ chế bên trong cần nhớ:

- Consumer nhận message → xử lý → gửi **ack**. Chưa ack mà connection đứt → RabbitMQ đưa message lại vào queue (redeliver).
- **Prefetch** (`basic.qos`): số message tối đa giao cho một consumer chưa ack. Prefetch quá cao → một consumer ôm hết việc; quá thấp → throughput thấp.
- Message bị **xoá khỏi queue sau khi ack** — RabbitMQ không phải nơi để "đọc lại lịch sử".
- Queue nên dùng loại **quorum queue** (Raft, nhân bản) cho production thay vì classic mirrored queue (đã bị loại bỏ ở RabbitMQ 4).

Ví dụ thô với client `RabbitMQ.Client` 7.x (API async):

```csharp
using System.Text;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

var factory = new ConnectionFactory { HostName = "localhost" };
await using var conn = await factory.CreateConnectionAsync();
await using var ch = await conn.CreateChannelAsync();

// Khai báo topic exchange + queue + binding (idempotent: gọi nhiều lần không sao)
await ch.ExchangeDeclareAsync("orders", ExchangeType.Topic, durable: true);
await ch.QueueDeclareAsync("email-svc", durable: true, exclusive: false, autoDelete: false);
await ch.QueueBindAsync("email-svc", "orders", routingKey: "order.created.*");

// Mỗi consumer tối đa 10 message chưa ack
await ch.BasicQosAsync(prefetchSize: 0, prefetchCount: 10, global: false);

var consumer = new AsyncEventingBasicConsumer(ch);
consumer.ReceivedAsync += async (_, ea) =>
{
    var body = Encoding.UTF8.GetString(ea.Body.Span);
    Console.WriteLine($"Nhận: {body}");
    // Xử lý xong mới ack — nếu crash trước dòng này, message được giao lại
    await ch.BasicAckAsync(ea.DeliveryTag, multiple: false);
};
await ch.BasicConsumeAsync("email-svc", autoAck: false, consumer);

// Publish: persistent để message sống sót khi broker restart
var props = new BasicProperties { Persistent = true, MessageId = Guid.NewGuid().ToString() };
await ch.BasicPublishAsync("orders", "order.created.vn", mandatory: false, props,
    Encoding.UTF8.GetBytes("""{"orderId":42}"""));
Console.ReadLine();
```

### 1.4. Kafka: log phân tán, partition, offset, consumer group

Kafka không phải "queue" mà là **commit log phân tán**: mỗi **topic** chia thành nhiều **partition**; mỗi partition là một file log chỉ ghi nối thêm (append-only), mỗi record có **offset** tăng dần.

```
Topic "orders" (3 partition)
P0: [0][1][2][3][4][5] ...
P1: [0][1][2][3] ...
P2: [0][1][2][3][4] ...

Consumer group "email":     C1 ← P0, P1     C2 ← P2
Consumer group "analytics": C9 ← P0, P1, P2   (đọc độc lập, offset riêng)
```

Điểm cốt lõi:

- **Partition theo key**: record cùng key (vd `orderId`) luôn vào cùng partition → **thứ tự đảm bảo trong partition**, không đảm bảo giữa các partition.
- **Consumer group**: mỗi partition chỉ được giao cho **một** consumer trong group → số consumer hữu ích ≤ số partition. Muốn scale 12 consumer thì cần ≥ 12 partition.
- **Offset do consumer tự commit**: Kafka không xoá message khi đọc. Message tồn tại theo **retention** (vd 7 ngày) hoặc **log compaction** (giữ bản mới nhất mỗi key). Muốn đọc lại → reset offset (replay).
- **Rebalance**: consumer vào/ra group → partition được chia lại, trong lúc đó tạm dừng xử lý.
- Nhân bản: mỗi partition có leader + follower; `acks=all` + `min.insync.replicas=2` để không mất dữ liệu khi một broker chết.

```csharp
using Confluent.Kafka;

var config = new ConsumerConfig
{
    BootstrapServers = "localhost:9092",
    GroupId = "email",
    EnableAutoCommit = false,            // tự commit sau khi xử lý xong
    AutoOffsetReset = AutoOffsetReset.Earliest
};
using var consumer = new ConsumerBuilder<string, string>(config).Build();
consumer.Subscribe("orders");

while (true)
{
    var cr = consumer.Consume(TimeSpan.FromSeconds(1));
    if (cr is null) continue;
    Console.WriteLine($"P{cr.Partition.Value}@{cr.Offset.Value} key={cr.Message.Key}");
    // ... xử lý nghiệp vụ ...
    consumer.Commit(cr); // commit offset → nếu crash trước dòng này, record được đọc lại
}
```

### 1.5. So sánh và cách chọn

| Tiêu chí | RabbitMQ | Kafka |
|---|---|---|
| Bản chất | Message broker | Log phân tán |
| Sau khi xử lý | Xoá (ack) | Giữ theo retention |
| Replay | Không | Có (reset offset) |
| Routing | Rất linh hoạt | Theo topic/key |
| Thứ tự | Theo queue, 1 consumer | Theo partition |
| Throughput | Chục nghìn msg/s | Trăm nghìn – triệu msg/s |
| Hợp với | Command, task queue, RPC | Event streaming, analytics, CDC |

::: tip Câu trả lời mẫu khi bị hỏi "chọn gì?"
"Nếu nhu cầu là phân phối việc giữa các worker, routing phức tạp, độ trễ thấp và lượng vừa phải → RabbitMQ (hoặc Azure Service Bus). Nếu cần lưu lại dòng sự kiện để nhiều hệ thống đọc độc lập, replay, throughput rất lớn, giữ thứ tự theo key → Kafka (hoặc Azure Event Hubs). Nhiều hệ thống dùng cả hai."
:::

::: warning Lỗi thường gặp
- Dùng Kafka như task queue rồi than "không scale được" vì số partition quá ít.
- Một message "độc" (poison message) làm consumer Kafka crash lặp lại mãi ở cùng offset → cần DLQ topic tự dựng.
- Kỳ vọng thứ tự toàn cục trên Kafka — chỉ có thứ tự trong partition.
:::

## 2. At-most-once, at-least-once, exactly-once

### 2.1. Ba mức đảm bảo giao nhận

Lỗi mạng và crash có thể xảy ra **ở bất kỳ thời điểm nào**: trước khi xử lý, giữa lúc xử lý, sau xử lý nhưng trước khi ack. Thời điểm ack/commit quyết định mức đảm bảo:

| Mức | Cách làm | Hậu quả khi crash |
|---|---|---|
| At-most-once | Ack/commit **trước** khi xử lý | Có thể **mất** message |
| At-least-once | Ack/commit **sau** khi xử lý | Có thể xử lý **trùng** |
| Exactly-once | Xử lý + ghi nhận nguyên tử | Không mất, không trùng (đắt, giới hạn) |

```
At-least-once: nhận → xử lý (ghi DB OK) → 💥 crash trước ack
               → broker giao lại → xử lý lần 2 → trùng!
At-most-once:  nhận → ack → 💥 crash trước xử lý → message mất vĩnh viễn
```

At-most-once chỉ chấp nhận được với dữ liệu "mất cũng được" (metrics, log debug). Nghiệp vụ tiền, đơn hàng luôn cần ít nhất at-least-once.

### 2.2. Vì sao exactly-once "thật" gần như không có

Exactly-once đầu-cuối đòi hỏi việc "xử lý" và việc "đánh dấu đã xử lý" nằm trong **cùng một transaction nguyên tử**. Kafka có exactly-once semantics (EOS) — idempotent producer + transaction — nhưng chỉ đúng khi **đọc từ Kafka, ghi lại vào Kafka** (luồng read-process-write trong Kafka Streams). Ngay khi side effect đi ra ngoài (ghi SQL Server, gọi API thanh toán, gửi email), Kafka không thể rollback chúng.

Ngoài ra còn bài toán kinh điển **Two Generals**: không có giao thức nào qua mạng không tin cậy giúp hai bên chắc chắn cùng biết "đã xong". Vì vậy câu trả lời chuẩn của Senior:

> "Thực tế ta thiết kế **at-least-once delivery + idempotent processing = effectively-once**. Broker có thể giao trùng; consumer đảm bảo xử lý trùng không gây hậu quả."

### 2.3. Kỹ thuật làm consumer idempotent

1. **Bảng dedup / Inbox**: lưu `MessageId` đã xử lý với unique constraint, ghi trong **cùng transaction** với thay đổi nghiệp vụ (chi tiết ở Ngày 2).
2. **Thao tác tự nhiên idempotent**: `UPDATE Orders SET Status='Paid' WHERE Id=@id` chạy 2 lần vẫn vậy; còn `Balance = Balance + 100` thì không.
3. **Điều kiện theo version/state**: `UPDATE ... WHERE Id=@id AND Status='Pending'` — lần 2 không còn khớp.
4. **Natural key unique**: `INSERT Payment(OrderId)` với unique `OrderId` → lần 2 lỗi trùng khoá, bắt lỗi và bỏ qua.

```csharp
// Consumer idempotent bằng điều kiện trạng thái (EF Core 8+ ExecuteUpdate)
public async Task HandleAsync(PaymentSucceeded msg, AppDbContext db, CancellationToken ct)
{
    var affected = await db.Orders
        .Where(o => o.Id == msg.OrderId && o.Status == OrderStatus.PendingPayment)
        .ExecuteUpdateAsync(s => s.SetProperty(o => o.Status, OrderStatus.Paid), ct);

    if (affected == 0)
    {
        // Đã xử lý rồi (message trùng) hoặc trạng thái không hợp lệ → bỏ qua an toàn
        return;
    }
    // ... các bước tiếp theo
}
```

::: tip Bẫy phỏng vấn
"Bật exactly-once trong Kafka là xong?" → Không. EOS chỉ bao trong phạm vi Kafka. Ghi ra DB ngoài vẫn cần idempotency hoặc lưu offset cùng transaction với DB.
:::

## 3. MassTransit: consumer, retry, dead-letter queue

### 3.1. MassTransit là gì?

MassTransit là thư viện .NET trừu tượng hoá broker (RabbitMQ, Azure Service Bus, Amazon SQS, Kafka dạng rider, in-memory cho test). Nó lo: tạo exchange/queue theo quy ước, serialize, retry, redelivery, DLQ (`_error` queue), outbox, saga state machine, OpenTelemetry. Lưu ý: từ **v9**, MassTransit chuyển sang giấy phép thương mại; v8 vẫn là mã nguồn mở (Apache 2.0) — câu hỏi hay gặp khi chọn thư viện. Các lựa chọn khác: Wolverine, Rebus, NServiceBus (thương mại), hoặc tự viết trên client gốc.

### 3.2. Hướng dẫn từng bước

**Bước 1** – chạy RabbitMQ:

```bash
docker run -d --name rabbit -p 5672:5672 -p 15672:15672 rabbitmq:4-management
dotnet new web -n OrderDemo && cd OrderDemo
dotnet add package MassTransit.RabbitMQ --version 8.*
```

**Bước 2** – contract và consumer:

```csharp
// Contracts.cs — message nên là record bất biến, đặt trong project contract dùng chung
public record OrderPlaced(Guid OrderId, string CustomerEmail, decimal Total);

// Exception tự định nghĩa để phân biệt lỗi nghiệp vụ (không retry)
public class InvalidOrderException(string msg) : Exception(msg);

public class SendConfirmationEmailConsumer(ILogger<SendConfirmationEmailConsumer> logger)
    : IConsumer<OrderPlaced>
{
    public async Task Consume(ConsumeContext<OrderPlaced> context)
    {
        var msg = context.Message;
        logger.LogInformation("Gửi email cho đơn {OrderId}, lần thử {Retry}",
            msg.OrderId, context.GetRetryAttempt());

        if (msg.Total <= 0)
            throw new InvalidOrderException("Tổng tiền không hợp lệ"); // lỗi vĩnh viễn

        if (Random.Shared.Next(3) == 0)
            throw new TimeoutException("SMTP chậm"); // lỗi tạm thời → sẽ retry

        await Task.Delay(100, context.CancellationToken); // giả lập gửi email
    }
}
```

**Bước 3** – cấu hình bus, retry và redelivery:

```csharp
using MassTransit;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddMassTransit(x =>
{
    x.AddConsumer<SendConfirmationEmailConsumer>(cfg =>
    {
        // Retry tại chỗ (in-memory): nhanh, message vẫn giữ trên consumer
        cfg.UseMessageRetry(r =>
        {
            r.Exponential(retryLimit: 5,
                minInterval: TimeSpan.FromMilliseconds(200),
                maxInterval: TimeSpan.FromSeconds(5),
                intervalDelta: TimeSpan.FromMilliseconds(200));
            r.Ignore<InvalidOrderException>(); // lỗi nghiệp vụ: không retry vô ích
        });
    });

    x.SetKebabCaseEndpointNameFormatter(); // queue tên "send-confirmation-email"

    x.UsingRabbitMq((ctx, cfg) =>
    {
        cfg.Host("localhost", "/", h => { h.Username("guest"); h.Password("guest"); });

        // Redelivery (second-level retry): trả message về broker, giao lại sau vài phút.
        // Cần plugin delayed-exchange hoặc dùng UseDelayedRedelivery với scheduler.
        cfg.UseDelayedRedelivery(r => r.Intervals(
            TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(5), TimeSpan.FromMinutes(15)));

        cfg.ConfigureEndpoints(ctx); // tự tạo queue cho mọi consumer đã đăng ký
    });
});

var app = builder.Build();

app.MapPost("/orders", async (IPublishEndpoint bus, decimal total) =>
{
    var evt = new OrderPlaced(Guid.NewGuid(), "hoon@example.com", total);
    await bus.Publish(evt); // pub/sub: mọi consumer của OrderPlaced đều nhận
    return Results.Accepted(value: evt.OrderId);
});

app.Run();
```

Lưu ý thứ tự trong MassTransit: middleware khai báo **trước** bọc ngoài. Redelivery (ngoài) → retry (trong) → consumer. Nghĩa là mỗi lần redelivery lại chạy đủ 5 lần retry tại chỗ.

### 3.3. Retry vs redelivery vs DLQ

| Cơ chế | Ở đâu | Dùng cho |
|---|---|---|
| Message retry | Trong bộ nhớ consumer | Lỗi chớp nhoáng (deadlock, timeout ngắn) |
| Delayed redelivery | Trả về broker, giao lại sau | Hệ thống phụ thuộc chết vài phút |
| `_error` queue (DLQ) | Queue riêng | Hết retry hoặc lỗi vĩnh viễn |
| `_skipped` queue | Queue riêng | Message không có consumer khớp |

Khi hết retry, MassTransit chuyển message sang queue `send-confirmation-email_error`, kèm header lỗi (`MT-Fault-Message`, `MT-Fault-StackTrace`...) và publish một `Fault<OrderPlaced>` mà bạn có thể consume để cảnh báo.

```csharp
// Nhận thông báo khi message rơi vào DLQ → bắn alert/ghi bảng theo dõi
public class OrderPlacedFaultConsumer(ILogger<OrderPlacedFaultConsumer> logger)
    : IConsumer<Fault<OrderPlaced>>
{
    public Task Consume(ConsumeContext<Fault<OrderPlaced>> context)
    {
        logger.LogError("Đơn {OrderId} xử lý thất bại: {Reason}",
            context.Message.Message.OrderId,
            context.Message.Exceptions.FirstOrDefault()?.Message);
        return Task.CompletedTask;
    }
}
```

**Kết quả mong đợi** khi `POST /orders?total=100` nhiều lần: log thấy "lần thử 1, 2..." với một số message (do lỗi ngẫu nhiên) rồi thành công. Với `total=0`: không retry, message đi thẳng vào `send-confirmation-email_error` — xem trong UI quản trị `http://localhost:15672`.

### 3.4. Vận hành DLQ đúng cách

- DLQ **không phải thùng rác**: phải có alert khi DLQ > 0, có dashboard, có quy trình xem nguyên nhân.
- Sau khi sửa bug, **re-drive**: chuyển message từ `_error` về queue chính (bằng shovel của RabbitMQ, công cụ quản trị, hoặc script). Consumer phải idempotent vì message có thể đã xử lý một phần.
- Phân loại lỗi: tạm thời (retry) vs vĩnh viễn (validation, deserialize lỗi → DLQ ngay).
- Đặt giới hạn: retry không giới hạn = poison message chặn queue mãi mãi.

::: danger Bẫy hay gặp
Retry trong consumer có side effect không idempotent (vd gọi API trừ tiền rồi mới lỗi ở bước ghi DB) → retry trừ tiền 2 lần. Luôn tự hỏi: "nếu đoạn code này chạy 2 lần thì sao?"
:::

## Tự kiểm tra

<details class="qa"><summary>Khác biệt giữa command và event? Chúng gắn với queue hay pub/sub?</summary>

- **Command**: yêu cầu làm việc gì đó (`ChargePayment`), có đúng một người xử lý, người gửi biết ai nhận → gửi vào queue (point-to-point, `Send` trong MassTransit).
- **Event**: thông báo sự việc đã xảy ra (`PaymentCharged`), không biết/không quan tâm ai nghe, có thể 0..N subscriber → pub/sub (`Publish`).

</details>

<details class="qa"><summary>Tôi có topic Kafka 4 partition và chạy 8 consumer cùng group. Chuyện gì xảy ra?</summary>

Chỉ 4 consumer nhận partition, 4 consumer còn lại **rảnh** (đứng chờ dự phòng). Muốn tăng song song phải tăng số partition — nhưng tăng partition làm thay đổi ánh xạ key → partition, phá vỡ thứ tự cho key cũ, nên cần chọn số partition đủ dư từ đầu.

</details>

<details class="qa"><summary>Vì sao nói exactly-once thực tế là at-least-once + idempotent?</summary>

Broker không thể bao trùm side effect bên ngoài (DB, API). Giữa "xử lý xong" và "ack" luôn có khe hở có thể crash → giao lại. Cách duy nhất đạt kết quả "như thể một lần" là cho phép giao trùng và làm cho xử lý trùng vô hại: dedup theo `MessageId` trong cùng transaction, thao tác có điều kiện, unique key.

</details>

<details class="qa"><summary>Retry và redelivery trong MassTransit khác nhau thế nào?</summary>

Retry chạy ngay trong consumer với message còn trong bộ nhớ, khoảng cách ngắn (ms–giây), hợp lỗi chớp nhoáng. Redelivery trả message về broker và hẹn giao lại sau vài phút, giải phóng consumer, hợp khi dependency chết lâu. Hết cả hai → message vào queue `_error` (DLQ) và phát `Fault<T>`.

</details>

<details class="qa"><summary>Khi nào bạn chọn RabbitMQ, khi nào Kafka?</summary>

RabbitMQ: task queue, command, routing phức tạp, cần ack từng message, độ trễ thấp, quy mô vừa. Kafka: event streaming, nhiều hệ thống đọc cùng dữ liệu độc lập, cần replay/retention, throughput rất lớn, thứ tự theo key, CDC/analytics. Nếu đang ở Azure: Service Bus ≈ vai trò RabbitMQ, Event Hubs ≈ Kafka.

</details>

<details class="qa"><summary>Làm sao đảm bảo thứ tự xử lý các event của cùng một đơn hàng?</summary>

Kafka: dùng `OrderId` làm key → cùng partition → thứ tự giữ nguyên, một consumer xử lý tuần tự. RabbitMQ: một queue + một consumer (hoặc consistent-hash exchange chia theo key). Ngoài ra nên có `Version`/sequence trong message để consumer bỏ qua event cũ đến muộn, vì retry/redelivery vẫn có thể đảo thứ tự.

</details>

## Nhớ nhanh

- Queue = 1 trong N worker nhận (command); pub/sub = mọi subscriber nhận bản sao (event).
- RabbitMQ: producer → exchange (direct/fanout/topic) → binding → queue; ack xong là xoá.
- Kafka: topic → partition → offset; consumer group chia partition; thứ tự chỉ trong partition; replay được.
- Ack trước xử lý = at-most-once; ack sau xử lý = at-least-once; exactly-once đầu-cuối gần như không có.
- Công thức thực tế: **at-least-once + idempotent consumer**.
- MassTransit: `IConsumer<T>`, `UseMessageRetry` (tại chỗ), `UseDelayedRedelivery` (qua broker), hết thì vào `_error` + `Fault<T>`.
- Không retry lỗi nghiệp vụ/vĩnh viễn; DLQ phải có alert và quy trình re-drive.

[← Về Tuần 5](/weeks/week-5)
