# Tuần 5 · Ngày 5 – Giao tiếp giữa service

::: info Hôm nay học gì
Chọn sai kiểu giao tiếp giữa các service là cách nhanh nhất để biến microservice thành "distributed monolith". Hôm nay bạn so sánh REST, gRPC và messaging để chọn đúng; dựng API Gateway bằng YARP, hiểu BFF và service discovery; và học cách thay đổi contract mà không làm gãy client đang chạy. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w5-13">REST vs gRPC vs messaging — khi nào dùng gì</Task>

<Task id="w5-14">API Gateway (YARP), BFF, service discovery</Task>

<Task id="w5-15">Versioning contract, backward compatibility</Task>

## 1. REST vs gRPC vs messaging

### 1.1. Đồng bộ và bất đồng bộ

- **Đồng bộ (synchronous)**: caller gửi request và **chờ** response (REST, gRPC). Đơn giản, có kết quả ngay, nhưng caller phụ thuộc callee còn sống và nhanh.
- **Bất đồng bộ (asynchronous)**: caller gửi message rồi đi tiếp (messaging). Tách rời thời gian, chịu tải đột biến tốt, nhưng phức tạp hơn (eventual consistency, debug khó hơn).

Quy tắc ngón tay cái: chuỗi gọi đồng bộ càng dài thì availability càng giảm (tích các xác suất) và latency càng cộng dồn. Tránh chuỗi đồng bộ quá 2–3 tầng.

### 1.2. REST

REST dùng HTTP + resource + JSON. Ưu: phổ biến, trình duyệt gọi được, dễ debug bằng curl, HTTP cache, công cụ phong phú (OpenAPI). Nhược: JSON dài dòng, không có contract chặt (trừ khi dùng OpenAPI), HTTP/1.1 một request mỗi lúc trên connection.

### 1.3. gRPC

gRPC dùng **HTTP/2** + **Protocol Buffers** (protobuf – định dạng nhị phân có schema). Contract viết trong file `.proto`, sinh code client/server.

- Payload nhị phân nhỏ (thường nhỏ hơn JSON vài lần), serialize nhanh.
- HTTP/2 multiplexing: nhiều lời gọi song song trên một connection.
- 4 kiểu: unary, server streaming, client streaming, bidirectional streaming.
- Có sẵn **deadline** (timeout lan truyền) và cancellation.
- Nhược: trình duyệt không gọi trực tiếp (cần gRPC-Web hoặc JSON transcoding), khó đọc bằng mắt, cần HTTP/2 xuyên suốt (một số load balancer L7 cũ không hỗ trợ), load balancing phức tạp hơn vì connection sống lâu.

**Ví dụ đầy đủ:**

```bash
dotnet new grpc -n InventoryGrpc
```

```protobuf
// Protos/inventory.proto
syntax = "proto3";
option csharp_namespace = "InventoryGrpc";

service Inventory {
  rpc GetStock (GetStockRequest) returns (StockReply);
  rpc WatchStock (GetStockRequest) returns (stream StockReply); // server streaming
}

message GetStockRequest { string sku = 1; }
message StockReply {
  string sku = 1;
  int32 quantity = 2;
}
```

```csharp
// Services/InventoryService.cs – server
using Grpc.Core;
namespace InventoryGrpc;

public class InventoryService : Inventory.InventoryBase
{
    public override Task<StockReply> GetStock(GetStockRequest request, ServerCallContext context)
    {
        // context.Deadline: thời hạn client yêu cầu; context.CancellationToken hủy khi hết hạn
        return Task.FromResult(new StockReply { Sku = request.Sku, Quantity = 42 });
    }

    public override async Task WatchStock(GetStockRequest request,
        IServerStreamWriter<StockReply> stream, ServerCallContext context)
    {
        var qty = 42;
        while (!context.CancellationToken.IsCancellationRequested)
        {
            await stream.WriteAsync(new StockReply { Sku = request.Sku, Quantity = qty-- });
            await Task.Delay(1000, context.CancellationToken);
        }
    }
}
// Program.cs: builder.Services.AddGrpc(); app.MapGrpcService<InventoryService>();
```

```csharp
// Client – dùng gRPC client factory (gói Grpc.Net.ClientFactory)
builder.Services.AddGrpcClient<Inventory.InventoryClient>(o =>
        o.Address = new Uri("https://localhost:7001"))
    .AddStandardResilienceHandler(); // resilience cũng áp dụng được cho gRPC client

// Dùng trong service
public class CheckoutService(Inventory.InventoryClient inventory)
{
    public async Task<int> GetQtyAsync(string sku, CancellationToken ct)
    {
        var reply = await inventory.GetStockAsync(
            new GetStockRequest { Sku = sku },
            deadline: DateTime.UtcNow.AddSeconds(2), // deadline lan truyền sang server
            cancellationToken: ct);
        return reply.Quantity;
    }
}
```

### 1.4. Messaging

Đã học ở Ngày 1–3: queue/pub-sub qua broker. Hợp khi không cần trả lời ngay, cần fan-out cho nhiều service, cần san tải, hoặc thao tác dài (xử lý video, gửi email).

### 1.5. Bảng chọn

| Tiêu chí | REST | gRPC | Messaging |
|---|---|---|---|
| Kiểu | Đồng bộ | Đồng bộ + stream | Bất đồng bộ |
| Định dạng | JSON (text) | Protobuf (nhị phân) | Tuỳ (JSON thường) |
| Hiệu năng | Khá | Cao | Throughput cao, latency cao hơn |
| Trình duyệt | Có | Cần gRPC-Web | Không trực tiếp |
| Coupling | Thời gian | Thời gian + contract | Lỏng |
| Hợp với | API public, CRUD | Nội bộ, latency thấp, stream | Event, việc dài, fan-out |

::: tip Câu trả lời mẫu
"API cho client bên ngoài và frontend: REST (có OpenAPI). Service-to-service cần trả lời ngay với tần suất cao, latency thấp: gRPC. Thông báo sự kiện cho nhiều service, việc không cần kết quả tức thì hoặc cần chịu tải đột biến: messaging. Một hệ thống thực tế thường dùng cả ba."
:::

::: warning Lỗi thường gặp
- "Distributed monolith": service A gọi đồng bộ B, B gọi C, C gọi D… để phục vụ một request — mọi service phải sống cùng lúc. Cân nhắc sao chép dữ liệu cần thiết qua event (data replication) để tự trả lời.
- Dùng messaging cho truy vấn cần kết quả ngay (request/response qua queue) → phức tạp không cần thiết.
- gRPC sau load balancer L4: một connection HTTP/2 dính vào một pod → mất cân bằng tải. Cần L7 LB hiểu HTTP/2 hoặc client-side load balancing.
:::

## 2. API Gateway (YARP), BFF, service discovery

### 2.1. API Gateway là gì

Một điểm vào duy nhất đứng trước các service, đảm nhận **cross-cutting concerns**:

```
                      ┌────────────── API Gateway ──────────────┐
Mobile/Web ──HTTPS──> │ TLS, auth (JWT), rate limit, routing,   │──> Order API
                      │ CORS, logging/tracing, caching, aggregate│──> Catalog API
                      └──────────────────────────────────────────┘──> User API
```

Lợi ích: client chỉ biết một địa chỉ; service nội bộ ẩn đi; chính sách bảo mật tập trung. Rủi ro: thành điểm nghẽn/điểm lỗi duy nhất (cần nhiều instance), và **không nên nhét logic nghiệp vụ** vào gateway.

### 2.2. YARP – reverse proxy của Microsoft

**YARP** (Yet Another Reverse Proxy) là thư viện reverse proxy hiệu năng cao chạy trên ASP.NET Core, cấu hình bằng `appsettings.json` hoặc code. Vì nó là một app ASP.NET Core, bạn dùng được mọi middleware: authentication, rate limiting, OpenTelemetry.

**Bước 1 – tạo gateway:**

```bash
dotnet new web -n Gateway && cd Gateway
dotnet add package Yarp.ReverseProxy
```

**Bước 2 – cấu hình route và cluster:**

```json
{
  "ReverseProxy": {
    "Routes": {
      "orders": {
        "ClusterId": "orders-cluster",
        "AuthorizationPolicy": "default",
        "RateLimiterPolicy": "per-user",
        "Match": { "Path": "/api/orders/{**rest}" },
        "Transforms": [ { "PathPattern": "/orders/{**rest}" } ]
      },
      "catalog": {
        "ClusterId": "catalog-cluster",
        "Match": { "Path": "/api/catalog/{**rest}" },
        "Transforms": [ { "PathRemovePrefix": "/api" } ]
      }
    },
    "Clusters": {
      "orders-cluster": {
        "LoadBalancingPolicy": "PowerOfTwoChoices",
        "HealthCheck": { "Active": { "Enabled": true, "Interval": "00:00:10", "Path": "/health" } },
        "Destinations": {
          "o1": { "Address": "http://orders-1:8080/" },
          "o2": { "Address": "http://orders-2:8080/" }
        }
      },
      "catalog-cluster": {
        "Destinations": { "c1": { "Address": "http://catalog:8080/" } }
      }
    }
  }
}
```

**Bước 3 – Program.cs:**

```csharp
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddAuthentication().AddJwtBearer(); // cấu hình Authority/Audience trong appsettings
builder.Services.AddAuthorization(o => o.AddPolicy("default", p => p.RequireAuthenticatedUser()));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    // Mỗi user 100 request / phút
    o.AddPolicy("per-user", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.User.Identity?.Name ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "anon",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 100, Window = TimeSpan.FromMinutes(1) }));
});

builder.Services.AddReverseProxy()
    .LoadFromConfig(builder.Configuration.GetSection("ReverseProxy"));

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapReverseProxy();
app.Run();
```

**Kết quả mong đợi:** `GET /api/orders/42` có JWT hợp lệ → chuyển tới `http://orders-1:8080/orders/42` hoặc `orders-2` (cân bằng tải); thiếu token → 401; quá 100 request/phút → 429; một destination chết → active health check loại nó khỏi vòng.

### 2.3. BFF – Backend for Frontend

Một gateway chung cho mọi loại client dễ phình to vì mỗi client cần dữ liệu khác nhau (mobile cần ít trường, web admin cần nhiều). **BFF** là pattern: mỗi loại frontend có một backend riêng, do chính team frontend sở hữu.

```
Web SPA  ──> [Web BFF]    ─┐
Mobile   ──> [Mobile BFF] ─┼──> Order / Catalog / User services
Partner  ──> [Public API] ─┘
```

BFF làm: gộp nhiều lời gọi (aggregation) thành một response vừa đủ cho màn hình, chuyển đổi định dạng, và — rất quan trọng với SPA — **giữ token ở server**: SPA dùng cookie `HttpOnly` với BFF, BFF giữ access token và gắn vào khi gọi API (tránh lưu token trong localStorage, giảm rủi ro XSS). YARP rất hợp làm BFF vì vừa proxy vừa viết endpoint tuỳ biến được.

| Tiêu chí | API Gateway chung | BFF |
|---|---|---|
| Số lượng | Một | Mỗi loại client một |
| Sở hữu | Team platform | Team frontend |
| Logic | Cross-cutting | + aggregation theo màn hình |
| Rủi ro | Phình to, nghẽn team | Trùng lặp code giữa các BFF |

### 2.4. Service discovery

Trong môi trường động (container, autoscale), địa chỉ IP của service thay đổi liên tục. **Service discovery** trả lời câu hỏi "instance nào của `orders` đang sống, ở đâu?".

| Kiểu | Cách hoạt động | Ví dụ |
|---|---|---|
| Server-side | Client gọi tên ổn định, LB/DNS chọn instance | Kubernetes Service, Azure Container Apps |
| Client-side | Client hỏi registry, tự chọn instance | Consul, Eureka, `Microsoft.Extensions.ServiceDiscovery` |

Trên Kubernetes, bạn gần như luôn dùng **DNS của Service**: `http://orders.default.svc.cluster.local` → kube-proxy chuyển tới pod sống. Trong .NET, gói `Microsoft.Extensions.ServiceDiscovery` (dùng nhiều trong .NET Aspire) cho phép viết URI logic:

```csharp
builder.Services.AddServiceDiscovery();
builder.Services.ConfigureHttpClientDefaults(http =>
{
    http.AddServiceDiscovery();          // phân giải "https+http://orders"
    http.AddStandardResilienceHandler();
});
builder.Services.AddHttpClient<OrdersClient>(c => c.BaseAddress = new Uri("https+http://orders"));
// Địa chỉ thật lấy từ cấu hình: "Services:orders:https:0" = "https://localhost:7010"
// hoặc từ DNS SRV khi chạy trên Kubernetes
```

YARP cũng có thể lấy destination động (tích hợp service discovery hoặc tự cài `IProxyConfigProvider`).

## 3. Versioning contract và backward compatibility

### 3.1. Vì sao khó

Trong microservice, bạn **không deploy đồng thời** producer và consumer. Luôn có giai đoạn phiên bản cũ và mới cùng chạy. Contract (API, message, proto) phải tương thích:

- **Backward compatible**: phiên bản mới của server vẫn phục vụ được client cũ (hoặc consumer mới đọc được message cũ).
- **Forward compatible**: code cũ đọc được dữ liệu do phiên bản mới tạo ra (bỏ qua trường lạ).

### 3.2. Thay đổi an toàn và phá vỡ

| Thay đổi | An toàn? |
|---|---|
| Thêm trường tuỳ chọn vào response | An toàn |
| Thêm endpoint mới | An toàn |
| Thêm trường bắt buộc vào request | **Phá vỡ** |
| Đổi tên / xoá trường | **Phá vỡ** |
| Đổi kiểu dữ liệu (int → string) | **Phá vỡ** |
| Thêm giá trị enum mới | Nguy hiểm (client cũ có thể không xử lý) |
| Đổi ngữ nghĩa trường (đơn vị tiền) | **Phá vỡ** ngầm — tệ nhất |

Nguyên tắc **Tolerant Reader / Robustness**: "bảo thủ với thứ mình gửi, dễ dãi với thứ mình nhận" — consumer bỏ qua trường lạ, có giá trị mặc định cho trường thiếu. `System.Text.Json` mặc định bỏ qua thuộc tính không biết (trừ khi bật `UnmappedMemberHandling.Disallow`).

### 3.3. Versioning REST API

| Cách | Ví dụ | Nhận xét |
|---|---|---|
| URL path | `/api/v2/orders` | Rõ ràng, dễ route ở gateway, phổ biến nhất |
| Query string | `?api-version=2.0` | Kiểu Azure |
| Header | `X-Api-Version: 2` | URL sạch, khó test bằng trình duyệt |
| Media type | `Accept: application/vnd.shop.v2+json` | Đúng REST nhất, phức tạp |

Thư viện `Asp.Versioning.Http` (cho minimal API) / `Asp.Versioning.Mvc`:

```csharp
using Asp.Versioning;

builder.Services.AddApiVersioning(o =>
{
    o.DefaultApiVersion = new ApiVersion(1, 0);
    o.AssumeDefaultVersionWhenUnspecified = true;
    o.ReportApiVersions = true; // header api-supported-versions / api-deprecated-versions
    o.ApiVersionReader = new UrlSegmentApiVersionReader();
});

var app = builder.Build();

var versions = app.NewApiVersionSet()
    .HasDeprecatedApiVersion(new ApiVersion(1, 0))
    .HasApiVersion(new ApiVersion(2, 0))
    .Build();

var orders = app.MapGroup("/api/v{version:apiVersion}/orders").WithApiVersionSet(versions);

// v1: trả Total là số
orders.MapGet("/{id:guid}", (Guid id) => new { id, total = 100m })
      .MapToApiVersion(1, 0);

// v2: Total thành object tiền tệ (thay đổi phá vỡ → phải tăng major version)
orders.MapGet("/{id:guid}", (Guid id) => new { id, total = new { amount = 100m, currency = "VND" } })
      .MapToApiVersion(2, 0);
```

Quy trình bỏ phiên bản cũ: công bố deprecation (header `Deprecation`/`Sunset`), đo traffic v1 bằng metrics, thông báo các team, tắt khi traffic về 0.

### 3.4. Versioning message và protobuf

**Message event (JSON):**
- Chỉ **thêm** trường tuỳ chọn; không xoá/đổi tên.
- Thay đổi lớn → event mới (`OrderPlacedV2` hoặc tên khác) và publish **cả hai** trong giai đoạn chuyển tiếp; consumer chuyển dần rồi mới bỏ bản cũ.
- Có thể dùng **upcaster**: chuyển message cũ thành cấu trúc mới khi đọc (hay dùng với event sourcing).
- Schema registry (Confluent, Azure Schema Registry) kiểm tra tính tương thích khi đăng ký schema mới.

**Protobuf** được thiết kế cho tiến hoá schema, nhưng phải theo luật:

```protobuf
message StockReply {
  string sku = 1;
  int32 quantity = 2;
  // Đã xoá trường warehouse (số 3) → reserved để không ai dùng lại số/tên đó
  reserved 3;
  reserved "warehouse";
  // Trường mới: dùng số mới. Client cũ bỏ qua, client mới thấy giá trị mặc định khi server cũ
  string location = 4;
}
```

- **Không bao giờ** đổi số thứ tự (field number) hay kiểu của trường đã có.
- Đổi tên trường an toàn với dạng nhị phân (chỉ dùng số), nhưng phá JSON transcoding.
- Proto3 không có "required" — mọi trường đều tuỳ chọn, giá trị mặc định là 0/rỗng; cần phân biệt "không gửi" với "0" thì dùng `optional` hoặc wrapper types.

### 3.5. Consumer-driven contract testing

Để phát hiện thay đổi phá vỡ **trước khi deploy**: consumer viết "hợp đồng" mô tả những gì nó dùng; pipeline CI của provider chạy kiểm tra provider có thoả mãn mọi hợp đồng không. Công cụ phổ biến: **Pact** (có PactNet cho .NET). Bổ sung: so sánh OpenAPI giữa hai phiên bản trong CI (oasdiff), `buf breaking` cho protobuf.

## Tự kiểm tra

<details class="qa"><summary>Khi nào bạn chọn gRPC thay REST cho giao tiếp nội bộ?</summary>

Khi cần latency thấp, tần suất gọi cao, payload lớn (protobuf nhỏ, nhanh), cần streaming, muốn contract chặt sinh code cho nhiều ngôn ngữ, và hai đầu đều do mình kiểm soát. Lưu ý: cần HTTP/2 xuyên suốt và load balancing L7/client-side; trình duyệt cần gRPC-Web hoặc JSON transcoding.

</details>

<details class="qa"><summary>API Gateway khác BFF thế nào?</summary>

Gateway là điểm vào chung xử lý cross-cutting (auth, rate limit, routing, TLS) cho mọi client. BFF là backend riêng cho từng loại frontend, do team frontend sở hữu, gộp dữ liệu theo nhu cầu màn hình và (với SPA) giữ token phía server dùng cookie HttpOnly. Có thể kết hợp: gateway trước, BFF sau, hoặc BFF đóng luôn vai gateway cho client của nó.

</details>

<details class="qa"><summary>Service discovery client-side và server-side khác nhau thế nào?</summary>

Server-side: client gọi một tên/địa chỉ ổn định, hạ tầng (Kubernetes Service, load balancer) chọn instance — client đơn giản. Client-side: client hỏi registry (Consul) danh sách instance và tự cân bằng tải — linh hoạt hơn, hợp gRPC connection sống lâu, nhưng client phức tạp hơn. Trên Kubernetes thường dùng DNS Service.

</details>

<details class="qa"><summary>Bạn cần đổi trường <code>total</code> từ số sang object tiền tệ. Làm thế nào không gãy client?</summary>

Đây là thay đổi phá vỡ. Cách 1: thêm trường mới `totalMoney` bên cạnh `total` (giữ cả hai), client chuyển dần, sau đó đánh dấu deprecated và bỏ. Cách 2: tạo API v2, giữ v1 chạy song song, công bố deprecation với ngày sunset, đo traffic v1 tới khi về 0. Với message: publish cả event cũ và mới trong giai đoạn chuyển tiếp.

</details>

<details class="qa"><summary>Luật tiến hoá schema protobuf quan trọng nhất là gì?</summary>

Không đổi field number hay kiểu của trường đã có; trường mới dùng số mới; trường bị xoá phải `reserved` số và tên để không ai dùng lại; mọi trường là tuỳ chọn với giá trị mặc định, nên code phải xử lý trường thiếu. Kiểm tra tự động bằng `buf breaking` trong CI.

</details>

<details class="qa"><summary>"Distributed monolith" là gì và tránh thế nào?</summary>

Hệ thống chia thành nhiều service nhưng chúng gọi đồng bộ dày đặc, phải deploy cùng nhau, dùng chung DB — có mọi nhược điểm của phân tán mà không có lợi ích độc lập. Tránh: ranh giới service theo bounded context, giao tiếp bất đồng bộ bằng event khi có thể, sao chép dữ liệu cần thiết thay vì gọi đồng bộ, contract tương thích ngược để deploy độc lập, mỗi service sở hữu DB riêng.

</details>

## Nhớ nhanh

- REST: public/browser/CRUD. gRPC: nội bộ, HTTP/2 + protobuf, nhanh, streaming, deadline. Messaging: bất đồng bộ, fan-out, san tải.
- Chuỗi gọi đồng bộ dài = latency cộng dồn + availability nhân giảm.
- YARP: reverse proxy trên ASP.NET Core; Routes + Clusters + Transforms; kết hợp auth, rate limit, health check.
- BFF: backend riêng cho từng frontend, gộp dữ liệu, giữ token server-side.
- Service discovery: Kubernetes DNS (server-side) hoặc registry (client-side); .NET có `Microsoft.Extensions.ServiceDiscovery`.
- Thay đổi an toàn: thêm trường tuỳ chọn/endpoint. Phá vỡ: xoá, đổi tên, đổi kiểu, thêm trường bắt buộc.
- Protobuf: không đổi field number, `reserved` trường bị xoá.
- Kiểm thử hợp đồng: Pact, oasdiff, `buf breaking`.

[← Về Tuần 5](/weeks/week-5)
