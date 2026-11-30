# Tuần 5 · Ngày 4 – Resilience

::: info Hôm nay học gì
Trong hệ phân tán, lỗi mạng, service chậm, quá tải là chuyện **bình thường**, không phải ngoại lệ. Resilience (khả năng chống chịu) là tập kỹ thuật giúp hệ thống xuống cấp nhẹ nhàng thay vì sập dây chuyền. Hôm nay bạn nắm 5 pattern cốt lõi, viết được pipeline bằng Polly v8 và `Microsoft.Extensions.Http.Resilience`, và hiểu vì sao retry sai cách có thể tự "DDoS" chính mình. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w5-10">Retry + exponential backoff + jitter, timeout, circuit breaker, bulkhead, fallback</Task>

<Task id="w5-11">Polly v8 / <code>Microsoft.Extensions.Resilience</code></Task>

<Task id="w5-12">Retry storm, idempotency khi retry</Task>

## 1. Năm pattern resilience

### 1.1. Lỗi trong hệ phân tán trông như thế nào

| Loại lỗi | Ví dụ | Retry có ích? |
|---|---|---|
| Tạm thời (transient) | Rớt gói, 503, 429, deadlock DB | Có |
| Chậm (latency) | Service GC dài, query chậm | Có giới hạn, cần timeout |
| Quá tải kéo dài | Dependency chết 10 phút | Không — cần circuit breaker |
| Vĩnh viễn | 400, 401, 404, validation | Không bao giờ |

Lỗi đáng sợ nhất không phải "chết hẳn" mà là **chậm**: service phía sau không trả lời, request phía trước giữ thread/connection/bộ nhớ, hàng đợi phình ra, rồi service phía trước cũng chết → **cascading failure** (lỗi dây chuyền).

### 1.2. Timeout

Mọi lời gọi qua mạng **phải** có timeout. `HttpClient` mặc định timeout 100 giây — quá dài với API nội bộ. Hai tầng timeout:

- **Attempt timeout**: mỗi lần thử tối đa bao lâu (vd 2 giây).
- **Total timeout**: tổng cả các lần retry tối đa bao lâu (vd 10 giây) — phải nhỏ hơn timeout của người gọi phía trên, nếu không bạn đang làm việc mà không ai chờ kết quả.

Cách chọn: dựa trên p99 latency thực tế của dependency, cộng biên. Truyền `CancellationToken` xuyên suốt để khi timeout thì công việc thực sự dừng.

### 1.3. Retry + exponential backoff + jitter

- **Retry**: thử lại lỗi tạm thời.
- **Exponential backoff**: khoảng chờ tăng luỹ thừa: 200ms, 400ms, 800ms, 1,6s… cho dependency thời gian hồi phục.
- **Jitter**: cộng ngẫu nhiên vào khoảng chờ. Không có jitter, 10.000 client lỗi cùng lúc sẽ retry **cùng lúc** ở 200ms, 400ms… tạo các đợt sóng tải đồng bộ (thundering herd).

```
Không jitter:   ||||||        ||||||          ||||||     (sóng đồng bộ)
Có jitter:      | || | || |  | |  || | |  |  | || |     (tải trải đều)
```

Công thức "full jitter" phổ biến: `delay = random(0, min(cap, base * 2^attempt))`. Polly v8 dùng thuật toán "decorrelated jitter" cải tiến khi `UseJitter = true`.

Chỉ retry khi: lỗi tạm thời **và** thao tác idempotent (GET, PUT, DELETE, hoặc POST có idempotency key). Tôn trọng header `Retry-After` khi nhận 429/503.

### 1.4. Circuit breaker

Như cầu dao điện: khi dependency lỗi liên tục, ngừng gọi một thời gian để (1) fail nhanh, không lãng phí tài nguyên, (2) cho dependency thở.

```
          tỷ lệ lỗi > ngưỡng
 ┌────────┐ ─────────────────> ┌──────┐
 │ CLOSED │                    │ OPEN │  mọi lời gọi bị từ chối ngay
 └────────┘ <──┐               └──────┘  (BrokenCircuitException)
     ▲         │ thử OK            │ hết BreakDuration
     │     ┌───────────┐ <─────────┘
     └─────│ HALF-OPEN │ ── thử lỗi ──> OPEN
           └───────────┘  cho 1 lời gọi thử
```

Polly v8 dùng ngưỡng theo **tỷ lệ lỗi trong cửa sổ thời gian** (`FailureRatio`, `SamplingDuration`, `MinimumThroughput`) thay vì đếm số lỗi liên tiếp — tránh mở mạch vì vài lỗi lẻ khi tải thấp.

### 1.5. Bulkhead

Tên lấy từ vách ngăn tàu thuỷ: một khoang thủng không làm chìm cả tàu. Trong phần mềm: **giới hạn số lời gọi đồng thời** tới một dependency, để dependency chậm không ăn hết thread/connection của toàn service.

Ví dụ: service có 200 request đồng thời; giới hạn tối đa 20 request tới `Recommendation`. Khi Recommendation chậm, chỉ 20 request bị kẹt; 180 request khác (thanh toán, giỏ hàng) vẫn chạy. Trong Polly v8 bulkhead là **concurrency limiter** (dựa trên `System.Threading.RateLimiting`).

### 1.6. Fallback

Khi mọi thứ thất bại, trả về **giá trị thay thế có ý nghĩa** thay vì lỗi: danh sách gợi ý mặc định, dữ liệu cache cũ (stale), "tính năng tạm thời không khả dụng". Fallback là quyết định **nghiệp vụ** — với thanh toán, fallback không được là "coi như thành công".

### 1.7. Thứ tự lồng nhau

Pipeline chạy từ ngoài vào trong. Thứ tự khuyến nghị:

```
Fallback → Total timeout → Retry → Circuit breaker → Attempt timeout → [lời gọi]
          (ngoài cùng)                                                  (trong cùng)
```

- Circuit breaker **bên trong** retry: mỗi lần thử đều được breaker đếm; khi mạch mở, retry nhận `BrokenCircuitException` (có thể cấu hình không retry).
- Attempt timeout **trong cùng**: mỗi lần thử có giới hạn riêng; lỗi timeout được retry.

## 2. Polly v8 và Microsoft.Extensions.Resilience

### 2.1. Polly v8 thay đổi gì so với v7

| v7 | v8 |
|---|---|
| `Policy.Handle<T>().WaitAndRetryAsync(...)` | `ResiliencePipelineBuilder().AddRetry(options)` |
| `Policy.WrapAsync(...)` | Thứ tự `Add...` trong builder |
| Nhiều cấp phát | Hiệu năng cao, gần như không cấp phát |
| Telemetry tự làm | Tích hợp sẵn logging/metrics |
| Bulkhead policy | `AddConcurrencyLimiter` (Polly.RateLimiting) |

Polly v8 có hai lớp: **non-generic** `ResiliencePipeline` (cho mọi kiểu trả về, xử lý exception) và **generic** `ResiliencePipeline` có kiểu kết quả (dùng `ResiliencePipelineBuilder` có tham số kiểu, xử lý được cả kết quả như HTTP 503).

### 2.2. Pipeline độc lập

```bash
dotnet add package Polly.Core
dotnet add package Polly.RateLimiting
```

```csharp
using Polly;
using Polly.CircuitBreaker;
using Polly.Retry;
using Polly.Timeout;

var pipeline = new ResiliencePipelineBuilder()
    // Tổng thời gian tối đa (ngoài cùng)
    .AddTimeout(TimeSpan.FromSeconds(10))
    .AddRetry(new RetryStrategyOptions
    {
        MaxRetryAttempts = 3,
        Delay = TimeSpan.FromMilliseconds(200),
        BackoffType = DelayBackoffType.Exponential,
        UseJitter = true,
        // Chỉ retry lỗi tạm thời
        ShouldHandle = new PredicateBuilder()
            .Handle<HttpRequestException>()
            .Handle<TimeoutRejectedException>(),
        OnRetry = args =>
        {
            Console.WriteLine($"Retry lần {args.AttemptNumber + 1} sau {args.RetryDelay}");
            return ValueTask.CompletedTask;
        }
    })
    .AddCircuitBreaker(new CircuitBreakerStrategyOptions
    {
        FailureRatio = 0.5,                          // ≥50% lỗi
        SamplingDuration = TimeSpan.FromSeconds(30), // trong 30s
        MinimumThroughput = 20,                      // và có ít nhất 20 lời gọi
        BreakDuration = TimeSpan.FromSeconds(15),    // mở mạch 15s
        ShouldHandle = new PredicateBuilder().Handle<HttpRequestException>()
    })
    // Bulkhead: tối đa 20 lời gọi song song, 10 chờ, còn lại bị từ chối
    .AddConcurrencyLimiter(permitLimit: 20, queueLimit: 10)
    // Timeout mỗi lần thử (trong cùng)
    .AddTimeout(TimeSpan.FromSeconds(2))
    .Build();

using var http = new HttpClient();
var body = await pipeline.ExecuteAsync(
    async ct => await http.GetStringAsync("https://localhost:5001/slow", ct),
    CancellationToken.None);
```

### 2.3. Fallback với pipeline generic

```csharp
using Polly.Fallback;

var recommendationPipeline = new ResiliencePipelineBuilder<IReadOnlyList<string>>()
    .AddFallback(new FallbackStrategyOptions<IReadOnlyList<string>>
    {
        ShouldHandle = new PredicateBuilder<IReadOnlyList<string>>()
            .Handle<Exception>(),                 // bất kỳ lỗi nào sau các lớp trong
        FallbackAction = _ => Outcome.FromResultAsValueTask<IReadOnlyList<string>>(
            ["sp-ban-chay-1", "sp-ban-chay-2"])  // gợi ý mặc định
    })
    .AddTimeout(TimeSpan.FromMilliseconds(300))   // gợi ý không đáng để người dùng chờ lâu
    .Build();
```

### 2.4. Dependency injection: `Microsoft.Extensions.Resilience`

Gói `Microsoft.Extensions.Resilience` (xây trên Polly v8) đăng ký pipeline vào DI theo key, có sẵn telemetry (log + metrics `polly.*` theo OpenTelemetry) và hot-reload cấu hình.

```csharp
builder.Services.AddResiliencePipeline("inventory-db", b =>
{
    b.AddRetry(new RetryStrategyOptions
    {
        MaxRetryAttempts = 2,
        BackoffType = DelayBackoffType.Exponential,
        UseJitter = true,
        ShouldHandle = new PredicateBuilder().Handle<TimeoutException>()
    })
    .AddTimeout(TimeSpan.FromSeconds(3));
});

// Sử dụng
public class InventoryService(ResiliencePipelineProvider<string> provider, AppDbContext db)
{
    private readonly ResiliencePipeline _pipeline = provider.GetPipeline("inventory-db");

    public ValueTask<int> GetStockAsync(string sku, CancellationToken ct) =>
        _pipeline.ExecuteAsync(async token =>
            await db.Stocks.Where(s => s.Sku == sku).Select(s => s.Quantity).SingleAsync(token), ct);
}
```

### 2.5. HttpClient: `Microsoft.Extensions.Http.Resilience`

Với HTTP, dùng gói `Microsoft.Extensions.Http.Resilience`. Cách nhanh nhất là **standard handler**:

```csharp
builder.Services.AddHttpClient<PaymentClient>(c => c.BaseAddress = new Uri("https://payment.internal"))
    .AddStandardResilienceHandler(o =>
    {
        o.AttemptTimeout.Timeout = TimeSpan.FromSeconds(2);
        o.TotalRequestTimeout.Timeout = TimeSpan.FromSeconds(10);
        o.Retry.MaxRetryAttempts = 3;
        o.CircuitBreaker.SamplingDuration = TimeSpan.FromSeconds(30); // ≥ 2 × AttemptTimeout
        o.CircuitBreaker.BreakDuration = TimeSpan.FromSeconds(15);
    });
```

Standard handler gồm 5 lớp theo thứ tự: **rate limiter** (concurrency, mặc định 1000) → **total timeout** (30s) → **retry** (3 lần, exponential + jitter, xử lý 408/429/5xx và `HttpRequestException`, tôn trọng `Retry-After`) → **circuit breaker** (tỷ lệ lỗi 10%, cửa sổ 30s, tối thiểu 100 request, mở 5s) → **attempt timeout** (10s).

Lưu ý: standard handler **retry cả POST** theo mặc định. Với API không idempotent, tắt retry cho phương thức không an toàn:

```csharp
.AddStandardResilienceHandler(o => o.Retry.DisableForUnsafeHttpMethods()); // không retry POST/PATCH/...
```

Muốn tự xây pipeline cho HTTP: `AddResilienceHandler("payment", builder => { ... })` với builder kiểu kết quả `HttpResponseMessage`. Ngoài ra có `AddStandardHedgingHandler()` — gửi song song request dự phòng tới instance khác khi request đầu quá chậm (giảm tail latency, chỉ dùng cho thao tác idempotent).

### 2.6. Thực hành: quan sát circuit breaker

1. Tạo API `FlakyApi` có endpoint `/pay` trả 500 với xác suất 70%.
2. Tạo `Client` dùng `AddStandardResilienceHandler`, gọi 200 lần trong vòng lặp.
3. Bật log mức `Information` cho `Polly`.

**Kết quả mong đợi:** log thấy `Execution attempt ... Handled: True` (retry), sau khi đủ 100 request và tỷ lệ lỗi > 10% sẽ thấy `Circuit Breaker opened`, các lời gọi sau ném `BrokenCircuitException` ngay lập tức (không gọi FlakyApi), sau 5s `half-opened`.

## 3. Retry storm và idempotency khi retry

### 3.1. Retry storm (bão retry) – retry khuếch đại theo tầng

```
Client ─(3 lần)─> Gateway ─(3 lần)─> Order ─(3 lần)─> Payment ─(3 lần)─> DB
Số lời gọi tới DB khi DB lỗi: 3 × 3 × 3 × 3 = 81 lần cho 1 request người dùng!
```

Khi DB đang quá tải (lý do lỗi), mỗi tầng retry nhân tải lên, khiến DB không bao giờ hồi phục. Đây là một nguyên nhân phổ biến của sự cố lớn.

Cách phòng:

| Kỹ thuật | Ý tưởng |
|---|---|
| Retry ở **một tầng** | Thường là tầng gần dependency nhất; tầng trên không retry |
| Retry budget | Tổng retry ≤ ~10–20% số request (token bucket cho retry) |
| Circuit breaker | Ngừng gọi khi lỗi cao |
| Backoff + jitter | Trải tải theo thời gian |
| Total timeout + deadline propagation | Không làm việc khi caller đã bỏ cuộc |
| Phân biệt lỗi | Không retry 4xx, không retry khi quá tải (503 có `Retry-After` dài) |
| Load shedding | Server chủ động từ chối sớm (429) khi quá tải |

Deadline propagation: truyền thời hạn còn lại xuống các tầng dưới (gRPC có sẵn deadline; HTTP tự truyền header hoặc dùng `CancellationToken` + `TotalRequestTimeout` nhỏ dần theo tầng).

### 3.2. Idempotency khi retry

Retry chỉ an toàn nếu thao tác **idempotent**: thực hiện nhiều lần cho kết quả như một lần. Vấn đề kinh điển: client gửi `POST /payments`, server trừ tiền thành công, nhưng response bị mất do timeout → client retry → trừ tiền **lần hai**.

Giải pháp chuẩn: **Idempotency-Key**. Client sinh một khoá duy nhất (UUID) cho mỗi ý định nghiệp vụ, gửi trong header; server lưu khoá + kết quả; lần sau cùng khoá → trả lại kết quả cũ, không thực hiện lại.

```
POST /payments  Idempotency-Key: 7b1e...   → xử lý, lưu (key, 201, body)
POST /payments  Idempotency-Key: 7b1e...   → tìm thấy key → trả lại 201, body cũ
POST /payments  Idempotency-Key: 7b1e... (đang xử lý)  → 409 Conflict
```

Cài bằng ASP.NET Core minimal API + bảng SQL:

```csharp
public class IdempotencyRecord
{
    public string Key { get; set; } = default!;        // PK
    public string RequestHash { get; set; } = default!; // chống dùng lại key cho body khác
    public int? StatusCode { get; set; }                // null = đang xử lý
    public string? ResponseBody { get; set; }
    public DateTime CreatedUtc { get; set; }
}

app.MapPost("/payments", async (
    [FromHeader(Name = "Idempotency-Key")] string? key,
    PaymentRequest req, AppDbContext db, IPaymentService svc, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(key))
        return Results.BadRequest("Thiếu Idempotency-Key");

    var hash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(req)));

    // 1) Giành quyền xử lý bằng INSERT – PK đảm bảo chỉ 1 request thắng
    db.Add(new IdempotencyRecord { Key = key, RequestHash = hash, CreatedUtc = DateTime.UtcNow });
    try
    {
        await db.SaveChangesAsync(ct);
    }
    catch (DbUpdateException)
    {
        db.ChangeTracker.Clear();
        var existing = await db.Set<IdempotencyRecord>().AsNoTracking().SingleAsync(r => r.Key == key, ct);
        if (existing.RequestHash != hash)
            return Results.UnprocessableEntity("Key đã dùng cho request khác");
        if (existing.StatusCode is null)
            return Results.Conflict("Request cùng key đang được xử lý");
        // 2) Trả lại kết quả đã lưu
        return Results.Content(existing.ResponseBody, "application/json", statusCode: existing.StatusCode);
    }

    // 3) Thực hiện nghiệp vụ (truyền key xuống cổng thanh toán nếu hỗ trợ)
    var result = await svc.ChargeAsync(req, idempotencyKey: key, ct);

    // 4) Lưu kết quả
    var record = await db.Set<IdempotencyRecord>().SingleAsync(r => r.Key == key, ct);
    record.StatusCode = StatusCodes.Status201Created;
    record.ResponseBody = JsonSerializer.Serialize(result);
    await db.SaveChangesAsync(ct);

    return Results.Created($"/payments/{result.Id}", result);
});

public record PaymentRequest(Guid OrderId, decimal Amount);
```

Điểm cần nói thêm khi phỏng vấn:
- Lý tưởng là bước 3 và bước 4 cùng một transaction DB (khi nghiệp vụ cũng ghi vào cùng DB).
- Bản ghi "đang xử lý" bị kẹt (process crash giữa chừng) → cần thời hạn để cho phép thử lại, và nghiệp vụ bên trong cũng idempotent theo key.
- Khoá có TTL (vd 24h), dọn dẹp định kỳ.
- Có thể lưu ở Redis (`SET key value NX EX 86400`) cho nhanh, nhưng đánh đổi độ bền.

::: danger Bẫy phỏng vấn
"Tôi bật retry cho HttpClient gọi payment là xong" → người phỏng vấn sẽ hỏi ngay "POST bị retry thì sao?". Luôn ghép retry với idempotency key, hoặc tắt retry cho phương thức không an toàn.
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao cần jitter khi đã có exponential backoff?</summary>

Backoff luỹ thừa vẫn khiến mọi client lỗi cùng lúc retry ở cùng các mốc thời gian (200ms, 400ms…), tạo các đợt sóng tải đồng bộ đánh vào dependency đang yếu. Jitter thêm ngẫu nhiên để trải đều các lần retry, giảm đỉnh tải, giúp hồi phục nhanh hơn.

</details>

<details class="qa"><summary>Circuit breaker và retry nên đặt theo thứ tự nào? Vì sao?</summary>

Retry ở ngoài, circuit breaker ở trong (và attempt timeout trong cùng). Như vậy mỗi lần thử đều được breaker thống kê; khi mạch mở, các lần retry còn lại bị từ chối ngay thay vì tiếp tục đánh vào dependency. Thêm total timeout ngoài cùng để giới hạn tổng thời gian.

</details>

<details class="qa"><summary>Bulkhead giải quyết vấn đề gì?</summary>

Cô lập tài nguyên theo dependency: giới hạn số lời gọi đồng thời tới một dependency để khi nó chậm, chỉ phần tài nguyên được cấp cho nó bị kẹt, các chức năng khác vẫn chạy. Trong Polly v8 là `AddConcurrencyLimiter`; mức hạ tầng có thể là pool connection/thread riêng, hoặc tách deployment.

</details>

<details class="qa"><summary><code>AddStandardResilienceHandler</code> gồm những gì và có bẫy gì?</summary>

5 lớp: concurrency rate limiter → total timeout 30s → retry 3 lần exponential + jitter (408/429/5xx, tôn trọng Retry-After) → circuit breaker (10% lỗi trong 30s, tối thiểu 100 request, mở 5s) → attempt timeout 10s. Bẫy: mặc định retry cả POST → với API không idempotent phải `DisableForUnsafeHttpMethods()` hoặc dùng idempotency key; và các giá trị mặc định (attempt timeout 10s) thường quá dài cho API nội bộ.

</details>

<details class="qa"><summary>Retry storm là gì và phòng thế nào?</summary>

Mỗi tầng trong chuỗi gọi đều retry → số lời gọi tới tầng dưới cùng nhân theo cấp số (3 tầng × 3 lần = 27×) đúng lúc nó đang quá tải → không thể hồi phục. Phòng: chỉ retry ở một tầng, retry budget, circuit breaker, backoff + jitter, deadline propagation, không retry lỗi quá tải/4xx, server load shedding trả 429.

</details>

<details class="qa"><summary>Thiết kế API thanh toán an toàn khi client retry.</summary>

Bắt client gửi `Idempotency-Key`. Server INSERT bản ghi key (PK) để giành quyền xử lý; nếu trùng: so hash request (khác → 422), đang xử lý → 409, đã xong → trả lại response đã lưu. Xử lý xong lưu status + body. Truyền key xuống cổng thanh toán. TTL cho key, xử lý bản ghi kẹt. Nghiệp vụ bên trong cũng idempotent (unique theo OrderId).

</details>

## Nhớ nhanh

- Mọi lời gọi mạng phải có timeout: attempt timeout + total timeout.
- Retry chỉ cho lỗi tạm thời + thao tác idempotent; backoff luỹ thừa + **jitter**; tôn trọng `Retry-After`.
- Circuit breaker: Closed → Open (fail nhanh) → Half-open; Polly v8 dùng tỷ lệ lỗi trong cửa sổ.
- Bulkhead = giới hạn đồng thời theo dependency (`AddConcurrencyLimiter`); fallback = giá trị thay thế có nghĩa nghiệp vụ.
- Thứ tự: fallback → total timeout → retry → breaker → attempt timeout.
- `AddStandardResilienceHandler` cho HttpClient; `AddResiliencePipeline` + `ResiliencePipelineProvider` cho code khác.
- Retry storm: retry một tầng, retry budget, deadline propagation.
- POST cần **Idempotency-Key** + bảng lưu kết quả; chốt chặn là unique key.

[← Về Tuần 5](/weeks/week-5)
