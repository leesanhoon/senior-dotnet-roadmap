# Tuần 5 · Ngày 6 – Observability

::: info Hôm nay học gì
Khi một request đi qua 6 service, 2 queue và 3 database, câu hỏi "vì sao chậm?" hay "lỗi ở đâu?" không thể trả lời bằng cách đọc log từng máy. Observability (khả năng quan sát) là năng lực hiểu trạng thái bên trong hệ thống từ dữ liệu nó phát ra. Hôm nay: 3 trụ cột logs/metrics/traces, OpenTelemetry trong .NET, distributed tracing với `Activity`, và cách đặt SLO, alert đúng triệu chứng, cùng .NET Aspire. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w5-16">3 trụ cột: logs, metrics, traces; OpenTelemetry trong .NET</Task>

<Task id="w5-17">Distributed tracing, <code>Activity</code>, trace context propagation</Task>

<Task id="w5-18">SLI/SLO/error budget, alert theo triệu chứng; giới thiệu .NET Aspire</Task>

## 1. Ba trụ cột và OpenTelemetry trong .NET

### 1.1. Monitoring vs observability

- **Monitoring**: theo dõi những thứ bạn **biết trước** sẽ hỏng (CPU > 90%, lỗi 5xx).
- **Observability**: trả lời được cả câu hỏi **chưa biết trước** ("vì sao chỉ khách hàng ở Đà Nẵng dùng iOS bị chậm khi thanh toán bằng ví X?") nhờ dữ liệu giàu ngữ cảnh, liên kết được với nhau.

### 1.2. Ba trụ cột

| Trụ cột | Là gì | Trả lời câu hỏi | Chi phí |
|---|---|---|---|
| Logs | Sự kiện rời rạc có thời gian | "Chuyện gì đã xảy ra?" | Cao (dung lượng) |
| Metrics | Số đo tổng hợp theo thời gian | "Có vấn đề không? Bao nhiêu?" | Thấp |
| Traces | Đường đi của một request qua các service | "Chậm/lỗi ở đâu?" | Trung bình (sampling) |

Quy trình điều tra điển hình: **metric** báo động (p99 tăng) → **trace** chỉ ra span chậm (query DB ở service Inventory) → **log** của span đó cho chi tiết (query nào, tham số gì). Muốn nhảy được giữa ba loại, chúng phải chung **TraceId**.

**Logs – structured logging**: log dạng cấu trúc (key-value/JSON) thay vì chuỗi tự do, để lọc và tổng hợp được.

```csharp
// ✅ Message template: OrderId là thuộc tính riêng, tìm kiếm được
logger.LogInformation("Đơn {OrderId} thanh toán {Amount} qua {Provider}", order.Id, amount, provider);

// ❌ Nội suy chuỗi: mất cấu trúc, tốn cấp phát dù log level bị tắt
logger.LogInformation($"Đơn {order.Id} thanh toán {amount}");
```

Với hot path, dùng source generator `LoggerMessage` để không cấp phát:

```csharp
public static partial class Log
{
    [LoggerMessage(EventId = 1001, Level = LogLevel.Warning,
        Message = "Thanh toán đơn {OrderId} bị từ chối: {Reason}")]
    public static partial void PaymentRejected(this ILogger logger, Guid orderId, string reason);
}
// Dùng: logger.PaymentRejected(order.Id, "Không đủ số dư");
```

**Metrics** gồm các loại instrument: **Counter** (chỉ tăng: số request), **UpDownCounter** (tăng giảm: số kết nối đang mở), **Histogram** (phân bố: latency → tính p50/p95/p99), **Gauge** (giá trị tức thời). Hai phương pháp chọn metric kinh điển:
- **RED** cho service: **R**ate (request/s), **E**rrors (tỷ lệ lỗi), **D**uration (latency).
- **USE** cho tài nguyên: **U**tilization, **S**aturation (hàng đợi), **E**rrors.

::: warning Cardinality
Mỗi tổ hợp giá trị tag (label) tạo một chuỗi thời gian riêng. Gắn tag `userId` hay `orderId` vào metric → hàng triệu chuỗi → hệ thống metric sập hoặc hoá đơn khổng lồ. Tag metric chỉ dùng giá trị có tập hữu hạn (endpoint, status code, region). Giá trị định danh cao để trong trace/log.
:::

### 1.3. OpenTelemetry là gì

**OpenTelemetry (OTel)** là chuẩn mở (CNCF) gồm API, SDK và giao thức **OTLP** để thu thập logs/metrics/traces **không phụ thuộc nhà cung cấp**. Bạn instrument một lần, rồi xuất sang Jaeger, Tempo, Prometheus, Grafana, Azure Monitor, Datadog… chỉ bằng đổi exporter.

Điểm đặc biệt của .NET: OTel **dùng lại API có sẵn trong runtime** chứ không bắt bạn dùng API riêng:

| Tín hiệu | API .NET | Gói OTel |
|---|---|---|
| Traces | `System.Diagnostics.ActivitySource` / `Activity` | `OpenTelemetry.Extensions.Hosting` |
| Metrics | `System.Diagnostics.Metrics.Meter` | (cùng) |
| Logs | `Microsoft.Extensions.Logging.ILogger` | (cùng) |

```
[App: ILogger, Meter, ActivitySource]
        │ OTel SDK (sampling, batching)
        ▼ OTLP (gRPC/HTTP)
[OpenTelemetry Collector] ──> Jaeger/Tempo (traces)
        (lọc, gắn thêm tag,  ──> Prometheus (metrics)
         sampling, định tuyến) ──> Loki/Elastic (logs)
```

**OpenTelemetry Collector** là tiến trình trung gian nhận dữ liệu, xử lý (lọc, tail sampling, xoá PII) rồi đẩy đi — app không cần biết backend cuối.

### 1.4. Cài OpenTelemetry trong ASP.NET Core (từng bước)

**Bước 1 – chạy Jaeger (nhận OTLP) để xem trace:**

```bash
docker run -d --name jaeger -p 16686:16686 -p 4317:4317 -p 4318:4318 jaegertracing/all-in-one:latest
dotnet add package OpenTelemetry.Extensions.Hosting
dotnet add package OpenTelemetry.Exporter.OpenTelemetryProtocol
dotnet add package OpenTelemetry.Instrumentation.AspNetCore
dotnet add package OpenTelemetry.Instrumentation.Http
dotnet add package OpenTelemetry.Instrumentation.Runtime
```

**Bước 2 – Program.cs:**

```csharp
using System.Diagnostics;
using System.Diagnostics.Metrics;
using OpenTelemetry.Logs;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddOpenTelemetry()
    .ConfigureResource(r => r.AddService(serviceName: "order-api", serviceVersion: "1.4.0"))
    .WithTracing(t => t
        .AddAspNetCoreInstrumentation()   // span cho mỗi request vào
        .AddHttpClientInstrumentation()   // span cho mỗi HTTP gọi ra + truyền traceparent
        .AddSource(Telemetry.SourceName)  // span tự tạo
        .SetSampler(new ParentBasedSampler(new TraceIdRatioBasedSampler(0.2))) // giữ 20%
        .AddOtlpExporter())
    .WithMetrics(m => m
        .AddAspNetCoreInstrumentation()   // http.server.request.duration ...
        .AddHttpClientInstrumentation()
        .AddRuntimeInstrumentation()      // GC, thread pool, exception
        .AddMeter(Telemetry.MeterName)
        .AddOtlpExporter());

builder.Logging.AddOpenTelemetry(l =>
{
    l.IncludeFormattedMessage = true;
    l.IncludeScopes = true;
    l.AddOtlpExporter(); // log tự gắn TraceId/SpanId của Activity hiện tại
});
// Endpoint mặc định: http://localhost:4317 (đổi bằng biến OTEL_EXPORTER_OTLP_ENDPOINT)

builder.Services.AddSingleton<OrderMetrics>();
var app = builder.Build();

app.MapPost("/orders", async (OrderMetrics metrics, ILogger<Program> log) =>
{
    using var activity = Telemetry.Source.StartActivity("ValidateOrder"); // span tự tạo
    activity?.SetTag("order.items", 3);
    await Task.Delay(50);
    metrics.OrderPlaced("VN");
    log.LogInformation("Đã tạo đơn");
    return Results.Ok();
});
app.Run();

public static class Telemetry
{
    public const string SourceName = "Shop.Orders";
    public const string MeterName = "Shop.Orders";
    public static readonly ActivitySource Source = new(SourceName);
}

// Metric nghiệp vụ dùng IMeterFactory (DI-friendly, test được)
public sealed class OrderMetrics
{
    private readonly Counter<long> _placed;
    public OrderMetrics(IMeterFactory factory)
    {
        var meter = factory.Create(Telemetry.MeterName);
        _placed = meter.CreateCounter<long>("shop.orders.placed", unit: "{order}",
            description: "Số đơn đã tạo");
    }
    public void OrderPlaced(string country) =>
        _placed.Add(1, new KeyValuePair<string, object?>("country", country)); // tag cardinality thấp
}
```

**Kết quả mong đợi:** gọi `POST /orders` vài lần, mở `http://localhost:16686`, chọn service `order-api` → thấy trace với span gốc `POST /orders` và span con `ValidateOrder` ~50ms. Xem nhanh metric tại máy: `dotnet-counters monitor -n <app> --counters Shop.Orders`.

## 2. Distributed tracing, Activity, trace context propagation

### 2.1. Khái niệm

- **Trace**: toàn bộ hành trình của một request, định danh bởi **TraceId** (16 byte).
- **Span**: một đơn vị công việc trong trace (xử lý request HTTP, một query DB, publish message), có **SpanId**, **ParentSpanId**, thời điểm bắt đầu/kết thúc, tag (attribute), event, status.
- Các span tạo thành cây:

```
TraceId = 4bf92f...
└─ POST /checkout            (gateway)         0────────────────────320ms
   └─ POST /orders           (order-api)        10───────────────300ms
      ├─ SELECT Stocks       (SQL)               20──40
      ├─ POST /payments      (payment-api)          50──────────260   ← chậm!
      │  └─ call bank API                            60────────250
      └─ publish OrderPlaced (RabbitMQ)                          270─280
```

### 2.2. Activity trong .NET

.NET dùng lớp `System.Diagnostics.Activity` để biểu diễn span (có từ trước khi OTel ra đời, nên tên khác). Bảng đối chiếu thuật ngữ:

| OpenTelemetry | .NET |
|---|---|
| Tracer | `ActivitySource` |
| Span | `Activity` |
| Attribute | `Activity.SetTag` |
| Span event | `Activity.AddEvent` |
| SpanKind | `ActivityKind` |
| Span status | `Activity.SetStatus` |

Lưu ý quan trọng:
- `ActivitySource.StartActivity(...)` trả về **null** nếu không có listener nào (OTel chưa đăng ký source đó, hoặc sampler loại bỏ) → luôn dùng `?.`. Đây là thiết kế để không tốn chi phí khi tracing tắt.
- `Activity.Current` là `AsyncLocal` — đi theo luồng async, nên span con tự biết cha.
- Ghi nhận lỗi: `activity?.SetStatus(ActivityStatusCode.Error, ex.Message)` và `activity?.AddException(ex)` (.NET 9).

```csharp
public async Task<Receipt> ChargeAsync(Order order, CancellationToken ct)
{
    using var activity = Telemetry.Source.StartActivity("ChargePayment", ActivityKind.Internal);
    activity?.SetTag("order.id", order.Id);          // trace chấp nhận cardinality cao
    activity?.SetTag("payment.provider", "vnpay");
    try
    {
        var receipt = await _gateway.ChargeAsync(order, ct);
        activity?.AddEvent(new ActivityEvent("charged"));
        return receipt;
    }
    catch (Exception ex)
    {
        activity?.SetStatus(ActivityStatusCode.Error, ex.Message);
        throw;
    }
}
```

### 2.3. Trace context propagation

Để các service ghép span vào cùng một trace, ngữ cảnh phải **đi theo request** qua ranh giới process. Chuẩn **W3C Trace Context** dùng header:

```
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01
             │  └──────── trace-id (16B) ──────┘ └─ parent span-id ┘ └ flags (01 = sampled)
             version
tracestate:  vendor=giá-trị   (tuỳ nhà cung cấp)
baggage:     tenant=acme,plan=gold  (dữ liệu nghiệp vụ lan truyền — cẩn thận kích thước/PII)
```

- **HTTP**: `HttpClient` tự chèn `traceparent` (qua `DiagnosticsHandler`), ASP.NET Core tự đọc ra → không cần code.
- **gRPC**: tương tự, qua HTTP/2 header.
- **Message**: broker không tự có. MassTransit, `Azure.Messaging.ServiceBus`, Confluent.Kafka (với instrumentation) chèn context vào **header message**. Nếu tự viết, dùng `Propagators.DefaultTextMapPropagator`:

```csharp
using OpenTelemetry;
using OpenTelemetry.Context.Propagation;

// PHÍA GỬI: chèn context của Activity hiện tại vào header message
var headers = new Dictionary<string, object?>();
using (var send = Telemetry.Source.StartActivity("orders publish", ActivityKind.Producer))
{
    Propagators.DefaultTextMapPropagator.Inject(
        new PropagationContext(send?.Context ?? default, Baggage.Current),
        headers,
        (h, key, value) => h[key] = value);
    // gửi message kèm headers (vd BasicProperties.Headers của RabbitMQ)
}

// PHÍA NHẬN: trích context từ header, tạo span Consumer làm con của span Producer
var parent = Propagators.DefaultTextMapPropagator.Extract(default, headers,
    (h, key) => h.TryGetValue(key, out var v) && v is not null
        ? new[] { v is byte[] b ? System.Text.Encoding.UTF8.GetString(b) : v.ToString()! }
        : Enumerable.Empty<string>());
Baggage.Current = parent.Baggage;
using var process = Telemetry.Source.StartActivity(
    "orders process", ActivityKind.Consumer, parent.ActivityContext);
```

Với xử lý theo lô (một span consume nhiều message của nhiều trace), dùng **span link** thay vì quan hệ cha-con.

### 2.4. Sampling

Lưu 100% trace ở hệ thống lớn rất đắt. Các kiểu:

| Kiểu | Quyết định lúc | Ưu / nhược |
|---|---|---|
| Head sampling | Bắt đầu trace (theo tỷ lệ TraceId) | Rẻ; có thể bỏ sót trace lỗi |
| Parent-based | Theo quyết định của cha | Giữ trace nguyên vẹn qua service |
| Tail sampling | Sau khi trace kết thúc (ở Collector) | Giữ được 100% trace lỗi/chậm; tốn bộ nhớ |

Cấu hình phổ biến: app `ParentBased(TraceIdRatio(x))`, Collector tail sampling giữ mọi trace lỗi hoặc > 1s.

### 2.5. Correlation log ↔ trace

Khi `Activity.Current` tồn tại, OTel logging tự gắn `TraceId`, `SpanId` vào mỗi log record. Nếu dùng Serilog/console JSON, bật `ActivityTrackingOptions` để scope log có TraceId:

```csharp
builder.Logging.Configure(o => o.ActivityTrackingOptions =
    ActivityTrackingOptions.TraceId | ActivityTrackingOptions.SpanId);
```

Trả `traceId` trong response lỗi (`ProblemDetails` của ASP.NET Core 8+ tự thêm `traceId` khi dùng `AddProblemDetails()`) để người dùng/support báo lại, bạn tra thẳng trace.

## 3. SLI/SLO/error budget, alert theo triệu chứng; .NET Aspire

### 3.1. Định nghĩa

- **SLI (Service Level Indicator)**: số đo chất lượng từ góc nhìn người dùng. Dạng chuẩn: **tỷ lệ sự kiện tốt / tổng sự kiện**. Vd: "tỷ lệ request `GET /products` trả về không phải 5xx và nhanh hơn 300ms".
- **SLO (Service Level Objective)**: mục tiêu cho SLI trong một cửa sổ thời gian. Vd: "99,9% request tốt trong 30 ngày".
- **SLA (Service Level Agreement)**: cam kết **hợp đồng** với khách hàng, có phạt; luôn lỏng hơn SLO nội bộ.
- **Error budget**: phần được phép hỏng = 1 − SLO.

| SLO | Error budget / 30 ngày |
|---|---|
| 99% | ~7,2 giờ |
| 99,9% | ~43 phút |
| 99,95% | ~21 phút |
| 99,99% | ~4,3 phút |

Error budget biến độ tin cậy thành **công cụ ra quyết định**: còn budget → deploy tính năng mạnh tay, thử nghiệm; cạn budget → đóng băng tính năng, tập trung ổn định. 100% không phải mục tiêu đúng — đắt vô hạn và người dùng không phân biệt được 99,99% với 100% (mạng di động của họ còn kém hơn).

### 3.2. Alert theo triệu chứng (symptom-based alerting)

| Alert theo nguyên nhân | Alert theo triệu chứng |
|---|---|
| CPU > 80% | Tỷ lệ lỗi checkout > 1% |
| Pod restart | p99 latency API > 1s |
| Queue có 1000 message | Đơn hàng xử lý trễ > 5 phút |
| Nhiều, nhiễu, có thể vô hại | Ít, phản ánh đúng nỗi đau người dùng |

Nguyên tắc: **page (đánh thức người trực) chỉ cho triệu chứng ảnh hưởng người dùng** và cần hành động ngay. Nguyên nhân (CPU, disk) dùng cho dashboard và ticket, không page lúc 3 giờ sáng. Mỗi alert phải có **runbook** (làm gì khi nhận).

Kỹ thuật nâng cao: **burn rate alert** — đo tốc độ tiêu error budget. Burn rate 1 = tiêu vừa hết budget đúng cuối cửa sổ. Ví dụ phổ biến cho SLO 30 ngày: page khi burn rate > 14,4 trong 1 giờ (tiêu 2% budget/giờ) **và** trong 5 phút (để xác nhận vẫn đang diễn ra); ticket khi burn rate > 1 trong 3 ngày.

Ví dụ biểu thức Prometheus cho SLI tỷ lệ lỗi (metric `http.server.request.duration` của ASP.NET Core khi xuất sang Prometheus có tên dạng `http_server_request_duration_seconds`):

```yaml
# Tỷ lệ request lỗi 5xx trong 5 phút của order-api
- alert: OrderApiHighErrorBurnRate
  expr: |
    sum(rate(http_server_request_duration_seconds_count{job="order-api",http_response_status_code=~"5.."}[5m]))
    /
    sum(rate(http_server_request_duration_seconds_count{job="order-api"}[5m]))
    > (14.4 * 0.001)
  for: 2m
  labels: { severity: page }
  annotations:
    summary: "order-api đang tiêu error budget quá nhanh"
    runbook: "https://wiki.noi-bo/runbooks/order-api-errors"
```

Health check khác observability: `/health/live` (process còn sống?) và `/health/ready` (sẵn sàng nhận traffic? DB kết nối được?) dùng cho orchestrator (Kubernetes), không thay thế được SLO.

### 3.3. Giới thiệu .NET Aspire

**.NET Aspire** là bộ công cụ có định kiến (opinionated) của Microsoft giúp xây dựng, chạy local và triển khai ứng dụng phân tán trong .NET. Ba phần chính:

1. **App Host (orchestration)**: một project C# mô tả toàn bộ hệ thống — service nào, Redis, PostgreSQL, RabbitMQ nào, ai tham chiếu ai. Chạy `dotnet run` là khởi động tất cả (container cho hạ tầng), tự cấu hình connection string và service discovery.
2. **Service Defaults**: project dùng chung cấu hình OpenTelemetry (logs, metrics, traces), health check, service discovery, resilience mặc định cho mọi service.
3. **Integrations**: gói client cho Redis, PostgreSQL, RabbitMQ, Kafka, Azure… có sẵn health check, telemetry, retry.

Kèm theo là **Aspire Dashboard**: giao diện web xem log có cấu trúc, trace, metrics của mọi service ngay khi dev — không cần dựng Jaeger/Prometheus. Dashboard nhận OTLP nên cũng chạy độc lập được bằng container.

```csharp
// AppHost/Program.cs
var builder = DistributedApplication.CreateBuilder(args);

var cache = builder.AddRedis("cache");
var postgres = builder.AddPostgres("pg").AddDatabase("ordersdb");
var rabbit = builder.AddRabbitMQ("messaging");

var orders = builder.AddProject<Projects.Order_Api>("orders")
    .WithReference(postgres)    // tự bơm ConnectionStrings__ordersdb
    .WithReference(rabbit)
    .WithReference(cache);

builder.AddProject<Projects.Gateway>("gateway")
    .WithReference(orders)      // gateway gọi được "https+http://orders"
    .WithExternalHttpEndpoints();

builder.Build().Run();
```

```csharp
// Order.Api/Program.cs
var builder = WebApplication.CreateBuilder(args);
builder.AddServiceDefaults();                 // OTel + health + discovery + resilience
builder.AddNpgsqlDbContext<OrdersDb>("ordersdb"); // integration: tự lấy connection string
var app = builder.Build();
app.MapDefaultEndpoints();                    // /health, /alive (môi trường dev)
app.Run();
```

Khi nào nên dùng: dự án nhiều service .NET cần trải nghiệm dev local tốt và observability sẵn có. Lưu ý: Aspire chủ yếu giải quyết **dev-time** và sinh manifest/triển khai (Azure Container Apps, Kubernetes qua công cụ hỗ trợ); production vẫn cần hạ tầng observability thật (Grafana stack, Azure Monitor…).

## Tự kiểm tra

<details class="qa"><summary>Logs, metrics, traces khác nhau thế nào và dùng phối hợp ra sao?</summary>

Metrics: số tổng hợp rẻ, dùng cho dashboard/alert ("có vấn đề không"). Traces: đường đi một request qua các service, chỉ ra chậm/lỗi ở span nào ("ở đâu"). Logs: chi tiết sự kiện ("chuyện gì"). Phối hợp: alert từ metric → mở trace mẫu (exemplar) → xem log có cùng TraceId. Cần structured logging và TraceId gắn vào log.

</details>

<details class="qa"><summary>OpenTelemetry trong .NET dùng API nào? Vì sao <code>StartActivity</code> có thể trả null?</summary>

.NET dùng API có sẵn: `ActivitySource`/`Activity` cho trace, `Meter` cho metrics, `ILogger` cho logs; OTel SDK chỉ lắng nghe và xuất. `StartActivity` trả null khi không có listener nào đăng ký source đó hoặc sampler quyết định không ghi — tránh chi phí khi tracing tắt, nên luôn dùng `activity?.`.

</details>

<details class="qa"><summary>Trace context truyền qua message queue thế nào?</summary>

Theo W3C Trace Context: phía gửi chèn `traceparent` (và `tracestate`, `baggage`) vào header message bằng propagator; phía nhận trích ra và tạo span `Consumer` có parent là context đó (hoặc span link khi xử lý theo lô). MassTransit, Service Bus SDK làm sẵn; tự viết thì dùng `Propagators.DefaultTextMapPropagator.Inject/Extract`.

</details>

<details class="qa"><summary>Head sampling và tail sampling khác nhau thế nào?</summary>

Head sampling quyết định ngay khi trace bắt đầu (vd giữ 10% theo TraceId) — rẻ nhưng có thể bỏ mất trace lỗi hiếm. Tail sampling quyết định sau khi trace hoàn tất, thường ở OpenTelemetry Collector — giữ được mọi trace lỗi/chậm, nhưng phải đệm toàn bộ span trong bộ nhớ và các span của một trace phải về cùng một collector.

</details>

<details class="qa"><summary>SLO 99,9% nghĩa là gì và error budget dùng để làm gì?</summary>

99,9% sự kiện (request) phải "tốt" theo SLI trong cửa sổ (vd 30 ngày) → được phép hỏng 0,1% ≈ 43 phút. Error budget là công cụ cân bằng tốc độ và ổn định: còn budget thì tiếp tục ra tính năng, cạn thì ưu tiên độ tin cậy. Alert dựa trên burn rate (tốc độ tiêu budget) thay vì ngưỡng tĩnh.

</details>

<details class="qa"><summary>Vì sao nên alert theo triệu chứng thay vì nguyên nhân?</summary>

Triệu chứng (lỗi, latency người dùng thấy) mới là điều quan trọng; nguyên nhân (CPU cao) có thể vô hại hoặc không bao phủ hết các kiểu hỏng. Alert theo nguyên nhân gây nhiễu, mệt mỏi cảnh báo (alert fatigue), người trực bỏ qua. Page chỉ cho triệu chứng cần hành động ngay, có runbook; nguyên nhân dùng để chẩn đoán trên dashboard.

</details>

## Nhớ nhanh

- Metrics → có vấn đề không; traces → ở đâu; logs → chi tiết. Liên kết bằng TraceId.
- Structured logging với message template; `LoggerMessage` cho hot path; metric tag cardinality thấp.
- OTel .NET: `ActivitySource`/`Activity`, `Meter`/`IMeterFactory`, `ILogger` + `AddOpenTelemetry()` + OTLP exporter.
- W3C `traceparent` = version-traceId-spanId-flags; HTTP/gRPC tự truyền, message phải chèn header.
- `StartActivity` có thể null → `?.`; lỗi → `SetStatus(Error)`.
- Sampling: parent-based ở app, tail sampling ở Collector để giữ trace lỗi.
- SLI = tốt/tổng; SLO = mục tiêu; error budget = 1 − SLO; alert theo burn rate và triệu chứng, có runbook.
- .NET Aspire: AppHost + ServiceDefaults + Integrations + Dashboard — dev local phân tán có sẵn observability.

[← Về Tuần 5](/weeks/week-5)
