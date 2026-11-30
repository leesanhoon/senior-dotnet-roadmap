# Tuần 4 · Ngày 2 – Design patterns

::: info Hôm nay học gì
Design pattern là "từ vựng chung" của lập trình viên: nói "đây là decorator" là cả team hiểu cấu trúc mà không cần vẽ. Phỏng vấn Senior .NET thường hỏi: pattern nào bạn dùng thực tế, cài đặt thế nào **cùng với DI**, và pattern nào đang có sẵn trong ASP.NET Core. Hôm nay tập trung vào những pattern thực sự gặp hằng ngày, kèm code chạy được. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-4">Creational: Factory, Builder, Singleton (và vì sao DI thay thế)</Task>

<Task id="w4-5">Structural: Adapter, Decorator, Facade, Proxy</Task>

<Task id="w4-6">Behavioral: Strategy, Observer, Mediator, Chain of Responsibility, Specification</Task>

Pattern được chia làm ba nhóm (theo sách "Gang of Four"): **Creational** (cách tạo object), **Structural** (cách ghép object), **Behavioral** (cách object phối hợp, phân chia trách nhiệm).

## 1. Creational: Factory, Builder, Singleton (và vì sao DI thay thế)

### 1.1 Factory

**Vấn đề**: code cần tạo object nhưng loại cụ thể chỉ biết lúc chạy, hoặc việc tạo phức tạp (cần dependency, cấu hình). Rải `new` khắp nơi khiến caller phụ thuộc vào class cụ thể.

**Factory method / Simple factory** gói logic tạo vào một chỗ:

```csharp
public interface IPaymentGateway { Task<string> ChargeAsync(decimal amount, CancellationToken ct); }
public sealed class MomoGateway(HttpClient http) : IPaymentGateway { public Task<string> ChargeAsync(decimal a, CancellationToken ct) => Task.FromResult("momo-tx"); }
public sealed class VnPayGateway(HttpClient http) : IPaymentGateway { public Task<string> ChargeAsync(decimal a, CancellationToken ct) => Task.FromResult("vnpay-tx"); }

public enum PaymentProvider { Momo, VnPay }

public interface IPaymentGatewayFactory { IPaymentGateway Create(PaymentProvider provider); }

// Factory dùng DI để tạo – không tự new dependency (HttpClient do IHttpClientFactory quản lý)
public sealed class PaymentGatewayFactory(IServiceProvider sp) : IPaymentGatewayFactory
{
    public IPaymentGateway Create(PaymentProvider provider) => provider switch
    {
        PaymentProvider.Momo  => sp.GetRequiredService<MomoGateway>(),
        PaymentProvider.VnPay => sp.GetRequiredService<VnPayGateway>(),
        _ => throw new ArgumentOutOfRangeException(nameof(provider))
    };
}

// Đăng ký
builder.Services.AddHttpClient<MomoGateway>();
builder.Services.AddHttpClient<VnPayGateway>();
builder.Services.AddScoped<IPaymentGatewayFactory, PaymentGatewayFactory>();
```

(Factory là chỗ hợp lý hiếm hoi để dùng `IServiceProvider` — nó là hạ tầng. Với .NET 8 có thể thay bằng **keyed services**: `AddKeyedScoped<IPaymentGateway, MomoGateway>(PaymentProvider.Momo)` và `sp.GetRequiredKeyedService<IPaymentGateway>(provider)`.)

Factory có sẵn trong .NET: `IHttpClientFactory`, `ILoggerFactory`, `IDbContextFactory<T>`, `Task.Factory`.

**Abstract Factory**: tạo **họ** object liên quan cùng nhau (ví dụ `IUiFactory` tạo `Button` + `TextBox` cùng theme). Ít gặp trong backend hơn.

### 1.2 Builder

**Vấn đề**: object có nhiều tham số tuỳ chọn, tạo qua nhiều bước, cần validate tổng thể trước khi dùng. Constructor 12 tham số ("telescoping constructor") khó đọc và dễ truyền nhầm thứ tự.

```csharp
public sealed class EmailMessage
{
    public string To { get; }
    public string Subject { get; }
    public string Body { get; }
    public IReadOnlyList<string> Cc { get; }
    public IReadOnlyList<string> Attachments { get; }
    public bool IsHtml { get; }

    internal EmailMessage(string to, string subject, string body, List<string> cc, List<string> att, bool html)
        => (To, Subject, Body, Cc, Attachments, IsHtml) = (to, subject, body, cc, att, html);
}

public sealed class EmailBuilder
{
    private string? _to, _subject;
    private string _body = "";
    private readonly List<string> _cc = new(), _attachments = new();
    private bool _html;

    public EmailBuilder To(string to) { _to = to; return this; }          // fluent: trả về chính builder
    public EmailBuilder Subject(string s) { _subject = s; return this; }
    public EmailBuilder Body(string b, bool html = false) { _body = b; _html = html; return this; }
    public EmailBuilder Cc(string cc) { _cc.Add(cc); return this; }
    public EmailBuilder Attach(string path) { _attachments.Add(path); return this; }

    public EmailMessage Build()
    {
        if (string.IsNullOrWhiteSpace(_to)) throw new InvalidOperationException("Thiếu người nhận");
        if (string.IsNullOrWhiteSpace(_subject)) throw new InvalidOperationException("Thiếu tiêu đề");
        return new EmailMessage(_to, _subject, _body, _cc, _attachments, _html);
    }
}

var mail = new EmailBuilder()
    .To("an@x.com").Subject("Hoá đơn tháng 11")
    .Body("<b>Xin chào</b>", html: true)
    .Attach("invoice.pdf")
    .Build();
```

Builder trong .NET bạn dùng mỗi ngày: `WebApplication.CreateBuilder()`, `StringBuilder`, `DbContextOptionsBuilder`, `ModelBuilder.Entity<T>()`, `HostBuilder`. Builder cũng rất hữu ích trong **test** (Test Data Builder: `new OrderBuilder().WithItems(3).Paid().Build()`).

Trong C# hiện đại, nhiều trường hợp đơn giản có thể thay builder bằng `record` + `required` + `init` + biểu thức `with`.

### 1.3 Singleton — và vì sao DI thay thế Singleton thủ công

**Singleton pattern**: đảm bảo một class chỉ có một instance và cung cấp điểm truy cập toàn cục.

```csharp
// Cài đặt thủ công đúng chuẩn (thread-safe, lazy)
public sealed class AppSettingsCache
{
    private static readonly Lazy<AppSettingsCache> _instance = new(() => new AppSettingsCache());
    public static AppSettingsCache Instance => _instance.Value;
    private AppSettingsCache() { /* load cấu hình */ }
}
```

Vấn đề của Singleton thủ công:

- **Trạng thái toàn cục ẩn**: ai cũng gọi `AppSettingsCache.Instance` được, dependency không lộ trên constructor.
- **Khó test**: không thay được bằng fake; trạng thái rò rỉ giữa các test chạy song song.
- **Ghép cứng** vào class cụ thể, vi phạm DIP.
- Không kiểm soát được thứ tự khởi tạo/dispose.

**DI container giải quyết** bằng lifetime Singleton: "chỉ một instance" là **quyết định cấu hình** ở composition root, không phải thuộc tính của class.

```csharp
public interface IAppSettingsCache { string Get(string key); }
public sealed class AppSettingsCache : IAppSettingsCache { /* class bình thường, constructor public */ public string Get(string k) => ""; }

builder.Services.AddSingleton<IAppSettingsCache, AppSettingsCache>();
// Test: new MyService(new FakeSettingsCache())
```

Lưu ý khi đăng ký Singleton: phải **thread-safe** (nhiều request dùng đồng thời), không phụ thuộc Scoped service (captive dependency), cẩn thận khi giữ state có thể thay đổi.

## 2. Structural: Adapter, Decorator, Facade, Proxy

Nhóm Structural trả lời câu hỏi: **ghép các object lại với nhau thế nào** để được cấu trúc lớn hơn mà vẫn linh hoạt. Bốn pattern dưới đây đều "bọc" một (hoặc nhiều) object khác — điểm khác nhau nằm ở mục đích bọc.

### 2.1 Adapter

**Chuyển đổi interface** của một class có sẵn (thường là thư viện/hệ thống bên thứ ba) sang interface mà code của bạn mong đợi. Còn gọi là "wrapper".

```csharp
// Interface của hệ thống bạn (do tầng Application định nghĩa – DIP)
public interface ISmsSender { Task SendAsync(string phone, string message, CancellationToken ct); }

// SDK bên thứ ba có API khác hẳn
public class LegacySmsSdk
{
    public int Send(SmsRequest req) => 0;   // đồng bộ, trả mã lỗi, nhận object riêng
}
public record SmsRequest(string Msisdn, string Content, string BrandName);

// Adapter: nói "ngôn ngữ" của bạn, dịch sang SDK
public sealed class LegacySmsAdapter(LegacySmsSdk sdk) : ISmsSender
{
    public Task SendAsync(string phone, string message, CancellationToken ct)
    {
        var code = sdk.Send(new SmsRequest(NormalizePhone(phone), message, "SHOP"));
        if (code != 0) throw new InvalidOperationException($"Gửi SMS lỗi, mã {code}");
        return Task.CompletedTask;
    }
    private static string NormalizePhone(string p) => p.StartsWith('0') ? "84" + p[1..] : p;
}
```

Lợi ích: đổi nhà cung cấp SMS chỉ cần viết adapter mới; mã lỗi/kiểu dữ liệu lạ của bên thứ ba không rò rỉ vào nghiệp vụ. Trong DDD gọi là **Anti-Corruption Layer** khi áp dụng ở mức cả một hệ thống.

### 2.2 Decorator

**Bọc** một object bằng object khác cùng interface để **thêm hành vi** (cache, log, retry, đo thời gian) mà không sửa class gốc — áp dụng OCP và SRP.

```csharp
public interface IProductRepository { Task<Product?> GetAsync(int id, CancellationToken ct); }

public sealed class EfProductRepository(ShopDbContext db) : IProductRepository
{
    public Task<Product?> GetAsync(int id, CancellationToken ct) => db.Products.FindAsync([id], ct).AsTask();
}

// Decorator 1: cache
public sealed class CachedProductRepository(IProductRepository inner, HybridCache cache) : IProductRepository
{
    public async Task<Product?> GetAsync(int id, CancellationToken ct)
        => await cache.GetOrCreateAsync($"product:{id}", async c => await inner.GetAsync(id, c), cancellationToken: ct);
}

// Decorator 2: log thời gian
public sealed class TimedProductRepository(IProductRepository inner, ILogger<TimedProductRepository> log) : IProductRepository
{
    public async Task<Product?> GetAsync(int id, CancellationToken ct)
    {
        var sw = Stopwatch.StartNew();
        try { return await inner.GetAsync(id, ct); }
        finally { log.LogInformation("GetProduct {Id} mất {Ms} ms", id, sw.ElapsedMilliseconds); }
    }
}
```

Container mặc định của .NET không có API decorate sẵn; nối thủ công hoặc dùng thư viện **Scrutor** (`services.Decorate<IProductRepository, CachedProductRepository>()`):

```csharp
// Thủ công: Timed → Cached → Ef
builder.Services.AddScoped<EfProductRepository>();
builder.Services.AddScoped<IProductRepository>(sp =>
    new TimedProductRepository(
        new CachedProductRepository(sp.GetRequiredService<EfProductRepository>(),
                                    sp.GetRequiredService<HybridCache>()),
        sp.GetRequiredService<ILogger<TimedProductRepository>>()));
```

Decorator trong .NET: `BufferedStream` bọc `Stream`, `GZipStream`, `DelegatingHandler` của `HttpClient` (Polly/resilience handler), pipeline behavior của MediatR.

### 2.3 Facade

**Vấn đề**: để làm một việc nghiệp vụ, client phải phối hợp nhiều subsystem phức tạp theo đúng thứ tự (kiểm kho, tính giá, thanh toán, tạo vận đơn, gửi email). Mỗi client tự gọi → logic phối hợp lặp lại, client phụ thuộc vào cả chục class.

**Facade** cung cấp **một interface đơn giản, cấp cao** che một nhóm subsystem. Nó không thêm hành vi mới, chỉ **đơn giản hoá cách dùng**. Subsystem vẫn dùng trực tiếp được khi cần.

```csharp
// Các subsystem (mỗi cái có API riêng, phức tạp)
public interface IInventoryService { Task<bool> ReserveAsync(int productId, int qty, CancellationToken ct); }
public interface IPricingService   { Task<decimal> QuoteAsync(int productId, int qty, string? coupon, CancellationToken ct); }
public interface IPaymentService   { Task<string> ChargeAsync(string customerId, decimal amount, CancellationToken ct); }
public interface IShippingService  { Task<string> CreateShipmentAsync(string customerId, int productId, int qty, CancellationToken ct); }

public record CheckoutResult(bool Success, string? PaymentId, string? TrackingCode, string? Error);

// Facade: một method cho cả quy trình
public sealed class CheckoutFacade(
    IInventoryService inventory, IPricingService pricing,
    IPaymentService payment, IShippingService shipping)
{
    public async Task<CheckoutResult> CheckoutAsync(string customerId, int productId, int qty, string? coupon, CancellationToken ct)
    {
        if (!await inventory.ReserveAsync(productId, qty, ct))
            return new(false, null, null, "Hết hàng");

        var amount    = await pricing.QuoteAsync(productId, qty, coupon, ct);
        var paymentId = await payment.ChargeAsync(customerId, amount, ct);
        var tracking  = await shipping.CreateShipmentAsync(customerId, productId, qty, ct);
        return new(true, paymentId, tracking, null);
    }
}

// Controller chỉ biết đến Facade
app.MapPost("/checkout", (CheckoutRequest r, CheckoutFacade f, CancellationToken ct)
    => f.CheckoutAsync(r.CustomerId, r.ProductId, r.Qty, r.Coupon, ct));
public record CheckoutRequest(string CustomerId, int ProductId, int Qty, string? Coupon);
```

Facade trong .NET: `File.ReadAllTextAsync` (che `FileStream` + `StreamReader` + encoding), `WebApplication.CreateBuilder` (che hàng chục bước cấu hình host), `HttpClient.GetFromJsonAsync`. Trong kiến trúc: **API Gateway/BFF** là facade ở mức hệ thống; **application service / use case handler** trong Clean Architecture thực chất là facade cho domain + hạ tầng.

Bẫy: facade phình thành **God object** gom mọi thao tác của hệ thống. Giữ mỗi facade cho một nhóm use case liên quan. (Lưu ý ví dụ trên chưa xử lý bù trừ khi thanh toán thành công mà tạo vận đơn lỗi — đó là bài toán Saga ở Tuần 5.)

### 2.4 Proxy

**Proxy** là object **đứng thay** cho object thật, **cùng interface**, để **kiểm soát truy cập** tới nó. Client không phân biệt được đang dùng proxy hay object thật.

Các loại proxy thường gặp:

| Loại | Mục đích | Ví dụ .NET |
|---|---|---|
| Virtual proxy | Trì hoãn tạo object đắt đến khi cần | `Lazy<T>`, lazy-loading proxy của EF Core |
| Remote proxy | Đại diện object ở process/máy khác | gRPC client, Refit, WCF client |
| Protection proxy | Kiểm tra quyền trước khi gọi | Wrapper kiểm tra role |
| Smart proxy | Đếm tham chiếu, khoá, log truy cập | Castle DynamicProxy interceptor |

Protection proxy:

```csharp
public interface IDocumentService
{
    Task<string> ReadAsync(int id, CancellationToken ct);
    Task DeleteAsync(int id, CancellationToken ct);
}

public sealed class DocumentService : IDocumentService
{
    public Task<string> ReadAsync(int id, CancellationToken ct) => Task.FromResult($"Nội dung {id}");
    public Task DeleteAsync(int id, CancellationToken ct) => Task.CompletedTask;
}

// Proxy: cùng interface, chặn truy cập nếu thiếu quyền
public sealed class SecuredDocumentService(IDocumentService inner, IHttpContextAccessor http) : IDocumentService
{
    public Task<string> ReadAsync(int id, CancellationToken ct) => inner.ReadAsync(id, ct);

    public Task DeleteAsync(int id, CancellationToken ct)
    {
        var user = http.HttpContext?.User;
        if (user is null || !user.IsInRole("Admin"))
            throw new UnauthorizedAccessException("Chỉ Admin được xoá tài liệu");
        return inner.DeleteAsync(id, ct);
    }
}
```

Virtual proxy với `Lazy<T>`:

```csharp
public sealed class LazyReportEngine(Func<IReportEngine> factory) : IReportEngine
{
    private readonly Lazy<IReportEngine> _engine = new(factory);   // chỉ tạo khi gọi lần đầu, thread-safe
    public byte[] Render(string template) => _engine.Value.Render(template);
}
public interface IReportEngine { byte[] Render(string template); }
```

Remote proxy: khi bạn gọi `await ordersClient.GetOrderAsync(...)` trên client gRPC sinh từ file `.proto`, client đó là proxy — nó serialize, gửi qua mạng, nhận kết quả. Bẫy kinh điển: lời gọi trông như gọi hàm cục bộ nhưng có thể **chậm, lỗi mạng, timeout** — đừng gọi remote proxy trong vòng lặp ("chatty"), luôn có timeout và retry (Tuần 5).

### 2.5 So sánh các pattern cấu trúc

Bốn pattern này đều "bọc" một object khác — khác nhau ở **mục đích**:

| Pattern | Interface | Mục đích |
|---|---|---|
| Adapter | **Đổi** sang interface khác | Làm tương thích thứ có sẵn |
| Decorator | Giữ nguyên | **Thêm** hành vi (cache, log, retry) |
| Proxy | Giữ nguyên | **Kiểm soát truy cập** (lazy, remote, quyền) |
| Facade | **Mới, đơn giản hơn** | Che **nhiều** subsystem |

Decorator và Proxy có cấu trúc gần như giống hệt; phân biệt bằng ý định: decorator thường được **xếp chồng** và do client/composition root chọn; proxy thường quản lý **vòng đời/truy cập** của object thật và client không biết nó tồn tại.

## 3. Behavioral: Strategy, Observer, Mediator, Chain of Responsibility, Specification

Nhóm Behavioral nói về **cách các object phối hợp và chia trách nhiệm**: ai quyết định thuật toán, ai được thông báo, yêu cầu đi qua những ai.

### 3.1 Strategy

Đóng gói một **họ thuật toán có thể thay thế** sau một interface; chọn thuật toán lúc chạy. Đã gặp ở bài SOLID (phí vận chuyển). Ví dụ khác: tính chiết khấu theo hạng khách hàng, chọn thuật toán nén, chọn kênh gửi thông báo. Trong .NET: `IComparer<T>`, `IEqualityComparer<T>`, các `ILoadBalancer` trong YARP.

```csharp
public interface IDiscountStrategy { decimal Apply(decimal subtotal); }
public sealed class NoDiscount : IDiscountStrategy { public decimal Apply(decimal s) => s; }
public sealed class GoldDiscount : IDiscountStrategy { public decimal Apply(decimal s) => s * 0.9m; }

// Chọn bằng keyed services (.NET 8)
builder.Services.AddKeyedSingleton<IDiscountStrategy, NoDiscount>("regular");
builder.Services.AddKeyedSingleton<IDiscountStrategy, GoldDiscount>("gold");

app.MapGet("/price", (decimal subtotal, string tier, IServiceProvider sp) =>
    sp.GetRequiredKeyedService<IDiscountStrategy>(tier).Apply(subtotal));
```

### 3.2 Observer

Một **subject** thông báo cho nhiều **observer** khi trạng thái thay đổi, mà không cần biết observer cụ thể là ai — giảm coupling giữa nơi phát sinh sự kiện và nơi phản ứng.

```csharp
// 1) Event C# – observer có sẵn trong ngôn ngữ
public class StockItem
{
    public event EventHandler<int>? LowStock;
    private int _qty;
    public void Remove(int n)
    {
        _qty -= n;
        if (_qty < 10) LowStock?.Invoke(this, _qty);   // thông báo mọi subscriber
    }
}
var item = new StockItem();
item.LowStock += (_, q) => Console.WriteLine($"Sắp hết hàng: {q}");
// Bẫy: quên "-=" khi subscriber sống ngắn hơn publisher → memory leak (publisher giữ tham chiếu).

// 2) Dạng "domain event" với DI: nhiều handler cho một sự kiện
public record OrderPlaced(int OrderId, string Email);
public interface IEventHandler<in T> { Task HandleAsync(T e, CancellationToken ct); }

public sealed class SendConfirmationEmail : IEventHandler<OrderPlaced> { public Task HandleAsync(OrderPlaced e, CancellationToken ct) => Task.CompletedTask; }
public sealed class ReserveStock : IEventHandler<OrderPlaced> { public Task HandleAsync(OrderPlaced e, CancellationToken ct) => Task.CompletedTask; }

public sealed class EventPublisher(IServiceProvider sp)
{
    public async Task PublishAsync<T>(T e, CancellationToken ct)
    {
        foreach (var h in sp.GetServices<IEventHandler<T>>())   // tất cả observer đã đăng ký
            await h.HandleAsync(e, ct);
    }
}
```

Trong .NET còn có `IObservable<T>/IObserver<T>` (nền tảng của Rx.NET), `IOptionsMonitor<T>.OnChange`, `IChangeToken`. Ở mức hệ thống, observer phân tán chính là **publish/subscribe** qua message broker.

### 3.3 Mediator

Thay vì các object gọi trực tiếp lẫn nhau (mạng lưới phụ thuộc n×n), chúng gửi yêu cầu qua một **trung gian**. Trong .NET thường gặp dưới dạng **thư viện MediatR**: controller gửi `Command`/`Query`, mediator tìm đúng handler.

```csharp
// Tự cài một mediator tối giản để hiểu cơ chế
public interface IRequest<TResponse> { }
public interface IRequestHandler<TRequest, TResponse> where TRequest : IRequest<TResponse>
{
    Task<TResponse> Handle(TRequest request, CancellationToken ct);
}

public sealed class Mediator(IServiceProvider sp)
{
    public Task<TResponse> Send<TResponse>(IRequest<TResponse> request, CancellationToken ct = default)
    {
        var handlerType = typeof(IRequestHandler<,>).MakeGenericType(request.GetType(), typeof(TResponse));
        dynamic handler = sp.GetRequiredService(handlerType);
        return handler.Handle((dynamic)request, ct);
    }
}

public record GetOrderQuery(int Id) : IRequest<OrderDto?>;
public record OrderDto(int Id, decimal Total);

public sealed class GetOrderHandler(ShopDbContext db) : IRequestHandler<GetOrderQuery, OrderDto?>
{
    public Task<OrderDto?> Handle(GetOrderQuery q, CancellationToken ct)
        => db.Orders.Where(o => o.Id == q.Id).Select(o => new OrderDto(o.Id, o.Total)).FirstOrDefaultAsync(ct);
}

builder.Services.AddScoped<Mediator>();
builder.Services.AddScoped<IRequestHandler<GetOrderQuery, OrderDto?>, GetOrderHandler>();
app.MapGet("/orders/{id:int}", (int id, Mediator m, CancellationToken ct) => m.Send(new GetOrderQuery(id), ct));
```

Ưu: controller mỏng, mỗi use case một handler, dễ thêm **pipeline behavior** (validation, logging, transaction) áp dụng cho mọi request. Nhược: thêm một lớp gián tiếp — "Go to definition" không dẫn tới handler; bị lạm dụng khi handler gọi handler khác qua mediator. Lưu ý: từ 2025 MediatR chuyển sang giấy phép thương mại cho bản mới; nhiều team chuyển sang tự viết dispatcher đơn giản hoặc thư viện khác — khi phỏng vấn, nói được rằng mediator là **pattern**, không bắt buộc thư viện.

### 3.4 Chain of Responsibility

Yêu cầu đi qua một **chuỗi handler**; mỗi handler quyết định xử lý, chuyển tiếp, hoặc dừng chuỗi. **ASP.NET Core middleware pipeline chính là pattern này**:

```csharp
app.Use(async (context, next) =>
{
    if (!context.Request.Headers.ContainsKey("X-Api-Key"))
    {
        context.Response.StatusCode = 401;   // dừng chuỗi – không gọi next
        return;
    }
    await next(context);                      // chuyển cho handler tiếp theo
});
```

Tự cài cho nghiệp vụ — chuỗi kiểm tra đơn hàng:

```csharp
public abstract class OrderCheck
{
    private OrderCheck? _next;
    public OrderCheck SetNext(OrderCheck next) { _next = next; return next; }

    public virtual string? Check(Order o) => _next?.Check(o);   // null = hợp lệ
}

public sealed class StockCheck : OrderCheck
{
    public override string? Check(Order o) => o.Items.Any(i => i.Quantity <= 0) ? "Số lượng không hợp lệ" : base.Check(o);
}
public sealed class CreditCheck : OrderCheck
{
    public override string? Check(Order o) => o.Total > 50_000_000m ? "Vượt hạn mức" : base.Check(o);
}
public sealed class FraudCheck : OrderCheck
{
    public override string? Check(Order o) => base.Check(o); // gọi dịch vụ chống gian lận...
}

var chain = new StockCheck();
chain.SetNext(new CreditCheck()).SetNext(new FraudCheck());
var error = chain.Check(order);
```

Khác ví dụ khác: `DelegatingHandler` của `HttpClient`, pipeline behavior của MediatR, exception filter chain.

### 3.5 Specification

**Vấn đề**: điều kiện nghiệp vụ ("khách VIP", "đơn quá hạn", "sản phẩm đang khuyến mãi") bị viết lặp lại dưới dạng `Where(...)` rải khắp controller, handler, job. Đổi định nghĩa "VIP" → sửa nhiều chỗ, và tên nghiệp vụ biến mất trong biểu thức lambda.

**Specification** đóng gói **một quy tắc chọn lọc** thành object có tên, có thể **kết hợp** (And/Or/Not), và dùng cho cả kiểm tra trong bộ nhớ lẫn sinh truy vấn DB. Với EF Core, chìa khoá là giữ quy tắc dưới dạng `Expression<Func<T, bool>>` để EF dịch sang SQL.

```csharp
using System.Linq.Expressions;

public abstract class Specification<T>
{
    public abstract Expression<Func<T, bool>> ToExpression();

    // Dùng trong bộ nhớ (validate domain)
    public bool IsSatisfiedBy(T entity) => ToExpression().Compile()(entity);

    public Specification<T> And(Specification<T> other) => new AndSpecification<T>(this, other);
    public Specification<T> Not() => new NotSpecification<T>(this);
}

internal sealed class AndSpecification<T>(Specification<T> left, Specification<T> right) : Specification<T>
{
    public override Expression<Func<T, bool>> ToExpression()
    {
        var l = left.ToExpression();
        var r = right.ToExpression();
        // Dùng chung tham số để EF Core dịch được thành một biểu thức SQL
        var param = Expression.Parameter(typeof(T), "x");
        var body = Expression.AndAlso(
            new ReplaceParam(l.Parameters[0], param).Visit(l.Body)!,
            new ReplaceParam(r.Parameters[0], param).Visit(r.Body)!);
        return Expression.Lambda<Func<T, bool>>(body, param);
    }
}

internal sealed class NotSpecification<T>(Specification<T> inner) : Specification<T>
{
    public override Expression<Func<T, bool>> ToExpression()
    {
        var e = inner.ToExpression();
        return Expression.Lambda<Func<T, bool>>(Expression.Not(e.Body), e.Parameters);
    }
}

internal sealed class ReplaceParam(ParameterExpression from, ParameterExpression to) : ExpressionVisitor
{
    protected override Expression VisitParameter(ParameterExpression node) => node == from ? to : node;
}

// Các quy tắc nghiệp vụ có tên
public sealed class VipCustomerSpec : Specification<Customer>
{
    public override Expression<Func<Customer, bool>> ToExpression()
        => c => c.TotalSpent >= 100_000_000m;
}

public sealed class ActiveCustomerSpec(DateTime since) : Specification<Customer>
{
    public override Expression<Func<Customer, bool>> ToExpression()
        => c => c.LastOrderAt >= since;
}

public class Customer { public int Id { get; set; } public decimal TotalSpent { get; set; } public DateTime LastOrderAt { get; set; } }

// Dùng với EF Core – dịch thành một WHERE duy nhất
var spec = new VipCustomerSpec().And(new ActiveCustomerSpec(DateTime.UtcNow.AddMonths(-3)));
var vips = await db.Customers.Where(spec.ToExpression()).ToListAsync(ct);
// SQL: WHERE [c].[TotalSpent] >= 100000000.0 AND [c].[LastOrderAt] >= @since

// Dùng trong domain
if (new VipCustomerSpec().IsSatisfiedBy(customer)) { /* áp dụng ưu đãi */ }
```

Biến thể phổ biến trong cộng đồng .NET (thư viện Ardalis.Specification): specification gói cả `Where`, `Include`, `OrderBy`, phân trang — để repository nhận một spec thay vì nhiều method `GetXxxByYyy`. Cân nhắc: hữu ích khi có **nhiều quy tắc tái sử dụng và kết hợp**; với vài truy vấn đơn giản, một extension method có tên (`query.WhereVip()`) là đủ và dễ đọc hơn.

```csharp
public static class CustomerQueryExtensions
{
    // Cách nhẹ hơn: extension method trên IQueryable – vẫn dịch được sang SQL
    public static IQueryable<Customer> WhereVip(this IQueryable<Customer> q) => q.Where(c => c.TotalSpent >= 100_000_000m);
}
```

### 3.6 Bảng tổng hợp

| Pattern | Nhóm | Vấn đề giải quyết | Có sẵn trong .NET |
|---|---|---|---|
| Factory | Creational | Tạo object theo điều kiện | `IHttpClientFactory` |
| Builder | Creational | Object nhiều tham số/bước | `WebApplicationBuilder` |
| Singleton | Creational | Một instance duy nhất | `AddSingleton` |
| Adapter | Structural | Tương thích interface khác | Wrapper SDK, ACL |
| Decorator | Structural | Thêm hành vi | `DelegatingHandler` |
| Facade | Structural | Đơn giản hoá nhiều subsystem | `File.ReadAllText` |
| Proxy | Structural | Kiểm soát truy cập | `Lazy<T>`, gRPC client |
| Strategy | Behavioral | Thay thuật toán lúc chạy | `IComparer<T>` |
| Observer | Behavioral | Thông báo nhiều bên | `event`, `IObservable<T>` |
| Mediator | Behavioral | Giảm phụ thuộc chéo | MediatR |
| Chain of Resp. | Behavioral | Xử lý qua chuỗi | Middleware |
| Specification | Behavioral | Quy tắc chọn lọc có tên | Expression tree |

## Tự kiểm tra

<details class="qa"><summary>Vì sao nói DI container thay thế Singleton pattern thủ công?</summary>

Singleton thủ công tạo trạng thái toàn cục ẩn, ghép cứng vào class cụ thể, khó thay bằng fake trong test và không kiểm soát vòng đời. Với DI, "một instance" là lựa chọn lifetime ở composition root (`AddSingleton`), class vẫn là class bình thường nhận dependency qua constructor, dễ test, dễ đổi lifetime. Vẫn phải đảm bảo thread-safe và không phụ thuộc service Scoped (captive dependency).

</details>

<details class="qa"><summary>Phân biệt Adapter, Decorator, Proxy và Facade.</summary>

Cả bốn đều bọc object khác. Adapter **đổi** interface của thứ có sẵn sang interface client cần (bọc SDK bên thứ ba). Decorator **giữ** interface, **thêm** hành vi và xếp chồng được (cache, log, retry — `DelegatingHandler`). Proxy **giữ** interface, **kiểm soát truy cập** (lazy, remote, phân quyền — `Lazy<T>`, gRPC client). Facade đưa ra interface **mới, đơn giản** che **nhiều** subsystem (checkout facade, API Gateway).

</details>

<details class="qa"><summary>Middleware ASP.NET Core là pattern gì? Giải thích.</summary>

Chain of Responsibility: mỗi middleware nhận `HttpContext` và delegate `next`; có thể xử lý trước, gọi `next` để chuyển tiếp, xử lý sau khi `next` trả về, hoặc không gọi `next` để dừng chuỗi (short-circuit, vd trả 401). Thứ tự đăng ký quyết định thứ tự thực thi.

</details>

<details class="qa"><summary>Mediator (MediatR) mang lại gì và có nhược điểm gì?</summary>

Ưu: controller mỏng, mỗi use case là một request + handler, pipeline behavior cho cross-cutting concern (validation, log, transaction), giảm phụ thuộc chéo. Nhược: thêm gián tiếp, khó lần theo luồng code, dễ lạm dụng (handler gọi handler), và phụ thuộc thư viện (MediatR đã chuyển giấy phép thương mại) — mediator là pattern, có thể tự viết dispatcher đơn giản.

</details>

<details class="qa"><summary>Specification pattern là gì? Làm sao để nó dùng được với EF Core?</summary>

Đóng gói một quy tắc chọn lọc nghiệp vụ thành object có tên, kết hợp được (And/Or/Not), dùng cho cả kiểm tra trong bộ nhớ và truy vấn DB. Với EF Core phải giữ quy tắc ở dạng `Expression<Func<T, bool>>` (không phải `Func`), khi kết hợp phải thay tham số bằng `ExpressionVisitor` để EF dịch thành một WHERE. Nếu chỉ vài quy tắc đơn giản, extension method trên `IQueryable<T>` là đủ.

</details>

<details class="qa"><summary>Observer bằng C# <code>event</code> có bẫy gì?</summary>

Publisher giữ tham chiếu tới subscriber qua delegate → subscriber sống ngắn hơn mà quên `-=` sẽ không được GC (memory leak). Handler chạy đồng bộ trên thread của publisher, exception ở một handler làm dừng các handler sau, `async void` handler nuốt lỗi. Giải pháp: hủy đăng ký trong `Dispose`, weak event, hoặc domain event qua DI/message bus.

</details>

## Nhớ nhanh

- Factory: che logic tạo, dùng DI/keyed services; Builder: fluent, validate trong `Build()`.
- Singleton thủ công → `AddSingleton` (testable, không trạng thái toàn cục ẩn, nhớ thread-safe).
- Adapter đổi interface; Decorator thêm hành vi; Proxy kiểm soát truy cập; Facade đơn giản hoá nhiều subsystem.
- Strategy = thay thuật toán lúc chạy; Observer = `event`/domain event (nhớ hủy đăng ký).
- Mediator = request/handler + pipeline behavior; là pattern, không bắt buộc MediatR.
- Chain of Responsibility = middleware, `DelegatingHandler`.
- Specification = quy tắc có tên, kết hợp được, giữ ở dạng `Expression` để EF dịch SQL.
- Chọn pattern vì vấn đề thật, không vì "cho đẹp" (YAGNI).

[← Về Tuần 4](/weeks/week-4)
