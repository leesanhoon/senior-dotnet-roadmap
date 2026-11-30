# Tuần 4 · Ngày 3 – Clean Architecture

::: info Hôm nay học gì
Clean Architecture là cách tổ chức solution .NET phổ biến nhất trong các dự án doanh nghiệp và gần như chắc chắn xuất hiện trong phỏng vấn Senior: "giải thích các tầng", "vì sao Domain không được tham chiếu EF Core", "có cần repository không". Hôm nay bạn hiểu **dependency rule**, dựng cấu trúc solution 4 tầng, so sánh với **Vertical Slice Architecture**, và có quan điểm rõ ràng về Repository/Unit of Work trên EF Core. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-7">Layers: Domain, Application, Infrastructure, Presentation; dependency rule</Task>

<Task id="w4-8">Vertical slice architecture — so sánh với Clean Architecture</Task>

<Task id="w4-9">Repository + Unit of Work: khi nào thừa với EF Core</Task>

## 1. Layers: Domain, Application, Infrastructure, Presentation; dependency rule

### 1.1 Vấn đề của kiến trúc 3 tầng truyền thống

Kiến trúc N-tier cổ điển: `Presentation → Business Logic → Data Access → Database`. Nghe hợp lý nhưng có một lỗi gốc: **logic nghiệp vụ phụ thuộc vào tầng truy cập dữ liệu**. Hệ quả:

- Business layer tham chiếu EF Core, entity EF (có attribute, navigation, lazy loading) lan khắp nơi.
- Không test được quy tắc nghiệp vụ mà không có database.
- Đổi cách lưu trữ / thêm cache / đổi nhà cung cấp email → sửa vào business.
- Theo thời gian, logic rơi vào stored procedure, controller, repository — không còn chỗ "chính thức" cho nghiệp vụ.

Clean Architecture (Robert C. Martin, 2012) — cùng họ với **Hexagonal Architecture** (Ports & Adapters, Alistair Cockburn) và **Onion Architecture** (Jeffrey Palermo) — đảo ngược điều đó: **nghiệp vụ nằm ở trung tâm, không phụ thuộc gì; hạ tầng là chi tiết cắm vào từ bên ngoài**.

### 1.2 Bốn tầng và dependency rule

```
          ┌─────────────────────────────────────────────┐
          │ Presentation (Web API, gRPC, Blazor, CLI)   │
          │   ┌─────────────────────────────────────┐   │
          │   │ Infrastructure (EF Core, Redis,     │   │
          │   │ email, queue, file, HTTP client)    │   │
          │   │   ┌─────────────────────────────┐   │   │
          │   │   │ Application (use case,      │   │   │
          │   │   │ interface/port, DTO)        │   │   │
          │   │   │   ┌─────────────────────┐   │   │   │
          │   │   │   │ Domain (entity,     │   │   │   │
          │   │   │   │ value object, rule) │   │   │   │
          │   │   │   └─────────────────────┘   │   │   │
          │   │   └─────────────────────────────┘   │   │
          │   └─────────────────────────────────────┘   │
          └─────────────────────────────────────────────┘
          Mũi tên phụ thuộc (project reference) chỉ hướng VÀO TRONG.
```

**Dependency rule**: *source code chỉ được phụ thuộc vào vòng **bên trong**.* Vòng trong không biết gì về vòng ngoài — không tên class, không namespace, không kiểu dữ liệu.

| Tầng | Chứa | Được phụ thuộc vào |
|---|---|---|
| Domain | Entity, value object, aggregate, domain event, domain service, exception nghiệp vụ | Không gì (chỉ BCL) |
| Application | Use case (command/query handler), interface cho hạ tầng (`IOrderRepository`, `IEmailSender`, `IClock`), DTO, validation | Domain |
| Infrastructure | `DbContext`, cấu hình EF, repository cài đặt, Redis, SMTP, message broker, HTTP client đối tác | Application, Domain |
| Presentation | Controller/minimal API, middleware, mapping request → command, auth, `Program.cs` (composition root) | Application (và Infrastructure chỉ để đăng ký DI) |

Vậy làm sao Application "dùng" database nếu không được tham chiếu Infrastructure? Nhờ **DIP** (Ngày 1): Application định nghĩa interface (**port**), Infrastructure cài đặt (**adapter**), Presentation nối chúng ở composition root. Lúc chạy, luồng gọi đi từ ngoài vào trong rồi ra ngoài; nhưng phụ thuộc biên dịch luôn hướng vào trong.

```
Luồng gọi lúc chạy:   Controller → Handler → IOrderRepository ─(DI)→ OrderRepository → SQL
Phụ thuộc biên dịch:  Api ──► Application ──► Domain
                      Infrastructure ──► Application
```

### 1.3 Dựng solution

```bash
mkdir MyShop && cd MyShop
dotnet new sln -n MyShop
dotnet new classlib -n MyShop.Domain         -o src/MyShop.Domain
dotnet new classlib -n MyShop.Application    -o src/MyShop.Application
dotnet new classlib -n MyShop.Infrastructure -o src/MyShop.Infrastructure
dotnet new webapi   -n MyShop.Api            -o src/MyShop.Api
dotnet new xunit    -n MyShop.Domain.Tests   -o tests/MyShop.Domain.Tests
dotnet sln add src/*/*.csproj tests/*/*.csproj

# Tham chiếu theo dependency rule
dotnet add src/MyShop.Application    reference src/MyShop.Domain
dotnet add src/MyShop.Infrastructure reference src/MyShop.Application
dotnet add src/MyShop.Api            reference src/MyShop.Application src/MyShop.Infrastructure
dotnet add tests/MyShop.Domain.Tests reference src/MyShop.Domain

dotnet add src/MyShop.Infrastructure package Microsoft.EntityFrameworkCore.SqlServer
```

Cấu trúc thư mục gợi ý:

```
src/
  MyShop.Domain/
    Orders/ Order.cs, OrderLine.cs, OrderStatus.cs, OrderSubmitted.cs
    Common/ Entity.cs, Money.cs, DomainException.cs
  MyShop.Application/
    Abstractions/ IOrderRepository.cs, IUnitOfWork.cs, IEmailSender.cs
    Orders/ SubmitOrder/ SubmitOrderCommand.cs, SubmitOrderHandler.cs
            GetOrder/    GetOrderQuery.cs, OrderDto.cs
    DependencyInjection.cs
  MyShop.Infrastructure/
    Persistence/ ShopDbContext.cs, Configurations/OrderConfiguration.cs, OrderRepository.cs
    Email/ SmtpEmailSender.cs
    DependencyInjection.cs
  MyShop.Api/
    Endpoints/OrderEndpoints.cs, Program.cs
```

### 1.4 Code từng tầng

**Domain** — thuần C#, không attribute EF, không `using Microsoft.EntityFrameworkCore`:

```csharp
namespace MyShop.Domain.Orders;

public sealed class DomainException(string message) : Exception(message);

public enum OrderStatus { Draft, Submitted, Cancelled }

public sealed class Order
{
    private readonly List<OrderLine> _lines = new();
    public Guid Id { get; private set; } = Guid.CreateVersion7();   // .NET 9; .NET 8 dùng Guid.NewGuid()
    public string CustomerEmail { get; private set; }
    public OrderStatus Status { get; private set; } = OrderStatus.Draft;
    public IReadOnlyList<OrderLine> Lines => _lines;
    public decimal Total => _lines.Sum(l => l.Quantity * l.UnitPrice);

    private Order() { CustomerEmail = ""; }        // cho EF Core
    public Order(string customerEmail) => CustomerEmail = customerEmail;

    public void AddLine(Guid productId, int qty, decimal unitPrice)
    {
        if (Status != OrderStatus.Draft) throw new DomainException("Đơn đã chốt, không thêm được");
        if (qty <= 0) throw new DomainException("Số lượng phải > 0");
        _lines.Add(new OrderLine(productId, qty, unitPrice));
    }

    public void Submit()
    {
        if (_lines.Count == 0) throw new DomainException("Đơn trống");
        Status = OrderStatus.Submitted;
    }
}

public sealed record OrderLine(Guid ProductId, int Quantity, decimal UnitPrice);
```

**Application** — use case + port:

```csharp
namespace MyShop.Application.Orders;

public interface IOrderRepository
{
    Task<Order?> GetAsync(Guid id, CancellationToken ct);
    void Add(Order order);
}
public interface IUnitOfWork { Task<int> SaveChangesAsync(CancellationToken ct = default); }
public interface IEmailSender { Task SendAsync(string to, string subject, string body, CancellationToken ct); }

public sealed record SubmitOrderCommand(Guid OrderId);

public sealed class SubmitOrderHandler(IOrderRepository orders, IUnitOfWork uow, IEmailSender email)
{
    public async Task HandleAsync(SubmitOrderCommand cmd, CancellationToken ct)
    {
        var order = await orders.GetAsync(cmd.OrderId, ct)
                    ?? throw new KeyNotFoundException($"Không có đơn {cmd.OrderId}");
        order.Submit();                                   // quy tắc nằm trong Domain
        await uow.SaveChangesAsync(ct);
        await email.SendAsync(order.CustomerEmail, "Đã nhận đơn", $"Tổng: {order.Total:N0}đ", ct);
    }
}

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
        => services.AddScoped<SubmitOrderHandler>();
}
```

**Infrastructure** — cài đặt port, cấu hình EF bằng Fluent API (để Domain sạch attribute):

```csharp
namespace MyShop.Infrastructure.Persistence;

public sealed class ShopDbContext(DbContextOptions<ShopDbContext> options) : DbContext(options), IUnitOfWork
{
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Order>(e =>
        {
            e.HasKey(o => o.Id);
            e.Property(o => o.CustomerEmail).HasMaxLength(256);
            e.Ignore(o => o.Total);
            // Collection value object dạng owned, EF truy cập qua field _lines
            e.OwnsMany(o => o.Lines, l => { l.WithOwner().HasForeignKey("OrderId"); l.Property<int>("Id"); l.HasKey("Id"); });
            e.Navigation(o => o.Lines).UsePropertyAccessMode(PropertyAccessMode.Field);
        });
    }
}

public sealed class OrderRepository(ShopDbContext db) : IOrderRepository
{
    public Task<Order?> GetAsync(Guid id, CancellationToken ct) => db.Orders.FirstOrDefaultAsync(o => o.Id == id, ct);
    public void Add(Order order) => db.Orders.Add(order);
}

public sealed class SmtpEmailSender : IEmailSender
{
    public Task SendAsync(string to, string subject, string body, CancellationToken ct) => Task.CompletedTask; // gửi thật bằng SMTP
}

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        services.AddDbContext<ShopDbContext>(o => o.UseSqlServer(config.GetConnectionString("Shop")));
        services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<ShopDbContext>());
        services.AddScoped<IOrderRepository, OrderRepository>();
        services.AddSingleton<IEmailSender, SmtpEmailSender>();
        return services;
    }
}
```

**Presentation** — mỏng, chỉ dịch HTTP ↔ use case:

```csharp
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddApplication().AddInfrastructure(builder.Configuration);   // composition root
var app = builder.Build();

app.MapPost("/orders/{id:guid}/submit", async (Guid id, SubmitOrderHandler h, CancellationToken ct) =>
{
    await h.HandleAsync(new SubmitOrderCommand(id), ct);
    return Results.NoContent();
});
app.Run();
```

Kiểm tra dependency rule tự động bằng architecture test (NetArchTest):

```csharp
[Fact]
public void Domain_khong_tham_chieu_tang_ngoai()
{
    var result = Types.InAssembly(typeof(Order).Assembly)
        .ShouldNot().HaveDependencyOnAny("MyShop.Application", "MyShop.Infrastructure", "Microsoft.EntityFrameworkCore")
        .GetResult();
    Assert.True(result.IsSuccessful);
}
```

**Kết quả mong đợi** khi làm theo: `dotnet build` thành công; nếu bạn thử thêm `using Microsoft.EntityFrameworkCore;` vào Domain thì build báo lỗi không tìm thấy namespace (Domain không có package EF) — chính dependency rule đang bảo vệ bạn; test domain chạy không cần database.

### 1.5 Lợi ích, chi phí và lỗi thường gặp

| Lợi ích | Chi phí |
|---|---|
| Nghiệp vụ test được không cần DB/HTTP | Nhiều project, nhiều file, nhiều mapping |
| Đổi hạ tầng (DB, email, queue) không chạm nghiệp vụ | Một tính năng nhỏ chạm 4 project |
| Ranh giới rõ, onboarding dễ | Dễ thành "ceremony" với app CRUD đơn giản |

Lỗi thường gặp:

- **Anemic domain**: entity chỉ có getter/setter, mọi logic nằm trong handler → Clean Architecture chỉ còn là bộ khung thư mục (Ngày 4 sẽ bàn rich domain model).
- Lộ entity Domain ra API response → client phụ thuộc cấu trúc nội bộ. Dùng DTO.
- Application tham chiếu Infrastructure "cho tiện" → phá dependency rule.
- Tạo interface cho mọi thứ trong Application, kể cả thứ không phải hạ tầng.
- Tầng "Common/Shared" chứa mọi thứ → trở thành nơi mọi tầng phụ thuộc lẫn nhau.

## 2. Vertical slice architecture — so sánh với Clean Architecture

### 2.1 Ý tưởng

Clean Architecture cắt hệ thống theo **tầng kỹ thuật** (ngang). **Vertical Slice Architecture** (Jimmy Bogard phổ biến) cắt theo **tính năng/use case** (dọc): mỗi "slice" chứa **mọi thứ** của một request — endpoint, request/response, validation, logic, truy cập dữ liệu — trong một thư mục, thậm chí một file.

```
Clean Architecture (ngang)            Vertical Slice (dọc)
┌───────────────────────────┐         ┌────────┬────────┬────────┐
│ Api: Controllers          │         │ Create │ Submit │ Get    │
├───────────────────────────┤         │ Order  │ Order  │ Order  │
│ Application: Handlers     │         │        │        │        │
├───────────────────────────┤         │ API    │ API    │ API    │
│ Domain: Entities          │         │ Logic  │ Logic  │ Query  │
├───────────────────────────┤         │ Data   │ Data   │ Data   │
│ Infrastructure: Repos     │         └────────┴────────┴────────┘
└───────────────────────────┘         Thêm tính năng = thêm 1 slice
Thêm tính năng = sửa 4 tầng
```

Nguyên tắc: **tối thiểu hoá coupling giữa các slice, tối đa hoá cohesion trong một slice**. Mỗi slice tự chọn cách làm phù hợp: slice đơn giản dùng `DbContext` trực tiếp; slice phức tạp có thể dùng domain model giàu, thậm chí Dapper.

### 2.2 Ví dụ một slice

```csharp
// Features/Orders/GetOrderSummary.cs – toàn bộ tính năng trong một file
namespace MyShop.Features.Orders;

public static class GetOrderSummary
{
    public sealed record Response(Guid Id, string CustomerEmail, decimal Total, int LineCount, string Status);

    // Endpoint
    public static void Map(IEndpointRouteBuilder app) =>
        app.MapGet("/orders/{id:guid}/summary", Handle).WithName("GetOrderSummary");

    // Logic + data: truy vấn thẳng DbContext với projection – không repository, không mapping thừa
    private static async Task<IResult> Handle(Guid id, ShopDbContext db, CancellationToken ct)
    {
        var dto = await db.Orders
            .Where(o => o.Id == id)
            .Select(o => new Response(o.Id, o.CustomerEmail,
                                      o.Lines.Sum(l => l.Quantity * l.UnitPrice),
                                      o.Lines.Count, o.Status.ToString()))
            .FirstOrDefaultAsync(ct);
        return dto is null ? Results.NotFound() : Results.Ok(dto);
    }
}

// Program.cs
GetOrderSummary.Map(app);
```

Slice ghi phức tạp vẫn gọi vào domain model (`order.Submit()`), nên Vertical Slice **không mâu thuẫn** với DDD; nó chỉ bỏ các tầng trung gian không cần thiết.

### 2.3 So sánh

| Tiêu chí | Clean Architecture | Vertical Slice |
|---|---|---|
| Cắt theo | Tầng kỹ thuật | Tính năng |
| Thêm tính năng | Chạm nhiều project | Thêm một thư mục/file |
| Trừu tượng hoá | Đồng đều mọi nơi (port/adapter) | Theo nhu cầu từng slice |
| Rủi ro | Ceremony, anemic, mapping thừa | Trùng lặp giữa slice, logic nghiệp vụ rơi vãi nếu thiếu kỷ luật |
| Hợp với | Domain phức tạp, sống lâu, nhiều tích hợp | CRUD nhiều, team muốn tốc độ, CQRS |

Thực tế nhiều team **kết hợp**: giữ project Domain (rich model, không phụ thuộc hạ tầng) + tổ chức Application/Api theo **feature folder** (mỗi use case một thư mục chứa command, handler, validator, endpoint). Đó thường là câu trả lời Senior: *"Tôi giữ dependency rule cho phần Domain quan trọng, nhưng tổ chức code theo tính năng để tăng cohesion; không ép mọi query đi qua repository."*

::: tip Bẫy phỏng vấn
"Vertical slice có phải là không có kiến trúc?" — Không. Nó vẫn có quy tắc: slice không gọi trực tiếp slice khác; logic dùng chung đưa xuống domain hoặc service dùng chung khi xuất hiện lần thứ ba (Rule of Three); cross-cutting concern (validation, logging, transaction) qua pipeline/middleware.
:::

## 3. Repository + Unit of Work: khi nào thừa với EF Core

### 3.1 Định nghĩa

- **Repository**: trừu tượng hoá truy cập dữ liệu như một **collection trong bộ nhớ** của các aggregate (`Add`, `GetById`, `Remove`) — tầng nghiệp vụ không biết SQL hay ORM.
- **Unit of Work**: theo dõi mọi thay đổi trong một phiên nghiệp vụ và **commit một lần** trong một transaction.

Điểm mấu chốt: **`DbSet<T>` đã là repository, `DbContext` đã là Unit of Work** (ChangeTracker + `SaveChanges` trong transaction — xem Tuần 3 Ngày 1).

### 3.2 Anti-pattern: generic repository bọc EF Core

```csharp
public interface IRepository<T> where T : class
{
    Task<T?> GetByIdAsync(int id);
    Task<IEnumerable<T>> GetAllAsync();                          // load cả bảng?!
    Task<IEnumerable<T>> FindAsync(Expression<Func<T, bool>> p);
    void Add(T entity);
    void Update(T entity);
    void Delete(T entity);
}
public interface IUnitOfWork { Task<int> CommitAsync(); }        // chỉ gọi lại SaveChangesAsync
```

Vấn đề:

- **Che mất sức mạnh EF**: không `Include`, không projection, không `AsNoTracking`, không `ExecuteUpdate`, không phân trang hiệu quả → hoặc thêm hàng chục overload, hoặc trả `IQueryable<T>` (lúc đó abstraction rò rỉ hoàn toàn, chẳng còn che giấu gì).
- `GetAllAsync()` trả `IEnumerable` → lọc trong bộ nhớ sau khi load cả bảng.
- "Để sau này đổi ORM" — gần như không bao giờ xảy ra, và nếu có, abstraction này cũng không đủ.
- Thêm một lớp code chỉ chuyển tiếp lời gọi.

### 3.3 Khi nào repository vẫn có giá trị

**Repository theo aggregate, chuyên biệt** (không generic) trong mô hình DDD. Ví dụ dưới giả định `Order` có collection `Items` là entity thường (cần `Include`); nếu là owned type như `Lines` ở mục 1 thì EF tự nạp kèm, không cần `Include`:

```csharp
// Domain/Application định nghĩa theo nhu cầu nghiệp vụ – chỉ cho aggregate root
public interface IOrderRepository
{
    Task<Order?> GetAsync(OrderId id, CancellationToken ct);   // luôn load đủ aggregate (kèm Items)
    void Add(Order order);
}

// Infrastructure
public sealed class OrderRepository(ShopDbContext db) : IOrderRepository
{
    public Task<Order?> GetAsync(OrderId id, CancellationToken ct)
        => db.Orders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id, ct);   // đảm bảo aggregate trọn vẹn
    public void Add(Order order) => db.Orders.Add(order);
}
```

Giá trị thật:

- **Đóng gói cách load aggregate** đúng một chỗ (luôn kèm `Items`) → không ai lỡ load aggregate thiếu rồi vi phạm bất biến.
- Đặt **truy vấn nghiệp vụ có tên** (`GetOverdueInvoicesAsync`) thay vì rải LINQ khắp nơi.
- Tầng Domain/Application không tham chiếu EF Core (dependency rule ở mục 1).
- Query phía đọc thì **bỏ qua repository**: dùng `DbContext`/Dapper trực tiếp với projection (CQRS — Ngày 5).

Về test: mock repository cho unit test handler là lý do thường được nêu. Tuy nhiên với EF Core, integration test dùng **SQLite in-memory hoặc Testcontainers** (SQL Server thật trong Docker) thường đáng tin hơn — mock `DbSet` khó và dễ sai hành vi. (EF Core InMemory provider không khuyến nghị cho test vì không giống DB thật: không transaction, không ràng buộc quan hệ.)

### 3.4 Unit of Work trong Clean Architecture

Khi Application không được tham chiếu EF Core, handler cần một cách để "commit". Một interface `IUnitOfWork` **mỏng** do `DbContext` cài đặt là đủ — không cần class UoW riêng ôm nhiều repository:

```csharp
// Application
public interface IUnitOfWork { Task<int> SaveChangesAsync(CancellationToken ct = default); }

// Infrastructure: DbContext tự cài đặt – mọi repository dùng chung DbContext Scoped
// nên chung một ChangeTracker, một transaction khi SaveChanges
public sealed class ShopDbContext(DbContextOptions<ShopDbContext> o) : DbContext(o), IUnitOfWork { /* DbSet... */ }

builder.Services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<ShopDbContext>());

// Handler
public sealed class SubmitOrderHandler(IOrderRepository orders, IUnitOfWork uow)
{
    public async Task HandleAsync(OrderId id, CancellationToken ct)
    {
        var order = await orders.GetAsync(id, ct) ?? throw new KeyNotFoundException();
        order.Submit();                 // logic nằm trong aggregate
        await uow.SaveChangesAsync(ct); // một transaction
    }
}
```

Một lựa chọn thực dụng nữa (nhiều template Clean Architecture dùng): Application định nghĩa `IApplicationDbContext` với các `DbSet<T>` cần thiết — Application vẫn phụ thuộc gói EF Core abstractions nhưng giữ được toàn bộ sức mạnh LINQ. Đây là đánh đổi "độ tinh khiết" lấy năng suất; hãy nói rõ lựa chọn của bạn và lý do.

### 3.5 Tổng kết lựa chọn

| Cách tiếp cận | Khi phù hợp |
|---|---|
| Dùng `DbContext` trực tiếp trong handler | App CRUD, Vertical Slice, team nhỏ, ưu tiên đơn giản |
| Repository theo aggregate + `DbContext` làm UoW | DDD, Clean Architecture, domain phức tạp |
| Generic `IRepository<T>` bọc EF | Hầu như không nên |

Câu trả lời mẫu: *"EF Core đã cài sẵn Repository và Unit of Work. Tôi không bọc generic repository vì nó che các tính năng EF và rò rỉ abstraction. Khi domain phức tạp tôi dùng repository chuyên biệt cho từng aggregate root để đóng gói cách load aggregate và giữ Domain độc lập hạ tầng; phía đọc dùng projection trực tiếp."*

## Tự kiểm tra

<details class="qa"><summary>Dependency rule trong Clean Architecture là gì? Làm sao Application dùng database mà không tham chiếu Infrastructure?</summary>

Phụ thuộc source code chỉ hướng vào trong: Presentation/Infrastructure → Application → Domain; Domain không phụ thuộc gì. Application định nghĩa interface (port) như `IOrderRepository`, `IUnitOfWork`, `IEmailSender`; Infrastructure cài đặt (adapter); composition root (`Program.cs`) đăng ký DI để nối chúng. Đây là áp dụng DIP. Có thể khoá bằng architecture test.

</details>

<details class="qa"><summary>Mỗi tầng chứa gì? Validation đặt ở đâu?</summary>

Domain: entity, value object, aggregate, domain event, invariant. Application: use case handler, port, DTO, validation đầu vào. Infrastructure: EF Core, cache, email, broker, HTTP client. Presentation: endpoint, middleware, auth, composition root. Validation hai lớp: **đầu vào** (định dạng, bắt buộc — FluentValidation ở Application/pipeline) và **bất biến nghiệp vụ** (trong Domain, luôn được kiểm tra dù gọi từ đâu).

</details>

<details class="qa"><summary>So sánh Clean Architecture và Vertical Slice Architecture. Bạn chọn thế nào?</summary>

Clean cắt theo tầng kỹ thuật, trừu tượng hoá đồng đều, hợp domain phức tạp nhưng tốn ceremony và một tính năng chạm nhiều project. Vertical Slice cắt theo tính năng, mỗi slice tự chứa endpoint→data, cohesion cao, thêm tính năng nhanh, nhưng cần kỷ luật để tránh trùng lặp và logic rơi vãi. Thường kết hợp: Domain project giàu + feature folder cho Application/Api; query đọc truy vấn thẳng.

</details>

<details class="qa"><summary>Có nên viết generic Repository + Unit of Work trên EF Core không?</summary>

Thường không: `DbSet` đã là repository, `DbContext` đã là Unit of Work. Generic repository che `Include`/projection/`AsNoTracking`/`ExecuteUpdate`, dẫn tới load thừa hoặc rò rỉ `IQueryable`. Dùng repository chuyên biệt cho aggregate root khi theo DDD/Clean (đóng gói cách load aggregate, Domain không phụ thuộc EF), `IUnitOfWork` mỏng do `DbContext` cài đặt; phía đọc truy vấn trực tiếp với projection. Test bằng SQLite/Testcontainers thay vì mock `DbSet`.

</details>

<details class="qa"><summary>Clean Architecture có nhược điểm gì? Khi nào bạn không dùng?</summary>

Nhiều project/file/mapping, một tính năng nhỏ chạm nhiều tầng, dễ thành ceremony cho app CRUD, dễ thành anemic domain nếu logic vẫn nằm trong handler. Không dùng đầy đủ cho: prototype, service nhỏ CRUD, tool nội bộ — khi đó một project với feature folder và `DbContext` trực tiếp là đủ; nâng cấp khi domain thực sự phức tạp lên.

</details>

## Nhớ nhanh

- Bốn tầng: Domain (trung tâm) ← Application ← Infrastructure / Presentation; phụ thuộc chỉ hướng vào trong.
- Port (interface ở Application) + adapter (cài đặt ở Infrastructure) + composition root nối bằng DI.
- Domain thuần C#: không EF attribute, không HTTP; cấu hình EF bằng Fluent API ở Infrastructure.
- Controller mỏng; không lộ entity ra API — dùng DTO.
- Vertical Slice: cắt theo tính năng, cohesion cao; hay kết hợp với Domain project giàu.
- `DbSet` = repository, `DbContext` = UoW; không generic repository; repository theo aggregate khi làm DDD.
- Khoá ranh giới bằng architecture test (NetArchTest).

[← Về Tuần 4](/weeks/week-4)
