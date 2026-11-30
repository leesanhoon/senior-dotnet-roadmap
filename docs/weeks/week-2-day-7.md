# Tuần 2 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Tổng kết tuần ASP.NET Core: gom 6 ngày thành một bức tranh "request đi từ client tới database và quay về", luyện nói các câu hỏi phỏng vấn tổng hợp, ôn flashcard chủ đề ASP.NET Core và viết nhật ký tuần. Phỏng vấn Senior về ASP.NET Core hiếm khi hỏi định nghĩa rời rạc — họ hỏi theo tình huống ("API chậm", "user thấy dữ liệu của người khác", "deploy làm rớt request"), nên hôm nay luyện cách kết nối kiến thức. Thời lượng ước tính: 90–120 phút.
:::

## Checklist hôm nay

<Task id="w2-19">Trả lời thành tiếng câu hỏi tuần 2</Task>

<Task id="w2-20">Ôn flashcard ASP.NET Core</Task>

<Task id="w2-21">Nhật ký tuần</Task>

## 1. Trả lời thành tiếng câu hỏi tuần 2

### 1.1. Bảng tóm tắt toàn tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | Hosting & Pipeline | Generic Host, Kestrel, reverse proxy + ForwardedHeaders; thứ tự middleware; Use/Run/Map; short-circuit |
| 2 | Dependency Injection | 3 vòng đời; captive dependency + ValidateScopes; scope trong BackgroundService; keyed services; options + ValidateOnStart |
| 3 | Controllers & Minimal API | Model binding, DTO chống over-posting; FluentValidation; filter MVC; route group, endpoint filter, TypedResults; IExceptionHandler + ProblemDetails |
| 4 | Bảo mật | AuthN vs AuthZ (401/403); JWT + refresh token rotation; Auth Code + PKCE, Client Credentials; policy, handler, resource-based (IDOR) |
| 5 | API production | Versioning; keyset pagination; idempotency key; ETag + rowversion; rate limit, output cache, nén; health check; graceful shutdown |
| 6 | Logging & HttpClient | Structured logging, scope, Serilog; IHttpClientFactory, socket exhaustion, DNS; retry/circuit breaker/timeout |

### 1.2. Bức tranh tổng thể: hành trình của một request

Đây là "bản đồ" để bạn tự kiểm tra: nói lần lượt từng chặng, mỗi chặng gắn với kiến thức ngày nào.

```
 Client (SPA, lấy token qua Auth Code + PKCE)                         [D4]
   │ HTTPS, Authorization: Bearer …, Idempotency-Key, If-Match        [D4, D5]
   ▼
 Reverse proxy / LB (TLS, WAF, rate limit thô, nén)                   [D1, D5]
   ▼
 Kestrel → HttpContext                                                 [D1]
   ▼ Middleware pipeline:
   ForwardedHeaders → ExceptionHandler(ProblemDetails) → Correlation id/Serilog
   → Routing → CORS → Authentication → Authorization → RateLimiter → OutputCache  [D1, D3, D4, D5, D6]
   ▼
 Endpoint (controller / Minimal API) ← DI scope cho request             [D2, D3]
   model binding → validation (filter) → handler
   ▼
 Service (scoped) → DbContext (scoped) → SQL                           [D2, Tuần 3]
              └──→ typed HttpClient + resilience → service khác          [D6]
   ▼
 Response: TypedResults / ProblemDetails, ETag, header correlation id   [D3, D5, D1]
 Song song: BackgroundService đọc Channel, health checks, graceful shutdown  [D5]
```

::: tip Bài tập 10 phút
Đóng mọi tài liệu, vẽ lại sơ đồ trên ra giấy và nói thành tiếng hành trình của request `PUT /api/v1/orders/42`. Nếu kẹt ở chặng nào, đó là chỗ cần ôn lại.
:::

### 1.3. Cách luyện nói

Giống tuần 1: mỗi câu 2 phút, nói thành tiếng, ghi âm, nghe lại, so với đáp án. Tuần này thêm khung trả lời câu hỏi **tình huống**:

1. **Làm rõ**: hỏi lại phạm vi ("bao nhiêu instance?", "có reverse proxy không?").
2. **Giả thuyết**: liệt kê 2–3 nguyên nhân khả dĩ theo thứ tự khả năng.
3. **Kiểm chứng**: công cụ/số liệu để xác nhận (log với correlation id, metrics, dump).
4. **Sửa**: giải pháp ngắn hạn và dài hạn.
5. **Phòng ngừa**: test, cảnh báo, guideline để không lặp lại.

### 1.4. Bộ câu hỏi tổng hợp

Ngoài các câu "Tự kiểm tra" của ngày 1–6 và mục câu hỏi ở [trang Tuần 2](/weeks/week-2), luyện 10 câu sau.

<details class="qa"><summary>Thiết lập pipeline middleware cho một API production. Giải thích thứ tự.</summary>

`UseForwardedHeaders` (sửa IP/scheme trước khi ai đọc) → `UseExceptionHandler` (bọc ngoài cùng, trả ProblemDetails) → `UseHsts`/`UseHttpsRedirection` → middleware correlation id/`UseSerilogRequestLogging` → `UseStaticFiles` (short-circuit) → `UseRouting` → `UseCors` → `UseAuthentication` → `UseAuthorization` → `UseRateLimiter` (partition theo user nên sau auth) → `UseOutputCache` → map endpoints + health checks. Lý do chính: exception handler chỉ bắt lỗi phía sau nó; auth cần endpoint metadata nên sau routing; authorization cần User nên sau authentication.

</details>

<details class="qa"><summary>Sau khi deploy, log thỉnh thoảng báo "A second operation was started on this context instance". Nguyên nhân và cách sửa?</summary>

DbContext bị dùng đồng thời bởi nhiều luồng. Nguyên nhân hay gặp: captive dependency (singleton/hosted service giữ DbContext hoặc service scoped chứa nó); chạy `Task.WhenAll` nhiều query trên cùng context; quên `await` (fire-and-forget) rồi chạy query tiếp; `async void`. Kiểm chứng: bật `ValidateScopes`/`ValidateOnBuild` ở mọi môi trường, review đăng ký DI. Sửa: đưa service về scoped; background service dùng `IServiceScopeFactory`/`IDbContextFactory`; mỗi task song song một context riêng.

</details>

<details class="qa"><summary>User A gọi <code>GET /api/orders/1002</code> và xem được đơn của user B. Phân tích và khắc phục.</summary>

Lỗ hổng IDOR/BOLA: endpoint chỉ kiểm "đã đăng nhập" mà không kiểm quyền trên tài nguyên. Sửa: resource-based authorization (`IAuthorizationService.AuthorizeAsync(user, order, Operations.Read)` với handler kiểm chủ sở hữu/role), hoặc lọc ngay trong query `Where(o => o.CustomerId == currentUserId)`; multi-tenant dùng global query filter theo TenantId. Cân nhắc trả 404 thay vì 403 để không lộ tồn tại. Phòng ngừa: fallback policy yêu cầu đăng nhập, test tích hợp với 2 user khác nhau, ID khó đoán (không thay thế được kiểm quyền).

</details>

<details class="qa"><summary>Mô tả cách hệ thống của bạn xác thực: SPA gọi API, API gọi một service nội bộ khác.</summary>

SPA dùng Authorization Code + PKCE với IdP (lý tưởng qua BFF để token không nằm trong trình duyệt), nhận access token ngắn hạn + refresh token có rotation. API cấu hình JWT bearer với `Authority`/`Audience`, kiểm chữ ký qua JWKS, issuer, audience, lifetime; phân quyền bằng policy + resource-based. API gọi service nội bộ bằng Client Credentials (token của chính ứng dụng, cache tới gần hết hạn) — hoặc token exchange/on-behalf-of nếu cần mang danh tính user xuống.

</details>

<details class="qa"><summary>Client mobile retry <code>POST /payments</code> khi mạng chập chờn và khách bị trừ tiền 2 lần. Thiết kế lại thế nào?</summary>

Bắt buộc header `Idempotency-Key` cho POST thanh toán; server lưu bản ghi key unique + hash body + trạng thái + response trong cùng transaction với giao dịch; key đã hoàn tất → trả lại response cũ; đang xử lý → 409; khác body → 422. Truyền key sang cổng thanh toán. Phía client: sinh key một lần cho mỗi thao tác, giữ nguyên khi retry. Phía server gọi đi: không bật retry cho POST trừ khi có idempotency key. Thêm unique constraint nghiệp vụ (mỗi đơn chỉ một giao dịch thành công).

</details>

<details class="qa"><summary>Giờ cao điểm, API gọi service đối tác bị lỗi <code>SocketException</code> và timeout hàng loạt. Điều tra và sửa?</summary>

Giả thuyết: socket exhaustion do `new HttpClient()` mỗi request (kiểm `netstat`/`ss` thấy rất nhiều TIME_WAIT); đối tác chậm khiến request treo (timeout mặc định 100s) làm cạn thread/connection; retry storm. Sửa: chuyển sang `IHttpClientFactory` với typed client; `AddStandardResilienceHandler` với attempt timeout ngắn, total timeout, retry có jitter chỉ cho thao tác idempotent, circuit breaker để fail nhanh + fallback; giới hạn đồng thời gọi ra. Theo dõi metrics resilience.

</details>

<details class="qa"><summary>Mỗi lần deploy lên Kubernetes có một ít lỗi 502 và vài job nền bị dang dở. Vì sao, xử lý ra sao?</summary>

Gỡ pod khỏi endpoints và gửi SIGTERM xảy ra song song nên LB vẫn gửi request tới pod đang tắt; job nền không tôn trọng `stoppingToken` hoặc vượt thời gian grace. Sửa: `preStop` sleep vài giây; readiness probe đúng; `HostOptions.ShutdownTimeout` + preStop < `terminationGracePeriodSeconds`; BackgroundService kiểm tra token, xử lý theo đơn vị nhỏ, dùng queue có ack để việc dở được giao lại; liveness không kiểm DB.

</details>

<details class="qa"><summary>So sánh Controllers và Minimal API. Bạn chọn gì cho service mới?</summary>

Controllers: tổ chức theo class, MVC filters, model binding phong phú, quen thuộc với team lớn, nhưng nặng hơn và không hỗ trợ Native AOT. Minimal API: nhẹ, nhanh, hỗ trợ AOT, route group + endpoint filter + TypedResults đủ cho API lớn nếu tổ chức theo feature. Service mới (microservice, vertical slice) thường chọn Minimal API; codebase có sẵn nhiều controller thì giữ nhất quán. Quan trọng là nhất quán trong một service.

</details>

<details class="qa"><summary>Cấu hình ứng dụng thế nào để an toàn và phát hiện sai sớm?</summary>

Options pattern bind từng section vào class mạnh kiểu, `ValidateDataAnnotations()`/`IValidateOptions` + `ValidateOnStart()` để app không khởi động khi cấu hình sai. Bí mật không nằm trong appsettings: user secrets khi dev, Key Vault/K8s Secret khi chạy thật, override bằng biến môi trường (`Section__Key`). Chọn `IOptions`/`IOptionsSnapshot`/`IOptionsMonitor` theo nhu cầu reload và vòng đời nơi dùng.

</details>

<details class="qa"><summary>Bạn sẽ đảm bảo khả năng truy vết (observability) cho một request đi qua 3 service thế nào?</summary>

Correlation/trace id: dùng W3C Trace Context mà ASP.NET Core và HttpClient lan truyền sẵn (`traceparent`), hoặc header `X-Correlation-ID` truyền qua `DelegatingHandler`. Structured logging (Serilog) với `Enrich.FromLogContext`, scope chứa TraceId/CorrelationId, thuộc tính đặt tên thống nhất; gửi về hệ thống log tập trung. Trả correlation id trong response và ProblemDetails để user báo lỗi kèm id. Bổ sung OpenTelemetry tracing + metrics (Tuần 7).

</details>

## 2. Ôn flashcard ASP.NET Core

### 2.1. Các bước

1. Mở trang [Flashcards](/flashcards).
2. Ở ô chọn chủ đề, chọn **ASP.NET Core**.
3. Mỗi thẻ: trả lời thành tiếng trước, sau đó bấm để lật.
4. Chấm trung thực: **✓ Nhớ rồi** chỉ khi nói đủ ý chính; còn lại **✗ Chưa nhớ** — thẻ sẽ quay lại sớm theo lịch Leitner.
5. Ôn đến khi hết thẻ cần ôn hôm nay. Sau đó chuyển chủ đề **C#/.NET** để ôn lại thẻ tuần 1 đã tới hạn.

### 2.2. Nâng cấp câu trả lời

Với mỗi thẻ đã thuộc, thêm một tầng "vì sao" hoặc "tình huống thực tế". Ví dụ:

| Thẻ | Trả lời cơ bản | Nâng cấp Senior |
|---|---|---|
| 3 vòng đời DI | Singleton, Scoped, Transient | + captive dependency, ValidateScopes, scope trong worker |
| Vì sao IHttpClientFactory | Tránh socket exhaustion, DNS | + typed client trong singleton là bẫy; PooledConnectionLifetime |
| Liveness vs Readiness | Restart vs rút khỏi LB | + không kiểm DB ở liveness vì cascading restart |
| PKCE | Chống chặn code | + vì public client không giữ secret; OAuth 2.1 bắt buộc |

Tiếp tục ôn 10 phút mỗi ngày trong các tuần sau — thẻ đã thuộc sẽ quay lại thưa dần.

## 3. Nhật ký tuần

### 3.1. Tự đánh giá

Chấm từng chủ đề theo thang ✅ Chắc / 🟡 Tạm / 🔴 Yếu như tuần 1. Riêng tuần này, thêm cột **"đã làm thực hành chưa"** — với ASP.NET Core, tự tay chạy code (middleware, policy, rate limiter) giúp nhớ lâu hơn nhiều so với đọc.

| Chủ đề | Tự chấm | Đã chạy code? |
|---|---|---|
| Thứ tự middleware | | |
| DI vòng đời + captive | | |
| Options + validate | | |
| ProblemDetails + IExceptionHandler | | |
| JWT + refresh token | | |
| OAuth2/OIDC flows | | |
| Policy + resource-based | | |
| Idempotency + ETag | | |
| Rate limit + output cache | | |
| Health check + shutdown | | |
| Serilog + scope | | |
| HttpClientFactory + resilience | | |

### 3.2. Mẫu nhật ký điền sẵn gợi ý

Tạo `docs/journal/week-2.md` theo hướng dẫn ở trang [Nhật ký](/journal/) hoặc ghi vào sổ riêng:

```md
# Nhật ký tuần 2 (dd/mm – dd/mm) – ASP.NET Core

## Đã làm
- Đọc 6 bài ngày 1–6, làm hết "Tự kiểm tra"
- Viết middleware correlation id + đo thời gian, chạy curl thấy header X-Response-Time-ms
- Dựng Minimal API có route group, endpoint filter FluentValidation, IExceptionHandler trả ProblemDetails
- Thử rate limiter token bucket theo user, thấy 429 + Retry-After

## Đã chắc (giải thích được cho người khác)
- ✅ Thứ tự middleware và vì sao
- ✅ Captive dependency, scope trong BackgroundService
- ✅ IHttpClientFactory vs new HttpClient

## Còn yếu / cần ôn lại
- 🟡 OAuth2: phân biệt rõ ID token vs access token khi nào dùng cái nào
- 🔴 Resource-based authorization — chưa tự viết handler
- 🟡 Graceful shutdown trên K8s (preStop, grace period)

## Câu hỏi mở
- Service hiện tại của mình có đang retry POST không?
- Rate limit nên đặt ở gateway hay trong app cho hệ thống của mình?

## Câu chuyện thực tế có thể kể
- Lần sự cố socket exhaustion / timeout khi gọi đối tác: triệu chứng, cách tìm, cách sửa, số liệu trước/sau

## Kế hoạch tuần sau
- Tuần 3: Dữ liệu (EF Core, SQL). Mỗi sáng 10 phút flashcard ASP.NET Core + C#/.NET
- Tự viết DocumentAuthorizationHandler vào tối thứ 3
```

### 3.3. Chuẩn bị cho tuần 3

Tuần 3 (dữ liệu) nối trực tiếp với tuần này: DbContext là scoped (Ngày 2), rowversion và concurrency (Ngày 5), pagination keyset cần index (Ngày 5), `IQueryable` (Tuần 1 Ngày 6). Nếu các mục này còn 🔴, ôn lại trước khi sang tuần mới. Đánh dấu tiến độ ở trang [Tiến độ](/progress).

## Tự kiểm tra

<details class="qa"><summary>Bạn vẽ lại được sơ đồ hành trình request và gắn mỗi chặng với kiến thức tương ứng không?</summary>

Tự vẽ trong 5 phút: proxy → Kestrel → từng middleware theo thứ tự → DI scope → endpoint (binding, validation, filter) → service/DbContext/HttpClient có resilience → response (TypedResults, ProblemDetails, ETag). Chặng nào không giải thích được "vì sao ở vị trí đó" → đọc lại bài ngày tương ứng.

</details>

<details class="qa"><summary>Ba chủ đề nào của tuần 2 hay bị hỏi sâu nhất?</summary>

DI (vòng đời, captive dependency, background service), bảo mật (JWT/refresh token, OAuth2 + PKCE, phân quyền theo tài nguyên), và độ tin cậy khi gọi ra ngoài (HttpClientFactory, retry/circuit breaker/timeout, idempotency). Ba chủ đề này phải đạt ✅ trước buổi phỏng vấn.

</details>

<details class="qa"><summary>Bạn có câu chuyện thực tế nào về ASP.NET Core để kể theo khung STAR chưa?</summary>

Gợi ý: một sự cố production (timeout, memory, lỗi phân quyền) bạn đã điều tra; một lần cải thiện API (thêm ProblemDetails thống nhất, rate limit, cache làm giảm latency/tải); một lần sửa lỗi DI/DbContext. Viết theo Tình huống – Nhiệm vụ – Hành động – Kết quả, có số liệu. Nếu chưa có, lấy từ bài thực hành tuần này.

</details>

<details class="qa"><summary>Nếu interviewer hỏi "Bạn sẽ review một PR API mới thế nào?", bạn kiểm những gì?</summary>

Danh sách nhanh: DTO input (không bind entity), validation, phân quyền theo tài nguyên, xử lý lỗi qua ProblemDetails, CancellationToken truyền xuống, không sync-over-async, vòng đời DI đúng, query có phân trang/projection, idempotency cho POST quan trọng, HttpClient qua factory + resilience, log có cấu trúc không lộ dữ liệu nhạy cảm, test tích hợp, tương thích ngược (versioning).

</details>

## Nhớ nhanh

- Nắm "hành trình request": proxy → Kestrel → middleware (thứ tự!) → DI scope → endpoint → service → response.
- Trả lời tình huống theo khung: làm rõ → giả thuyết → kiểm chứng → sửa → phòng ngừa.
- Ba trụ cột hay bị hỏi sâu: DI, bảo mật, gọi ra ngoài an toàn.
- Flashcard: chọn chủ đề ASP.NET Core, trả lời trước khi lật, nâng cấp câu trả lời bằng "vì sao" + tình huống.
- Nhật ký: chấm ✅/🟡/🔴 + cột "đã chạy code", ghi câu chuyện thực tế, chuẩn bị nối sang Tuần 3 (dữ liệu).

[← Về Tuần 2](/weeks/week-2)
