# Tuần 2 – ASP.NET Core

::: tip Mục tiêu tuần
Nắm vững pipeline xử lý request, DI, cấu hình, bảo mật API — đây là phần bị hỏi sâu nhất ở vị trí Senior backend.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – Hosting & Pipeline

👉 [**Vào học bài Ngày 1**](/weeks/week-2-day-1)


<Task id="w2-1">Đọc: <code>WebApplication</code>, Generic Host, Kestrel, reverse proxy</Task>

<Task id="w2-2">Middleware pipeline: thứ tự, <code>Use</code>/<code>Run</code>/<code>Map</code>, short-circuit</Task>

<Task id="w2-3">Tự viết 1 middleware đo thời gian request + correlation id</Task>


### Ngày 2 – Dependency Injection

👉 [**Vào học bài Ngày 2**](/weeks/week-2-day-2)


<Task id="w2-4">Vòng đời Singleton/Scoped/Transient, captive dependency</Task>

<Task id="w2-5"><code>IServiceScopeFactory</code> trong background service, keyed services (.NET 8)</Task>

<Task id="w2-6">Options pattern: <code>IOptions</code>, <code>IOptionsSnapshot</code>, <code>IOptionsMonitor</code>, validate options</Task>


### Ngày 3 – Controllers & Minimal API

👉 [**Vào học bài Ngày 3**](/weeks/week-2-day-3)


<Task id="w2-7">Model binding, validation, FluentValidation, filters (action/exception/result)</Task>

<Task id="w2-8">Minimal API: endpoint filters, route groups, <code>TypedResults</code></Task>

<Task id="w2-9">Xử lý lỗi tập trung: <code>IExceptionHandler</code>, ProblemDetails (RFC 7807)</Task>


### Ngày 4 – Bảo mật

👉 [**Vào học bài Ngày 4**](/weeks/week-2-day-4)


<Task id="w2-10">Authentication vs Authorization; JWT bearer, refresh token</Task>

<Task id="w2-11">OAuth2 / OpenID Connect flows (Authorization Code + PKCE, Client Credentials)</Task>

<Task id="w2-12">Policy-based authorization, requirement/handler, resource-based auth</Task>


### Ngày 5 – API chất lượng production

👉 [**Vào học bài Ngày 5**](/weeks/week-2-day-5)


<Task id="w2-13">Versioning, pagination, idempotency key, ETag/concurrency</Task>

<Task id="w2-14">Rate limiting middleware, output caching, response compression</Task>

<Task id="w2-15">Health checks, graceful shutdown, <code>IHostedService</code>/<code>BackgroundService</code></Task>


### Ngày 6 – Logging & HttpClient

👉 [**Vào học bài Ngày 6**](/weeks/week-2-day-6)


<Task id="w2-16">Structured logging với Serilog, log level, scope</Task>

<Task id="w2-17"><code>IHttpClientFactory</code>, typed client, vấn đề socket exhaustion & DNS</Task>

<Task id="w2-18">Resilience: <code>Microsoft.Extensions.Http.Resilience</code> (retry, circuit breaker, timeout)</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-2-day-7)


<Task id="w2-19">Trả lời thành tiếng câu hỏi tuần 2</Task>

<Task id="w2-20">Ôn flashcard ASP.NET Core</Task>

<Task id="w2-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### Middleware pipeline
Request đi qua chuỗi middleware theo **thứ tự đăng ký**, response đi ngược lại. Thứ tự khuyến nghị:

```csharp
app.UseExceptionHandler();
app.UseHsts();
app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapControllers();
```
Sai thứ tự (vd `UseAuthorization` trước `UseAuthentication`) → user luôn là anonymous.

### Vòng đời DI
- **Singleton**: 1 instance cho cả app — phải thread-safe.
- **Scoped**: 1 instance/request (`DbContext` là scoped).
- **Transient**: tạo mới mỗi lần resolve.
- **Captive dependency**: singleton giữ scoped → scoped bị "kẹt" sống mãi (DbContext dùng chung giữa các request → lỗi concurrency). Bật `ValidateScopes` ở môi trường dev để phát hiện.
- Trong `BackgroundService` (singleton) cần `IServiceScopeFactory.CreateScope()` để lấy scoped service.

### Options pattern
- `IOptions<T>`: đọc 1 lần (singleton).
- `IOptionsSnapshot<T>`: đọc lại mỗi request (scoped).
- `IOptionsMonitor<T>`: nhận thay đổi realtime + `OnChange` (singleton).
- `ValidateDataAnnotations().ValidateOnStart()` để app fail sớm khi cấu hình sai.

### HttpClient
`new HttpClient()` mỗi lần → **socket exhaustion** (TIME_WAIT). Một `HttpClient` static → không nhận thay đổi DNS. Giải pháp: `IHttpClientFactory` (tái sử dụng handler, xoay vòng theo `HandlerLifetime`) hoặc `SocketsHttpHandler` với `PooledConnectionLifetime`.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Middleware khác Filter thế nào? Khi nào dùng cái nào?</summary>

Middleware chạy cho **mọi request** ở tầng HTTP, không biết action/model. Filter chạy **bên trong MVC/endpoint**, có context của action, model binding, kết quả. Dùng middleware cho việc chung (logging, correlation id, exception toàn cục); dùng filter khi cần thông tin action (validate model, audit theo action, transform kết quả).

</details>

<details class="qa"><summary>Captive dependency là gì? Hậu quả và cách phát hiện?</summary>

Service có vòng đời dài (singleton) phụ thuộc service vòng đời ngắn (scoped/transient) → service ngắn bị giữ sống như singleton. Ví dụ singleton giữ `DbContext` → nhiều request dùng chung 1 DbContext không thread-safe → exception, dữ liệu sai, rò bộ nhớ. Phát hiện: `ValidateScopes = true` (mặc định bật ở Development). Sửa: inject `IServiceScopeFactory` và tạo scope khi cần.

</details>

<details class="qa"><summary>Authentication và Authorization khác nhau thế nào? Mô tả luồng JWT.</summary>

Authentication = *bạn là ai*; Authorization = *bạn được làm gì*. JWT: client đăng nhập → server ký token (header.payload.signature) chứa claims, có `exp` ngắn → client gửi `Authorization: Bearer` → middleware kiểm chữ ký, issuer, audience, hạn → tạo `ClaimsPrincipal`. Refresh token sống lâu, lưu an toàn, **xoay vòng** (rotation) và thu hồi được. Nhược điểm JWT: khó thu hồi trước hạn → giữ access token ngắn hoặc dùng blacklist/reference token.

</details>

<details class="qa"><summary>Giải thích OAuth2 Authorization Code + PKCE.</summary>

Dùng cho SPA/mobile (public client không giữ được secret). Client tạo `code_verifier` ngẫu nhiên, gửi `code_challenge = SHA256(verifier)` khi chuyển hướng tới Authorization Server. Người dùng đăng nhập → nhận `code` → client đổi `code` + `code_verifier` lấy token. Kẻ chặn được `code` cũng không đổi được token vì thiếu verifier. OIDC bổ sung `id_token` để biết danh tính người dùng.

</details>

<details class="qa"><summary>Làm sao để API idempotent khi client retry POST tạo đơn hàng?</summary>

Client gửi header `Idempotency-Key` (UUID). Server lưu key + kết quả (DB/Redis, có TTL) trong cùng transaction với thao tác. Request trùng key → trả lại kết quả cũ thay vì tạo mới; request trùng key đang xử lý → 409. Kết hợp unique constraint ở DB để chặn race condition.

</details>

<details class="qa"><summary><code>IOptions</code>, <code>IOptionsSnapshot</code>, <code>IOptionsMonitor</code> khác nhau ra sao?</summary>

`IOptions`: singleton, đọc 1 lần khi khởi động. `IOptionsSnapshot`: scoped, đọc lại mỗi request, hỗ trợ named options — không inject được vào singleton. `IOptionsMonitor`: singleton, luôn có giá trị mới nhất và có `OnChange`, dùng được trong singleton/background service.

</details>

<details class="qa"><summary>Vì sao không nên <code>new HttpClient()</code> mỗi request?</summary>

Mỗi instance mở connection mới, khi dispose socket vẫn ở trạng thái TIME_WAIT vài phút → tải cao sẽ hết port (socket exhaustion). Ngược lại dùng 1 static instance mãi thì không cập nhật DNS. Dùng `IHttpClientFactory` (pool handler, xoay vòng) hoặc static client với `PooledConnectionLifetime`.

</details>

<details class="qa"><summary>Xử lý graceful shutdown trong ASP.NET Core thế nào?</summary>

Khi nhận SIGTERM, host ngừng nhận request mới, chờ request đang chạy trong `ShutdownTimeout` (mặc định 30s), rồi gọi `StopAsync` của hosted services. Trong `BackgroundService` phải tôn trọng `stoppingToken`. Trên Kubernetes cần cấu hình `terminationGracePeriodSeconds` và readiness probe trả về không sẵn sàng để load balancer rút traffic trước.

</details>

## Bài thực hành

1. Dựng **Minimal API** quản lý "Task" có: route group, validation (FluentValidation), ProblemDetails, versioning `/v1`.
2. Thêm **JWT auth** + policy `CanEditTask` (chỉ owner hoặc role Admin) bằng resource-based authorization.
3. Thêm **rate limiting** (fixed window theo user), **health check** (`/health/live`, `/health/ready` kiểm DB) và middleware correlation id ghi vào log Serilog.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [ASP.NET Core Middleware](https://learn.microsoft.com/aspnet/core/fundamentals/middleware/)
- [Dependency injection guidelines](https://learn.microsoft.com/dotnet/core/extensions/dependency-injection-guidelines)
- [Andrew Lock – blog .NET Escapades](https://andrewlock.net/)
- [OAuth 2.0 Simplified](https://www.oauth.com/)
