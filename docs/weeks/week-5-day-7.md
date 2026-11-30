# Tuần 5 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Ngày tổng hợp toàn bộ Tuần 5 – Hệ thống phân tán: messaging, outbox/inbox, saga, resilience, giao tiếp giữa service và observability. Mục tiêu là **nói trôi chảy** những chủ đề này như người đã từng vận hành hệ thống thật, vì phỏng vấn Senior gần như chắc chắn có ít nhất một câu "thiết kế để không mất dữ liệu / không sập dây chuyền". Thời lượng: ~90 phút (40 phút nói, 20 phút flashcard, 30 phút nhật ký).
:::

## Checklist hôm nay

<Task id="w5-19">Trả lời thành tiếng câu hỏi tuần 5</Task>

<Task id="w5-20">Ôn flashcard Phân tán</Task>

<Task id="w5-21">Nhật ký tuần</Task>

## 1. Trả lời thành tiếng câu hỏi tuần 5

### 1.1. Bảng tóm tắt cả tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | Messaging | Queue vs pub/sub; RabbitMQ (exchange) vs Kafka (partition/offset); at-least-once + idempotent; MassTransit retry → redelivery → `_error` |
| 2 | Outbox & Inbox | Dual write; outbox cùng transaction + relay; inbox unique `MessageId`; CDC/Debezium |
| 3 | Saga | Choreography vs orchestration; compensation; pivot; timeout; tránh 2PC |
| 4 | Resilience | Timeout, retry + backoff + jitter, breaker, bulkhead, fallback; Polly v8; retry storm; Idempotency-Key |
| 5 | Giao tiếp | REST/gRPC/messaging; YARP gateway, BFF, discovery; versioning, tương thích ngược |
| 6 | Observability | Logs/metrics/traces; OTel + `Activity`; `traceparent`; SLI/SLO/burn rate; Aspire |

### 1.2. Cách luyện nói

1. **Bấm giờ 2 phút mỗi câu.** Quá 2 phút là lan man; dưới 45 giây là thiếu chiều sâu.
2. **Khung trả lời 4 nhịp**: *Định nghĩa* (1 câu) → *Vấn đề nó giải quyết* → *Cách hoạt động / cách tôi làm* (kèm tên công cụ .NET cụ thể) → *Đánh đổi / lỗi thường gặp*. Nhịp cuối là thứ phân biệt Senior với Mid.
3. **Thêm một câu kinh nghiệm**: "Ở dự án X, chúng tôi gặp… và đã…". Nếu chưa có kinh nghiệm thật, nói theo dự án capstone bạn đã làm trong lộ trình: "Trong dự án thực hành, tôi đã cài outbox và kiểm chứng bằng cách tắt RabbitMQ…".
4. **Ghi âm** bằng điện thoại, nghe lại, đánh dấu: từ đệm ("ờ", "kiểu như"), chỗ ngập ngừng, thuật ngữ nói sai.
5. Câu nào trả lời kém → quay lại bài ngày tương ứng đọc mục liên quan, rồi nói lại.

### 1.3. Câu hỏi tổng hợp (tự nói trước, rồi mới mở đáp án)

<details class="qa"><summary>1. Người dùng đặt hàng, hệ thống phải lưu đơn, trừ kho, trừ tiền, gửi email. Các service tách riêng DB. Thiết kế thế nào để không lệch dữ liệu?</summary>

- Order service lưu đơn `Pending` + event `OrderSubmitted` vào **outbox cùng transaction** (tránh dual write).
- **Saga orchestration** (MassTransit state machine lưu DB): `ReserveStock` → `ChargePayment` (pivot) → `SendEmail` (retriable). Mỗi bước chờ có **timeout**.
- Lỗi thanh toán → **compensation** `ReleaseStock`, đơn `Cancelled`. Thanh toán đến muộn sau khi huỷ → `Refund`.
- Mọi consumer **idempotent** (inbox, unique key); lệnh trừ tiền mang **idempotency key** sang cổng thanh toán.
- Không 2PC. Đối soát định kỳ để bắt lệch sót. Trace xuyên suốt bằng OpenTelemetry.

</details>

<details class="qa"><summary>2. Vì sao không thể có exactly-once delivery? Bạn đạt "hiệu quả một lần" thế nào?</summary>

Giữa "xử lý xong" và "xác nhận (ack/commit offset)" luôn có khe hở có thể crash; broker không bao được side effect bên ngoài (DB, API) nên phải chọn giao lại (trùng) hoặc không (mất). Ta chọn at-least-once và làm xử lý idempotent: inbox lưu `MessageId` với unique key trong cùng transaction, thao tác có điều kiện trạng thái, natural key unique. Kafka EOS chỉ đúng cho luồng Kafka → Kafka.

</details>

<details class="qa"><summary>3. Outbox polling và CDC khác nhau thế nào? Bạn chọn gì cho một hệ thống mới?</summary>

Polling: relay đọc bảng outbox định kỳ — đơn giản, không cần hạ tầng mới, độ trễ bằng chu kỳ poll, thêm tải DB, phải xử lý nhiều relay song song (`UPDLOCK, READPAST`). CDC: Debezium đọc transaction log → Kafka — độ trễ thấp, đúng thứ tự commit, nhưng cần Kafka Connect và vận hành phức tạp. Hệ thống mới, quy mô vừa: dùng outbox có sẵn của MassTransit/Wolverine; khi đã có Kafka và cần throughput cao mới chuyển CDC.

</details>

<details class="qa"><summary>4. Service A gọi B qua HTTP; B thỉnh thoảng chậm 30 giây làm A sập. Bạn xử lý thế nào?</summary>

Timeout ngắn theo p99 của B (attempt + total), retry có giới hạn với backoff + jitter chỉ cho lỗi tạm thời và thao tác idempotent, circuit breaker để fail nhanh khi B hỏng diện rộng, bulkhead giới hạn số lời gọi đồng thời tới B, fallback nếu nghiệp vụ cho phép. Trong .NET: `AddStandardResilienceHandler` rồi chỉnh tham số. Xa hơn: nếu không cần kết quả ngay thì chuyển sang messaging. Theo dõi bằng metric `polly` và trace.

</details>

<details class="qa"><summary>5. Retry storm là gì? Bạn đã thấy nó xảy ra thế nào?</summary>

Mỗi tầng trong chuỗi gọi đều retry nên khi tầng dưới quá tải, số lời gọi nhân theo cấp số (3 tầng × 3 lần = 27×), khiến nó không hồi phục được. Phòng: retry ở một tầng, retry budget, circuit breaker, backoff + jitter, deadline propagation, không retry 4xx/429 không có Retry-After, server load shedding.

</details>

<details class="qa"><summary>6. RabbitMQ hay Kafka cho hệ thống xử lý đơn hàng và phân tích hành vi người dùng?</summary>

Có thể dùng cả hai cho hai nhu cầu khác nhau. Lệnh xử lý đơn (command, cần routing, ack từng message, DLQ, độ trễ thấp) → RabbitMQ/Service Bus. Luồng clickstream hành vi người dùng (khối lượng lớn, nhiều hệ thống đọc độc lập, cần replay, lưu theo retention) → Kafka/Event Hubs với key là `userId` để giữ thứ tự theo người dùng. Nếu chỉ được chọn một và quy mô lớn → Kafka, chấp nhận tự dựng DLQ/retry topic.

</details>

<details class="qa"><summary>7. Choreography hay orchestration cho saga đặt vé máy bay + khách sạn + thuê xe?</summary>

Orchestration: nhiều bước, mỗi bước có bù trừ (huỷ vé, huỷ phòng), có timeout, cần trả lời khách "đang ở bước nào". State machine lưu bền (MassTransit saga, Temporal, Durable Functions), optimistic concurrency, mọi command idempotent. Choreography sẽ khiến logic bù trừ rải khắp các service, khó theo dõi.

</details>

<details class="qa"><summary>8. Bạn cần thay đổi một trường trong event đang được 5 team khác consume. Quy trình?</summary>

Không sửa phá vỡ. Thêm trường mới (tuỳ chọn) bên cạnh trường cũ, hoặc tạo event phiên bản mới và publish song song cả hai. Thông báo, đặt hạn deprecation, theo dõi consumer nào còn dùng (metrics/trace). Có contract test (Pact) hoặc schema registry kiểm tra tương thích trong CI. Chỉ xoá bản cũ khi mọi consumer đã chuyển.

</details>

<details class="qa"><summary>9. Request của khách hàng chậm bất thường, đi qua gateway, 4 service và 1 queue. Bạn tìm nguyên nhân thế nào?</summary>

Bắt đầu từ metric triệu chứng (p99 endpoint nào, từ lúc nào, có deploy không) → lấy TraceId (từ ProblemDetails, log hoặc exemplar) → xem trace trong Jaeger/Tempo/App Insights để thấy span chậm nhất → đọc log có cùng TraceId của span đó → kiểm tra metric tài nguyên của service đó (DB, thread pool, GC). Điều kiện cần: OpenTelemetry khắp nơi, `traceparent` truyền qua HTTP và message header, tail sampling giữ trace chậm.

</details>

<details class="qa"><summary>10. Đặt SLO cho API thanh toán và cấu hình alert thế nào?</summary>

SLI: tỷ lệ request `POST /payments` không 5xx và dưới 1s (đo ở gateway/load balancer). SLO: 99,9%/30 ngày (≈ 43 phút error budget). Alert: page khi burn rate > 14,4 trong cả 1h và 5m; ticket khi burn rate > 1 trong 3 ngày. Mỗi alert có runbook. Không page vì CPU cao. Dùng error budget để quyết định đóng băng release khi cạn.

</details>

## 2. Ôn flashcard Phân tán

Vào trang [Flashcard](/flashcards), chọn chủ đề **Phân tán**:

1. Đọc câu hỏi, **tự trả lời thành tiếng** trước khi lật thẻ.
2. Chấm thật lòng: nói được ý chính + đánh đổi → "Thuộc"; chỉ nhớ mơ hồ → "Chưa thuộc". Thẻ chưa thuộc sẽ quay lại sớm.
3. Sau một vòng, ghi lại 3 thẻ khó nhất vào nhật ký tuần, ôn lại lần nữa vào sáng mai.
4. Nếu dư thời gian, ôn thêm chủ đề **Kiến trúc** (tuần 4) vì saga/outbox liên quan chặt với DDD và aggregate.

::: tip Mẹo ghi nhớ bằng câu "móc"
- Dual write → "hai nơi ghi, một nơi hỏng".
- Outbox → "ghi thư vào hộp trong cùng giao dịch, bưu tá đến lấy sau".
- Saga → "không rollback được thì làm ngược lại".
- Jitter → "đừng để mọi người cùng gõ cửa một lúc".
- Error budget → "ngân sách để được phép hỏng".
:::

## 3. Nhật ký tuần

Ghi nhật ký vào trang [Nhật ký](/journal/) (hoặc file riêng của bạn). Mẫu dưới đây điền sẵn ví dụ — hãy thay bằng nội dung thật của bạn:

```md
## Nhật ký Tuần 5 – Hệ thống phân tán (ngày ...)

### Đã hoàn thành
- [x] Đọc đủ 6 bài, làm checklist 18/21 task
- [x] Cài outbox bằng MassTransit EF outbox trong capstone, tắt RabbitMQ để kiểm chứng
- [x] Saga đặt hàng 3 bước bằng state machine, có timeout 2 phút
- [ ] Contract test với Pact (để sang tuần sau)

### 3 điều hiểu sâu nhất
1. Exactly-once là ảo tưởng ngoài phạm vi broker → at-least-once + idempotent
2. Circuit breaker phải nằm TRONG retry; thiếu timeout thì breaker vô dụng
3. Saga không có isolation → cần semantic lock (trạng thái Pending)

### 3 câu trả lời còn yếu (luyện lại)
1. Khác biệt tail sampling vs head sampling — nói còn lủng củng
2. Burn rate alert — chưa giải thích được con số 14,4
3. Versioning protobuf — quên luật reserved

### Số liệu
- Tổng giờ học: 11 giờ
- Câu hỏi nói thành tiếng: 10 câu, tự chấm 7/10
- Flashcard Phân tán: thuộc 6/8

### Kế hoạch tuần 6
- Mỗi ngày nói 1 câu tuần 5 trước khi học bài mới (ôn ngắt quãng)
- Chuẩn bị giấy/whiteboard để vẽ system design
```

Câu hỏi phản tư gợi ý (trả lời 1–2 câu mỗi ý):
- Nếu người phỏng vấn hỏi "kể về một sự cố phân tán bạn từng xử lý", tôi sẽ kể chuyện gì? (chuẩn bị theo STAR ở Tuần 8)
- Phần nào tôi nói được lý thuyết nhưng chưa từng chạy code? Lên lịch chạy thử.
- Tôi có thể vẽ sơ đồ outbox + saga trong 2 phút không?

## Tự kiểm tra

<details class="qa"><summary>Kể tên 5 pattern resilience và một câu cho mỗi cái.</summary>

Timeout: không chờ vô hạn. Retry (+ backoff + jitter): thử lại lỗi tạm thời, trải đều tải. Circuit breaker: fail nhanh khi dependency hỏng, cho nó hồi phục. Bulkhead: giới hạn đồng thời theo dependency để cô lập thiệt hại. Fallback: trả giá trị thay thế có nghĩa nghiệp vụ.

</details>

<details class="qa"><summary>Nêu 3 cách làm consumer idempotent.</summary>

Inbox/dedup table với unique `MessageId` ghi cùng transaction; cập nhật có điều kiện trạng thái/version (`WHERE Status = 'Pending'`); natural key unique (một Payment cho mỗi OrderId). Cộng thêm idempotency key khi gọi API ngoài.

</details>

<details class="qa"><summary>Một câu giải thích <code>traceparent</code>.</summary>

Header chuẩn W3C mang version, TraceId 16 byte, SpanId của span cha và cờ sampled, giúp các service ghép span vào cùng một trace; HttpClient/ASP.NET Core tự truyền, message thì phải chèn vào header.

</details>

<details class="qa"><summary>Vì sao microservice tránh 2PC? Trả lời trong 30 giây.</summary>

2PC giữ khoá qua mạng, blocking khi coordinator chết, tăng latency, availability bằng tích các thành phần, broker/NoSQL/HTTP không hỗ trợ, MSDTC không có trên Linux, và gây coupling chặt. Thay bằng saga + outbox + idempotency + đối soát.

</details>

## Nhớ nhanh

- Phân tán = mọi thứ có thể lỗi bất cứ lúc nào: thiết kế cho mất, trùng, chậm, đảo thứ tự.
- Ghi DB + gửi message → **outbox**; nhận message → **idempotent/inbox**.
- Nhiều service một nghiệp vụ → **saga** + compensation + timeout; không 2PC.
- Gọi đồng bộ → **timeout + retry có jitter + breaker + bulkhead**; POST → **Idempotency-Key**.
- Chọn giao tiếp: REST (public), gRPC (nội bộ nhanh), messaging (bất đồng bộ); contract chỉ thêm, không phá.
- Quan sát: OTel cho logs/metrics/traces, TraceId xuyên suốt, SLO + burn rate alert.
- Câu trả lời Senior luôn có phần **đánh đổi** và **lỗi thường gặp**.

[← Về Tuần 5](/weeks/week-5)
