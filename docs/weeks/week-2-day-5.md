# Tuần 2 · Ngày 5 – API chất lượng production

::: info Hôm nay học gì
Một API "chạy được" khác xa một API sống được ở production: client cũ không bị gãy khi bạn đổi API, danh sách lớn không làm sập DB, client retry không tạo đơn hàng trùng, hai người sửa cùng bản ghi không ghi đè nhau, một client xấu không làm nghẽn cả hệ thống, và khi deploy thì không request nào bị cắt ngang. Bài này đi qua từng kỹ thuật đó với code ASP.NET Core cụ thể. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w2-13">Versioning, pagination, idempotency key, ETag/concurrency</Task>

<Task id="w2-14">Rate limiting middleware, output caching, response compression</Task>

<Task id="w2-15">Health checks, graceful shutdown, <code>IHostedService</code>/<code>BackgroundService</code></Task>

## 1. Versioning, pagination, idempotency key, ETag/concurrency

### 1.1. API versioning

API công khai hoặc dùng bởi mobile app không thể bắt mọi client cập nhật cùng lúc. Thay đổi **phá vỡ tương thích** (breaking change): xoá/đổi tên field, đổi kiểu, đổi ý nghĩa status code, thêm field bắt buộc ở request. Thay đổi **không phá vỡ**: thêm field mới ở response, thêm endpoint, thêm tham số tuỳ chọn. Chỉ breaking change mới cần version mới.

| Cách | Ví dụ | Ghi chú |
|---|---|---|
| URL path | `/api/v2/orders` | Rõ ràng, dễ cache, phổ biến nhất |
| Query string | `/orders?api-version=2.0` | Kiểu Azure |
| Header | `X-Api-Version: 2` | URL sạch, khó thử trên trình duyệt |
| Media type | `Accept: application/vnd.x.v2+json` | Chuẩn REST nhất, phức tạp |

Thư viện **Asp.Versioning** (trước là Microsoft.AspNetCore.Mvc.Versioning):

```bash
dotnet add package Asp.Versioning.Http          # Minimal API
dotnet add package Asp.Versioning.Mvc           # Controllers
```

```csharp
using Asp.Versioning;

builder.Services.AddApiVersioning(o =>
{
    o.DefaultApiVersion = new ApiVersion(1, 0);
    o.AssumeDefaultVersionWhenUnspecified = true;
    o.ReportApiVersions = true;                         // header api-supported-versions trong response
    o.ApiVersionReader = new UrlSegmentApiVersionReader();
});

var app = builder.Build();

var versionSet = app.NewApiVersionSet()
    .HasApiVersion(new ApiVersion(1, 0))
    .HasApiVersion(new ApiVersion(2, 0))
    .ReportApiVersions()
    .Build();

var orders = app.MapGroup("/api/v{version:apiVersion}/orders").WithApiVersionSet(versionSet);

orders.MapGet("/{id:int}", (int id) => new { id, total = 100m })               // v1: total là số
      .MapToApiVersion(1, 0);
orders.MapGet("/{id:int}", (int id) => new { id, total = new { amount = 100m, currency = "VND" } }) // v2
      .MapToApiVersion(2, 0);
```

Quy trình ngừng version cũ: đánh dấu deprecated (`.HasDeprecatedApiVersion(1.0)` → header `api-deprecated-versions`, thêm header `Sunset`), thông báo lịch, đo traffic còn lại của v1, rồi mới gỡ.

### 1.2. Pagination

Không bao giờ trả "tất cả" — bảng 10 triệu dòng sẽ giết DB, RAM và mạng. Có hai kiểu phân trang:

**Offset pagination** (`page`, `pageSize` → `OFFSET/FETCH`): đơn giản, nhảy tới trang bất kỳ, nhưng:

- `OFFSET 1000000` buộc DB đọc và bỏ 1 triệu dòng → càng sâu càng chậm.
- Dữ liệu thêm/xoá giữa hai lần gọi → trùng hoặc sót bản ghi.

**Keyset / cursor pagination** (`WHERE (CreatedAt, Id) < (@lastCreatedAt, @lastId)`): dùng index seek, tốc độ như nhau ở mọi trang, ổn định khi dữ liệu thay đổi; không nhảy được tới trang N. Phù hợp infinite scroll, API đồng bộ dữ liệu, bảng lớn.

```csharp
public record PagedResult<T>(IReadOnlyList<T> Items, string? NextCursor);

app.MapGet("/api/v1/orders", async (AppDbContext db, string? cursor, int limit = 20,
                                     CancellationToken ct = default) =>
{
    limit = Math.Clamp(limit, 1, 100);                 // luôn giới hạn kích thước trang phía server

    IQueryable<Order> query = db.Orders.AsNoTracking();
    if (cursor is not null)
    {
        // cursor = base64("ticks:id") — client coi là chuỗi mờ (opaque), không tự tạo
        var parts = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(cursor)).Split(':');
        var lastCreated = new DateTime(long.Parse(parts[0]), DateTimeKind.Utc);
        var lastId = int.Parse(parts[1]);
        query = query.Where(o => o.CreatedAt < lastCreated ||
                                 (o.CreatedAt == lastCreated && o.Id < lastId)); // Id phá hoà
    }

    var items = await query
        .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.Id)        // cần index (CreatedAt, Id)
        .Take(limit + 1)                                                        // lấy dư 1 để biết còn trang sau
        .Select(o => new OrderDto(o.Id, o.CustomerEmail, o.Total, o.CreatedAt))
        .ToListAsync(ct);

    string? next = null;
    if (items.Count > limit)
    {
        items.RemoveAt(limit);
        var last = items[^1];
        next = Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes($"{last.CreatedAt.Ticks}:{last.Id}"));
    }
    return Results.Ok(new PagedResult<OrderDto>(items, next));
});
public record OrderDto(int Id, string CustomerEmail, decimal Total, DateTime CreatedAt);
```

| | Offset | Keyset/cursor |
|---|---|---|
| Nhảy tới trang N | Có | Không |
| Hiệu năng trang sâu | Kém | Ổn định |
| Ổn định khi dữ liệu đổi | Kém | Tốt |
| Tổng số trang | Dễ (COUNT tốn kém) | Thường không có |

### 1.3. Idempotency key

Mạng không đáng tin: client gửi `POST /payments`, server xử lý xong nhưng response bị mất do timeout → client retry → **trừ tiền hai lần**. `GET`, `PUT`, `DELETE` theo định nghĩa là idempotent (gọi nhiều lần cùng kết quả), nhưng `POST` thì không.

Giải pháp (Stripe, các cổng thanh toán đều dùng): client sinh `Idempotency-Key` (UUID) cho mỗi **thao tác nghiệp vụ**, gửi lại **cùng key** khi retry. Server:

```
 Request(key K) ─▶ Đã có bản ghi K?
                   ├─ Không → tạo bản ghi K trạng thái "processing" (unique constraint chặn đua)
                   │          → xử lý → lưu response vào K ("completed") → trả response
                   ├─ Có, "completed" → trả lại response đã lưu (không xử lý lại)
                   └─ Có, "processing" → 409 Conflict (request trước đang chạy)
```

Kiểm tra thêm: cùng key nhưng body khác → 422 (client dùng sai key). Bản ghi có TTL (ví dụ 24h).

```csharp
public class IdempotencyRecord
{
    public string Key { get; set; } = "";          // PRIMARY KEY / unique → chặn 2 request đồng thời
    public string RequestHash { get; set; } = "";
    public int? StatusCode { get; set; }
    public string? ResponseBody { get; set; }
    public DateTime CreatedAt { get; set; }
}

app.MapPost("/api/v1/payments", async (HttpRequest http, PaymentRequest req, AppDbContext db,
                                        IPaymentService payments, CancellationToken ct) =>
{
    if (!http.Headers.TryGetValue("Idempotency-Key", out var keyValues) || string.IsNullOrWhiteSpace(keyValues))
        return Results.BadRequest("Thiếu Idempotency-Key");
    string key = keyValues.ToString();
    string hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(
        System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(req)));

    var existing = await db.IdempotencyRecords.FindAsync([key], ct);
    if (existing is not null)
    {
        if (existing.RequestHash != hash) return Results.UnprocessableEntity("Key đã dùng cho request khác");
        if (existing.StatusCode is null) return Results.Conflict("Request đang được xử lý");
        return Results.Text(existing.ResponseBody!, "application/json", statusCode: existing.StatusCode);
    }

    db.IdempotencyRecords.Add(new IdempotencyRecord { Key = key, RequestHash = hash, CreatedAt = DateTime.UtcNow });
    try { await db.SaveChangesAsync(ct); }                               // "giữ chỗ" key
    catch (DbUpdateException) { return Results.Conflict("Request đang được xử lý"); } // thua cuộc đua

    var result = await payments.ChargeAsync(req, ct);                    // thao tác thật
    var record = await db.IdempotencyRecords.FindAsync([key], ct);
    record!.StatusCode = 201;
    record.ResponseBody = System.Text.Json.JsonSerializer.Serialize(result);
    await db.SaveChangesAsync(ct);
    return Results.Created($"/api/v1/payments/{result.Id}", result);
});
public record PaymentRequest(string OrderId, decimal Amount);
```

Lưu ý thực tế: tốt nhất lưu bản ghi idempotency **trong cùng transaction** với thao tác nghiệp vụ (cùng DB) để không có trạng thái nửa vời; nếu thao tác gọi bên thứ ba, truyền chính idempotency key cho họ. Có thể đóng gói thành endpoint filter dùng lại.

### 1.4. ETag và optimistic concurrency

**ETag** là "dấu vân tay" phiên bản của một tài nguyên, trả trong header response. Hai công dụng:

**(a) Cache có điều kiện** – tiết kiệm băng thông:

```
 GET /products/42            → 200, ETag: "v7", body
 GET /products/42
   If-None-Match: "v7"       → 304 Not Modified, KHÔNG body (client dùng bản cache)
```

**(b) Chống lost update** – optimistic concurrency:

```
 A: GET /products/42 → ETag "v7"          B: GET /products/42 → ETag "v7"
 A: PUT  If-Match: "v7" → 204, giờ là "v8"
                                          B: PUT  If-Match: "v7" → 412 Precondition Failed
                                             (B phải tải lại, xem thay đổi của A, rồi sửa)
```

Kết hợp với cột `rowversion` của SQL Server (EF Core concurrency token):

```csharp
public class Product
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public decimal Price { get; set; }
    [System.ComponentModel.DataAnnotations.Timestamp]       // rowversion: DB tự tăng mỗi lần UPDATE
    public byte[] RowVersion { get; set; } = [];
}

app.MapGet("/api/v1/products/{id:int}", async (int id, HttpContext http, AppDbContext db, CancellationToken ct) =>
{
    var p = await db.Products.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
    if (p is null) return Results.NotFound();
    var etag = $"\"{Convert.ToBase64String(p.RowVersion)}\"";
    if (http.Request.Headers.IfNoneMatch == etag) return Results.StatusCode(304);
    http.Response.Headers.ETag = etag;
    return Results.Ok(new { p.Id, p.Name, p.Price });
});

app.MapPut("/api/v1/products/{id:int}", async (int id, UpdateProductRequest req, HttpContext http,
                                               AppDbContext db, CancellationToken ct) =>
{
    string? ifMatch = http.Request.Headers.IfMatch;
    if (string.IsNullOrEmpty(ifMatch)) return Results.StatusCode(428);          // Precondition Required

    var p = await db.Products.FindAsync([id], ct);
    if (p is null) return Results.NotFound();

    // Đặt giá trị gốc của token = phiên bản client đã thấy → EF sinh: UPDATE ... WHERE Id=@id AND RowVersion=@old
    db.Entry(p).Property(x => x.RowVersion).OriginalValue = Convert.FromBase64String(ifMatch.Trim('"'));
    p.Name = req.Name; p.Price = req.Price;
    try
    {
        await db.SaveChangesAsync(ct);
    }
    catch (DbUpdateConcurrencyException)                                         // 0 dòng bị ảnh hưởng
    {
        return Results.StatusCode(StatusCodes.Status412PreconditionFailed);
    }
    http.Response.Headers.ETag = $"\"{Convert.ToBase64String(p.RowVersion)}\"";
    return Results.NoContent();
});
public record UpdateProductRequest(string Name, decimal Price);
```

PostgreSQL không có `rowversion` — dùng cột hệ thống `xmin` (Npgsql hỗ trợ) hoặc tự quản cột `Version` tăng dần.

## 2. Rate limiting middleware, output caching, response compression

### 2.1. Rate limiting (.NET 7+)

Giới hạn số request để bảo vệ hệ thống khỏi lạm dụng, bot, client lỗi retry vô hạn, và chia công bằng tài nguyên giữa các khách hàng. ASP.NET Core có middleware sẵn (`Microsoft.AspNetCore.RateLimiting`) với 4 thuật toán:

| Thuật toán | Cách hoạt động | Hợp với |
|---|---|---|
| Fixed window | N request mỗi cửa sổ cố định (vd mỗi phút) | Đơn giản; bị dồn ở ranh giới cửa sổ |
| Sliding window | Cửa sổ chia đoạn, trượt dần | Mượt hơn fixed |
| Token bucket | Xô token nạp đều, mỗi request tiêu 1 | Cho phép burst ngắn |
| Concurrency | Tối đa N request đang chạy cùng lúc | Bảo vệ tài nguyên đắt |

```csharp
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = (ctx, _) =>
    {
        if (ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
            ctx.HttpContext.Response.Headers.RetryAfter = ((int)retryAfter.TotalSeconds).ToString();
        return ValueTask.CompletedTask;
    };

    // Policy có tên: fixed window toàn cục cho nhóm endpoint
    options.AddFixedWindowLimiter("public", o =>
    {
        o.PermitLimit = 100;
        o.Window = TimeSpan.FromMinutes(1);
        o.QueueLimit = 0;                            // không xếp hàng, từ chối ngay
    });

    // Partition theo user (đã đăng nhập) hoặc IP: mỗi người một "xô" riêng
    options.AddPolicy("per-user", http =>
        RateLimitPartition.GetTokenBucketLimiter(
            partitionKey: http.User.FindFirst("sub")?.Value
                          ?? http.Connection.RemoteIpAddress?.ToString() ?? "anonymous",
            factory: _ => new TokenBucketRateLimiterOptions
            {
                TokenLimit = 20,                     // burst tối đa 20
                TokensPerPeriod = 10,                // nạp 10 token
                ReplenishmentPeriod = TimeSpan.FromSeconds(1),
                QueueLimit = 0
            }));

    // Endpoint tốn kém: tối đa 5 báo cáo chạy đồng thời
    options.AddConcurrencyLimiter("reports", o => { o.PermitLimit = 5; o.QueueLimit = 10; });
});

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();                                // sau auth để partition theo user

app.MapGet("/api/v1/products", () => "...").RequireRateLimiting("per-user");
app.MapPost("/api/v1/reports", () => "...").RequireRateLimiting("reports");
app.MapGet("/health/live", () => "ok").DisableRateLimiting();
```

::: warning Nhiều instance
Rate limiter tích hợp lưu đếm **trong bộ nhớ của từng instance**. 5 pod × 100 req/phút = thực tế 500 req/phút. Muốn giới hạn toàn cục chính xác: làm ở API gateway (Azure APIM, Kong, Nginx) hoặc limiter dựa Redis. Thường kết hợp: gateway chặn thô, app chặn tinh theo nghiệp vụ.
:::

### 2.2. Output caching (.NET 7+)

**Output caching** lưu **toàn bộ response** ở phía server; request trùng được trả thẳng từ cache, không chạy endpoint. Khác với **response caching** cũ (dựa trên header HTTP `Cache-Control`, client/proxy quyết định, không xoá chủ động được), output caching do server kiểm soát hoàn toàn và hỗ trợ **xoá theo tag**.

```csharp
builder.Services.AddOutputCache(options =>
{
    options.AddBasePolicy(b => b.Expire(TimeSpan.FromSeconds(30)));      // mặc định cho endpoint có .CacheOutput()
    options.AddPolicy("products", b => b
        .Expire(TimeSpan.FromMinutes(5))
        .SetVaryByQuery("category", "page")                               // khoá cache theo query
        .Tag("products"));                                                // gắn tag để xoá theo nhóm
});
// Nhiều instance: dùng Redis làm store chung (.NET 8)
// builder.Services.AddStackExchangeRedisOutputCache(o => o.Configuration = "redis:6379");

var app = builder.Build();
app.UseOutputCache();   // sau UseAuthentication/UseAuthorization

app.MapGet("/api/v1/products", async (AppDbContext db, string? category) =>
        await db.Products.Where(p => category == null || p.Category == category).ToListAsync())
   .CacheOutput("products");

// Khi dữ liệu đổi: xoá mọi entry gắn tag "products"
app.MapPost("/api/v1/products", async (Product p, AppDbContext db,
                                        Microsoft.AspNetCore.OutputCaching.IOutputCacheStore cache,
                                        CancellationToken ct) =>
{
    db.Products.Add(p);
    await db.SaveChangesAsync(ct);
    await cache.EvictByTagAsync("products", ct);
    return Results.Created($"/api/v1/products/{p.Id}", p);
});
```

Mặc định output cache **không** cache request có `Authorization` header hoặc response set cookie — để không trả dữ liệu riêng của user A cho user B. Nếu muốn cache theo user phải chủ động `VaryByValue` theo user id. Output cache cũng tích hợp chống **cache stampede**: nhiều request đồng thời cho cùng key chỉ một request chạy endpoint (resource locking, bật mặc định).

### 2.3. Response compression

Nén body (gzip, Brotli) giảm băng thông cho JSON lớn — JSON thường nén được 70–90%.

```csharp
using Microsoft.AspNetCore.ResponseCompression;
using System.IO.Compression;

builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;     // mặc định false vì rủi ro BREACH/CRIME khi trộn bí mật + dữ liệu người dùng
    o.Providers.Add<BrotliCompressionProvider>();
    o.Providers.Add<GzipCompressionProvider>();
});
builder.Services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);

var app = builder.Build();
app.UseResponseCompression();    // đặt sớm, trước middleware ghi response
```

Client gửi `Accept-Encoding: br, gzip` → server trả `Content-Encoding: br`. Thực tế production: thường **để reverse proxy/CDN nén** (Nginx, Cloudflare) — hiệu quả hơn, giải phóng CPU cho app. Dùng nén trong app khi không có proxy hỗ trợ. Không nén dữ liệu đã nén sẵn (ảnh, video, zip). Cân nhắc `EnableForHttps` với response chứa cả token bí mật lẫn dữ liệu do người dùng điều khiển (tấn công BREACH).

## 3. Health checks, graceful shutdown, `IHostedService`/`BackgroundService`

### 3.1. Health checks

Orchestrator (Kubernetes, load balancer, App Service) cần biết instance còn sống và sẵn sàng nhận traffic không. Có 3 loại probe trong Kubernetes:

| Probe | Câu hỏi | Thất bại thì |
|---|---|---|
| Liveness | Process còn hoạt động? | **Restart** container |
| Readiness | Sẵn sàng nhận traffic? | **Rút khỏi** load balancer |
| Startup | Đã khởi động xong? | Chờ, chưa kiểm liveness |

```csharp
using Microsoft.Extensions.Diagnostics.HealthChecks;

builder.Services.AddHealthChecks()
    .AddCheck("self", () => HealthCheckResult.Healthy(), tags: ["live"])
    .AddDbContextCheck<AppDbContext>("database", tags: ["ready"])        // gói Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore
    .AddCheck<PaymentGatewayHealthCheck>("payment-gateway", tags: ["ready"]);

var app = builder.Build();

// Liveness: CHỈ kiểm tra process, không kiểm DB
app.MapHealthChecks("/health/live", new() { Predicate = c => c.Tags.Contains("live") });
// Readiness: kiểm các phụ thuộc cần để phục vụ request
app.MapHealthChecks("/health/ready", new() { Predicate = c => c.Tags.Contains("ready") });

public sealed class PaymentGatewayHealthCheck(IHttpClientFactory factory) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            var client = factory.CreateClient("payment");
            using var resp = await client.GetAsync("/ping", ct);
            return resp.IsSuccessStatusCode
                ? HealthCheckResult.Healthy()
                : HealthCheckResult.Degraded($"Gateway trả {(int)resp.StatusCode}"); // Degraded: vẫn trả 200
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("Không kết nối được gateway", ex);       // 503
        }
    }
}
```

::: danger Đừng kiểm DB trong liveness
Nếu DB chậm, liveness fail → Kubernetes restart **mọi** pod cùng lúc → càng tệ (cascading failure), trong khi restart chẳng sửa được DB. Liveness chỉ kiểm process (ví dụ không bị deadlock). Phụ thuộc bên ngoài thuộc về readiness. Health check endpoint nên nhanh, rẻ, có timeout, và không cần auth (hoặc chỉ mở trong mạng nội bộ).
:::

### 3.2. `IHostedService` và `BackgroundService`

`IHostedService` có 2 method `StartAsync`/`StopAsync`, được host gọi khi khởi động/tắt. `BackgroundService` là lớp trừu tượng implement sẵn, bạn chỉ viết `ExecuteAsync` chạy vòng lặp dài.

```csharp
// IHostedService: việc ngắn lúc khởi động/tắt (warm-up cache, đăng ký service discovery)
public sealed class CacheWarmup(IServiceScopeFactory scopes) : IHostedService
{
    public async Task StartAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var cache = scope.ServiceProvider.GetRequiredService<IProductCache>();
        await cache.LoadAsync(ct);                       // chặn khởi động tới khi xong — cố ý
    }
    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;
}

// BackgroundService: vòng lặp chạy suốt đời app
public sealed class EmailQueueWorker(
    System.Threading.Channels.Channel<EmailJob> queue,
    IServiceScopeFactory scopes,
    ILogger<EmailQueueWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var job in queue.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var sender = scope.ServiceProvider.GetRequiredService<IEmailSender>();
                await sender.SendAsync(job, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Gửi email {To} thất bại", job.To); }
        }
    }
}
public record EmailJob(string To, string Subject, string Body);
```

Chi tiết cần biết:

- `StartAsync` của các hosted service chạy **tuần tự** và **trước** khi Kestrel nhận request. `BackgroundService.StartAsync` gọi `ExecuteAsync` và trả về ngay khi gặp `await` đầu tiên — nếu `ExecuteAsync` làm việc đồng bộ dài trước await đầu tiên, nó **chặn khởi động** app. Mẹo: `await Task.Yield();` ở dòng đầu.
- Exception không bắt trong `ExecuteAsync` → từ .NET 6 **dừng cả host** (`BackgroundServiceExceptionBehavior.StopHost`) — bắt lỗi trong vòng lặp.
- Hosted service là singleton → dùng `IServiceScopeFactory` cho scoped service (Ngày 2).
- Chạy nhiều instance → mỗi instance đều chạy worker. Job chỉ được chạy một lần (cron gửi báo cáo) cần distributed lock, leader election, hoặc tách ra job scheduler (Hangfire, Quartz, Kubernetes CronJob).

### 3.3. Graceful shutdown

Khi deploy phiên bản mới hoặc scale down, Kubernetes gửi **SIGTERM** tới container, chờ `terminationGracePeriodSeconds` (mặc định 30s) rồi gửi **SIGKILL**. Mục tiêu: không cắt ngang request đang chạy, không làm hỏng việc nền dở dang.

Trình tự trong ASP.NET Core khi nhận SIGTERM:

```
 SIGTERM
   │
   ├─ 1. IHostApplicationLifetime.ApplicationStopping được kích hoạt
   ├─ 2. Kestrel ngừng nhận kết nối mới, chờ request đang chạy hoàn tất
   ├─ 3. Gọi StopAsync của hosted services (thứ tự ngược đăng ký)
   │      → BackgroundService: stoppingToken bị huỷ, chờ ExecuteAsync kết thúc
   ├─ 4. Tất cả trong giới hạn HostOptions.ShutdownTimeout (mặc định 30s từ .NET 8)
   └─ 5. ApplicationStopped → dispose DI container → process thoát
```

```csharp
builder.Services.Configure<HostOptions>(o =>
{
    o.ShutdownTimeout = TimeSpan.FromSeconds(25);   // < terminationGracePeriodSeconds của K8s
});

var app = builder.Build();
var lifetime = app.Services.GetRequiredService<IHostApplicationLifetime>();
lifetime.ApplicationStopping.Register(() => app.Logger.LogInformation("Đang tắt, ngừng nhận việc mới..."));
```

Vấn đề thực tế trên Kubernetes: việc gỡ pod khỏi Service endpoints và việc gửi SIGTERM diễn ra **song song**. Trong vài giây đầu, load balancer vẫn có thể gửi request mới tới pod đang tắt → lỗi 502. Cách xử lý phổ biến: thêm `preStop` hook ngủ vài giây để LB kịp cập nhật trước khi app bắt đầu tắt.

```yaml
spec:
  terminationGracePeriodSeconds: 40
  containers:
    - name: api
      lifecycle:
        preStop:
          exec:
            command: ["sleep", "10"]   # chờ LB rút traffic trước khi SIGTERM tới app
      readinessProbe:
        httpGet: { path: /health/ready, port: 8080 }
      livenessProbe:
        httpGet: { path: /health/live, port: 8080 }
```

Tổng thời gian: preStop (10s) + ShutdownTimeout (25s) phải nhỏ hơn `terminationGracePeriodSeconds` (40s). Việc nền dài không thể hoàn tất trong thời gian đó → phải thiết kế để **có thể dừng giữa chừng và làm tiếp** (checkpoint, message queue với ack — message chưa ack sẽ được giao lại cho instance khác).

## Tự kiểm tra

<details class="qa"><summary>Thay đổi nào cần version mới? Bạn chọn chiến lược versioning nào và vì sao?</summary>

Chỉ breaking change: xoá/đổi tên field, đổi kiểu, đổi ý nghĩa, thêm tham số bắt buộc. Thêm field/endpoint không cần. URL path (`/v1/`) phổ biến nhất vì rõ ràng, dễ route ở gateway và cache; header/media type giữ URL sạch nhưng khó thử. Dùng Asp.Versioning, báo version hỗ trợ/deprecated qua header, có lịch sunset và đo traffic version cũ trước khi gỡ.

</details>

<details class="qa"><summary>Offset vs keyset pagination?</summary>

Offset (`OFFSET/FETCH`) đơn giản, nhảy trang được, nhưng trang sâu chậm (DB đọc rồi bỏ) và trùng/sót khi dữ liệu thay đổi. Keyset dùng điều kiện `WHERE (CreatedAt, Id) < (last)` trên index → nhanh ổn định mọi trang, ổn định khi dữ liệu đổi, nhưng không nhảy trang N. Luôn giới hạn `pageSize` phía server; cursor nên mờ (opaque).

</details>

<details class="qa"><summary>Thiết kế idempotency key cho API thanh toán.</summary>

Client sinh UUID cho mỗi thao tác, gửi header `Idempotency-Key` và giữ nguyên khi retry. Server lưu bản ghi key (unique) + hash request + trạng thái + response, tốt nhất cùng transaction với thao tác. Key mới → xử lý và lưu response; key đã xong → trả response cũ; đang xử lý → 409; cùng key khác body → 422. Có TTL; truyền key cho bên thứ ba nếu họ hỗ trợ.

</details>

<details class="qa"><summary>ETag dùng để làm gì? Kết hợp với EF Core thế nào?</summary>

Hai công dụng: cache có điều kiện (`If-None-Match` → 304 tiết kiệm băng thông) và optimistic concurrency (`If-Match` khi PUT; phiên bản không khớp → 412) để chống lost update. Với EF Core: ETag sinh từ cột `rowversion`/concurrency token; khi update đặt OriginalValue = phiên bản client gửi, EF sinh `WHERE RowVersion=@old`, 0 dòng → `DbUpdateConcurrencyException` → 412.

</details>

<details class="qa"><summary>Rate limiter tích hợp của ASP.NET Core có hạn chế gì khi scale nhiều instance?</summary>

Bộ đếm nằm trong bộ nhớ từng instance nên giới hạn thực tế nhân theo số instance và không đồng nhất. Giới hạn toàn cục chính xác cần làm ở API gateway hoặc limiter dùng Redis. Nên partition theo user/API key (sau authentication), trả 429 kèm `Retry-After`.

</details>

<details class="qa"><summary>Liveness khác readiness thế nào? Vì sao không kiểm DB trong liveness?</summary>

Liveness fail → restart container; readiness fail → rút khỏi load balancer, không restart. Nếu liveness kiểm DB, DB chậm làm mọi pod bị restart đồng loạt (cascading failure) mà restart không sửa được DB. Liveness chỉ kiểm process; phụ thuộc như DB, cache, API ngoài đưa vào readiness.

</details>

<details class="qa"><summary>Mô tả graceful shutdown của ASP.NET Core trên Kubernetes.</summary>

SIGTERM → `ApplicationStopping` → Kestrel ngừng nhận kết nối mới và chờ request đang chạy → `StopAsync` hosted services, `stoppingToken` bị huỷ → tối đa `ShutdownTimeout` → dispose và thoát. Trên K8s cần preStop sleep vài giây để LB rút traffic trước, tổng preStop + ShutdownTimeout nhỏ hơn `terminationGracePeriodSeconds`; worker phải tôn trọng token và thiết kế để làm tiếp được nếu bị dừng giữa chừng.

</details>

## Nhớ nhanh

- Chỉ version khi breaking change; URL path phổ biến; Asp.Versioning; deprecate có lịch sunset.
- Keyset pagination cho bảng lớn; luôn giới hạn `pageSize`; cursor mờ.
- `Idempotency-Key` + bản ghi unique + response đã lưu → retry POST an toàn.
- ETag: `If-None-Match` → 304; `If-Match` + rowversion → 412 chống lost update.
- Rate limiter: fixed/sliding/token bucket/concurrency, partition theo user, 429 + Retry-After; nhiều instance → gateway/Redis.
- Output cache phía server, xoá theo tag, không cache request có Authorization mặc định; nén thường để proxy/CDN làm.
- Liveness chỉ kiểm process; readiness kiểm phụ thuộc.
- `BackgroundService`: bắt exception, tôn trọng `stoppingToken`, scope cho scoped service; graceful shutdown: preStop + ShutdownTimeout < grace period.

[← Về Tuần 2](/weeks/week-2)
