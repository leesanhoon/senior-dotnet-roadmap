# Tuần 5 – Hệ thống phân tán

::: tip Mục tiêu tuần
Xử lý được những vấn đề chỉ xuất hiện khi có nhiều service: message, nhất quán dữ liệu, lỗi mạng, quan sát hệ thống.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – Messaging

👉 [**Vào học bài Ngày 1**](/weeks/week-5-day-1)


<Task id="w5-1">Queue vs pub/sub; RabbitMQ (exchange, routing) vs Kafka (partition, offset, consumer group)</Task>

<Task id="w5-2">At-most-once, at-least-once, exactly-once (và vì sao thực tế là at-least-once + idempotent)</Task>

<Task id="w5-3">MassTransit: consumer, retry, dead-letter queue</Task>


### Ngày 2 – Outbox & Inbox

👉 [**Vào học bài Ngày 2**](/weeks/week-5-day-2)


<Task id="w5-4">Vấn đề dual write (ghi DB + publish message)</Task>

<Task id="w5-5">Transactional Outbox, Inbox/idempotent consumer</Task>

<Task id="w5-6">Change Data Capture (Debezium) — biết ở mức khái niệm</Task>


### Ngày 3 – Saga

👉 [**Vào học bài Ngày 3**](/weeks/week-5-day-3)


<Task id="w5-7">Saga choreography vs orchestration</Task>

<Task id="w5-8">Compensating transaction, ví dụ đặt hàng – thanh toán – kho</Task>

<Task id="w5-9">Vì sao tránh 2PC/distributed transaction</Task>


### Ngày 4 – Resilience

👉 [**Vào học bài Ngày 4**](/weeks/week-5-day-4)


<Task id="w5-10">Retry + exponential backoff + jitter, timeout, circuit breaker, bulkhead, fallback</Task>

<Task id="w5-11">Polly v8 / <code>Microsoft.Extensions.Resilience</code></Task>

<Task id="w5-12">Retry storm, idempotency khi retry</Task>


### Ngày 5 – Giao tiếp giữa service

👉 [**Vào học bài Ngày 5**](/weeks/week-5-day-5)


<Task id="w5-13">REST vs gRPC vs messaging — khi nào dùng gì</Task>

<Task id="w5-14">API Gateway (YARP), BFF, service discovery</Task>

<Task id="w5-15">Versioning contract, backward compatibility</Task>


### Ngày 6 – Observability

👉 [**Vào học bài Ngày 6**](/weeks/week-5-day-6)


<Task id="w5-16">3 trụ cột: logs, metrics, traces; OpenTelemetry trong .NET</Task>

<Task id="w5-17">Distributed tracing, <code>Activity</code>, trace context propagation</Task>

<Task id="w5-18">SLI/SLO/error budget, alert theo triệu chứng; giới thiệu .NET Aspire</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-5-day-7)


<Task id="w5-19">Trả lời thành tiếng câu hỏi tuần 5</Task>

<Task id="w5-20">Ôn flashcard Phân tán</Task>

<Task id="w5-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### Dual write & Outbox
```
❌ await db.SaveChangesAsync();   // thành công
   await bus.Publish(evt);         // crash ở đây → mất event, hệ thống lệch
```
**Outbox**: trong cùng transaction, ghi entity **và** bản ghi `OutboxMessage`. Một background worker đọc outbox, publish, đánh dấu đã gửi. Kết quả: at-least-once → consumer phải **idempotent** (bảng Inbox lưu `MessageId` đã xử lý).

### Saga
- **Choreography**: mỗi service nghe event và phát event tiếp theo. Đơn giản, nhưng khó theo dõi luồng khi nhiều bước.
- **Orchestration**: một orchestrator (state machine) ra lệnh từng bước và xử lý bù trừ. Dễ quan sát, tập trung logic.
- Mỗi bước có **compensation**: `ReserveStock` ↔ `ReleaseStock`, `Charge` ↔ `Refund`.

### Resilience
```csharp
builder.Services.AddHttpClient<PaymentClient>()
    .AddStandardResilienceHandler(); // retry + circuit breaker + timeout mặc định hợp lý
```
- Retry chỉ cho lỗi **tạm thời** (5xx, timeout, 429) và thao tác **idempotent**.
- Backoff luỹ thừa + **jitter** để tránh mọi client retry cùng lúc.
- Circuit breaker: lỗi vượt ngưỡng → "mở mạch", fail nhanh một thời gian, rồi half-open thử lại.

### CAP & nhất quán
Khi có phân vùng mạng (P), phải chọn **Consistency** hoặc **Availability**. Hầu hết hệ thống nghiệp vụ chọn **eventual consistency** giữa service + strong consistency bên trong 1 service.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Dual write problem là gì? Giải quyết bằng Outbox thế nào?</summary>

Ghi DB và gửi message là 2 hệ thống khác nhau, không có transaction chung → một bên thành công một bên thất bại → dữ liệu lệch. Outbox: ghi message vào bảng outbox **trong cùng transaction DB**; worker riêng (hoặc CDC) đọc và publish, retry tới khi thành công. Đảm bảo at-least-once, nên consumer phải idempotent.

</details>

<details class="qa"><summary>Làm sao để consumer idempotent?</summary>

Cách 1: bảng Inbox lưu `MessageId` đã xử lý, kiểm và ghi trong cùng transaction với thao tác nghiệp vụ (unique key). Cách 2: thao tác tự nhiên idempotent (`SET status = Paid` thay vì `balance += x`). Cách 3: dùng version/sequence để bỏ qua message cũ. Không dựa vào broker để đảm bảo exactly-once.

</details>

<details class="qa"><summary>RabbitMQ và Kafka khác nhau thế nào?</summary>

RabbitMQ: message broker truyền thống, routing linh hoạt (exchange), message bị xoá sau khi ack, hợp cho task queue/command. Kafka: **log phân tán**, message lưu theo thời gian giữ (retention), consumer tự quản offset, có thể đọc lại (replay), thứ tự đảm bảo trong partition, throughput rất cao — hợp event streaming, event sourcing, analytics.

</details>

<details class="qa"><summary>Saga choreography vs orchestration — chọn thế nào?</summary>

Choreography: ít bước (2–3), team độc lập, không muốn điểm tập trung; nhược điểm khó thấy toàn bộ luồng, dễ phụ thuộc vòng. Orchestration: nhiều bước, logic bù trừ phức tạp, cần theo dõi trạng thái — dùng MassTransit State Machine, Temporal, Durable Functions. Cả hai đều cần compensation và idempotency.

</details>

<details class="qa"><summary>Circuit breaker hoạt động thế nào? Vì sao cần cả timeout?</summary>

Closed: gọi bình thường, đếm lỗi. Vượt ngưỡng → Open: fail ngay không gọi service lỗi (bảo vệ cả 2 phía). Sau thời gian chờ → Half-open: cho một số request thử; thành công → Closed, lỗi → Open lại. Timeout cần thiết vì service treo (không trả lỗi) sẽ giữ thread/connection, gây lỗi dây chuyền; không có timeout thì breaker không bao giờ thấy lỗi.

</details>

<details class="qa"><summary>Khi nào dùng gRPC thay REST?</summary>

gRPC: giao tiếp nội bộ service-to-service, cần hiệu năng (HTTP/2, protobuf nhị phân), streaming 2 chiều, contract chặt chẽ sinh code. REST: API public, trình duyệt, dễ debug, cache HTTP. Messaging: khi không cần phản hồi ngay, muốn tách rời thời gian và chịu tải đột biến.

</details>

<details class="qa"><summary>Distributed tracing hoạt động thế nào trong .NET?</summary>

Mỗi request có `TraceId`; mỗi đoạn xử lý là một span (`Activity` trong .NET) với `SpanId` và parent. Context truyền qua header `traceparent` (W3C) khi gọi HTTP/gRPC/message. OpenTelemetry SDK tự instrument ASP.NET Core, HttpClient, EF Core, rồi export tới Jaeger/Tempo/Application Insights. Gắn `TraceId` vào log để nhảy từ log sang trace.

</details>

<details class="qa"><summary>Thiết kế để một lỗi ở service thanh toán không làm sập toàn hệ thống?</summary>

Timeout ngắn + circuit breaker + bulkhead (giới hạn số request đồng thời tới thanh toán), chuyển luồng sang bất đồng bộ (đặt đơn ở trạng thái `PendingPayment`, xử lý qua queue), fallback/thông báo người dùng, retry có giới hạn ở consumer với DLQ, health check và autoscale. Theo dõi bằng SLO + alert.

</details>

## Bài thực hành

1. Thêm **Outbox** vào dự án capstone: bảng `OutboxMessages`, `BackgroundService` publish qua RabbitMQ (hoặc MassTransit có sẵn outbox).
2. Viết consumer `OrderSubmitted` **idempotent** dùng bảng Inbox; test gửi trùng message 2 lần.
3. Gọi một "payment service" giả lập lỗi ngẫu nhiên, gắn `AddStandardResilienceHandler`, quan sát retry/circuit breaker qua log.
4. Bật OpenTelemetry + Jaeger (docker) và xem trace xuyên API → queue → consumer.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [microservices.io – Transactional Outbox, Saga](https://microservices.io/patterns/)
- [MassTransit docs](https://masstransit.io/documentation/concepts)
- [Polly / .NET resilience](https://learn.microsoft.com/dotnet/core/resilience/)
- [OpenTelemetry .NET](https://opentelemetry.io/docs/languages/net/)
- Sách: *Designing Data-Intensive Applications* (Martin Kleppmann) — chương 5, 7, 9
