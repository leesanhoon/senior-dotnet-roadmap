# Tuần 2 · Ngày 6 – Logging & HttpClient

::: info Hôm nay học gì
Khi production gặp sự cố lúc 2 giờ sáng, log là thứ duy nhất bạn có. Và khi service của bạn gọi service khác, mạng sẽ lỗi — vấn đề chỉ là khi nào. Bài này dạy structured logging với Serilog (log level, scope, enricher), cách dùng `HttpClient` đúng (vì sao `IHttpClientFactory`, socket exhaustion, DNS), và xây khả năng chống chịu lỗi với `Microsoft.Extensions.Http.Resilience` (retry, circuit breaker, timeout). Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w2-16">Structured logging với Serilog, log level, scope</Task>

<Task id="w2-17"><code>IHttpClientFactory</code>, typed client, vấn đề socket exhaustion & DNS</Task>

<Task id="w2-18">Resilience: <code>Microsoft.Extensions.Http.Resilience</code> (retry, circuit breaker, timeout)</Task>

## 1. Structured logging với Serilog, log level, scope

### 1.1. Structured logging là gì

Log dạng văn bản thuần:

```
2026-11-30 10:15:02 Order 1234 paid 250000 by user 77 in 340ms
```

Muốn tìm "mọi đơn thanh toán trên 1 triệu của user 77" bạn phải viết regex trên hàng GB text. **Structured logging** ghi log dưới dạng **sự kiện có thuộc tính**:

```json
{
  "@t": "2026-11-30T03:15:02.123Z",
  "@mt": "Order {OrderId} paid {Amount} by user {UserId} in {ElapsedMs}ms",
  "@l": "Information",
  "OrderId": 1234, "Amount": 250000, "UserId": 77, "ElapsedMs": 340,
  "CorrelationId": "abc123", "Application": "orders-api"
}
```

Hệ thống log (Seq, Elasticsearch/Kibana, Grafana Loki, Azure Application Insights, Datadog) lưu và truy vấn theo thuộc tính: `Amount > 1000000 and UserId = 77`. Chuỗi `@mt` (message template) giữ nguyên → nhóm được mọi log cùng loại.

Quy tắc vàng khi viết log trong .NET — **dùng message template, KHÔNG dùng string interpolation**:

```csharp
// SAI: mất cấu trúc (chỉ còn chuỗi), tạo chuỗi kể cả khi level bị tắt
logger.LogInformation($"Order {orderId} paid {amount}");

// ĐÚNG: OrderId, Amount là thuộc tính riêng; không format nếu level bị tắt
logger.LogInformation("Order {OrderId} paid {Amount}", orderId, amount);
```

Tên placeholder là **tên thuộc tính** (khớp theo vị trí, không theo tên biến), nên đặt PascalCase thống nhất toàn hệ thống (`OrderId` ở mọi service để truy vấn xuyên service).

### 1.2. Log level

| Level | Dùng cho | Production |
|---|---|---|
| Trace | Chi tiết cực nhỏ, có thể chứa dữ liệu nhạy cảm | Tắt |
| Debug | Thông tin để debug | Tắt (bật tạm khi điều tra) |
| Information | Luồng nghiệp vụ chính (đơn tạo, user đăng nhập) | Bật |
| Warning | Bất thường nhưng vẫn chạy (retry, chậm) | Bật |
| Error | Lỗi làm thất bại một thao tác | Bật + cảnh báo |
| Critical | Lỗi làm sập app/mất dữ liệu | Bật + gọi người trực |

Cấu hình level theo namespace (giảm ồn từ framework):

```json
{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.AspNetCore": "Warning",
      "Microsoft.EntityFrameworkCore.Database.Command": "Warning"
    }
  }
}
```

Hiệu năng: log ở hot path vẫn tốn (tạo mảng tham số, boxing value type). Dùng **`[LoggerMessage]` source generator** (Tuần 1 Ngày 6) — kiểm tra `IsEnabled` sẵn, không boxing, không cấp phát:

```csharp
public static partial class OrderLog
{
    [LoggerMessage(EventId = 1001, Level = LogLevel.Information,
                   Message = "Order {OrderId} paid {Amount} by user {UserId}")]
    public static partial void OrderPaid(this ILogger logger, int orderId, decimal amount, int userId);
}
// dùng: logger.OrderPaid(1234, 250000m, 77);
```

### 1.3. Log scope

**Scope** gắn thuộc tính chung cho **mọi log** phát ra trong một khối code (bất đồng bộ cũng được — scope đi theo `AsyncLocal`). Dùng cho correlation id, order id đang xử lý, tenant id.

```csharp
public async Task ProcessOrderAsync(int orderId, CancellationToken ct)
{
    using (_logger.BeginScope(new Dictionary<string, object>
    {
        ["OrderId"] = orderId,
        ["Operation"] = "ProcessOrder"
    }))
    {
        _logger.LogInformation("Bắt đầu xử lý");           // có OrderId, Operation
        await _inventory.ReserveAsync(orderId, ct);         // log bên trong service này cũng có OrderId
        _logger.LogInformation("Đã giữ hàng");
    }
}
```

ASP.NET Core tự tạo scope cho mỗi request với `RequestId`, `RequestPath`, `TraceId`, `SpanId` (khi bật `IncludeScopes`/dùng Serilog).

### 1.4. Serilog

`Microsoft.Extensions.Logging` (MEL) là abstraction; Serilog là thư viện logging có hệ sinh thái **sink** (đích ghi) và **enricher** (thêm thuộc tính) phong phú, cấu hình mạnh. Code vẫn dùng `ILogger<T>` của MEL — Serilog đứng phía sau làm provider.

```bash
dotnet add package Serilog.AspNetCore
dotnet add package Serilog.Sinks.Seq            # tuỳ chọn: gửi tới Seq
dotnet add package Serilog.Enrichers.Environment
```

```csharp
// Program.cs
using Serilog;
using Serilog.Events;

// Logger "bootstrap": bắt được lỗi xảy ra ngay lúc khởi động (trước khi đọc config)
Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateBootstrapLogger();

try
{
    var builder = WebApplication.CreateBuilder(args);

    builder.Services.AddSerilog((services, lc) => lc
        .ReadFrom.Configuration(builder.Configuration)       // level, sink từ appsettings
        .ReadFrom.Services(services)
        .Enrich.FromLogContext()                             // lấy thuộc tính từ scope/LogContext
        .Enrich.WithMachineName()
        .Enrich.WithProperty("Application", "orders-api")
        .MinimumLevel.Override("Microsoft.AspNetCore", LogEventLevel.Warning)
        .WriteTo.Console(new Serilog.Formatting.Compact.CompactJsonFormatter()) // JSON cho container
        .WriteTo.Seq("http://seq:5341"));

    var app = builder.Build();

    // Thay hàng loạt log mặc định của ASP.NET Core bằng MỘT dòng tóm tắt mỗi request
    app.UseSerilogRequestLogging(o =>
    {
        o.MessageTemplate = "HTTP {RequestMethod} {RequestPath} → {StatusCode} trong {Elapsed:0} ms";
        o.EnrichDiagnosticContext = (diag, http) =>
        {
            diag.Set("UserId", http.User.FindFirst("sub")?.Value ?? "anonymous");
            diag.Set("ClientIp", http.Connection.RemoteIpAddress?.ToString());
        };
    });

    app.MapGet("/orders/{id:int}", (int id, ILogger<Program> logger) =>
    {
        logger.LogInformation("Đọc đơn {OrderId}", id);
        return Results.Ok(new { id });
    });

    app.Run();
}
catch (Exception ex)
{
    Log.Fatal(ex, "Ứng dụng dừng do lỗi khởi động");
}
finally
{
    Log.CloseAndFlush();   // đẩy hết log còn trong buffer trước khi thoát
}
```

Cấu hình qua `appsettings.json` (đổi level không cần build lại):

```json
{
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": { "Microsoft": "Warning", "System": "Warning" }
    }
  }
}
```

### 1.5. Lỗi thường gặp

- **Log dữ liệu nhạy cảm**: mật khẩu, token, số thẻ, CCCD → vi phạm bảo mật/pháp lý. Dùng destructuring policy hoặc chỉ log id. Cẩn thận `{@Request}` (dấu `@` = destructure toàn bộ object).
- **Log quá nhiều**: Information cho từng vòng lặp → chi phí lưu trữ khổng lồ, nhiễu. Log ở biên quan trọng.
- **Log rồi ném lại** (`catch { log; throw; }`) ở mọi tầng → một lỗi xuất hiện 5 lần. Chỉ log ở nơi **xử lý** exception (thường là handler toàn cục).
- Sink đồng bộ chậm (ghi file/HTTP) làm chậm request → dùng sink bất đồng bộ/batch (Seq, `Serilog.Sinks.Async`).
- Chuẩn hiện đại: kết hợp với **OpenTelemetry** để log, trace, metrics cùng `TraceId` (Tuần 7).

## 2. `IHttpClientFactory`, typed client, socket exhaustion & DNS

### 2.1. Hai cái bẫy của `HttpClient`

`HttpClient` implement `IDisposable`, nên phản xạ tự nhiên là:

```csharp
// BẪY 1: tạo mới mỗi request
public async Task<string> GetRateAsync()
{
    using var client = new HttpClient();             // mỗi lần một connection pool mới
    return await client.GetStringAsync("https://api.rates.vn/usd");
}
```

Mỗi `HttpClient` (thực ra là `HttpClientHandler`/`SocketsHttpHandler` bên trong) có connection pool riêng. Dispose đóng socket, nhưng TCP giữ socket ở trạng thái **TIME_WAIT** khoảng 1–4 phút. Dưới tải (hàng trăm request/giây), số socket TIME_WAIT tích tụ tới mức **hết ephemeral port** → `SocketException: Only one usage of each socket address...` / "Address already in use". Đó là **socket exhaustion**. Ngoài ra mỗi lần còn tốn bắt tay TCP + TLS mới → chậm.

```csharp
// BẪY 2: một static instance dùng mãi
private static readonly HttpClient Client = new();
```

Giải quyết socket exhaustion, nhưng connection được giữ **mãi mãi** → không bao giờ phân giải DNS lại. Khi bên kia đổi IP (blue-green deploy, failover, DNS load balancing, Kubernetes Service đổi), client tiếp tục gọi IP cũ → lỗi hoặc dồn tải vào một node.

### 2.2. Hai cách giải quyết đúng

**Cách 1 – `SocketsHttpHandler` với `PooledConnectionLifetime`** (.NET Core 2.1+): một instance dùng chung, nhưng connection được xoay vòng định kỳ → DNS được phân giải lại.

```csharp
private static readonly HttpClient Client = new(new SocketsHttpHandler
{
    PooledConnectionLifetime = TimeSpan.FromMinutes(2),     // đóng connection sau 2 phút → DNS mới
    PooledConnectionIdleTimeout = TimeSpan.FromMinutes(1)
});
```

Phù hợp console app, thư viện không dùng DI.

**Cách 2 – `IHttpClientFactory`** (khuyến nghị trong ASP.NET Core): factory quản lý **pool các handler**; mỗi lần `CreateClient` tạo `HttpClient` mới (rẻ) nhưng dùng lại handler. Handler được xoay vòng theo `HandlerLifetime` (mặc định 2 phút) → DNS được cập nhật; handler cũ được dispose khi không còn ai dùng. Ngoài ra factory tích hợp DI, logging, cấu hình tập trung, và **pipeline `DelegatingHandler`** (gắn token, correlation id, resilience).

| Cách | Socket exhaustion | DNS cập nhật | DI/pipeline |
|---|---|---|---|
| `new HttpClient()` mỗi lần | ❌ | ✅ | ❌ |
| Static mãi mãi | ✅ | ❌ | ❌ |
| Static + `PooledConnectionLifetime` | ✅ | ✅ | ❌ |
| `IHttpClientFactory` | ✅ | ✅ | ✅ |

### 2.3. Ba kiểu dùng `IHttpClientFactory`

```csharp
// 1) Basic
builder.Services.AddHttpClient();
public class RateService(IHttpClientFactory factory)
{
    public Task<string> GetAsync() => factory.CreateClient().GetStringAsync("https://api.rates.vn/usd");
}

// 2) Named client: cấu hình theo tên
builder.Services.AddHttpClient("github", c =>
{
    c.BaseAddress = new Uri("https://api.github.com/");
    c.DefaultRequestHeaders.UserAgent.ParseAdd("my-app/1.0");
});
// var client = factory.CreateClient("github");

// 3) Typed client (khuyến nghị): một class bọc API bên ngoài, mạnh kiểu, dễ test
public sealed class PaymentApiClient(HttpClient http)    // HttpClient được factory inject sẵn cấu hình
{
    public async Task<PaymentResult?> ChargeAsync(ChargeRequest req, CancellationToken ct)
    {
        using var response = await http.PostAsJsonAsync("v1/charges", req, ct);
        if (response.StatusCode == System.Net.HttpStatusCode.UnprocessableEntity) return null;
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<PaymentResult>(ct);
    }
}
public record ChargeRequest(string OrderId, decimal Amount);
public record PaymentResult(string Id, string Status);

builder.Services.AddHttpClient<PaymentApiClient>(c =>
{
    c.BaseAddress = new Uri(builder.Configuration["Payment:BaseUrl"]!);
    c.Timeout = TimeSpan.FromSeconds(30);        // timeout tổng (bao cả retry nếu có resilience)
})
.AddHttpMessageHandler<CorrelationIdHandler>()     // pipeline handler
.SetHandlerLifetime(TimeSpan.FromMinutes(5));

// DelegatingHandler: middleware phía client — truyền correlation id sang service khác
public sealed class CorrelationIdHandler(IHttpContextAccessor accessor) : DelegatingHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var id = accessor.HttpContext?.TraceIdentifier;
        if (id is not null) request.Headers.TryAddWithoutValidation("X-Correlation-ID", id);
        return base.SendAsync(request, ct);
    }
}
builder.Services.AddHttpContextAccessor();
builder.Services.AddTransient<CorrelationIdHandler>();
```

::: danger Bẫy typed client trong singleton
Typed client được đăng ký **transient**. Inject nó vào một **singleton** → `HttpClient` (và handler bên trong) bị giữ mãi → mất cơ chế xoay vòng, quay lại bẫy DNS. Trong singleton, inject `IHttpClientFactory` và gọi `CreateClient` mỗi lần dùng, hoặc cấu hình `SocketsHttpHandler.PooledConnectionLifetime` cho primary handler.
:::

Lưu ý khác: luôn dispose `HttpResponseMessage` (dùng `using`) để trả connection về pool; dùng `HttpCompletionOption.ResponseHeadersRead` khi tải nội dung lớn để stream thay vì buffer toàn bộ.

## 3. Resilience: `Microsoft.Extensions.Http.Resilience`

### 3.1. Vì sao cần resilience

Trong hệ thống phân tán, lỗi tạm thời (transient) là chuyện thường: mạng chập chờn, pod đang restart, bên kia quá tải trả 503, 429. Không xử lý → request của người dùng fail vô lý. Xử lý sai (retry ngay lập tức, vô hạn) → **retry storm** đánh sập luôn service đang yếu.

`Microsoft.Extensions.Http.Resilience` (.NET 8) xây trên **Polly v8**, tích hợp với `IHttpClientFactory`, cung cấp các "strategy":

| Strategy | Làm gì |
|---|---|
| Retry | Thử lại lỗi tạm thời với backoff + jitter |
| Circuit breaker | Ngắt mạch khi tỉ lệ lỗi cao, fail nhanh |
| Timeout | Giới hạn thời gian mỗi lần thử / tổng |
| Rate limiter | Giới hạn request gửi đi |
| Hedging | Gửi request song song tới endpoint dự phòng |

### 3.2. Standard resilience handler – một dòng

```bash
dotnet add package Microsoft.Extensions.Http.Resilience
```

```csharp
builder.Services.AddHttpClient<PaymentApiClient>(c => c.BaseAddress = new Uri("https://pay.example.com/"))
    .AddStandardResilienceHandler();
```

`AddStandardResilienceHandler` dựng sẵn pipeline 5 lớp theo thứ tự (ngoài vào trong):

```
 Request ─▶ [1. Rate limiter (concurrency 1000)]
         ─▶ [2. Total timeout 30s]               ← giới hạn TỔNG kể cả mọi lần retry
         ─▶ [3. Retry: 3 lần, exponential backoff + jitter, lỗi 5xx/408/429/HttpRequestException]
         ─▶ [4. Circuit breaker: tỉ lệ lỗi ≥ 10% trong 30s (tối thiểu 100 request) → mở 5s]
         ─▶ [5. Attempt timeout 10s]             ← giới hạn MỖI lần thử
         ─▶ HttpClient handler ─▶ mạng
```

Tuỳ chỉnh:

```csharp
builder.Services.AddHttpClient<PaymentApiClient>(c => c.BaseAddress = new Uri("https://pay.example.com/"))
    .AddStandardResilienceHandler(o =>
    {
        o.Retry.MaxRetryAttempts = 2;
        o.Retry.Delay = TimeSpan.FromMilliseconds(300);
        o.Retry.BackoffType = Polly.DelayBackoffType.Exponential;
        o.Retry.UseJitter = true;
        // KHÔNG retry POST không idempotent (tránh trừ tiền 2 lần)
        o.Retry.DisableForUnsafeHttpMethods();   // .NET 8.x: chỉ retry GET/HEAD/OPTIONS/PUT/DELETE...

        o.AttemptTimeout.Timeout = TimeSpan.FromSeconds(3);
        o.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(15);

        o.CircuitBreaker.FailureRatio = 0.5;
        o.CircuitBreaker.MinimumThroughput = 20;
        o.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30); // phải ≥ 2 × AttemptTimeout
        o.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(15);
    });
```

### 3.3. Từng strategy, hiểu tận gốc

**Retry với exponential backoff + jitter**: chờ 300ms, 600ms, 1.2s… (tăng theo cấp số nhân) để bên kia có thời gian hồi phục; **jitter** (ngẫu nhiên hoá) tránh hàng nghìn client retry **cùng một thời điểm** (thundering herd). Chỉ retry lỗi **tạm thời** (5xx, 408, 429, lỗi mạng) — không retry 400/401/404 (retry cũng vô ích). Tôn trọng header `Retry-After` của 429/503 (standard handler làm sẵn). Chỉ retry thao tác **idempotent**, hoặc POST có idempotency key (Ngày 5).

**Circuit breaker**: giống cầu dao điện.

```
           tỉ lệ lỗi vượt ngưỡng
 CLOSED ───────────────────────────▶ OPEN  (mọi request fail NGAY: BrokenCircuitException)
   ▲                                   │ sau BreakDuration
   │ request thử thành công            ▼
   └──────────────────────────── HALF-OPEN (cho vài request thử)
                 request thử thất bại ──▶ quay lại OPEN
```

Tác dụng: khi dịch vụ phía sau đã chết, ngừng gửi request vô ích (không tốn thread/socket chờ timeout, không đè thêm lên bên kia khi họ đang hồi phục), fail nhanh để caller có thể **fallback** (trả dữ liệu cache, giá trị mặc định, thông báo "thử lại sau").

**Timeout**: mặc định `HttpClient.Timeout` là 100 giây — quá dài cho API. Không có timeout, một dependency chậm làm mọi request treo, giữ connection và thread → lỗi lan dây chuyền (cascading failure). Hai tầng: attempt timeout (mỗi lần thử) và total timeout (tổng).

### 3.4. Pipeline tự xây và dùng ngoài HttpClient

Khi cần kiểm soát hoàn toàn hoặc bảo vệ code không phải HTTP (gọi DB, SDK của bên thứ ba), dùng Polly trực tiếp qua `AddResiliencePipeline`:

```csharp
using Polly;
using Polly.Retry;

builder.Services.AddResiliencePipeline("redis-read", pipeline =>
{
    pipeline
        .AddTimeout(TimeSpan.FromMilliseconds(500))
        .AddRetry(new RetryStrategyOptions
        {
            MaxRetryAttempts = 2,
            Delay = TimeSpan.FromMilliseconds(50),
            BackoffType = DelayBackoffType.Exponential,
            UseJitter = true,
            ShouldHandle = new PredicateBuilder().Handle<StackExchange.Redis.RedisConnectionException>()
        });
});

public sealed class CachedPriceReader(
    Polly.Registry.ResiliencePipelineProvider<string> pipelines,
    StackExchange.Redis.IConnectionMultiplexer redis)
{
    private readonly ResiliencePipeline _pipeline = pipelines.GetPipeline("redis-read");

    public async Task<string?> GetAsync(string key, CancellationToken ct) =>
        await _pipeline.ExecuteAsync(async token =>
            (string?)await redis.GetDatabase().StringGetAsync(key), ct);
}
```

### 3.5. Lỗi thường gặp

- **Retry lồng nhiều tầng**: gateway retry 3 lần × service A retry 3 × service B retry 3 = 27 request tới DB cho một click. Chỉ retry ở **một** tầng (thường gần nơi lỗi nhất) và có total timeout.
- **Retry POST không idempotent** → trùng giao dịch.
- Timeout của `HttpClient.Timeout` nhỏ hơn total timeout của pipeline → `HttpClient` cắt trước, retry vô nghĩa. Với resilience handler, để `HttpClient.Timeout` lớn hơn total timeout (hoặc `Timeout.InfiniteTimeSpan`).
- Circuit breaker dùng chung cho mọi endpoint của một host trong khi chỉ một endpoint hỏng → chặn oan; standard handler có thể cấu hình chọn pipeline theo authority/endpoint (`SelectPipelineByAuthority`).
- Không log/metric khi retry/ngắt mạch → không biết hệ thống đang "lặng lẽ" xuống cấp. Resilience tích hợp sẵn telemetry (metrics + log) — hãy nối vào dashboard.

## Tự kiểm tra

<details class="qa"><summary>Vì sao dùng message template thay vì string interpolation khi log?</summary>

Template giữ thuộc tính có cấu trúc (`OrderId`, `Amount`) để truy vấn/lọc/nhóm trong hệ thống log; interpolation biến tất cả thành chuỗi phẳng. Template còn không format chuỗi khi level bị tắt, còn interpolation luôn tạo chuỗi. Hot path dùng `[LoggerMessage]` source generator để tránh boxing/cấp phát.

</details>

<details class="qa"><summary>Log scope là gì? Ví dụ dùng.</summary>

Scope gắn thuộc tính chung cho mọi log trong một khối code, kể cả qua await (dựa trên AsyncLocal). Ví dụ `BeginScope` với `OrderId` khi xử lý đơn để mọi log của repository/service con đều có OrderId; middleware tạo scope `CorrelationId` cho cả request. Serilog cần `Enrich.FromLogContext()`.

</details>

<details class="qa"><summary>Socket exhaustion là gì? Static <code>HttpClient</code> có vấn đề gì?</summary>

Tạo/dispose `HttpClient` liên tục → mỗi lần mở connection mới, socket đóng nằm ở TIME_WAIT vài phút → dưới tải hết ephemeral port, lỗi kết nối. Static dùng mãi giải quyết điều đó nhưng connection sống vĩnh viễn nên không phân giải DNS lại khi IP đích đổi. Giải pháp: `IHttpClientFactory` (xoay vòng handler theo HandlerLifetime) hoặc static với `SocketsHttpHandler.PooledConnectionLifetime`.

</details>

<details class="qa"><summary>Typed client là gì? Bẫy khi inject vào singleton?</summary>

Class bọc API bên ngoài, nhận `HttpClient` đã cấu hình qua constructor, đăng ký bằng `AddHttpClient<T>()` — mạnh kiểu, gom logic gọi API một chỗ, dễ mock. Nó là transient; inject vào singleton thì `HttpClient`/handler bị giữ mãi, mất xoay vòng → lỗi DNS. Trong singleton dùng `IHttpClientFactory.CreateClient` hoặc cấu hình PooledConnectionLifetime.

</details>

<details class="qa"><summary>Giải thích circuit breaker và các trạng thái.</summary>

Closed: request đi bình thường, đo tỉ lệ lỗi. Vượt ngưỡng (vd ≥ 50% trong 30s với tối thiểu N request) → Open: mọi request fail ngay không gọi xuống, giảm tải cho dịch vụ đang hỏng và giải phóng tài nguyên. Sau BreakDuration → Half-open: cho vài request thử; thành công → Closed, thất bại → Open. Caller nên có fallback.

</details>

<details class="qa"><summary>Thiết kế retry thế nào để không gây hại?</summary>

Chỉ retry lỗi tạm thời (5xx, 408, 429, lỗi mạng), không retry 4xx khác; exponential backoff + jitter; giới hạn số lần (2–3); tôn trọng Retry-After; chỉ retry thao tác idempotent hoặc có idempotency key; total timeout bao ngoài; chỉ retry ở một tầng để tránh khuếch đại; kết hợp circuit breaker; ghi metric số lần retry.

</details>

## Nhớ nhanh

- Structured logging: message template + thuộc tính PascalCase; không interpolation; không log dữ liệu nhạy cảm.
- Level: Information cho luồng chính, Warning cho bất thường, Error cho thất bại; override namespace framework.
- `BeginScope` + `Enrich.FromLogContext()` để gắn CorrelationId/OrderId; `UseSerilogRequestLogging` một dòng mỗi request; bootstrap logger + `CloseAndFlush`.
- `new HttpClient()` mỗi lần → socket exhaustion; static mãi → DNS cũ.
- `IHttpClientFactory` + typed client + `DelegatingHandler`; không giữ typed client trong singleton.
- `AddStandardResilienceHandler`: rate limiter → total timeout → retry → circuit breaker → attempt timeout.
- Retry: backoff + jitter, chỉ lỗi tạm thời và thao tác idempotent, một tầng. Circuit breaker: Closed → Open → Half-open.

[← Về Tuần 2](/weeks/week-2)
