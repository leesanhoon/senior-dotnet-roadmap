# Tuần 5 · Ngày 3 – Saga

::: info Hôm nay học gì
Trong monolith, "đặt hàng – trừ tiền – trừ kho" gói gọn trong một transaction ACID. Tách thành microservice, mỗi service một DB, bạn mất transaction chung. Saga là cách điều phối một chuỗi transaction cục bộ và **bù trừ** khi có bước thất bại. Hôm nay: so sánh choreography và orchestration, cài saga đặt hàng bằng MassTransit State Machine, và hiểu vì sao Senior tránh 2PC. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w5-7">Saga choreography vs orchestration</Task>

<Task id="w5-8">Compensating transaction, ví dụ đặt hàng – thanh toán – kho</Task>

<Task id="w5-9">Vì sao tránh 2PC/distributed transaction</Task>

## 1. Saga: choreography vs orchestration

### 1.1. Saga là gì?

**Saga** là một chuỗi các **transaction cục bộ** T1, T2, …, Tn; mỗi Ti chạy trong DB của một service và commit ngay. Nếu Tk thất bại, saga chạy các **compensating transaction** Ck-1, …, C1 để "hoàn tác về mặt nghiệp vụ" những bước đã commit.

Saga không cho bạn ACID, mà cho:
- **A**tomicity về mặt nghiệp vụ: cuối cùng hoặc tất cả xong, hoặc tất cả được bù.
- **C**onsistency **cuối cùng** (eventual consistency).
- **Không có I**solation: trong lúc saga chạy, người khác có thể thấy trạng thái trung gian (đơn `Pending`, tiền đã trừ nhưng kho chưa giữ). Đây là điểm phỏng vấn hay hỏi sâu.

Có hai cách điều phối saga.

### 1.2. Choreography – "nhảy theo nhạc"

Không có trung tâm. Mỗi service nghe event, làm phần của mình, phát event mới.

```
Order ──OrderPlaced──> Payment ──PaymentCompleted──> Inventory ──StockReserved──> Order (Confirmed)
                          │                              │
                          └─PaymentFailed──> Order       └─StockFailed──> Payment (Refund)
                              (Cancelled)                                  └─PaymentRefunded──> Order (Cancelled)
```

### 1.3. Orchestration – "nhạc trưởng"

Một **orchestrator** (thường là state machine có lưu trạng thái) gửi **command** tới từng service và nhận **reply/event**, quyết định bước tiếp theo hoặc bù trừ.

```
                 ┌──────── Order Saga (orchestrator) ────────┐
                 │ state: Submitted → Paid → Reserved → Done │
                 └───┬───────────────┬───────────────┬───────┘
          ChargePayment│     ReserveStock│      ShipOrder│
                     ▼               ▼               ▼
                 [Payment]       [Inventory]      [Shipping]
                     │ PaymentCompleted / Failed ...  │
                     └──────────── reply ─────────────┘
```

### 1.4. So sánh

| Tiêu chí | Choreography | Orchestration |
|---|---|---|
| Điều phối | Phân tán qua event | Tập trung ở orchestrator |
| Coupling | Lỏng, nhưng ngầm | Service phụ thuộc orchestrator |
| Nhìn toàn luồng | Khó, rải nhiều service | Dễ, một state machine |
| Thêm bước | Sửa nhiều service | Sửa orchestrator |
| Rủi ro | Vòng lặp event, "spaghetti" | Orchestrator thành "god service" |
| Hợp khi | 2–4 bước, ít nhánh | Nhiều bước, bù trừ phức tạp |

::: tip Câu trả lời ăn điểm
"Tôi bắt đầu bằng choreography khi luồng ngắn và các team độc lập. Khi luồng có trên ~4 bước, có timeout, có nhánh bù trừ, tôi chuyển sang orchestration để trạng thái saga tường minh, dễ giám sát và dễ trả lời câu 'đơn này đang kẹt ở đâu?'. Công cụ: MassTransit State Machine, Temporal, Azure Durable Functions, NServiceBus Saga."
:::

### 1.5. Lỗi thường gặp

- **Quên timeout**: Payment không bao giờ trả lời → saga treo mãi. Orchestrator phải có lịch hẹn (scheduled message) để hết hạn và bù trừ.
- **Message không idempotent**: command `ChargePayment` giao 2 lần → trừ tiền 2 lần.
- **Không lưu trạng thái saga bền** (in-memory) → restart là mất.
- **Concurrency trên state**: hai event của cùng saga đến cùng lúc → cần optimistic concurrency (row version) trên bảng saga.

## 2. Compensating transaction – ví dụ đặt hàng, thanh toán, kho

### 2.1. Compensation không phải rollback

Rollback DB xoá dấu vết như chưa từng xảy ra. Compensation là **một transaction nghiệp vụ mới** đảo ngược ảnh hưởng, và **để lại dấu vết**:

| Bước (T) | Bù trừ (C) | Ghi chú |
|---|---|---|
| Tạo đơn `Pending` | Đánh dấu `Cancelled` | Không xoá đơn |
| Trừ tiền (Charge) | Hoàn tiền (Refund) | Bút toán mới trong ledger |
| Giữ kho (Reserve) | Nhả kho (Release) | |
| Gửi email xác nhận | Gửi email xin lỗi | Không "thu hồi" được |

Một số bước **không bù được** (đã gửi email, đã giao hàng). Quy tắc thiết kế: sắp xếp các bước theo **ba loại**:

1. **Compensatable** – bù được (giữ kho, trừ tiền).
2. **Pivot** – điểm không quay lại; sau bước này saga chỉ đi tới (vd xác nhận thanh toán với ngân hàng thành công).
3. **Retriable** – bước sau pivot, phải thành công bằng mọi giá nhờ retry (vd gửi email, tạo vận đơn).

Đặt bước khó bù nhất (hoặc rủi ro thất bại cao nhất) **càng muộn càng tốt**, và bước dễ thất bại (kiểm tra kho) **càng sớm càng tốt**. Ví dụ hợp lý: giữ kho trước → trừ tiền (pivot) → gửi email/ship (retriable).

### 2.2. Compensation cũng phải idempotent và "chịu được đến trước"

- `RefundPayment` có thể được giao 2 lần → kiểm tra đã refund chưa.
- `ReleaseStock` có thể đến **trước** khi `ReserveStock` được xử lý (do retry, đảo thứ tự) → service kho cần ghi nhận "đã huỷ" để khi `Reserve` đến muộn thì từ chối. Kỹ thuật này gọi là **semantic lock** hoặc ghi "tombstone".

### 2.3. Cài saga orchestration bằng MassTransit State Machine

Luồng: `OrderSubmitted` → gửi `ReserveStock` → `StockReserved` → gửi `ChargePayment` → `PaymentCompleted` → `Completed`. Nếu `PaymentFailed` → gửi `ReleaseStock` → `Cancelled`. Timeout thanh toán 2 phút.

**Contracts:**

```csharp
public record OrderSubmitted(Guid OrderId, Guid CustomerId, decimal Amount, string Sku, int Qty);
public record ReserveStock(Guid OrderId, string Sku, int Qty);
public record StockReserved(Guid OrderId);
public record StockReservationFailed(Guid OrderId, string Reason);
public record ChargePayment(Guid OrderId, Guid CustomerId, decimal Amount);
public record PaymentCompleted(Guid OrderId);
public record PaymentFailed(Guid OrderId, string Reason);
public record ReleaseStock(Guid OrderId, string Sku, int Qty);
public record PaymentTimeoutExpired(Guid OrderId);
```

**Trạng thái saga (lưu DB):**

```csharp
using MassTransit;

public class OrderState : SagaStateMachineInstance, ISagaVersion
{
    public Guid CorrelationId { get; set; }   // = OrderId
    public string CurrentState { get; set; } = default!;
    public Guid CustomerId { get; set; }
    public decimal Amount { get; set; }
    public string Sku { get; set; } = default!;
    public int Qty { get; set; }
    public string? FailReason { get; set; }
    public Guid? PaymentTimeoutTokenId { get; set; } // để huỷ lịch timeout
    public int Version { get; set; }                  // optimistic concurrency
}
```

**State machine:**

```csharp
public class OrderStateMachine : MassTransitStateMachine<OrderState>
{
    public State AwaitingStock { get; private set; } = default!;
    public State AwaitingPayment { get; private set; } = default!;
    public State Completed { get; private set; } = default!;
    public State Cancelled { get; private set; } = default!;

    public Event<OrderSubmitted> Submitted { get; private set; } = default!;
    public Event<StockReserved> StockOk { get; private set; } = default!;
    public Event<StockReservationFailed> StockFail { get; private set; } = default!;
    public Event<PaymentCompleted> PaidOk { get; private set; } = default!;
    public Event<PaymentFailed> PaidFail { get; private set; } = default!;
    public Schedule<OrderState, PaymentTimeoutExpired> PaymentTimeout { get; private set; } = default!;

    public OrderStateMachine()
    {
        InstanceState(x => x.CurrentState);

        // Mọi event tương quan theo OrderId
        Event(() => Submitted, e => e.CorrelateById(m => m.Message.OrderId));
        Event(() => StockOk, e => e.CorrelateById(m => m.Message.OrderId));
        Event(() => StockFail, e => e.CorrelateById(m => m.Message.OrderId));
        Event(() => PaidOk, e => e.CorrelateById(m => m.Message.OrderId));
        Event(() => PaidFail, e => e.CorrelateById(m => m.Message.OrderId));

        Schedule(() => PaymentTimeout, x => x.PaymentTimeoutTokenId, s =>
        {
            s.Delay = TimeSpan.FromMinutes(2);
            s.Received = r => r.CorrelateById(m => m.Message.OrderId);
        });

        Initially(
            When(Submitted)
                .Then(ctx =>
                {
                    ctx.Saga.CustomerId = ctx.Message.CustomerId;
                    ctx.Saga.Amount = ctx.Message.Amount;
                    ctx.Saga.Sku = ctx.Message.Sku;
                    ctx.Saga.Qty = ctx.Message.Qty;
                })
                // Bước 1: giữ kho (dễ thất bại nhất → làm trước)
                .Send(ctx => new ReserveStock(ctx.Saga.CorrelationId, ctx.Saga.Sku, ctx.Saga.Qty))
                .TransitionTo(AwaitingStock));

        During(AwaitingStock,
            When(StockOk)
                // Bước 2: trừ tiền + hẹn giờ timeout
                .Send(ctx => new ChargePayment(ctx.Saga.CorrelationId, ctx.Saga.CustomerId, ctx.Saga.Amount))
                .Schedule(PaymentTimeout, ctx => new PaymentTimeoutExpired(ctx.Saga.CorrelationId))
                .TransitionTo(AwaitingPayment),
            When(StockFail)
                .Then(ctx => ctx.Saga.FailReason = ctx.Message.Reason)
                .TransitionTo(Cancelled)); // chưa có gì để bù

        During(AwaitingPayment,
            When(PaidOk)
                .Unschedule(PaymentTimeout)
                .TransitionTo(Completed),
            When(PaidFail)
                .Unschedule(PaymentTimeout)
                .Then(ctx => ctx.Saga.FailReason = ctx.Message.Reason)
                // Bù trừ bước 1
                .Send(ctx => new ReleaseStock(ctx.Saga.CorrelationId, ctx.Saga.Sku, ctx.Saga.Qty))
                .TransitionTo(Cancelled),
            When(PaymentTimeout.Received)
                .Then(ctx => ctx.Saga.FailReason = "Hết thời gian thanh toán")
                .Send(ctx => new ReleaseStock(ctx.Saga.CorrelationId, ctx.Saga.Sku, ctx.Saga.Qty))
                .TransitionTo(Cancelled));
        // Lưu ý: khi timeout, Payment vẫn có thể trừ tiền muộn → Payment service cần
        // kiểm tra trạng thái đơn hoặc saga xử lý PaymentCompleted ở trạng thái Cancelled bằng Refund.
    }
}
```

`Send` cần biết địa chỉ đích: cấu hình `EndpointConvention.Map<ReserveStock>(new Uri("queue:reserve-stock"))` hoặc dùng `Publish` nếu bạn coi các command này là event. Lưu ý: `EndpointConvention` là API cũ nhưng vẫn dùng được ở v8.

**Đăng ký với EF Core repository:**

```csharp
builder.Services.AddMassTransit(x =>
{
    x.AddSagaStateMachine<OrderStateMachine, OrderState>()
     .EntityFrameworkRepository(r =>
     {
         r.ConcurrencyMode = ConcurrencyMode.Optimistic; // dùng Version
         r.ExistingDbContext<OrderSagaDbContext>();
         r.UseSqlServer();
     });

    x.AddDelayedMessageScheduler(); // cho Schedule/timeout
    x.UsingRabbitMq((ctx, cfg) =>
    {
        cfg.UseDelayedMessageScheduler(); // cần plugin rabbitmq_delayed_message_exchange
        cfg.ConfigureEndpoints(ctx);
    });
});
```

**Kết quả mong đợi:** publish `OrderSubmitted` → bảng `OrderState` có dòng `AwaitingStock`, rồi `AwaitingPayment`, rồi `Completed`. Cho consumer Payment luôn trả `PaymentFailed` → trạng thái `Cancelled` và Inventory nhận `ReleaseStock`. Tắt Payment → sau 2 phút đơn `Cancelled` do timeout.

### 2.4. Xử lý thiếu isolation

Vì saga không có isolation, cần các **countermeasure**:
- **Semantic lock**: đánh dấu bản ghi đang trong saga (`Status = Pending`) để nghiệp vụ khác biết mà tránh (không cho sửa đơn đang Pending).
- **Commutative update**: thiết kế cập nhật có thể hoán đổi thứ tự (cộng/trừ số lượng thay vì gán).
- **Reread value / version**: trước khi ghi, đọc lại và kiểm version.
- **Pessimistic view**: sắp xếp bước để giảm rủi ro "đọc bẩn" (vd chỉ cộng điểm thưởng ở bước cuối cùng).

## 3. Vì sao tránh 2PC/distributed transaction

### 3.1. Two-Phase Commit hoạt động thế nào

Một **coordinator** điều phối nhiều **participant** (DB, broker hỗ trợ XA):

```
Pha 1 – Prepare:  Coordinator ──"prepare?"──> P1, P2, P3
                  Mỗi P ghi log, KHOÁ tài nguyên, trả "yes/no"
Pha 2 – Commit:   Nếu tất cả yes → "commit" ; có 1 no → "abort"
                  P giải phóng khoá sau khi nhận quyết định
```

Trong .NET: `TransactionScope` với nhiều connection có thể leo thang (escalate) thành distributed transaction qua MSDTC. Từ .NET 7, hỗ trợ distributed transaction trên Windows đã quay lại (`TransactionManager.ImplicitDistributedTransactions = true`), nhưng **không** có trên Linux/container.

### 3.2. Các lý do tránh

| Vấn đề | Giải thích |
|---|---|
| Blocking | Coordinator chết sau prepare → participant giữ khoá vô thời hạn (in-doubt) |
| Latency | Ít nhất 2 round-trip + fsync log ở mọi node; chậm nhất quyết định tất cả |
| Availability | Mọi participant phải sống: tổng availability = tích các thành phần |
| Hỗ trợ | Kafka, RabbitMQ, đa số NoSQL, API HTTP không tham gia XA |
| Coupling | Các service dính chặt về thời gian và công nghệ |
| Scale | Khoá giữ lâu → giảm throughput, dễ deadlock chéo hệ thống |

Ví dụ về availability: 3 service mỗi cái 99,9% → transaction 2PC chỉ còn khoảng 99,7% (≈ 26 giờ ngừng/năm thay vì 8,7 giờ).

### 3.3. Thay thế bằng gì?

- **Thiết kế lại ranh giới**: nếu hai thứ luôn phải nhất quán mạnh với nhau, có lẽ chúng nên nằm trong **cùng một service/aggregate** (bài học DDD tuần trước).
- **Saga + Outbox + idempotent consumer** cho nhất quán cuối cùng.
- **Reservation pattern** (giữ chỗ có hạn): giữ kho/ghế 10 phút, hết hạn tự nhả — "try-confirm/cancel" (TCC) là biến thể.
- **Đối soát (reconciliation)** định kỳ phát hiện và sửa lệch còn sót.

::: warning Không phải "2PC luôn sai"
Bên trong một hệ quản trị (vd SQL Server cluster, distributed SQL như Spanner/CockroachDB) có dùng commit nhiều pha với consensus và được tối ưu rất kỹ. Điều Senior cần tránh là **tự ghép 2PC xuyên các service/hệ thống khác nhau** trong microservice.
:::

## Tự kiểm tra

<details class="qa"><summary>Saga khác ACID transaction ở điểm nào quan trọng nhất?</summary>

Saga không có **isolation**: mỗi bước commit ngay nên trạng thái trung gian lộ ra ngoài (đơn Pending, tiền đã trừ nhưng kho chưa giữ). Nhất quán chỉ là eventual. Hoàn tác bằng compensation (transaction nghiệp vụ mới) chứ không phải rollback. Phải dùng countermeasure: semantic lock, commutative update, reread/version.

</details>

<details class="qa"><summary>Khi nào bạn chọn orchestration thay vì choreography?</summary>

Khi luồng nhiều bước (trên 3–4), có nhánh điều kiện, timeout, bù trừ phức tạp, cần trả lời nhanh "đơn đang ở bước nào". Orchestrator (state machine lưu DB) làm luồng tường minh, dễ test và giám sát. Choreography hợp luồng ngắn, team độc lập, muốn tránh điểm tập trung — nhưng khi lớn dần dễ thành mạng event khó hiểu.

</details>

<details class="qa"><summary>Compensating transaction cần những tính chất gì?</summary>

Idempotent (có thể chạy nhiều lần), có thể retry tới khi thành công (bù trừ không được phép thất bại vĩnh viễn), chịu được việc đến trước bước gốc (ghi nhận tombstone), để lại dấu vết nghiệp vụ (refund là bút toán mới). Và nhận thức rằng có bước không bù được → đặt chúng sau pivot.

</details>

<details class="qa"><summary>Thứ tự các bước trong saga đặt hàng nên sắp thế nào? Vì sao?</summary>

Bước dễ thất bại và dễ bù làm trước (kiểm tra/giữ kho), bước khó bù làm sau (trừ tiền – pivot), bước không bù được nhưng retry được làm cuối (gửi email, tạo vận đơn). Như vậy giảm xác suất phải bù trừ các bước đắt.

</details>

<details class="qa"><summary>Vì sao không dùng TransactionScope/2PC giữa các microservice?</summary>

2PC giữ khoá qua mạng, blocking khi coordinator chết (in-doubt), tăng latency, giảm availability (tích các thành phần), broker/NoSQL/HTTP API không hỗ trợ XA, MSDTC không có trên Linux. Nó còn tạo coupling chặt, đi ngược mục tiêu microservice. Thay thế: saga + outbox + idempotency + reconciliation, hoặc xem lại ranh giới service.

</details>

<details class="qa"><summary>Saga orchestrator bị treo vì service thanh toán không phản hồi — xử lý thế nào?</summary>

Mỗi bước chờ phải có **timeout** (scheduled message). Hết hạn → chạy bù trừ (nhả kho, huỷ đơn). Đồng thời xử lý trường hợp phản hồi đến muộn sau khi đã huỷ: nếu `PaymentCompleted` đến khi saga đã `Cancelled` → phát lệnh `Refund`. Thêm giám sát: số saga kẹt ở mỗi trạng thái quá X phút.

</details>

## Nhớ nhanh

- Saga = chuỗi transaction cục bộ + compensation; eventual consistency, **không isolation**.
- Choreography: event qua lại, không trung tâm, hợp luồng ngắn. Orchestration: state machine ra lệnh, hợp luồng dài.
- Compensation là nghiệp vụ mới (Refund, Release), idempotent, retry được, để lại dấu vết.
- Thứ tự: compensatable → pivot → retriable. Bước dễ fail làm sớm.
- Mỗi bước chờ cần timeout; xử lý phản hồi đến muộn.
- MassTransit: `MassTransitStateMachine`, `CorrelateById`, `Schedule`, EF repository + optimistic concurrency.
- Tránh 2PC: blocking, chậm, giảm availability, broker không hỗ trợ, không có trên Linux.

[← Về Tuần 5](/weeks/week-5)
