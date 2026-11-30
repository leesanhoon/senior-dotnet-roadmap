# Tuần 8 · Ngày 7 – Tổng ôn

::: info Hôm nay học gì
Ngày cuối của lộ trình 8 tuần. Mục tiêu không phải học thêm kiến thức mới mà **củng cố và nghỉ ngơi**: dọn sạch các flashcard còn yếu, nhìn lại 8 tuần để biết chắc điểm mạnh nên khoe và điểm yếu cần phòng thủ, rồi giữ đầu óc tỉnh táo cho ngày phỏng vấn. Bài có bảng tổng hợp toàn lộ trình, 10 câu hỏi tổng hợp xuyên tuần và checklist trước ngày phỏng vấn. Thời lượng: ~90 phút học, phần còn lại để nghỉ.
:::

## Checklist hôm nay

<Task id="w8-19">Ôn toàn bộ flashcard còn ở hộp thấp</Task>

<Task id="w8-20">Đọc lại nhật ký 8 tuần, liệt kê điểm mạnh/yếu</Task>

<Task id="w8-21">Nghỉ ngơi, giữ đầu óc tỉnh táo trước phỏng vấn</Task>

## 1. Ôn toàn bộ flashcard còn ở hộp thấp

### 1.1. Cách làm

Vào trang [Flashcard](/flashcards), chọn **"Tất cả chủ đề"**. Hệ thống Leitner xếp thẻ vào hộp 0–5; thẻ ở hộp thấp (0–2) là thẻ bạn hay quên hoặc mới học.

1. Ôn hết các thẻ "Cần ôn hôm nay". Trả lời thành tiếng trước khi lật.
2. Sau đó lần lượt chọn từng chủ đề (C#/.NET, ASP.NET Core, Dữ liệu, Kiến trúc, Phân tán, System design, Testing/DevOps, Senior) và xem chỉ số "Đã thuộc x/y". Chủ đề có tỉ lệ thuộc thấp nhất → ưu tiên 15 phút đọc lại bài học tương ứng.
3. Thẻ nào sai 2 lần liên tiếp hôm nay → chép ra giấy (mặt trước + ý chính), đọc lại trước khi ngủ và sáng hôm phỏng vấn.
4. Tối đa 45 phút. Không "cày" quá — mệt mỏi làm giảm khả năng nhớ.

### 1.2. Bản đồ chủ đề → bài cần đọc lại

| Chủ đề flashcard | Tuần | Trọng tâm hay bị hỏi |
|---|---|---|
| C#/.NET | 1 | GC, async/await, `Span<T>`, value vs reference |
| ASP.NET Core | 2 | Middleware, DI lifetime, auth, ProblemDetails |
| Dữ liệu | 3 | Index, isolation, concurrency, N+1, cache |
| Kiến trúc | 4 | Clean Architecture, aggregate, CQRS, ADR |
| Phân tán | 5 | Outbox, idempotency, retry/circuit breaker, saga |
| System design | 6 | Khung 6 bước, ước lượng, scale DB, cache |
| Testing/DevOps | 7 | Testcontainers, Docker, probe, CI/CD, OWASP |
| Senior | 8 | STAR, code review, ước lượng, nợ kỹ thuật |

## 2. Đọc lại nhật ký 8 tuần, liệt kê điểm mạnh/yếu

### 2.1. Bảng tổng hợp toàn lộ trình

| Tuần | Chủ đề | Một câu phải nói được |
|---|---|---|
| 1 | C# & .NET runtime | async giải phóng thread khi chờ I/O, không tạo thread mới |
| 2 | ASP.NET Core | Pipeline middleware theo thứ tự; captive dependency là bẫy DI |
| 3 | Dữ liệu | Index đúng thứ tự cột + optimistic concurrency + cache-aside có invalidation |
| 4 | Kiến trúc | Phụ thuộc hướng vào trong; aggregate nhỏ, một aggregate/transaction |
| 5 | Hệ phân tán | Outbox + consumer idempotent = at-least-once không mất không trùng tác dụng |
| 6 | Hiệu năng & system design | Đo trước khi tối ưu; ước lượng biến lựa chọn thành lập luận |
| 7 | Testing, DevOps, bảo mật | Build once deploy many; liveness không kiểm DB; kiểm quyền trên đối tượng |
| 8 | Kỹ năng Senior | STAR có số liệu; góp ý có nhãn mức độ; nói rõ đánh đổi |

### 2.2. Cách đọc lại nhật ký

Mở các file `docs/journal/week-1.md` … `week-8.md` (xem trang [Nhật ký](/journal/)). Với mỗi tuần, gom 3 mục: "Đã chắc", "Còn yếu", "Câu hỏi mở". Một mục "Còn yếu" ở tuần 2 mà tuần 5 đã chuyển sang "Đã chắc" là dấu hiệu tiến bộ — ghi nhận nó.

### 2.3. Ma trận điểm mạnh/yếu

Điền bảng sau (ví dụ mẫu đã điền — sửa theo bạn):

```md
## Điểm mạnh (chủ động dẫn câu chuyện về đây)
| Chủ đề | Bằng chứng | Câu chuyện/dự án dùng |
|---|---|---|
| Tối ưu dữ liệu | p95 3,2s → 280ms | STAR 4, capstone k6 |
| Hệ phân tán | Outbox + inbox trong capstone | ADR 0002 |
| CI/CD, container | Pipeline GitHub Actions + Azure DevOps template | Capstone, công ty X |

## Điểm yếu (chuẩn bị câu trả lời phòng thủ trung thực)
| Chủ đề | Mức hiện tại | Câu trả lời khi bị hỏi |
|---|---|---|
| Kubernetes vận hành sâu | Viết manifest, chưa vận hành cluster | "Em viết manifest, probe, HPA cho service; phần vận hành cluster do team platform, em đang tự học qua…" |
| Kafka | Chỉ dùng RabbitMQ | So sánh nguyên lý log-based vs queue, nói cách sẽ học nhanh |
| GC tuning | Biết lý thuyết | Nói quy trình đo bằng dotnet-counters/dotnet-trace |
```

Nguyên tắc với điểm yếu: **không giả vờ biết**, nhưng cho thấy bạn hiểu nguyên lý, biết giới hạn của mình và có cách học. "Em chưa dùng Kafka trong production, nhưng em hiểu nó khác RabbitMQ ở chỗ…" tốt hơn nhiều so với trả lời mơ hồ.

### 2.4. 10 câu hỏi tổng hợp xuyên tuần

Mỗi câu chạm nhiều tuần — đúng kiểu interviewer Senior hay hỏi. Trả lời thành tiếng ≤ 3 phút.

<details class="qa"><summary>1. Một request POST /orders đi qua những gì từ lúc vào đến lúc trả về?</summary>

Load balancer/Ingress → Kestrel → middleware (exception handler, HTTPS, routing, CORS, authentication, authorization, rate limiter) → endpoint, model binding + validation → handler (Application) → aggregate `Order` kiểm invariant (Domain) → EF Core ghi Orders + Outbox trong một transaction → trả 201 + Location. Sau đó relay publish sự kiện lên RabbitMQ, consumer idempotent xử lý. Trace OpenTelemetry nối toàn bộ. (Tuần 2, 3, 4, 5, 6.)

</details>

<details class="qa"><summary>2. API chậm dần trong giờ cao điểm — quy trình điều tra từ đầu đến cuối?</summary>

Xác định phạm vi bằng metric (p95/p99, error rate, theo endpoint) → trace tìm span chậm → giả thuyết: DB (query plan, khoá, pool), thread pool starvation (sync-over-async), GC (allocation cao), dependency ngoài (thiếu timeout) → kiểm chứng bằng `dotnet-counters`, `dotnet-trace`, Query Store → sửa → load test xác nhận → thêm alert/test để không tái diễn. (Tuần 1, 3, 6.)

</details>

<details class="qa"><summary>3. Làm sao đảm bảo không mất và không xử lý trùng một sự kiện thanh toán?</summary>

Phía phát: transactional outbox (ghi sự kiện cùng transaction với dữ liệu). Phía nhận: at-least-once nên consumer idempotent (bảng inbox unique MessageId trong cùng transaction với thay đổi, hoặc thao tác tự nhiên idempotent). Retry có backoff, dead-letter queue cho message lỗi, giám sát DLQ. API nhận lệnh thanh toán có Idempotency-Key. (Tuần 5.)

</details>

<details class="qa"><summary>4. Bạn sẽ dùng cache ở đâu trong một hệ thống thương mại điện tử và xử lý dữ liệu cũ thế nào?</summary>

CDN cho tài nguyên tĩnh/trang sản phẩm; output cache/HybridCache cho API đọc nhiều; Redis cho dữ liệu dùng chung giữa instance. Cache-aside + TTL + xoá khi ghi (qua event để không quên), chống stampede bằng khoá/single-flight. Không cache dữ liệu yêu cầu nhất quán mạnh (tồn kho lúc đặt, số dư). (Tuần 3, 6.)

</details>

<details class="qa"><summary>5. Thiết kế chiến lược test và pipeline cho một service mới.</summary>

Unit test domain, integration test với WebApplicationFactory + Testcontainers, contract test nếu có consumer, smoke test sau deploy. Pipeline: build → test → quét → build image một lần → deploy staging → duyệt → production rolling/canary, migration riêng, OIDC + Key Vault. (Tuần 7.)

</details>

<details class="qa"><summary>6. Khi nào bạn KHÔNG dùng microservices, CQRS, hoặc MediatR?</summary>

Microservices: team nhỏ, domain chưa rõ, chưa có nhu cầu deploy/scale độc lập. CQRS tách store: khi đọc/ghi không chênh lệch, chấp nhận dùng chung model. MediatR: dự án nhỏ, team thấy gián tiếp khó theo dõi, lo ngại license. Senior chọn theo vấn đề và tiêu chí, không theo trào lưu. (Tuần 4, 5.)

</details>

<details class="qa"><summary>7. Hai người cùng cập nhật một đơn hàng cùng lúc — điều gì xảy ra và bạn xử lý thế nào?</summary>

Không xử lý thì lost update. Optimistic concurrency với rowversion: người ghi sau nhận `DbUpdateConcurrencyException` → trả 409 hoặc đọc lại và thử lại tuỳ nghiệp vụ. Xung đột thường xuyên (tồn kho) → update có điều kiện nguyên tử hoặc khoá. Giữa nhiều service → thiết kế aggregate và sự kiện để tránh ghi chung. (Tuần 3, 4.)

</details>

<details class="qa"><summary>8. Hệ thống phụ thuộc một API đối tác hay chậm/lỗi. Bạn bảo vệ hệ thống thế nào?</summary>

Timeout ngắn, retry có backoff + jitter chỉ cho lỗi tạm thời và thao tác idempotent, circuit breaker để fail fast, bulkhead giới hạn đồng thời, fallback (cache, giá trị mặc định, xử lý bất đồng bộ qua queue). `AddStandardResilienceHandler` của .NET. Giám sát tỉ lệ lỗi và trạng thái breaker. (Tuần 2, 5.)

</details>

<details class="qa"><summary>9. Bạn đảm bảo bảo mật cho một API mới thế nào?</summary>

Xác thực (JWT/OIDC), phân quyền theo đối tượng (chống IDOR), validation + DTO input riêng, tham số hoá SQL, rate limiting, security headers, ProblemDetails không lộ chi tiết, không log dữ liệu nhạy cảm, secret trong Key Vault, quét dependency/image trong CI, integration test cho các trường hợp truy cập trái phép. (Tuần 2, 7.)

</details>

<details class="qa"><summary>10. Điều gì khiến bạn là một Senior chứ không chỉ là một developer giỏi?</summary>

Chịu trách nhiệm kết quả ở mức hệ thống (từ thiết kế đến vận hành), ra quyết định có đánh đổi rõ ràng và ghi lại, nâng năng lực team (review, mentor, chuẩn hoá), giao tiếp với người không chuyên kỹ thuật, quản lý rủi ro và nợ kỹ thuật. Kèm 1–2 câu chuyện STAR chứng minh — không chỉ liệt kê tính từ. (Tuần 8.)

</details>

## 3. Nghỉ ngơi và giữ đầu óc tỉnh táo

### 3.1. Vì sao nghỉ ngơi là một "task"?

Trí nhớ được củng cố trong lúc ngủ. Thiếu ngủ làm giảm rõ rệt khả năng truy xuất thông tin và tư duy linh hoạt — đúng hai thứ phỏng vấn cần nhất. Ôn "nhồi" đêm cuối thường cho kết quả tệ hơn một đêm ngủ đủ. Bạn đã học 8 tuần; một ngày nghỉ không làm mất gì.

### 3.2. Checklist ngày trước phỏng vấn

**Hậu cần**
- [ ] Xác nhận giờ, múi giờ, địa điểm/link họp, tên người phỏng vấn
- [ ] Online: thử camera, micro, chia sẻ màn hình, mạng dự phòng (4G), sạc đầy
- [ ] Mở sẵn: repo capstone, link demo, video dự phòng, IDE có project trống đã restore (cho live coding)
- [ ] Trực tiếp: đường đi, đến sớm 15 phút, giấy tờ tuỳ thân
- [ ] In/ghi sẵn: CV bản đang gửi, ghi chép công ty, danh sách câu hỏi hỏi ngược

**Nội dung (chỉ đọc lướt, ≤ 30 phút)**
- [ ] Đoạn giới thiệu bản thân 2 phút
- [ ] 6 câu chuyện STAR — chỉ đọc tiêu đề và con số kết quả
- [ ] Bài giới thiệu capstone 3 phút
- [ ] Trang giấy "thẻ sai 2 lần" từ phần 1
- [ ] Ghi chép công ty + 3–4 câu hỏi ngược

**Bản thân**
- [ ] Ngủ 7–8 tiếng; không ôn sau 21h
- [ ] Ăn nhẹ trước phỏng vấn, uống nước, hạn chế cà phê quá mức
- [ ] Vận động nhẹ 20 phút (đi bộ) để giảm căng thẳng

### 3.3. Trong buổi phỏng vấn

- **Hít thở** trước khi trả lời; xin 10 giây suy nghĩ là hoàn toàn bình thường: "Cho em vài giây sắp xếp ý."
- **Hỏi lại** khi câu hỏi mơ hồ; nhắc lại câu hỏi theo cách hiểu của bạn.
- Trả lời 4 bước, 1–2 phút, rồi dừng — để interviewer dẫn.
- Không biết → nói thật + suy luận thành tiếng.
- Một câu trả lời tệ không quyết định cả buổi — gác lại, tập trung vào câu tiếp theo.
- Live coding/system design: **nói ra suy nghĩ** liên tục.

### 3.4. Sau buổi phỏng vấn

Trong vòng 1 giờ, ghi lại khi còn nhớ:

```md
## Phỏng vấn <công ty> – vòng <n> – dd/mm
- Câu hỏi đã gặp:
- Câu trả lời tốt:
- Câu trả lời yếu → việc cần ôn:
- Điều học được về công ty/team:
- Cảm nhận: có muốn làm ở đây không? Vì sao?
```

Gửi email cảm ơn ngắn (2–3 câu) cho recruiter trong ngày, nhắc một điểm cụ thể bạn thấy thú vị trong buổi trò chuyện. Mỗi buổi phỏng vấn — đậu hay trượt — là một buổi mock interview thật: cập nhật flashcard và câu chuyện STAR từ những gì vừa học được.

## Tự kiểm tra

<details class="qa"><summary>Đêm trước phỏng vấn nên ôn gì và không nên làm gì?</summary>

Chỉ đọc lướt ≤ 30 phút những thứ đã chuẩn bị: giới thiệu bản thân, tiêu đề + số liệu STAR, bài giới thiệu capstone, danh sách thẻ hay sai, câu hỏi ngược. Không học chủ đề mới, không ôn muộn, ngủ đủ — trí nhớ được củng cố khi ngủ.

</details>

<details class="qa"><summary>Bị hỏi đúng chủ đề mình yếu, trả lời thế nào?</summary>

Trung thực về mức kinh nghiệm, trình bày phần nguyên lý bạn hiểu, liên hệ với thứ tương tự bạn đã làm, và nói cách bạn sẽ học/tiếp cận. Không bịa — câu hỏi đào sâu sẽ làm lộ và mất điểm tin cậy cho cả buổi.

</details>

<details class="qa"><summary>Vì sao nên lập ma trận điểm mạnh/yếu trước phỏng vấn?</summary>

Điểm mạnh: biết chủ động dẫn câu trả lời về đó (kèm câu chuyện, số liệu). Điểm yếu: chuẩn bị sẵn câu trả lời phòng thủ trung thực thay vì bị bất ngờ. Cả hai giúp bạn kiểm soát buổi phỏng vấn tốt hơn.

</details>

<details class="qa"><summary>Sau mỗi buổi phỏng vấn thật bạn nên làm gì?</summary>

Ghi lại câu hỏi và chất lượng câu trả lời trong vòng 1 giờ, biến câu yếu thành việc ôn cụ thể, cập nhật flashcard/STAR, gửi email cảm ơn ngắn, và tự đánh giá công ty có phù hợp với mình không.

</details>

## Nhớ nhanh

- Hôm nay: dọn flashcard hộp thấp (≤ 45 phút), lập ma trận mạnh/yếu, rồi nghỉ.
- Điểm mạnh → chủ động dẫn câu chuyện về; điểm yếu → câu trả lời trung thực + nguyên lý + cách học.
- Đêm trước: chỉ đọc lướt giới thiệu, STAR, capstone, thẻ hay sai, câu hỏi ngược; ngủ đủ.
- Trong buổi: hít thở, hỏi lại khi mơ hồ, 4 bước 1–2 phút, không biết thì nói thật + suy luận.
- Một câu tệ không quyết định cả buổi.
- Sau buổi: ghi lại trong 1 giờ, cập nhật flashcard/STAR, email cảm ơn.
- Bạn đã đi hết 8 tuần — tin vào sự chuẩn bị của mình.

[← Về Tuần 8](/weeks/week-8)
