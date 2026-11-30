# Tuần 2 · Ngày 1 – Hosting & Pipeline

::: info Hôm nay học gì
Trước khi nói về controller hay DI, cần hiểu một request HTTP đi vào ứng dụng ASP.NET Core như thế nào: ai khởi động app, ai lắng nghe socket, request đi qua những lớp nào trước khi tới code của bạn. Senior được kỳ vọng giải thích được Generic Host, Kestrel, vai trò của reverse proxy, và thiết kế đúng thứ tự middleware — sai thứ tự là nguồn của nhiều bug bảo mật. Cuối bài bạn tự viết một middleware đo thời gian + correlation id. Thời lượng ước tính: 80–90 phút.
:::

## Checklist hôm nay

<Task id="w2-1">Đọc: <code>WebApplication</code>, Generic Host, Kestrel, reverse proxy</Task>

<Task id="w2-2">Middleware pipeline: thứ tự, <code>Use</code>/<code>Run</code>/<code>Map</code>, short-circuit</Task>

<Task id="w2-3">Tự viết 1 middleware đo thời gian request + correlation id</Task>

## 1. `WebApplication`, Generic Host, Kestrel, reverse proxy

### 1.1. Generic Host – "bộ khung" của mọi app .NET hiện đại

**Host** là object quản lý vòng đời của ứng dụng và gom các dịch vụ nền tảng lại một chỗ:

- **Dependency Injection** container (`IServiceProvider`).
- **Configuration** (appsettings.json, biến môi trường, command line, user secrets, Key Vault…).
- **Logging** (`ILogger<T>` với các provider console, debug…).
- **Lifetime**: khởi động/dừng các `IHostedService`, bắt tín hiệu Ctrl+C / SIGTERM để tắt êm (graceful shutdown).

Generic Host (`Microsoft.Extensions.Hosting`) không gắn với web — Worker Service, console app chạy nền cũng dùng nó. Web server chỉ là **một hosted service** chạy trong host.

```csharp
// Worker Service: Generic Host không có HTTP
var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddHostedService<QueueWorker>();
var host = builder.Build();
await host.RunAsync();   // chạy tới khi nhận SIGTERM/Ctrl+C
```

### 1.2. `WebApplication` và `WebApplicationBuilder` (.NET 6+)

Từ .NET 6, ASP.NET Core có "minimal hosting model": một `Program.cs` duy nhất thay cho cặp `Program` + `Startup` cũ.

```csharp
// Program.cs
var builder = WebApplication.CreateBuilder(args);   // (1) dựng host: config, logging, DI, Kestrel mặc định

// (2) Đăng ký service vào DI — tương đương Startup.ConfigureServices cũ
builder.Services.AddControllers();
builder.Services.AddProblemDetails();

var app = builder.Build();                          // (3) DI container bị "đóng băng" từ đây

// (4) Cấu hình middleware pipeline — tương đương Startup.Configure cũ
app.UseExceptionHandler();
app.UseHttpsRedirection();
app.MapControllers();
app.MapGet("/ping", () => "pong");

app.Run();                                          // (5) khởi động Kestrel, chặn tới khi tắt
```

`WebApplication` đóng nhiều vai cùng lúc: là `IHost` (Run/Stop), là `IApplicationBuilder` (`Use…` middleware), là `IEndpointRouteBuilder` (`Map…` endpoint). `CreateBuilder` cấu hình sẵn thứ tự nguồn config (sau ghi đè trước): `appsettings.json` → `appsettings.{Environment}.json` → user secrets (Development) → biến môi trường → command line.

Biến thể .NET 8: `WebApplication.CreateSlimBuilder(args)` (bỏ bớt tính năng, dùng cho Native AOT) và `CreateEmptyBuilder`.

### 1.3. Kestrel – web server tích hợp

**Kestrel** là web server HTTP đa nền tảng viết bằng C#, chạy **trong cùng process** với app. Nó:

- Mở socket, nhận kết nối TCP, xử lý TLS.
- Parse HTTP/1.1, HTTP/2, HTTP/3 (QUIC) thành `HttpContext`.
- Đưa `HttpContext` vào middleware pipeline của bạn.
- Hiệu năng rất cao nhờ `System.IO.Pipelines`, pool bộ nhớ, ít cấp phát.

Cấu hình qua code hoặc `appsettings.json`:

```csharp
builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = 10 * 1024 * 1024;        // 10 MB
    options.Limits.MaxConcurrentConnections = 1000;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(30);
    options.ListenAnyIP(8080);                                    // HTTP trong container
});
```

```json
{
  "Kestrel": {
    "Endpoints": {
      "Http":  { "Url": "http://0.0.0.0:8080" }
    }
  }
}
```

Trên Windows còn có **IIS in-process** (app chạy trong `w3wp.exe`, dùng IIS HTTP server thay Kestrel) và **HTTP.sys**. Trên Linux/container: Kestrel là lựa chọn mặc định. Từ .NET 8, image container mặc định lắng nghe cổng **8080** (không còn 80) và chạy user non-root.

### 1.4. Reverse proxy

Kestrel đủ mạnh để đứng thẳng ra Internet, nhưng production thường đặt **reverse proxy** phía trước: Nginx, Envoy, YARP, Azure Application Gateway, AWS ALB, Ingress Controller của Kubernetes.

```
 Client ──HTTPS──▶ [Reverse proxy / Load balancer] ──HTTP──▶ Kestrel (pod 1)
                     • TLS termination                ──HTTP──▶ Kestrel (pod 2)
                     • Load balancing                 ──HTTP──▶ Kestrel (pod 3)
                     • WAF, rate limit, cache
                     • Nhiều app chung cổng 443
```

Lý do dùng proxy: kết thúc TLS và quản lý chứng chỉ tập trung, cân bằng tải, nhiều app dùng chung cổng 443/domain, lọc tấn công (WAF), phục vụ file tĩnh, nén.

**Vấn đề quan trọng**: sau proxy, Kestrel thấy request đến từ IP của **proxy**, scheme là `http` (vì TLS đã bị kết thúc). Hệ quả: log sai IP, `UseHttpsRedirection` lặp vô hạn, link sinh ra (redirect OAuth, link trong email) dùng `http://`. Proxy gửi thông tin gốc qua header `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`; app phải bật **Forwarded Headers middleware** để đọc:

```csharp
using Microsoft.AspNetCore.HttpOverrides;

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // Chỉ tin header từ proxy đã biết — nếu không, kẻ tấn công tự gửi X-Forwarded-For giả IP
    o.KnownNetworks.Add(new Microsoft.AspNetCore.HttpOverrides.IPNetwork(
        System.Net.IPAddress.Parse("10.0.0.0"), 8));
});

var app = builder.Build();
app.UseForwardedHeaders();   // ĐẶT ĐẦU TIÊN, trước mọi middleware dùng IP/scheme
```

::: tip YARP
YARP (Yet Another Reverse Proxy) là thư viện reverse proxy của Microsoft chạy trên chính ASP.NET Core — hay dùng để làm API Gateway/BFF viết bằng .NET (Tuần 5).
:::

| Thành phần | Vai trò |
|---|---|
| Generic Host | DI, config, logging, vòng đời |
| `WebApplication` | Host + pipeline + routing trong một |
| Kestrel | Web server trong process |
| Reverse proxy | TLS, LB, WAF trước Kestrel |

## 2. Middleware pipeline: thứ tự, `Use`/`Run`/`Map`, short-circuit

### 2.1. Middleware là gì

Middleware là một thành phần nhận `HttpContext`, làm gì đó, rồi **quyết định có gọi middleware tiếp theo hay không**. Các middleware nối thành chuỗi (pipeline). Request đi xuôi, response đi ngược — giống búp bê Nga lồng nhau:

```
 Request ─▶ [ExceptionHandler ─▶ [HttpsRedirect ─▶ [Routing ─▶ [Auth ─▶ [Endpoint]]]]]
 Response ◀─ ExceptionHandler ◀─  HttpsRedirect ◀─  Routing ◀─  Auth ◀─   Endpoint
            (code sau next()      chạy theo chiều ngược lại)
```

Về bản chất, mỗi middleware là một `Func<RequestDelegate, RequestDelegate>`; `RequestDelegate` là `Task (HttpContext)`. Khi `Build()`, ASP.NET Core gói các middleware từ cuối lên đầu thành một delegate duy nhất.

### 2.2. `Use`, `Run`, `Map`

```csharp
var app = WebApplication.Create(args);

// Use: làm gì đó, gọi next, làm tiếp khi response quay về
app.Use(async (context, next) =>
{
    Console.WriteLine($"→ vào: {context.Request.Path}");
    await next(context);                       // chuyển cho middleware sau
    Console.WriteLine($"← ra: {context.Response.StatusCode}");
});

// Map: rẽ nhánh pipeline theo path prefix
app.Map("/admin", adminApp =>
{
    adminApp.Use(async (ctx, next) =>
    {
        if (!ctx.Request.Headers.ContainsKey("X-Admin-Key"))
        {
            ctx.Response.StatusCode = 401;      // short-circuit: không gọi next
            return;
        }
        await next(ctx);
    });
    adminApp.Run(ctx => ctx.Response.WriteAsync("Trang admin"));
});

// MapWhen / UseWhen: rẽ nhánh theo điều kiện bất kỳ
app.UseWhen(ctx => ctx.Request.Query.ContainsKey("debug"),
    branch => branch.Use(async (ctx, next) =>
    {
        ctx.Response.Headers["X-Debug"] = "on";
        await next(ctx);                       // UseWhen: nhánh NỐI LẠI vào pipeline chính
    }));

// Run: middleware cuối (terminal), không có next
app.Run(ctx => ctx.Response.WriteAsync("Hello"));

app.Run();
```

| Phương thức | Gọi next? | Ý nghĩa |
|---|---|---|
| `Use` | Có thể | Middleware thông thường |
| `Run` | Không | Kết thúc pipeline |
| `Map` | – | Rẽ nhánh theo path, không quay lại |
| `MapWhen` / `UseWhen` | – | Rẽ theo điều kiện; `UseWhen` nối lại |

Lưu ý: `app.Map("/admin", ...)` (rẽ nhánh middleware) khác `app.MapGet("/admin", ...)` (đăng ký endpoint trong routing).

### 2.3. Short-circuit

Middleware **không gọi `next`** sẽ kết thúc request ngay — gọi là short-circuit. Ví dụ có sẵn: Static Files (tìm thấy file thì trả luôn), CORS preflight, rate limiter trả 429, authorization trả 401/403, response caching/output caching trả từ cache. Short-circuit sớm giúp tiết kiệm tài nguyên.

.NET 8 có thêm `.ShortCircuit()` cho endpoint: chạy endpoint ngay sau routing, bỏ qua các middleware phía sau (dùng cho `/robots.txt`, health check đơn giản):

```csharp
app.MapGet("/robots.txt", () => "User-agent: *\nDisallow: /").ShortCircuit();
```

::: warning Bẫy: ghi response rồi gọi next
Khi middleware đã bắt đầu ghi body (`Response.HasStarted == true`), header đã gửi đi; middleware phía sau sửa header/status sẽ ném exception. Quy tắc: hoặc tự xử lý xong và **không** gọi next, hoặc gọi next và **không** ghi body trước đó. Muốn thêm header vào response, dùng `context.Response.OnStarting(...)`.
:::

### 2.4. Thứ tự khuyến nghị và vì sao

```csharp
app.UseForwardedHeaders();      // 1. Sửa IP/scheme trước khi ai đó đọc
app.UseExceptionHandler();      // 2. Bọc ngoài cùng để bắt lỗi của mọi thứ phía sau
app.UseHsts();                  //    (chỉ production)
app.UseHttpsRedirection();      // 3. Chuyển http → https sớm
app.UseStaticFiles();           // 4. File tĩnh: short-circuit, không cần auth
app.UseRouting();               // 5. Chọn endpoint (để các middleware sau biết endpoint & metadata)
app.UseCors();                  // 6. Sau Routing, trước Auth (preflight không có token)
app.UseAuthentication();        // 7. Xác định "bạn là ai" → HttpContext.User
app.UseAuthorization();         // 8. Kiểm tra quyền dựa trên User + metadata endpoint [Authorize]
app.UseRateLimiter();           // 9. Có thể giới hạn theo user đã xác thực
app.UseOutputCache();           // 10. Cache sau auth để không lộ dữ liệu người khác
app.MapControllers();           // 11. Endpoint
```

Giải thích các ràng buộc then chốt:

- **ExceptionHandler đứng đầu**: chỉ bắt được exception của middleware đứng **sau** nó.
- **Authentication trước Authorization**: authorization cần `HttpContext.User`; đảo ngược → mọi user là anonymous, endpoint `[Authorize]` luôn 401.
- **Routing trước Authorization/CORS**: các middleware này cần biết endpoint nào được chọn để đọc metadata (`[Authorize(Policy=...)]`, `[EnableCors]`). Trong .NET 6+, `WebApplication` tự thêm `UseRouting` ở đầu nếu bạn không gọi, nhưng gọi tường minh giúp kiểm soát vị trí.
- **Static files trước auth**: CSS/JS công khai không cần chạy qua auth (nhanh hơn). Ngược lại nếu file tĩnh cần bảo vệ thì đặt sau auth.

## 3. Thực hành: middleware đo thời gian request + correlation id

### 3.1. Mục tiêu

- Mỗi request có một **correlation id**: lấy từ header `X-Correlation-ID` nếu client/gateway gửi, không có thì tự sinh. Trả lại trong response header để client báo lỗi kèm id.
- Đưa correlation id vào **logging scope** → mọi dòng log trong request đều có id này (truy vết xuyên service).
- Đo thời gian xử lý, thêm header `X-Response-Time-ms`, log cảnh báo nếu chậm hơn ngưỡng.

### 3.2. Bước 1 – Tạo project

```bash
dotnet new web -n MiddlewareDemo
cd MiddlewareDemo
```

### 3.3. Bước 2 – Viết middleware (convention-based)

Middleware dạng class theo quy ước: constructor nhận `RequestDelegate next` (và các singleton), method `InvokeAsync(HttpContext, ...)` — tham số thêm của `InvokeAsync` được resolve **theo từng request** (inject được scoped service).

```csharp
// RequestTimingMiddleware.cs
using System.Diagnostics;

public sealed class RequestTimingMiddleware
{
    public const string HeaderName = "X-Correlation-ID";
    private readonly RequestDelegate _next;
    private readonly ILogger<RequestTimingMiddleware> _logger;
    private const int SlowThresholdMs = 500;

    public RequestTimingMiddleware(RequestDelegate next, ILogger<RequestTimingMiddleware> logger)
    {
        _next = next;        // middleware class là singleton: chỉ inject singleton qua constructor
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        // 1) Lấy hoặc sinh correlation id (giới hạn độ dài để tránh header rác)
        string correlationId = context.Request.Headers[HeaderName].FirstOrDefault() is { Length: > 0 and <= 64 } incoming
            ? incoming
            : Guid.NewGuid().ToString("N");
        context.TraceIdentifier = correlationId;            // ASP.NET Core dùng giá trị này trong log/ProblemDetails
        context.Items[HeaderName] = correlationId;          // cho code phía sau đọc nếu cần

        var sw = Stopwatch.StartNew();

        // 2) Thêm header vào response NGAY TRƯỚC khi header được gửi đi
        context.Response.OnStarting(() =>
        {
            context.Response.Headers[HeaderName] = correlationId;
            context.Response.Headers["X-Response-Time-ms"] = sw.ElapsedMilliseconds.ToString();
            return Task.CompletedTask;
        });

        // 3) Logging scope: mọi log trong request tự có CorrelationId
        using (_logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = correlationId }))
        {
            try
            {
                await _next(context);
            }
            finally
            {
                sw.Stop();
                var level = sw.ElapsedMilliseconds > SlowThresholdMs ? LogLevel.Warning : LogLevel.Information;
                _logger.Log(level, "HTTP {Method} {Path} → {StatusCode} trong {ElapsedMs} ms",
                    context.Request.Method, context.Request.Path,
                    context.Response.StatusCode, sw.ElapsedMilliseconds);
            }
        }
    }
}

// Extension method cho đẹp: app.UseRequestTiming()
public static class RequestTimingMiddlewareExtensions
{
    public static IApplicationBuilder UseRequestTiming(this IApplicationBuilder app)
        => app.UseMiddleware<RequestTimingMiddleware>();
}
```

Vì sao dùng `OnStarting` thay vì thêm header sau `await _next`? Vì khi `_next` trả về, body thường **đã được ghi** và header đã gửi — sửa header lúc đó sẽ ném `InvalidOperationException`.

### 3.4. Bước 3 – Đăng ký trong `Program.cs`

```csharp
// Program.cs
var builder = WebApplication.CreateBuilder(args);

// Bật hiển thị scope trong console log để thấy CorrelationId
builder.Logging.AddSimpleConsole(o => o.IncludeScopes = true);

var app = builder.Build();

app.UseRequestTiming();          // đặt sớm để đo gần như toàn bộ pipeline

app.MapGet("/fast", () => "nhanh");
app.MapGet("/slow", async (ILogger<Program> log) =>
{
    log.LogInformation("Đang xử lý việc chậm");   // dòng log này sẽ mang CorrelationId
    await Task.Delay(700);
    return "chậm";
});

app.Run();
```

### 3.5. Bước 4 – Chạy và kiểm tra

```bash
dotnet run --urls http://localhost:5000
# Terminal khác:
curl -i http://localhost:5000/fast
curl -i -H "X-Correlation-ID: abc123" http://localhost:5000/slow
```

Kết quả mong đợi:

```
HTTP/1.1 200 OK
Content-Type: text/plain; charset=utf-8
X-Correlation-ID: abc123
X-Response-Time-ms: 702

chậm
```

Console log (rút gọn):

```
info: Program[0]
      => CorrelationId:abc123
      Đang xử lý việc chậm
warn: RequestTimingMiddleware[0]
      => CorrelationId:abc123
      HTTP GET /slow → 200 trong 702 ms
```

### 3.6. Mở rộng & lưu ý production

- **Factory-based middleware**: implement `IMiddleware` và đăng ký vào DI (`AddTransient<MyMiddleware>()`) — middleware được resolve mỗi request, inject được scoped service qua constructor.
- **Truyền tiếp correlation id** khi gọi service khác: viết `DelegatingHandler` cho `HttpClient` đọc id từ `IHttpContextAccessor` và thêm vào header (Ngày 6).
- **OpenTelemetry**: thực tế nên dùng chuẩn W3C Trace Context (`traceparent`) — ASP.NET Core tự tạo `Activity` cho mỗi request, `Activity.Current.TraceId` chính là "correlation id" chuẩn, tự lan truyền qua `HttpClient`. Middleware tự viết hữu ích khi cần tương thích hệ thống cũ dùng `X-Correlation-ID`.
- Đo thời gian chính xác hơn: dùng metrics có sẵn `http.server.request.duration` (.NET 8) thay vì log.

## Tự kiểm tra

<details class="qa"><summary>Generic Host cung cấp những gì? Vì sao ASP.NET Core xây trên nó?</summary>

DI container, configuration nhiều nguồn, logging, và quản lý vòng đời (khởi động/dừng hosted services, xử lý SIGTERM để graceful shutdown). Web server chỉ là một hosted service trong host, nên web app, worker service, console dùng chung một mô hình — background service và web API chạy chung một process dễ dàng.

</details>

<details class="qa"><summary>Kestrel là gì? Có cần reverse proxy phía trước không?</summary>

Kestrel là web server đa nền tảng chạy trong process của app, parse HTTP/1.1/2/3 thành `HttpContext`. Nó đủ an toàn để đứng thẳng ra Internet, nhưng production thường có reverse proxy/load balancer để kết thúc TLS, cân bằng tải, WAF, chia sẻ cổng 443. Khi có proxy, phải bật `UseForwardedHeaders` (và giới hạn KnownProxies/KnownNetworks) để có IP và scheme gốc.

</details>

<details class="qa"><summary>Điều gì xảy ra nếu đặt <code>UseAuthorization</code> trước <code>UseAuthentication</code>?</summary>

Khi authorization chạy, `HttpContext.User` chưa được authentication middleware điền → user là anonymous → mọi endpoint `[Authorize]` trả 401 dù token hợp lệ. Thứ tự đúng: `UseRouting` → `UseCors` → `UseAuthentication` → `UseAuthorization` → map endpoint.

</details>

<details class="qa"><summary>Phân biệt <code>Use</code>, <code>Run</code>, <code>Map</code>, <code>UseWhen</code>. Short-circuit là gì?</summary>

`Use` thêm middleware có thể gọi next; `Run` là middleware cuối, không có next; `Map` rẽ nhánh theo path prefix và không quay lại pipeline chính; `MapWhen` rẽ theo điều kiện; `UseWhen` rẽ theo điều kiện rồi nối lại pipeline chính. Short-circuit: middleware không gọi next, tự trả response (static file, 401, 429, cache hit) → tiết kiệm xử lý.

</details>

<details class="qa"><summary>Vì sao thêm header response trong middleware nên dùng <code>OnStarting</code>?</summary>

Sau khi `await next()` trả về, body thường đã bắt đầu ghi và header đã gửi tới client; sửa header khi `Response.HasStarted` sẽ ném exception. `Response.OnStarting(callback)` chạy ngay trước khi header được gửi, nên đảm bảo thêm được header (ví dụ thời gian xử lý, correlation id).

</details>

<details class="qa"><summary>Middleware class là singleton — inject scoped service (như <code>DbContext</code>) thế nào?</summary>

Không inject scoped qua constructor (sẽ thành captive dependency). Thêm tham số vào `InvokeAsync(HttpContext context, AppDbContext db)` — được resolve từ request scope mỗi lần gọi. Hoặc implement `IMiddleware` và đăng ký middleware trong DI với lifetime scoped/transient.

</details>

## Nhớ nhanh

- Generic Host = DI + config + logging + lifetime; web server là một hosted service.
- `WebApplication` = host + pipeline (`Use…`) + routing (`Map…`); `Build()` đóng băng DI.
- Kestrel chạy trong process; production thường sau reverse proxy → bật `UseForwardedHeaders` đầu tiên, giới hạn proxy tin cậy.
- Middleware: request xuôi, response ngược; không gọi next = short-circuit.
- `Use` / `Run` (cuối) / `Map` (rẽ theo path) / `UseWhen` (rẽ rồi nối lại).
- Thứ tự: ForwardedHeaders → ExceptionHandler → HTTPS → StaticFiles → Routing → CORS → Authentication → Authorization → RateLimiter → endpoints.
- Thêm header response bằng `OnStarting`; scoped service inject qua tham số `InvokeAsync`.
- Correlation id: header `X-Correlation-ID` + logging scope; chuẩn hiện đại là W3C `traceparent`/OpenTelemetry.

[← Về Tuần 2](/weeks/week-2)
