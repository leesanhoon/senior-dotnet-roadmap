# Tuần 4 · Ngày 6 – Monolith vs Microservices

::: info Hôm nay học gì
"Monolith hay microservices?" là câu hỏi phân biệt rõ nhất giữa Middle và Senior: Middle trả lời theo xu hướng, Senior trả lời bằng **đánh đổi** và **bối cảnh tổ chức**. Hôm nay bạn học cách dựng **modular monolith** có ranh giới thật, hiểu đầy đủ lợi ích và chi phí của microservices, và tự tay viết một **ADR** (Architecture Decision Record) cho dự án capstone. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-16">Modular monolith: ranh giới module, giao tiếp nội bộ</Task>

<Task id="w4-17">Microservices: lợi ích, chi phí, khi nào KHÔNG nên dùng</Task>

<Task id="w4-18">Ghi 1 ADR (Architecture Decision Record) cho dự án capstone</Task>

## 1. Modular monolith: ranh giới module, giao tiếp nội bộ

### 1.1 Ba kiểu kiến trúc triển khai

```
Monolith "big ball of mud"     Modular monolith               Microservices
┌──────────────────────┐       ┌──────────────────────┐       ┌───────┐ ┌───────┐
│ mọi thứ gọi mọi thứ  │       │┌──────┐┌──────┐┌────┐│       │Order  │ │Billing│
│ mọi bảng JOIN nhau   │       ││Order ││Billing││Ship││       │ + DB  │ │ + DB  │
│                      │       ││ API  ││ API   ││API ││       └───┬───┘ └───┬───┘
└──────────┬───────────┘       │└──┬───┘└──┬───┘└─┬──┘│           └──network─┘
           │                   └───┼───────┼──────┼───┘       ┌───────┐
        ┌──▼──┐                    ▼  1 process, 1 deploy     │Ship+DB│
        │ DB  │                ┌──────────────────────┐       └───────┘
        └─────┘                │ DB: schema/module    │       N process, N deploy
                               └──────────────────────┘
```

| | Monolith truyền thống | Modular monolith | Microservices |
|---|---|---|---|
| Đơn vị deploy | 1 | 1 | Nhiều |
| Ranh giới module | Mờ | Rõ, được cưỡng chế | Rõ (qua mạng) |
| Giao tiếp | Gọi hàm tuỳ ý | Gọi hàm qua API công khai / event in-process | HTTP/gRPC/message |
| Dữ liệu | Chung, JOIN tự do | Mỗi module sở hữu schema | Mỗi service sở hữu DB |

**Modular monolith** là một ứng dụng deploy như một khối, nhưng bên trong chia thành các **module** độc lập theo **bounded context** (Ngày 4), với ranh giới được cưỡng chế như thể chúng là service riêng. Nó lấy phần lớn lợi ích "tổ chức code" của microservices mà không trả chi phí của hệ phân tán.

### 1.2 Quy tắc ranh giới module

1. **Module = bounded context**: `Ordering`, `Catalog`, `Billing`, `Shipping` — không phải `Controllers`, `Services`.
2. **Mỗi module có API công khai nhỏ** (một project `*.Contracts` hoặc vài interface/DTO `public`); mọi thứ khác `internal`.
3. **Module không tham chiếu phần nội bộ của module khác** — chỉ tham chiếu `Contracts`.
4. **Mỗi module sở hữu dữ liệu**: schema riêng (`ordering.*`, `billing.*`), `DbContext` riêng; **không JOIN chéo schema**, không đọc bảng của module khác.
5. **Không chia sẻ entity domain** giữa module; chia sẻ thì chỉ hạ tầng (logging, auth) trong `Shared.Kernel` thật mỏng.

Cấu trúc solution:

```
src/
  Bootstrapper/MyShop.Api/                 ← host duy nhất, Program.cs gọi AddXxxModule()
  Modules/
    Ordering/
      MyShop.Ordering.Contracts/           ← public: IOrderingModule, DTO, integration event
      MyShop.Ordering/                     ← internal: Domain, Application, Infrastructure, endpoints
    Catalog/
      MyShop.Catalog.Contracts/
      MyShop.Catalog/
    Billing/
      MyShop.Billing.Contracts/
      MyShop.Billing/
  Shared/MyShop.Shared/                    ← event bus abstraction, base types (rất mỏng)
```

Tham chiếu project cho phép: `Ordering → Catalog.Contracts` ✔; `Ordering → Catalog` ✘.

Cưỡng chế ranh giới:

```csharp
// 1) Mặc định internal; chỉ Contracts là public.
// 2) Architecture test chạy trong CI
[Fact]
public void Ordering_khong_phu_thuoc_noi_bo_Catalog()
{
    var result = Types.InAssembly(typeof(OrderingModule).Assembly)
        .ShouldNot().HaveDependencyOn("MyShop.Catalog")      // namespace nội bộ
        .GetResult();
    Assert.True(result.IsSuccessful);
}
// Lưu ý: "MyShop.Catalog" khớp tiền tố cả "MyShop.Catalog.Contracts" — trong thực tế
// đặt namespace Contracts riêng (vd MyShop.Contracts.Catalog) để rule chính xác.
```

Mỗi module tự đăng ký DI và endpoint của mình:

```csharp
// MyShop.Ordering/OrderingModule.cs
public static class OrderingModule
{
    public static IServiceCollection AddOrderingModule(this IServiceCollection services, IConfiguration config)
    {
        services.AddDbContext<OrderingDbContext>(o => o.UseSqlServer(
            config.GetConnectionString("Shop"),
            sql => sql.MigrationsHistoryTable("__EFMigrationsHistory", "ordering")));   // migration riêng
        services.AddScoped<IOrderingModule, OrderingModuleApi>();
        return services;
    }

    public static IEndpointRouteBuilder MapOrderingEndpoints(this IEndpointRouteBuilder app)
    {
        var g = app.MapGroup("/ordering");
        g.MapPost("/orders", PlaceOrder.Handle);
        return app;
    }
}

internal sealed class OrderingDbContext(DbContextOptions<OrderingDbContext> o) : DbContext(o)
{
    protected override void OnModelCreating(ModelBuilder b) => b.HasDefaultSchema("ordering"); // schema riêng
}

// Program.cs (Bootstrapper)
builder.Services.AddOrderingModule(builder.Configuration)
                .AddCatalogModule(builder.Configuration)
                .AddBillingModule(builder.Configuration);
app.MapOrderingEndpoints();
app.MapCatalogEndpoints();
```

### 1.3 Giao tiếp nội bộ giữa module

Hai kiểu, giống hệt microservices nhưng **trong process**:

**Đồng bộ — gọi API công khai của module** (khi cần câu trả lời ngay):

```csharp
// MyShop.Catalog.Contracts – public
public interface ICatalogModule
{
    Task<ProductSnapshot?> GetProductAsync(Guid productId, CancellationToken ct);
}
public sealed record ProductSnapshot(Guid Id, string Name, decimal Price, bool IsActive);

// MyShop.Catalog – internal cài đặt
internal sealed class CatalogModuleApi(CatalogDbContext db) : ICatalogModule
{
    public Task<ProductSnapshot?> GetProductAsync(Guid id, CancellationToken ct)
        => db.Products.Where(p => p.Id == id)
             .Select(p => new ProductSnapshot(p.Id, p.Name, p.Price, p.IsActive))
             .FirstOrDefaultAsync(ct);
}

// Ordering dùng qua interface (chỉ tham chiếu Catalog.Contracts)
internal sealed class PlaceOrderHandler(ICatalogModule catalog, OrderingDbContext db)
{
    public async Task<Guid> HandleAsync(Guid customerId, Guid productId, int qty, CancellationToken ct)
    {
        var product = await catalog.GetProductAsync(productId, ct)
                      ?? throw new InvalidOperationException("Sản phẩm không tồn tại");
        // Lưu bản chụp giá tại thời điểm đặt – không JOIN sang bảng Catalog sau này
        var order = Order.Place(customerId, product.Id, product.Name, product.Price, qty);
        db.Add(order);
        await db.SaveChangesAsync(ct);
        return order.Id;
    }
}
```

**Bất đồng bộ — integration event qua event bus in-process** (khi bên gửi không cần biết ai xử lý):

```csharp
// Shared
public interface IIntegrationEvent { Guid EventId { get; } }
public interface IEventBus { Task PublishAsync<T>(T e, CancellationToken ct) where T : IIntegrationEvent; }
public interface IIntegrationEventHandler<in T> where T : IIntegrationEvent { Task HandleAsync(T e, CancellationToken ct); }

// Ordering.Contracts – event là hợp đồng công khai, chỉ kiểu dữ liệu đơn giản
public sealed record OrderPlacedIntegrationEvent(Guid EventId, Guid OrderId, Guid CustomerId, decimal Total) : IIntegrationEvent;

// Billing (chỉ tham chiếu Ordering.Contracts) tạo hoá đơn khi có đơn mới
internal sealed class CreateInvoiceOnOrderPlaced(BillingDbContext db) : IIntegrationEventHandler<OrderPlacedIntegrationEvent>
{
    public async Task HandleAsync(OrderPlacedIntegrationEvent e, CancellationToken ct)
    {
        if (await db.Invoices.AnyAsync(i => i.OrderId == e.OrderId, ct)) return;   // idempotent
        db.Invoices.Add(new Invoice(e.OrderId, e.CustomerId, e.Total));
        await db.SaveChangesAsync(ct);
    }
}

// Event bus in-process đơn giản (production: outbox + worker, hoặc Channel<T> nền)
internal sealed class InProcessEventBus(IServiceProvider sp) : IEventBus
{
    public async Task PublishAsync<T>(T e, CancellationToken ct) where T : IIntegrationEvent
    {
        using var scope = sp.CreateScope();                     // mỗi handler scope riêng, DbContext riêng
        foreach (var h in scope.ServiceProvider.GetServices<IIntegrationEventHandler<T>>())
            await h.HandleAsync(e, ct);
    }
}
```

| | Gọi API module (đồng bộ) | Integration event (bất đồng bộ) |
|---|---|---|
| Coupling | Cao hơn (biết module đích) | Thấp (không biết ai nghe) |
| Nhất quán | Tức thì | Eventual |
| Lỗi bên nhận | Lỗi ngay bên gọi | Retry độc lập |
| Hợp với | Truy vấn cần câu trả lời | Thông báo "đã xảy ra" |

Để không mất event khi app crash giữa chừng, lưu event vào **outbox** của module gửi cùng transaction (Tuần 3 Ngày 4); worker đọc outbox và dispatch. Nhờ thiết kế này, khi một module cần tách thành microservice, bạn chỉ thay `ICatalogModule` bằng HTTP/gRPC client và event bus in-process bằng RabbitMQ — code nghiệp vụ gần như giữ nguyên.

### 1.4 Lỗi thường gặp

- Ranh giới theo tầng kỹ thuật thay vì nghiệp vụ.
- Một `DbContext` chung cho mọi module → ai cũng `Include` sang bảng module khác.
- Module gọi nhau vòng tròn (A → B → A) — dấu hiệu ranh giới sai, cần gộp hoặc dùng event.
- `Shared` phình to chứa entity nghiệp vụ.
- Transaction xuyên module: nếu thường xuyên cần, có thể hai module thực ra là một.

## 2. Microservices: lợi ích, chi phí, khi nào KHÔNG nên dùng

### 2.1 Định nghĩa

**Microservices**: hệ thống gồm nhiều service nhỏ, mỗi service **deploy độc lập**, **sở hữu dữ liệu riêng**, xây quanh một năng lực nghiệp vụ (bounded context), giao tiếp qua mạng (HTTP/gRPC/message), thường do **một team** sở hữu trọn vẹn.

Từ khoá quan trọng nhất là **deploy độc lập**: nếu sửa service A buộc phải deploy cùng service B, bạn có **distributed monolith** — chịu mọi chi phí của phân tán mà không có lợi ích.

### 2.2 Lợi ích

| Lợi ích | Giải thích |
|---|---|
| Deploy độc lập | Team release service của mình nhiều lần/ngày, không chờ "release train" |
| Tự chủ của team | Theo luật Conway: cấu trúc hệ thống phản ánh cấu trúc tổ chức; mỗi team sở hữu trọn service |
| Scale độc lập | Scale riêng service tìm kiếm 20 instance, service báo cáo 2 instance |
| Cô lập lỗi | Service gợi ý sản phẩm chết thì vẫn đặt hàng được (nếu thiết kế resilience đúng) |
| Đa công nghệ | Chọn DB/ngôn ngữ phù hợp từng bài toán (dùng có chừng mực) |

### 2.3 Chi phí (thường bị đánh giá thấp)

- **Hệ phân tán**: mạng chậm và lỗi (các "fallacies of distributed computing"), cần timeout, retry, circuit breaker, idempotency (Tuần 5).
- **Nhất quán dữ liệu**: không còn transaction ACID xuyên service → saga, outbox, eventual consistency; không JOIN được → phải sao chép dữ liệu hoặc API composition.
- **Vận hành**: N pipeline CI/CD, N lần giám sát; bắt buộc có **observability** (distributed tracing, log tập trung, metric), service discovery, API gateway, quản lý secret, container orchestration (Kubernetes).
- **Kiểm thử**: test tích hợp/end-to-end khó; cần contract test (Pact) để tránh vỡ hợp đồng giữa service.
- **Versioning API & event**: không đổi hợp đồng tuỳ ý; phải tương thích ngược.
- **Hiệu năng**: một request người dùng có thể thành 10 lời gọi mạng; serialize/deserialize; độ trễ cộng dồn.
- **Chi phí hạ tầng và con người**: cần kỹ năng DevOps/SRE đáng kể.

Ví dụ độ trễ: request "xem đơn hàng" gọi tuần tự 4 service, mỗi service p99 = 50 ms → p99 tổng có thể > 200 ms; khả dụng = 0,999⁴ ≈ 0,996 (thêm ~3 giờ downtime/năm) nếu gọi đồng bộ và không có fallback.

### 2.4 Khi nào KHÔNG nên dùng microservices

- **Team nhỏ** (dưới ~2–3 team / 15–20 dev): chi phí vận hành lấn át lợi ích tự chủ.
- **Sản phẩm giai đoạn đầu / domain chưa rõ**: ranh giới service sẽ sai, mà sửa ranh giới giữa các service (chuyển dữ liệu, đổi hợp đồng) đắt hơn nhiều so với refactor trong monolith.
- **Chưa có nền tảng DevOps**: chưa có CI/CD tự động, container, tracing, log tập trung.
- **Nghiệp vụ cần nhất quán mạnh xuyên suốt** (nhiều thao tác phải nằm trong một transaction).
- **Lý do là "công nghệ hot"/CV**, không phải vấn đề scale hay tổ chức có thật.
- **Hiệu năng không phải vấn đề** hoặc có thể giải bằng scale ngang monolith (chạy nhiều instance sau load balancer) và cache.

Chiến lược được khuyến nghị rộng rãi: **monolith first** (Martin Fowler) — bắt đầu bằng modular monolith, tách service **khi có lý do đo được**:

- Một module cần scale khác hẳn phần còn lại (tải CPU/IO đặc thù).
- Một module cần nhịp release khác hẳn, hoặc thuộc team riêng đang bị nghẽn bởi release chung.
- Yêu cầu cô lập (bảo mật, PCI DSS cho phần thanh toán, công nghệ khác hẳn như ML Python).

Cách tách dần: **Strangler Fig pattern** — đặt proxy/API gateway phía trước, chuyển từng tuyến đường (route) sang service mới, monolith co dần lại.

```
          ┌──────────── API Gateway (YARP) ─────────────┐
 Client ─►│ /payments/*  ─────► Payment Service (mới)    │
          │ /*           ─────► Modular Monolith (cũ)    │
          └──────────────────────────────────────────────┘
```

```json
// appsettings.json của YARP – định tuyến strangler
{
  "ReverseProxy": {
    "Routes": {
      "payments": { "ClusterId": "payment-svc", "Match": { "Path": "/payments/{**rest}" } },
      "fallback": { "ClusterId": "monolith", "Match": { "Path": "{**rest}" }, "Order": 1000 }
    },
    "Clusters": {
      "payment-svc": { "Destinations": { "d1": { "Address": "http://payment:8080/" } } },
      "monolith":    { "Destinations": { "d1": { "Address": "http://monolith:8080/" } } }
    }
  }
}
```

### 2.5 Bảng quyết định

| Câu hỏi | Nếu "có" nhiều → nghiêng về |
|---|---|
| Có ≥ 3 team cần release độc lập? | Microservices |
| Ranh giới domain đã ổn định ≥ 1 năm? | Microservices |
| Có nền tảng CI/CD, container, tracing? | Microservices |
| Phần hệ thống có hồ sơ tải rất khác nhau? | Tách phần đó |
| Team < 10 người, sản phẩm mới? | Modular monolith |
| Nghiệp vụ cần nhiều transaction xuyên vùng? | Modular monolith |

## 3. Ghi 1 ADR (Architecture Decision Record) cho dự án capstone

### 3.1 ADR là gì và vì sao cần

**ADR** là một tài liệu ngắn (1–2 trang markdown) ghi lại **một quyết định kiến trúc quan trọng**: bối cảnh lúc đó, các lựa chọn đã cân nhắc, quyết định, và hệ quả. ADR được lưu **cùng repo** (`docs/adr/`), đánh số tăng dần, và **không sửa nội dung** sau khi được chấp nhận — nếu đổi quyết định thì viết ADR mới "supersedes ADR-00X".

Vấn đề nó giải quyết: 2 năm sau, người mới hỏi "sao lại dùng RabbitMQ mà không dùng Kafka?" và không ai nhớ. Không có ADR → quyết định bị đảo ngược vô cớ, hoặc bị giữ nguyên dù bối cảnh đã đổi. Khi phỏng vấn, ADR là bằng chứng bạn **ra quyết định có lý do và biết đánh đổi** — đúng điều nhà tuyển dụng tìm ở Senior.

Khi nào viết ADR: quyết định **khó đảo ngược** hoặc **ảnh hưởng nhiều người** — chọn kiến trúc tổng thể, DB, message broker, cách xác thực, chiến lược multi-tenant, cách versioning API. Không cần ADR cho chọn thư viện log hay format code.

### 3.2 Mẫu ADR (theo Michael Nygard, mở rộng)

```md
# ADR-NNN: <Tiêu đề ngắn, dạng quyết định>

- Trạng thái: Proposed | Accepted | Deprecated | Superseded by ADR-XXX
- Ngày: YYYY-MM-DD
- Người quyết định: ...

## Bối cảnh
Vấn đề cần giải quyết, ràng buộc (team, thời gian, ngân sách, yêu cầu phi chức năng có số liệu).

## Các lựa chọn đã cân nhắc
1. Lựa chọn A – ưu / nhược
2. Lựa chọn B – ưu / nhược
3. Lựa chọn C – ưu / nhược

## Quyết định
Chúng tôi chọn ... vì ...

## Hệ quả
- Tích cực: ...
- Tiêu cực / rủi ro chấp nhận: ...
- Việc cần làm tiếp theo: ...
- Điều kiện để xem xét lại quyết định: ...
```

### 3.3 Hướng dẫn từng bước

1. Trong repo capstone (Order & Payment Platform — xem trang [Dự án thực hành](/interview/capstone)), tạo thư mục `docs/adr/`.
2. Tạo file `docs/adr/0001-modular-monolith.md` theo mẫu.
3. Viết **bối cảnh có số liệu** (dù là giả định hợp lý): số người trong team, tải dự kiến, thời hạn.
4. Liệt kê **ít nhất 3 lựa chọn** và đánh đổi thật của từng cái — đừng dựng "người rơm" để lựa chọn của mình thắng dễ.
5. Ghi rõ **hệ quả tiêu cực** chấp nhận và **điều kiện xem xét lại** (trigger cụ thể).
6. Commit cùng code: `git add docs/adr && git commit -m "docs: ADR-0001 modular monolith"`.
7. Thêm liên kết từ README tới thư mục ADR.

### 3.4 ADR mẫu hoàn chỉnh

```md
# ADR-0001: Dùng modular monolith cho Order & Payment Platform

- Trạng thái: Accepted
- Ngày: 2026-11-28
- Người quyết định: Hoon (tác giả), review: mentor

## Bối cảnh
Order & Payment Platform gồm 4 năng lực: Catalog (sản phẩm, giá), Ordering (giỏ hàng, đơn),
Payment (thanh toán qua cổng bên ngoài), Notification (email/SMS).
- Team: 1–3 lập trình viên, một repo, thời hạn 8 tuần.
- Tải dự kiến: ~50 đơn/phút giờ cao điểm, ~500 request/giây đọc catalog.
- Yêu cầu: p95 API < 200 ms; không mất đơn/thanh toán; deploy bằng `docker compose` và CI GitHub Actions.
- Muốn thể hiện được kỹ năng thiết kế hệ phân tán (outbox, message broker, idempotency) trong portfolio.

## Các lựa chọn đã cân nhắc
1. Monolith truyền thống (một project, một DbContext)
   + Nhanh nhất để bắt đầu.
   − Ranh giới mờ, dễ thành "big ball of mud"; khó tách sau này; không thể hiện được thiết kế module.
2. Microservices (4 service, 4 DB, RabbitMQ, API gateway)
   + Deploy/scale độc lập; thể hiện kỹ năng phân tán.
   − Với 1–3 người: chi phí vận hành lớn (4 pipeline, tracing bắt buộc, saga cho đặt hàng–thanh toán);
     ranh giới domain còn có thể thay đổi; tải hiện tại không cần scale độc lập.
3. Modular monolith (1 deploy; module theo bounded context; schema DB riêng mỗi module;
   giao tiếp qua Contracts và integration event + outbox)
   + Ranh giới rõ, cưỡng chế bằng architecture test; một deploy, debug dễ; transaction local đơn giản.
   + Đường tách sang microservice rõ ràng (thay in-process bus bằng RabbitMQ, interface bằng HTTP client).
   − Scale theo cả khối; một module lỗi bộ nhớ có thể ảnh hưởng toàn app; cần kỷ luật giữ ranh giới.

## Quyết định
Chọn **modular monolith** (lựa chọn 3). Mỗi module có project Contracts công khai, DbContext và schema SQL
riêng (`catalog`, `ordering`, `payment`, `notification`). Giao tiếp đồng bộ qua interface trong Contracts;
bất đồng bộ qua integration event lưu ở outbox, dispatch bằng worker. Riêng việc gửi sự kiện ra ngoài
(webhook đối tác) dùng RabbitMQ qua MassTransit (Tuần 5) để luyện tập messaging thật.

## Hệ quả
- Tích cực: một lệnh `docker compose up` chạy toàn bộ; test tích hợp dùng một SQL Server (Testcontainers);
  có thể minh hoạ outbox, idempotent consumer mà không cần vận hành 4 service.
- Tiêu cực / chấp nhận: không scale riêng Catalog; mọi module cùng .NET version và cùng nhịp deploy.
- Việc cần làm: architecture test cấm tham chiếu chéo module; migration riêng theo schema; README mô tả ranh giới.
- Xem xét lại khi: tải đọc Catalog > 5.000 request/giây cần scale riêng, HOẶC có team thứ hai phụ trách Payment,
  HOẶC yêu cầu tuân thủ PCI DSS buộc cô lập Payment. Khi đó tách Payment trước theo Strangler Fig.
```

**Kết quả mong đợi**: một file ADR trong `docs/adr/`, đọc trong 3 phút hiểu được vì sao chọn kiến trúc này; bạn có thể kể lại nội dung đó trong phỏng vấn mà không cần nhìn.

::: tip Mẹo phỏng vấn
Khi được hỏi "kể về một quyết định kiến trúc bạn đã đưa ra", hãy kể theo đúng khung ADR: bối cảnh (có số) → các lựa chọn → vì sao chọn → hệ quả tiêu cực đã chấp nhận → điều kiện xem xét lại. Phần "hệ quả tiêu cực" là thứ làm câu trả lời nghe như Senior.
:::

## Tự kiểm tra

<details class="qa"><summary>Modular monolith khác monolith truyền thống và microservices thế nào?</summary>

Giống monolith ở chỗ một đơn vị deploy, một process; khác ở chỗ bên trong chia module theo bounded context với ranh giới được cưỡng chế: API công khai nhỏ (Contracts), phần còn lại `internal`, mỗi module sở hữu schema/DbContext, không JOIN chéo, giao tiếp qua interface hoặc integration event. So với microservices: không có chi phí mạng, vận hành, nhất quán phân tán; nhưng không scale/deploy độc lập từng module.

</details>

<details class="qa"><summary>Các module trong modular monolith giao tiếp với nhau thế nào?</summary>

Đồng bộ: gọi interface trong project Contracts của module đích (trả DTO, không trả entity) khi cần câu trả lời ngay. Bất đồng bộ: integration event qua event bus in-process khi chỉ cần thông báo "đã xảy ra" — lưu vào outbox cùng transaction để không mất, handler idempotent. Không truy cập DB hoặc class nội bộ của module khác. Thiết kế này giúp tách sang microservice sau chỉ bằng cách đổi transport.

</details>

<details class="qa"><summary>Lợi ích và chi phí thực sự của microservices là gì?</summary>

Lợi ích: deploy độc lập, team tự chủ (Conway), scale độc lập, cô lập lỗi, đa công nghệ. Chi phí: lỗi mạng và độ trễ (cần timeout/retry/circuit breaker), mất transaction ACID xuyên service (saga, outbox, eventual consistency), vận hành (CI/CD nhiều pipeline, tracing, log tập trung, Kubernetes), contract/versioning, test end-to-end khó, chi phí hạ tầng và kỹ năng.

</details>

<details class="qa"><summary>Khi nào bạn khuyên KHÔNG dùng microservices?</summary>

Team nhỏ, sản phẩm giai đoạn đầu và domain chưa ổn định (ranh giới sẽ sai, sửa rất đắt), thiếu nền tảng DevOps/observability, nghiệp vụ cần nhất quán mạnh xuyên vùng, hoặc lý do chỉ là xu hướng. Khi đó chọn modular monolith, scale ngang + cache, và tách dần bằng Strangler Fig khi có lý do đo được (hồ sơ tải khác biệt, team riêng, yêu cầu cô lập).

</details>

<details class="qa"><summary>Distributed monolith là gì? Dấu hiệu nhận biết?</summary>

Hệ thống chia thành nhiều service nhưng vẫn ghép chặt: phải deploy nhiều service cùng lúc, dùng chung database, gọi đồng bộ chuỗi dài (một service chết kéo cả hệ thống), thư viện chung chứa model domain buộc mọi service cập nhật cùng nhau. Chịu mọi chi phí phân tán mà không có lợi ích deploy độc lập.

</details>

<details class="qa"><summary>ADR là gì và một ADR tốt cần có gì?</summary>

Tài liệu ngắn trong repo ghi một quyết định kiến trúc quan trọng, đánh số, bất biến sau khi accepted (đổi thì viết ADR mới supersede). ADR tốt có: bối cảnh với ràng buộc có số liệu, ít nhất 2–3 lựa chọn với ưu/nhược thật, quyết định và lý do, hệ quả tiêu cực chấp nhận, điều kiện để xem xét lại.

</details>

## Nhớ nhanh

- Modular monolith: một deploy, module theo bounded context, Contracts public + phần còn lại `internal`.
- Mỗi module sở hữu schema/DbContext; không JOIN chéo; cưỡng chế bằng architecture test.
- Giao tiếp: interface Contracts (đồng bộ) hoặc integration event + outbox (bất đồng bộ, idempotent).
- Microservices = deploy độc lập + sở hữu dữ liệu; chi phí: mạng, nhất quán, vận hành, versioning.
- Không dùng microservices khi team nhỏ, domain chưa rõ, thiếu DevOps; "monolith first".
- Tách dần bằng Strangler Fig (gateway như YARP định tuyến từng route).
- Distributed monolith = tệ nhất của cả hai.
- ADR: bối cảnh có số → lựa chọn → quyết định → hệ quả tiêu cực → điều kiện xem xét lại.

[← Về Tuần 4](/weeks/week-4)
