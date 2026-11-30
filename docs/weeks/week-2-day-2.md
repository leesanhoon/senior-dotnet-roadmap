# Tuần 2 · Ngày 2 – Dependency Injection

::: info Hôm nay học gì
DI là xương sống của ASP.NET Core: mọi thứ từ logger, DbContext tới HttpClient đều đi qua container. Phần lớn bug DI ở production đến từ việc chọn sai vòng đời — DbContext bị dùng chung giữa các request, background service giữ scoped service mãi mãi, cấu hình không cập nhật. Bài này giải thích tận gốc 3 vòng đời, captive dependency, cách dùng scoped service trong background service, keyed services (.NET 8) và options pattern. Thời lượng ước tính: 80 phút.
:::

## Checklist hôm nay

<Task id="w2-4">Vòng đời Singleton/Scoped/Transient, captive dependency</Task>

<Task id="w2-5"><code>IServiceScopeFactory</code> trong background service, keyed services (.NET 8)</Task>

<Task id="w2-6">Options pattern: <code>IOptions</code>, <code>IOptionsSnapshot</code>, <code>IOptionsMonitor</code>, validate options</Task>

## 1. Vòng đời Singleton/Scoped/Transient, captive dependency

### 1.1. DI giải quyết vấn đề gì

Không có DI, class tự `new` phụ thuộc của nó:

```csharp
public class OrderService
{
    private readonly SqlOrderRepository _repo = new SqlOrderRepository("Server=...");  // cứng nhắc
}
```

Hệ quả: không thay được implementation (test phải đụng DB thật), connection string rải khắp nơi, không kiểm soát được vòng đời object. **Dependency Injection** đảo ngược: class khai báo nó cần gì (qua constructor, thường là interface), **container** lo tạo và truyền vào — đây là cách hiện thực nguyên lý Dependency Inversion (chữ D trong SOLID).

```csharp
public class OrderService(IOrderRepository repo, ILogger<OrderService> logger) // primary constructor C# 12
{
    public Task<Order?> GetAsync(int id, CancellationToken ct) => repo.FindAsync(id, ct);
}

// Đăng ký
builder.Services.AddScoped<IOrderRepository, SqlOrderRepository>();
builder.Services.AddScoped<OrderService>();
```

Container mặc định (`Microsoft.Extensions.DependencyInjection`) hỗ trợ constructor injection, vòng đời, open generics (`AddScoped(typeof(IRepository<>), typeof(Repository<>))`), `IEnumerable<T>` (resolve tất cả implementation đã đăng ký), keyed services. Không hỗ trợ property injection, decorator, đăng ký theo quy ước — cần thì dùng Scrutor hoặc Autofac.

### 1.2. Ba vòng đời

| Vòng đời | Số instance | Ví dụ điển hình |
|---|---|---|
| Singleton | 1 cho cả app | Cache, config, `HttpClient` handler, `IMemoryCache` |
| Scoped | 1 mỗi scope (mỗi request) | `DbContext`, unit of work, user hiện tại |
| Transient | Mới mỗi lần resolve | Service nhẹ, không trạng thái |

```csharp
public class LifetimeDemo { public Guid Id { get; } = Guid.NewGuid(); }
public class SingletonDep : LifetimeDemo { }
public class ScopedDep : LifetimeDemo { }
public class TransientDep : LifetimeDemo { }

builder.Services.AddSingleton<SingletonDep>();
builder.Services.AddScoped<ScopedDep>();
builder.Services.AddTransient<TransientDep>();

app.MapGet("/lifetimes", (SingletonDep s1, SingletonDep s2, ScopedDep sc1, ScopedDep sc2,
                          TransientDep t1, TransientDep t2) => new
{
    singletonSame = s1.Id == s2.Id,   // true, và giống nhau qua mọi request
    scopedSame    = sc1.Id == sc2.Id, // true trong 1 request, khác giữa các request
    transientSame = t1.Id == t2.Id    // false
});
```

Những điều cần nói khi phỏng vấn:

- **Singleton phải thread-safe**: nhiều request dùng chung đồng thời. Field mutable trong singleton = race condition (Tuần 1 Ngày 5).
- **Scope** trong ASP.NET Core = một request. Container tạo scope khi request bắt đầu, dispose scope (và mọi scoped/transient `IDisposable` nó tạo) khi kết thúc.
- **Transient disposable** do container tạo được theo dõi để dispose khi scope kết thúc; resolve từ **root** (ngoài scope) thì bị giữ tới lúc app tắt → leak.
- Đăng ký nhiều lần cùng interface: resolve đơn lẻ lấy **cái cuối cùng**; `IEnumerable<T>` lấy tất cả. `TryAdd…` chỉ thêm nếu chưa có (thư viện nên dùng).

### 1.3. Captive dependency

**Captive dependency** xảy ra khi service vòng đời **dài** giữ tham chiếu tới service vòng đời **ngắn** → service ngắn bị "giam" sống theo service dài.

```csharp
public class AppDbContext : DbContext { /* scoped */ }

// SAI: singleton nhận scoped qua constructor
public class ProductCache(AppDbContext db)         // đăng ký AddSingleton<ProductCache>
{
    public Task<List<Product>> GetAllAsync() => db.Products.ToListAsync();
}
```

Hậu quả: một `DbContext` duy nhất dùng chung cho mọi request suốt đời app →

- `DbContext` không thread-safe → "A second operation was started on this context instance".
- Change tracker tích tụ mọi entity từng load → rò bộ nhớ, dữ liệu cũ (stale).
- Connection bị giữ/hỏng thì không bao giờ phục hồi.

Quy tắc phụ thuộc hợp lệ:

```
 Singleton  ──▶ chỉ Singleton
 Scoped     ──▶ Singleton, Scoped (Transient cũng được nhưng bị kéo dài thành scoped)
 Transient  ──▶ mọi loại (nhưng chính nó bị kéo dài theo vòng đời của nơi nhận nó)
```

Phát hiện: bật **scope validation**. Ở môi trường Development, `WebApplication` bật sẵn `ValidateScopes` và `ValidateOnBuild`; resolve scoped từ root hoặc singleton phụ thuộc scoped sẽ ném exception khi khởi động. Có thể bật ở mọi môi trường:

```csharp
builder.Host.UseDefaultServiceProvider(o =>
{
    o.ValidateScopes = true;    // chặn captive dependency & resolve scoped từ root
    o.ValidateOnBuild = true;   // kiểm tra mọi đăng ký resolve được ngay lúc Build()
});
```

Sửa ví dụ trên: đổi `ProductCache` thành scoped, hoặc giữ singleton nhưng inject `IServiceScopeFactory`/`IDbContextFactory<AppDbContext>` và tạo context khi cần (phần 2).

::: warning Bẫy tinh vi
Transient bị inject vào singleton cũng sống như singleton. Nếu transient đó giữ trạng thái theo request (ví dụ user hiện tại), dữ liệu sẽ bị lẫn giữa các user — `ValidateScopes` **không** bắt được trường hợp transient này.
:::

## 2. `IServiceScopeFactory` trong background service, keyed services (.NET 8)

### 2.1. Background service là singleton

`AddHostedService<T>()` đăng ký `T` như **singleton** và không có request nào → không có scope. Inject `AppDbContext` thẳng vào constructor sẽ lỗi (với ValidateScopes) hoặc gây captive dependency.

Cách đúng: inject `IServiceScopeFactory` (singleton), **tự tạo scope cho mỗi đơn vị công việc**:

```csharp
public class OutboxPublisher(
    IServiceScopeFactory scopeFactory,
    ILogger<OutboxPublisher> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                // Mỗi vòng = 1 scope mới → DbContext mới, sạch, được dispose cuối vòng
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bus = scope.ServiceProvider.GetRequiredService<IMessageBus>();

                var pending = await db.OutboxMessages
                    .Where(m => m.ProcessedAt == null)
                    .OrderBy(m => m.Id).Take(100)
                    .ToListAsync(stoppingToken);

                foreach (var msg in pending)
                {
                    await bus.PublishAsync(msg.Type, msg.Payload, stoppingToken);
                    msg.ProcessedAt = DateTime.UtcNow;
                }
                await db.SaveChangesAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;                                     // đang tắt app: thoát êm
            }
            catch (Exception ex)
            {
                // Không để exception thoát ra: từ .NET 6, exception chưa xử lý trong
                // BackgroundService mặc định sẽ DỪNG CẢ HOST (BackgroundServiceExceptionBehavior.StopHost)
                logger.LogError(ex, "Lỗi khi publish outbox");
            }
        }
    }
}

builder.Services.AddHostedService<OutboxPublisher>();
```

Ghi chú:

- `CreateAsyncScope()` (.NET 6+) dùng với `await using` để dispose bất đồng bộ đúng cách các service implement `IAsyncDisposable` (như `DbContext`).
- Scope nên nhỏ: một message/một batch. Scope sống cả đời service = captive dependency trá hình.
- Chỉ cần `DbContext` thì `IDbContextFactory<AppDbContext>` (đăng ký bằng `AddDbContextFactory`) gọn hơn: `await using var db = await factory.CreateDbContextAsync(ct);`.
- Đừng dùng `IServiceProvider` như service locator khắp nơi trong code nghiệp vụ — chỉ dùng ở "rìa" hạ tầng như background service, middleware factory.

### 2.2. Keyed services (.NET 8)

Bài toán: có nhiều implementation của cùng interface và muốn chọn theo **tên**. Trước .NET 8 phải tự viết factory hoặc `IEnumerable<T>` rồi lọc. .NET 8 hỗ trợ sẵn **keyed services**:

```csharp
public interface IPaymentGateway { Task<string> ChargeAsync(decimal amount, CancellationToken ct); }
public class MomoGateway : IPaymentGateway
{ public Task<string> ChargeAsync(decimal a, CancellationToken ct) => Task.FromResult($"MoMo:{a}"); }
public class VnPayGateway : IPaymentGateway
{ public Task<string> ChargeAsync(decimal a, CancellationToken ct) => Task.FromResult($"VNPay:{a}"); }

// Đăng ký theo key
builder.Services.AddKeyedScoped<IPaymentGateway, MomoGateway>("momo");
builder.Services.AddKeyedScoped<IPaymentGateway, VnPayGateway>("vnpay");

// 1) Inject theo key cố định bằng attribute
public class RefundService([FromKeyedServices("vnpay")] IPaymentGateway gateway)
{
    public Task<string> RefundAsync(decimal a, CancellationToken ct) => gateway.ChargeAsync(-a, ct);
}

// 2) Chọn key lúc chạy (theo dữ liệu request)
app.MapPost("/pay/{provider}", async (string provider, decimal amount,
                                      IServiceProvider sp, CancellationToken ct) =>
{
    var gateway = sp.GetKeyedService<IPaymentGateway>(provider);   // null nếu key không tồn tại
    return gateway is null
        ? Results.BadRequest($"Không hỗ trợ cổng {provider}")
        : Results.Ok(await gateway.ChargeAsync(amount, ct));
});

// 3) Minimal API inject trực tiếp
app.MapGet("/momo-test", ([FromKeyedServices("momo")] IPaymentGateway g, CancellationToken ct)
    => g.ChargeAsync(1000, ct));
```

Key có thể là bất kỳ object nào (string, enum). Keyed service cũng dùng cho `HttpClient` có tên, cache có tên, `IDistributedCache` nhiều backend. Lưu ý: resolve không key sẽ **không** lấy keyed service.

| Cách chọn implementation | Khi nào |
|---|---|
| Đăng ký một implementation | Đa số trường hợp |
| `IEnumerable<T>` | Chạy tất cả (pipeline, validator, handler) |
| Keyed services | Chọn một theo tên/loại |
| Factory tự viết | Logic chọn phức tạp |

## 3. Options pattern: `IOptions`, `IOptionsSnapshot`, `IOptionsMonitor`, validate options

### 3.1. Vì sao không đọc `IConfiguration` trực tiếp

`configuration["Smtp:Host"]` rải khắp code: chuỗi key dễ gõ sai, không có kiểu, không validate, khó test. **Options pattern** bind một section cấu hình vào class mạnh kiểu, đăng ký trong DI.

```json
// appsettings.json
{
  "Smtp": {
    "Host": "smtp.example.com",
    "Port": 587,
    "FromAddress": "no-reply@example.com",
    "TimeoutSeconds": 30
  }
}
```

```csharp
using System.ComponentModel.DataAnnotations;

public sealed class SmtpOptions
{
    public const string SectionName = "Smtp";

    [Required] public string Host { get; set; } = "";
    [Range(1, 65535)] public int Port { get; set; } = 587;
    [Required, EmailAddress] public string FromAddress { get; set; } = "";
    [Range(1, 300)] public int TimeoutSeconds { get; set; } = 30;
}

builder.Services.AddOptions<SmtpOptions>()
    .Bind(builder.Configuration.GetSection(SmtpOptions.SectionName))
    .ValidateDataAnnotations()                                   // kiểm tra attribute
    .Validate(o => !o.Host.Contains("localhost") || builder.Environment.IsDevelopment(),
              "Không dùng SMTP localhost ngoài Development")      // rule tuỳ ý
    .ValidateOnStart();                                          // kiểm tra NGAY khi app khởi động
```

Không có `ValidateOnStart`, validation chỉ chạy lần đầu ai đó đọc `.Value` — app khởi động "xanh" rồi mới lỗi giữa chừng khi có request. Với `ValidateOnStart`, cấu hình sai → app **không khởi động** → deployment thất bại sớm, rollback an toàn (fail fast).

### 3.2. Ba interface

```csharp
// 1) IOptions<T>: singleton, đọc MỘT lần, không bao giờ thay đổi
public class EmailSender(IOptions<SmtpOptions> options)
{
    private readonly SmtpOptions _opt = options.Value;
}

// 2) IOptionsSnapshot<T>: scoped, tính lại MỖI REQUEST (thấy giá trị mới nếu file config đổi)
public class EmailController(IOptionsSnapshot<SmtpOptions> options) : ControllerBase
{
    [HttpGet("smtp-host")] public string Host() => options.Value.Host;
}

// 3) IOptionsMonitor<T>: singleton, luôn có giá trị MỚI NHẤT + sự kiện OnChange
public class SmtpHealthWorker : BackgroundService
{
    private readonly IOptionsMonitor<SmtpOptions> _monitor;
    public SmtpHealthWorker(IOptionsMonitor<SmtpOptions> monitor, ILogger<SmtpHealthWorker> log)
    {
        _monitor = monitor;
        _monitor.OnChange(o => log.LogInformation("SMTP đổi sang {Host}", o.Host));
    }
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            var current = _monitor.CurrentValue;     // luôn đọc giá trị mới nhất
            await Task.Delay(TimeSpan.FromSeconds(current.TimeoutSeconds), ct);
        }
    }
}
```

| Interface | Vòng đời | Cập nhật khi config đổi | Inject vào singleton |
|---|---|---|---|
| `IOptions<T>` | Singleton | Không | Được |
| `IOptionsSnapshot<T>` | Scoped | Mỗi request | **Không** |
| `IOptionsMonitor<T>` | Singleton | Ngay lập tức + OnChange | Được |

"Config đổi" ở đây nghĩa là provider hỗ trợ reload: `appsettings.json` (mặc định `reloadOnChange: true`), Azure App Configuration, ConfigMap mount dạng file. Biến môi trường thì không reload được khi đang chạy.

### 3.3. Named options

Cùng kiểu options, nhiều bộ giá trị:

```csharp
builder.Services.Configure<SmtpOptions>("Marketing", builder.Configuration.GetSection("Smtp:Marketing"));
builder.Services.Configure<SmtpOptions>("Transactional", builder.Configuration.GetSection("Smtp:Transactional"));

public class Mailer(IOptionsMonitor<SmtpOptions> monitor)
{
    public string MarketingHost => monitor.Get("Marketing").Host;   // IOptions<T> không hỗ trợ tên
}
```

### 3.4. Validate phức tạp và hiệu năng

Với rule phức tạp, implement `IValidateOptions<T>`; với Native AOT dùng source generator `[OptionsValidator]` (.NET 8) thay cho `ValidateDataAnnotations` dựa reflection:

```csharp
public sealed class SmtpOptionsValidator : IValidateOptions<SmtpOptions>
{
    public ValidateOptionsResult Validate(string? name, SmtpOptions o)
    {
        var errors = new List<string>();
        if (o.Port == 25 && o.TimeoutSeconds > 60) errors.Add("Port 25 không nên timeout > 60s");
        return errors.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(errors);
    }
}
builder.Services.AddSingleton<IValidateOptions<SmtpOptions>, SmtpOptionsValidator>();
```

::: tip Bí mật không nằm trong appsettings.json
Connection string, API key: dùng user secrets khi dev (`dotnet user-secrets set "Smtp:Password" "..."`), Key Vault / Kubernetes Secret khi chạy thật. Options pattern không quan tâm nguồn — miễn key giống nhau (`Smtp__Password` với biến môi trường, `__` thay cho `:`).
:::

## Tự kiểm tra

<details class="qa"><summary>Giải thích 3 vòng đời DI và cho ví dụ dùng sai mỗi loại.</summary>

Singleton: một instance cả app — dùng sai khi có field mutable không thread-safe hoặc giữ scoped service. Scoped: một instance mỗi request — dùng sai khi resolve từ root/background service không tạo scope. Transient: mới mỗi lần resolve — dùng sai khi object nặng (tạo liên tục tốn kém) hoặc disposable resolve từ root (container giữ tới khi tắt app → leak).

</details>

<details class="qa"><summary>Captive dependency là gì, hậu quả với <code>DbContext</code>, cách phát hiện và sửa?</summary>

Service vòng đời dài giữ service vòng đời ngắn. Singleton giữ `DbContext` → một context dùng chung mọi request: lỗi concurrency, change tracker phình, dữ liệu cũ. Phát hiện: `ValidateScopes`/`ValidateOnBuild` (bật sẵn ở Development). Sửa: hạ vòng đời service xuống scoped, hoặc inject `IServiceScopeFactory`/`IDbContextFactory` và tạo scope/context ngắn khi cần.

</details>

<details class="qa"><summary>Dùng <code>DbContext</code> trong <code>BackgroundService</code> thế nào cho đúng?</summary>

BackgroundService là singleton, không có request scope. Inject `IServiceScopeFactory`, mỗi đơn vị công việc tạo `await using var scope = factory.CreateAsyncScope()` rồi resolve `DbContext` từ `scope.ServiceProvider`; hoặc dùng `IDbContextFactory`. Bắt exception trong vòng lặp vì exception không xử lý mặc định dừng cả host; tôn trọng `stoppingToken`.

</details>

<details class="qa"><summary>Keyed services giải quyết vấn đề gì? Cách dùng?</summary>

Nhiều implementation cùng interface cần chọn theo tên (cổng thanh toán, kho lưu trữ). Đăng ký `AddKeyedScoped<IPaymentGateway, MomoGateway>("momo")`; inject bằng `[FromKeyedServices("momo")]` hoặc resolve động `GetKeyedService<T>(key)`. Trước .NET 8 phải tự viết factory hoặc lọc `IEnumerable<T>`.

</details>

<details class="qa"><summary>Khác nhau giữa <code>IOptions</code>, <code>IOptionsSnapshot</code>, <code>IOptionsMonitor</code>? Vì sao cần <code>ValidateOnStart</code>?</summary>

`IOptions`: singleton, đọc một lần. `IOptionsSnapshot`: scoped, tính lại mỗi request, hỗ trợ named options, không inject vào singleton được. `IOptionsMonitor`: singleton, `CurrentValue` luôn mới nhất, có `OnChange`, dùng trong singleton/background service. `ValidateOnStart` buộc kiểm tra lúc khởi động → cấu hình sai làm app không start (fail fast) thay vì lỗi ngẫu nhiên khi có request.

</details>

## Nhớ nhanh

- DI = class khai báo phụ thuộc qua constructor, container tạo và quản lý vòng đời.
- Singleton (thread-safe!), Scoped (một request — `DbContext`), Transient (mới mỗi lần).
- Captive dependency: dài giữ ngắn → bật `ValidateScopes` + `ValidateOnBuild`.
- Background service là singleton → `IServiceScopeFactory.CreateAsyncScope()` mỗi đơn vị việc, hoặc `IDbContextFactory`.
- Exception không bắt trong `BackgroundService` dừng cả host (.NET 6+).
- Keyed services (.NET 8): `AddKeyed…` + `[FromKeyedServices]` / `GetKeyedService`.
- Options: `IOptions` (1 lần), `IOptionsSnapshot` (mỗi request, scoped), `IOptionsMonitor` (realtime, singleton).
- `ValidateDataAnnotations().ValidateOnStart()` để fail fast; bí mật dùng user secrets/Key Vault.

[← Về Tuần 2](/weeks/week-2)
