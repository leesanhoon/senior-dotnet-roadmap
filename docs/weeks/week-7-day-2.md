# Tuần 7 · Ngày 2 – Integration test

::: info Hôm nay học gì
Unit test chứng minh domain đúng, nhưng phần lớn bug của Web API nằm ở chỗ "nối" các mảnh: route, model binding, validation, auth, EF Core sinh SQL, migration, serialization. Integration test chạy **app thật** với **hạ tầng thật** (DB, Redis, RabbitMQ trong container) để bắt các lỗi đó. Hôm nay học `WebApplicationFactory<T>`, Testcontainers, Respawn và khái niệm contract test. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w7-4"><code>WebApplicationFactory&lt;T&gt;</code>, thay thế service khi test</Task>

<Task id="w7-5">Testcontainers cho SQL Server/PostgreSQL/Redis/RabbitMQ</Task>

<Task id="w7-6">Respawn để reset DB giữa các test; contract test (Pact) ở mức khái niệm</Task>

## 1. `WebApplicationFactory<T>` và thay thế service khi test

### 1.1. Nó là gì, giải quyết vấn đề gì?

`WebApplicationFactory<TEntryPoint>` (package `Microsoft.AspNetCore.Mvc.Testing`) khởi động **toàn bộ app ASP.NET Core trong bộ nhớ**: chạy `Program.cs`, đăng ký DI, middleware pipeline, routing, y như production — nhưng thay Kestrel bằng **TestServer**. Bạn nhận một `HttpClient` gửi request thẳng vào pipeline, không qua mạng thật, không mở port.

```
 Test ──HttpClient──> TestServer ──> Middleware ──> Endpoint ──> Handler ──> EF Core ──> DB (container)
                     (in-memory)     (auth, CORS,                                       thật
                                      exception...)
```

Nhờ vậy một test kiểm được cả chuỗi: JSON vào → validation → auth → handler → SQL → JSON ra + status code.

### 1.2. Chuẩn bị: cho test "nhìn thấy" `Program`

Với minimal API (top-level statements), class `Program` được sinh tự động là `internal`. Thêm vào cuối `Program.cs`:

```csharp
// Cho phép project test tham chiếu Program làm entry point
public partial class Program;
```

Project test:

```bash
dotnet new xunit -n Ordering.Api.IntegrationTests -o tests/Ordering.Api.IntegrationTests
cd tests/Ordering.Api.IntegrationTests
dotnet add reference ../../src/Ordering.Api
dotnet add package Microsoft.AspNetCore.Mvc.Testing
dotnet add package Testcontainers.MsSql
dotnet add package Testcontainers.PostgreSql
dotnet add package Testcontainers.Redis
dotnet add package Testcontainers.RabbitMq
dotnet add package Respawn
dotnet add package FluentAssertions
```

### 1.3. Test đơn giản nhất

```csharp
using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

public class HealthTests(WebApplicationFactory<Program> factory)
    : IClassFixture<WebApplicationFactory<Program>>
{
    [Fact]
    public async Task Health_endpoint_returns_200()
    {
        var client = factory.CreateClient();

        var res = await client.GetAsync("/health/live");

        res.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
```

`IClassFixture` đảm bảo app chỉ khởi động **một lần** cho cả class (khởi động app tốn vài trăm ms tới vài giây).

### 1.4. Thay thế service khi test

Đây là phần hay bị hỏi: "Làm sao thay DB/email/payment gateway trong integration test?". Kế thừa factory và override `ConfigureWebHost`:

```csharp
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

public class CustomFactory : WebApplicationFactory<Program>
{
    public FakePaymentGateway Payments { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // 1) Môi trường riêng → appsettings.Testing.json được nạp
        builder.UseEnvironment("Testing");

        // 2) Ghi đè cấu hình (chạy SAU cấu hình của app)
        builder.UseSetting("Features:SendEmails", "false");

        // 3) ConfigureTestServices chạy SAU khi Program đăng ký service → thay được
        builder.ConfigureTestServices(services =>
        {
            // Thay gateway thanh toán bên thứ 3 bằng fake
            services.RemoveAll<IPaymentGateway>();
            services.AddSingleton<IPaymentGateway>(Payments);

            // Tắt background service không cần trong test (vd: outbox relay)
            services.RemoveAll<Microsoft.Extensions.Hosting.IHostedService>();
        });
    }
}

// Fake đơn giản, ghi lại lời gọi để assert
public sealed class FakePaymentGateway : IPaymentGateway
{
    public List<(Guid OrderId, decimal Amount)> Charges { get; } = [];
    public Task<string> ChargeAsync(Guid orderId, decimal amount, CancellationToken ct)
    {
        Charges.Add((orderId, amount));
        return Task.FromResult($"pay_{orderId:N}");
    }
}
```

::: warning ConfigureServices vs ConfigureTestServices
`builder.ConfigureServices` chạy **trước** code đăng ký trong `Program.cs` → bản đăng ký của bạn bị app ghi đè. `ConfigureTestServices` chạy **sau** → dùng nó để thay thế. Với `AddDbContext`, phải `RemoveAll<DbContextOptions<AppDbContext>>()` trước khi đăng ký lại, nếu không EF Core vẫn dùng options cũ.
:::

### 1.5. Giả lập authentication

Endpoint có `[Authorize]` sẽ trả 401. Cách chuẩn: đăng ký một authentication handler test.

```csharp
using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

public sealed class TestAuthHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options,
    ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string Scheme = "Test";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        // Test gửi header X-Test-User để chọn user; không có → chưa đăng nhập
        if (!Request.Headers.TryGetValue("X-Test-User", out var userId))
            return Task.FromResult(AuthenticateResult.NoResult());

        var claims = new[] { new Claim(ClaimTypes.NameIdentifier, userId!), new Claim("scope", "orders") };
        var identity = new ClaimsIdentity(claims, Scheme);
        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), Scheme);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }
}

// Trong ConfigureTestServices:
// services.AddAuthentication(TestAuthHandler.Scheme)
//         .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.Scheme, _ => { });
// services.PostConfigure<AuthenticationOptions>(o =>
// {
//     o.DefaultAuthenticateScheme = TestAuthHandler.Scheme;
//     o.DefaultChallengeScheme = TestAuthHandler.Scheme;
// });
```

Nhờ header `X-Test-User` bạn viết được test IDOR: user A tạo đơn, user B đọc → phải 404/403 (xem Ngày 6).

## 2. Testcontainers cho SQL Server/PostgreSQL/Redis/RabbitMQ

### 2.1. Vì sao không dùng EF Core InMemory hoặc SQLite?

| Lựa chọn | Ưu | Nhược |
|---|---|---|
| EF InMemory | Nhanh, không cần gì | Không SQL, không transaction, không constraint |
| SQLite in-memory | Nhanh, có SQL | Dialect khác SQL Server/Postgres |
| DB dùng chung | Thật | Test giẫm chân nhau, khó tái lập |
| Testcontainers | DB thật, cô lập, tự dọn | Cần Docker, khởi động vài giây |

Chính Microsoft khuyến nghị không dùng InMemory provider để test code truy cập dữ liệu. Ví dụ bug InMemory không bắt được: unique index bị vi phạm, `rowversion` concurrency, query LINQ không dịch được sang SQL, độ chính xác `decimal`, collation phân biệt hoa thường.

### 2.2. Testcontainers hoạt động thế nào?

Testcontainers là thư viện gọi Docker API từ code test: pull image → chạy container với **port ngẫu nhiên** trên host → chờ tới khi container "sẵn sàng" (wait strategy) → trả connection string → khi test xong thì dừng và xoá container. Một container phụ tên **Ryuk** dọn container mồ côi nếu tiến trình test bị kill.

```
 dotnet test
     │ StartAsync()
     v
 Docker daemon ──> mssql:2022 (port 49153) ─┐
               ──> redis:7     (port 49154) ─┼─> connection string → app trong TestServer
               ──> rabbitmq:3  (port 49155) ─┘
               ──> ryuk (dọn rác)
```

### 2.3. Factory dùng nhiều container

```csharp
using DotNet.Testcontainers.Builders;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Testcontainers.MsSql;
using Testcontainers.RabbitMq;
using Testcontainers.Redis;
using Xunit;

public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    // Ghim tag image để test tái lập được
    private readonly MsSqlContainer _sql = new MsSqlBuilder()
        .WithImage("mcr.microsoft.com/mssql/server:2022-latest")
        .Build();

    private readonly RedisContainer _redis = new RedisBuilder()
        .WithImage("redis:7-alpine")
        .Build();

    private readonly RabbitMqContainer _rabbit = new RabbitMqBuilder()
        .WithImage("rabbitmq:3-management-alpine")
        .Build();

    public string SqlConnectionString => _sql.GetConnectionString();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");

        // Cách 1: ghi đè connection string qua cấu hình (app đọc từ IConfiguration)
        builder.UseSetting("ConnectionStrings:Orders", _sql.GetConnectionString());
        builder.UseSetting("ConnectionStrings:Redis", _redis.GetConnectionString());
        builder.UseSetting("ConnectionStrings:RabbitMq", _rabbit.GetConnectionString());

        // Cách 2: đăng ký lại DbContext (khi app không đọc từ config)
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<DbContextOptions<OrderingDbContext>>();
            services.AddDbContext<OrderingDbContext>(o => o.UseSqlServer(_sql.GetConnectionString()));
        });
    }

    // Chạy 1 lần trước mọi test dùng fixture này
    public async Task InitializeAsync()
    {
        // Khởi động song song cho nhanh
        await Task.WhenAll(_sql.StartAsync(), _redis.StartAsync(), _rabbit.StartAsync());

        // Áp migration lên DB thật
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<OrderingDbContext>();
        await db.Database.MigrateAsync();
    }

    public new async Task DisposeAsync()
    {
        await Task.WhenAll(_sql.DisposeAsync().AsTask(),
                           _redis.DisposeAsync().AsTask(),
                           _rabbit.DisposeAsync().AsTask());
        await base.DisposeAsync();
    }
}
```

Với PostgreSQL chỉ cần đổi sang `PostgreSqlBuilder().WithImage("postgres:16-alpine")` và `UseNpgsql(...)`.

::: tip Chia sẻ container giữa nhiều class test
Khởi động SQL Server mất 5–15 giây. Đừng mỗi class một container. Dùng **collection fixture**: mọi class gắn `[Collection("api")]` dùng chung một `ApiFactory` (đổi lại các class trong collection chạy tuần tự).
:::

```csharp
[CollectionDefinition("api")]
public sealed class ApiCollection : ICollectionFixture<ApiFactory>;

[Collection("api")]
public class OrdersEndpointTests(ApiFactory factory)
{
    [Fact]
    public async Task Create_then_get_order_round_trips()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add("X-Test-User", "user-1");

        // Act 1: tạo đơn
        var create = await client.PostAsJsonAsync("/v1/orders", new
        {
            lines = new[] { new { productId = Guid.NewGuid(), unitPrice = 50m, quantity = 2 } }
        });
        create.StatusCode.Should().Be(HttpStatusCode.Created);
        var location = create.Headers.Location!;

        // Act 2: đọc lại qua Location header
        var order = await client.GetFromJsonAsync<OrderDto>(location);

        order!.Total.Should().Be(100m);
        order.Status.Should().Be("Placed");
    }

    [Fact]
    public async Task Invalid_payload_returns_problem_details_400()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Add("X-Test-User", "user-1");

        var res = await client.PostAsJsonAsync("/v1/orders", new { lines = Array.Empty<object>() });

        res.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        res.Content.Headers.ContentType!.MediaType.Should().Be("application/problem+json");
    }

    [Fact]
    public async Task Other_user_cannot_read_my_order()
    {
        var owner = factory.CreateClient();
        owner.DefaultRequestHeaders.Add("X-Test-User", "owner");
        var created = await owner.PostAsJsonAsync("/v1/orders", new
        {
            lines = new[] { new { productId = Guid.NewGuid(), unitPrice = 10m, quantity = 1 } }
        });

        var attacker = factory.CreateClient();
        attacker.DefaultRequestHeaders.Add("X-Test-User", "attacker");
        var res = await attacker.GetAsync(created.Headers.Location);

        res.StatusCode.Should().Be(HttpStatusCode.NotFound); // không lộ sự tồn tại của đơn
    }

    private sealed record OrderDto(Guid Id, decimal Total, string Status);
}
```

### 2.4. Test luồng message qua RabbitMQ

Với MassTransit, cách phổ biến là dùng **test harness** (`services.AddMassTransitTestHarness(...)`) để kiểm message đã publish/consume mà không cần broker. Khi muốn kiểm cấu hình broker thật (exchange, retry, DLQ), dùng container RabbitMQ ở trên và assert "cuối cùng" bằng polling có timeout:

```csharp
// Chờ tới khi điều kiện đúng hoặc hết giờ — tránh Thread.Sleep cố định
static async Task Eventually(Func<Task<bool>> condition, TimeSpan timeout)
{
    var deadline = DateTime.UtcNow + timeout;
    while (DateTime.UtcNow < deadline)
    {
        if (await condition()) return;
        await Task.Delay(200);
    }
    throw new TimeoutException("Điều kiện không thành sau " + timeout);
}
```

### 2.5. Chạy trên CI

GitHub Actions runner `ubuntu-latest` có sẵn Docker → Testcontainers chạy ngay. Azure DevOps hosted agent Ubuntu cũng có Docker. Runner Windows thì không chạy được container Linux — chọn agent Linux cho job test.

## 3. Respawn để reset DB; contract test (Pact) ở mức khái niệm

### 3.1. Vấn đề: dữ liệu rò giữa các test

Khi dùng chung một DB cho cả collection, test A tạo 3 đơn, test B đếm đơn → kết quả phụ thuộc thứ tự chạy. Các cách cô lập:

| Cách | Cách làm | Đánh đổi |
|---|---|---|
| DB mới mỗi test | Tạo container/DB mới | Rất chậm |
| Transaction rollback | Bọc test trong transaction | Không dùng được khi app tự commit/nhiều connection |
| Xoá dữ liệu (Respawn) | DELETE mọi bảng giữa các test | Nhanh, đơn giản, cần chạy tuần tự |
| Dữ liệu duy nhất | Mỗi test dùng Id/tenant riêng | Nhanh, chạy song song, nhưng không reset được |

### 3.2. Respawn hoạt động thế nào?

**Respawn** (của Jimmy Bogard) đọc schema để xây **đồ thị khoá ngoại**, rồi sinh câu `DELETE` theo đúng thứ tự (bảng con trước bảng cha) — nhanh hơn drop/recreate DB rất nhiều, và giữ nguyên schema + bảng migration.

```csharp
using Microsoft.Data.SqlClient;
using Respawn;

public sealed class ApiFactory /* ...như trên... */
{
    private Respawner _respawner = default!;

    public async Task InitializeAsync()
    {
        // ... start container + migrate như trên ...
        await using var conn = new SqlConnection(SqlConnectionString);
        await conn.OpenAsync();
        _respawner = await Respawner.CreateAsync(conn, new RespawnerOptions
        {
            DbAdapter = DbAdapter.SqlServer,                 // Postgres: DbAdapter.Postgres
            SchemasToInclude = ["dbo"],
            TablesToIgnore = ["__EFMigrationsHistory"],      // giữ lịch sử migration
        });
    }

    public async Task ResetDatabaseAsync()
    {
        await using var conn = new SqlConnection(SqlConnectionString);
        await conn.OpenAsync();
        await _respawner.ResetAsync(conn);
    }
}
```

Gọi reset trước mỗi test bằng `IAsyncLifetime` trên class test:

```csharp
[Collection("api")]
public class OrderQueryTests(ApiFactory factory) : IAsyncLifetime
{
    public Task InitializeAsync() => factory.ResetDatabaseAsync(); // DB sạch trước mỗi test
    public Task DisposeAsync() => Task.CompletedTask;

    [Fact]
    public async Task List_returns_only_my_orders()
    {
        // DB đang trống → đếm chính xác được
        // ... tạo 2 đơn cho user-1, 1 đơn cho user-2, rồi GET /v1/orders với user-1 → đúng 2
    }
}
```

Với Redis, reset bằng `FLUSHDB` qua `IConnectionMultiplexer` (`server.FlushDatabaseAsync()`, cần `allowAdmin=true` trong connection string test).

### 3.3. Contract test (Pact) ở mức khái niệm

**Vấn đề**: trong microservices, service `Ordering` gọi API của `Payment`. Integration test của Ordering dùng fake Payment → nếu team Payment đổi tên field `amount` thành `total`, mọi test vẫn xanh nhưng production vỡ. E2E test toàn hệ thống thì chậm và giòn.

**Contract test (consumer-driven)** giải quyết bằng một "hợp đồng" ở giữa:

```
  Consumer (Ordering)                 Pact Broker                Provider (Payment)
  ───────────────────                ─────────────               ──────────────────
  1. Test với mock server  ──pact──>  lưu hợp đồng  ──pact──>  3. Replay request thật
     của Pact, ghi lại                (JSON)                     vào Payment API,
     "tôi gửi X, mong Y"                                         so response với Y
                                  <── kết quả verify ──
  4. can-i-deploy? → chỉ deploy khi hợp đồng giữa 2 phiên bản đã được verify
```

1. **Consumer** viết test mô tả: "khi tôi `POST /payments` với body này, tôi cần response có `id` (string) và `status`". Pact chạy một mock server, test consumer gọi vào đó, sinh ra file hợp đồng (pact file).
2. File được đẩy lên **Pact Broker**.
3. **Provider** chạy bước verify: lấy pact, phát lại request vào API thật của mình, kiểm response khớp.
4. Pipeline hỏi `can-i-deploy` trước khi release.

Điểm mấu chốt: consumer chỉ khai báo **những field nó thực sự dùng**, nên provider được tự do thêm field mà không vỡ ai. Trong .NET dùng thư viện **PactNet**.

| | Integration test | Contract test | E2E test |
|---|---|---|---|
| Kiểm | 1 service + hạ tầng | Giao kèo giữa 2 service | Toàn hệ thống |
| Tốc độ | Vừa | Nhanh | Chậm |
| Bắt lỗi | Logic, SQL, cấu hình | Breaking change API | Luồng nghiệp vụ |

::: tip Trả lời phỏng vấn
"Với API nội bộ giữa các team, tôi dùng consumer-driven contract test để phát hiện breaking change trước khi deploy, kết hợp versioning API. Với message (RabbitMQ/Kafka), hợp đồng là schema message — có thể dùng Pact message hoặc schema registry."
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao không nên dùng EF Core InMemory provider cho integration test?</summary>

InMemory không phải database quan hệ: không có SQL, transaction, constraint (unique, FK), concurrency token thật, collation; LINQ chạy kiểu LINQ-to-Objects nên query không dịch được sang SQL vẫn pass. Test xanh tạo cảm giác an toàn giả. Dùng Testcontainers với đúng engine production.

</details>

<details class="qa"><summary>Thay một service trong <code>WebApplicationFactory</code> như thế nào? Bẫy gì?</summary>

Override `ConfigureWebHost`, dùng `builder.ConfigureTestServices(s => { s.RemoveAll<IFoo>(); s.AddSingleton<IFoo>(fake); })`. Bẫy: dùng `ConfigureServices` thì chạy trước `Program.cs` nên bị ghi đè; với DbContext phải xoá `DbContextOptions<TContext>`; nhớ tắt hosted service không cần thiết để test không bị nhiễu.

</details>

<details class="qa"><summary>Làm sao để integration test không phụ thuộc thứ tự chạy?</summary>

Mỗi test tự Arrange dữ liệu của nó và không giả định trạng thái DB. Reset DB trước mỗi test bằng Respawn (chạy tuần tự trong collection), hoặc thiết kế dữ liệu duy nhất theo test (Id/tenant riêng) để chạy song song. Không dùng `Thread.Sleep` — dùng polling có timeout cho xử lý bất đồng bộ.

</details>

<details class="qa"><summary>Respawn khác gì so với drop và tạo lại database?</summary>

Respawn giữ schema, chỉ xoá dữ liệu bằng `DELETE` theo thứ tự khoá ngoại (tính từ đồ thị FK), bỏ qua bảng chỉ định như `__EFMigrationsHistory`. Nhanh hơn nhiều so với drop/create + migrate (mili-giây so với giây), nên gọi được trước mỗi test.

</details>

<details class="qa"><summary>Contract test giải quyết vấn đề gì mà integration test không giải quyết?</summary>

Integration test của consumer dùng fake provider nên không phát hiện khi provider đổi API. Contract test lưu kỳ vọng của consumer thành hợp đồng, provider tự verify hợp đồng đó trong pipeline của mình → breaking change bị chặn trước khi deploy, không cần dựng E2E toàn hệ thống.

</details>

<details class="qa"><summary>Testcontainers trên CI chậm — tối ưu thế nào?</summary>

Chia sẻ container theo collection fixture thay vì mỗi class/test; khởi động các container song song (`Task.WhenAll`); reset bằng Respawn thay vì tạo lại; ghim image tag và cache image trên runner; chạy unit test và integration test ở 2 job song song; dùng image nhỏ (alpine) khi có.

</details>

## Nhớ nhanh

- `WebApplicationFactory<Program>` chạy app thật in-memory; cần `public partial class Program;`.
- Thay service bằng `ConfigureTestServices` (chạy sau Program); DbContext phải `RemoveAll<DbContextOptions<T>>`.
- Auth giả bằng `AuthenticationHandler` test + header chọn user → test được IDOR.
- Testcontainers: DB/Redis/RabbitMQ thật, port ngẫu nhiên, tự dọn; ghim tag image.
- Chia sẻ container qua `ICollectionFixture`, khởi động song song.
- Respawn: xoá dữ liệu theo thứ tự FK, giữ schema, gọi trước mỗi test.
- Không InMemory provider; không `Thread.Sleep` — dùng polling có timeout.
- Contract test (Pact): consumer ghi kỳ vọng, provider verify, `can-i-deploy` chặn breaking change.

[← Về Tuần 7](/weeks/week-7)
