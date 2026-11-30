# Tuần 2 · Ngày 3 – Controllers & Minimal API

::: info Hôm nay học gì
Sau khi request đi qua pipeline, nó tới endpoint — controller action hoặc Minimal API handler. Bài này giải thích dữ liệu HTTP được biến thành tham số C# thế nào (model binding), cách validate đầu vào (DataAnnotations, FluentValidation), các loại filter để xử lý cắt ngang, các công cụ hiện đại của Minimal API (endpoint filter, route group, `TypedResults`), và cách xử lý lỗi tập trung trả về ProblemDetails chuẩn. Đây là những thứ quyết định API của bạn có nhất quán và dễ bảo trì hay không. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w2-7">Model binding, validation, FluentValidation, filters (action/exception/result)</Task>

<Task id="w2-8">Minimal API: endpoint filters, route groups, <code>TypedResults</code></Task>

<Task id="w2-9">Xử lý lỗi tập trung: <code>IExceptionHandler</code>, ProblemDetails (RFC 7807)</Task>

## 1. Model binding, validation, FluentValidation, filters

### 1.1. Model binding

**Model binding** lấy dữ liệu từ request HTTP (route, query string, header, body, form) và chuyển thành tham số kiểu C# của action. Với controller có `[ApiController]`, quy tắc suy luận nguồn mặc định:

| Kiểu tham số | Nguồn mặc định |
|---|---|
| Kiểu phức tạp (class/record) | Body (JSON) |
| `IFormFile` | Form |
| Kiểu đơn giản trùng tên route | Route |
| Kiểu đơn giản còn lại | Query string |
| Service đăng ký trong DI | DI (.NET 7+) |

Có thể chỉ định tường minh bằng attribute:

```csharp
[ApiController]
[Route("api/orders")]
public class OrdersController(IOrderService orders) : ControllerBase
{
    // GET api/orders/42?includeItems=true   với header X-Tenant: acme
    [HttpGet("{id:int}")]                                  // route constraint: chỉ khớp số nguyên
    public async Task<ActionResult<OrderDto>> Get(
        [FromRoute] int id,
        [FromQuery] bool includeItems,
        [FromHeader(Name = "X-Tenant")] string? tenant,
        CancellationToken ct)                               // tự bind từ HttpContext.RequestAborted
    {
        var order = await orders.GetAsync(id, includeItems, ct);
        return order is null ? NotFound() : Ok(order);
    }

    // POST api/orders  body JSON
    [HttpPost]
    public async Task<ActionResult<OrderDto>> Create([FromBody] CreateOrderRequest req, CancellationToken ct)
    {
        var created = await orders.CreateAsync(req, ct);
        return CreatedAtAction(nameof(Get), new { id = created.Id }, created); // 201 + Location header
    }
}

public record CreateOrderRequest(string CustomerEmail, List<OrderLine> Lines, string? Note);
public record OrderLine(int ProductId, int Quantity);
public record OrderDto(int Id, string CustomerEmail, decimal Total);
```

Một request chỉ có **một body** → chỉ một tham số `[FromBody]`. Body JSON được đọc bằng `System.Text.Json` (mặc định camelCase, không phân biệt hoa thường khi đọc).

::: danger Over-posting / mass assignment
Đừng bind thẳng request vào entity EF (`Create([FromBody] User user)`) — kẻ tấn công gửi thêm `"isAdmin": true` và nó được lưu. Luôn dùng **DTO** riêng cho input chỉ chứa các field được phép sửa.
:::

### 1.2. Validation với DataAnnotations

```csharp
using System.ComponentModel.DataAnnotations;

public record RegisterRequest(
    [Required, EmailAddress] string Email,
    [Required, StringLength(100, MinimumLength = 8)] string Password,
    [Range(18, 120)] int Age);
```

Với `[ApiController]`, nếu `ModelState` không hợp lệ (sai kiểu JSON, vi phạm attribute), framework **tự trả 400** với body `ValidationProblemDetails` trước khi action chạy:

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "One or more validation errors occurred.",
  "status": 400,
  "errors": {
    "Email": ["The Email field is not a valid e-mail address."],
    "Age": ["The field Age must be between 18 and 120."]
  },
  "traceId": "00-8f1c...-01"
}
```

Hạn chế của DataAnnotations: rule phức tạp (phụ thuộc giữa field, gọi DB kiểm tra trùng email) viết khó, attribute làm "bẩn" DTO, khó test riêng.

### 1.3. FluentValidation

Thư viện **FluentValidation** tách rule ra class riêng, cú pháp fluent, dễ test, hỗ trợ rule async.

```bash
dotnet add package FluentValidation.DependencyInjectionExtensions
```

```csharp
using FluentValidation;

public class CreateOrderRequestValidator : AbstractValidator<CreateOrderRequest>
{
    public CreateOrderRequestValidator(ICustomerRepository customers)
    {
        RuleFor(x => x.CustomerEmail)
            .NotEmpty().EmailAddress()
            .MustAsync(async (email, ct) => await customers.ExistsAsync(email, ct))
            .WithMessage("Khách hàng không tồn tại");

        RuleFor(x => x.Lines).NotEmpty().WithMessage("Đơn hàng phải có ít nhất 1 dòng");
        RuleForEach(x => x.Lines).ChildRules(line =>
        {
            line.RuleFor(l => l.Quantity).InclusiveBetween(1, 100);
            line.RuleFor(l => l.ProductId).GreaterThan(0);
        });

        RuleFor(x => x.Note).MaximumLength(500).When(x => x.Note is not null);
    }
}

// Đăng ký mọi validator trong assembly
builder.Services.AddValidatorsFromAssemblyContaining<CreateOrderRequestValidator>();
```

Gói tích hợp tự động `FluentValidation.AspNetCore` đã **không còn được khuyến nghị** (auto-validation đồng bộ, không hỗ trợ rule async tốt). Cách khuyến nghị: gọi validator tường minh, hoặc viết filter dùng chung (xem 1.4 và phần 2).

```csharp
[HttpPost]
public async Task<IActionResult> Create(CreateOrderRequest req,
    [FromServices] IValidator<CreateOrderRequest> validator, CancellationToken ct)
{
    var result = await validator.ValidateAsync(req, ct);
    if (!result.IsValid)
        return ValidationProblem(new ValidationProblemDetails(result.ToDictionary())); // 400 chuẩn
    // ...
    return Ok();
}
```

### 1.4. Filters trong MVC

Filter chạy **bên trong** MVC, sau khi endpoint đã được chọn, có ngữ cảnh của action (tham số đã bind, `ModelState`, kết quả). Thứ tự:

```
 Request ─▶ Authorization filter ─▶ Resource filter ─▶ [Model binding]
        ─▶ Action filter (trước) ─▶ ACTION ─▶ Action filter (sau)
        ─▶ Exception filter (nếu action/filter ném lỗi)
        ─▶ Result filter (trước) ─▶ [Thực thi IActionResult → ghi response] ─▶ Result filter (sau)
```

| Loại | Chạy khi | Ví dụ dùng |
|---|---|---|
| Authorization | Đầu tiên | Kiểm tra quyền tuỳ biến |
| Resource | Trước model binding | Cache, chặn sớm |
| Action | Quanh action | Validate, audit, đo thời gian |
| Exception | Khi có exception chưa bắt | Chuyển lỗi MVC → response |
| Result | Quanh việc ghi kết quả | Thêm header, bọc response |

Ví dụ action filter dùng FluentValidation cho mọi action — tự tìm validator của từng tham số:

```csharp
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

public sealed class FluentValidationFilter(IServiceProvider sp) : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        foreach (var arg in context.ActionArguments.Values)
        {
            if (arg is null) continue;
            var validatorType = typeof(IValidator<>).MakeGenericType(arg.GetType());
            if (sp.GetService(validatorType) is not IValidator validator) continue;

            var result = await validator.ValidateAsync(new ValidationContext<object>(arg),
                                                       context.HttpContext.RequestAborted);
            if (!result.IsValid)
            {
                context.Result = new BadRequestObjectResult(
                    new ValidationProblemDetails(result.ToDictionary()));   // short-circuit: action không chạy
                return;
            }
        }
        await next();   // chạy action
    }
}

// Đăng ký toàn cục
builder.Services.AddControllers(o => o.Filters.Add<FluentValidationFilter>());
```

Exception filter và result filter:

```csharp
public sealed class NotFoundExceptionFilter : IExceptionFilter
{
    public void OnException(ExceptionContext context)
    {
        if (context.Exception is KeyNotFoundException ex)
        {
            context.Result = new NotFoundObjectResult(new ProblemDetails
            { Title = "Không tìm thấy", Detail = ex.Message, Status = 404 });
            context.ExceptionHandled = true;
        }
    }
}

public sealed class ApiVersionHeaderFilter : IResultFilter
{
    public void OnResultExecuting(ResultExecutingContext context)
        => context.HttpContext.Response.Headers["X-Api-Version"] = "1.0"; // trước khi ghi body
    public void OnResultExecuted(ResultExecutedContext context) { }
}
```

**Middleware vs Filter** (câu hỏi kinh điển): middleware chạy cho mọi request ở tầng HTTP, không biết action/model; filter chạy trong MVC, biết action, tham số đã bind, ModelState, kết quả. Exception filter chỉ bắt lỗi trong MVC (không bắt lỗi ở middleware khác hay lỗi khi ghi response) → xử lý lỗi toàn cục nên dùng `IExceptionHandler` (phần 3).

## 2. Minimal API: endpoint filters, route groups, `TypedResults`

### 2.1. Minimal API là gì

Minimal API (.NET 6+) định nghĩa endpoint bằng lambda/method trực tiếp, không cần controller. Nhẹ hơn (ít tầng trung gian), khởi động nhanh, hỗ trợ Native AOT (.NET 8), và từ .NET 7–8 đã có đủ tính năng cho API lớn: filter, group, validation (.NET 10 có validation tích hợp), OpenAPI.

```csharp
var app = builder.Build();

app.MapGet("/products/{id:int}", async (int id, AppDbContext db, CancellationToken ct) =>
    await db.Products.FindAsync([id], ct) is { } p ? Results.Ok(p) : Results.NotFound());
```

Binding trong Minimal API theo cùng tinh thần: tham số route/query/header/body/DI được suy luận; có `[FromQuery]`, `[FromBody]`, `[AsParameters]` (gom nhiều tham số vào một record).

| Tiêu chí | Controllers | Minimal API |
|---|---|---|
| Tổ chức | Class + attribute | Lambda, route group |
| Filter | MVC filters | Endpoint filters |
| Native AOT | Không | Có |
| Hợp với | Team quen MVC, API lớn có sẵn | Service mới, microservice |

### 2.2. Route groups

`MapGroup` gom endpoint chung prefix và chung cấu hình (auth, filter, tag OpenAPI, rate limit):

```csharp
var api = app.MapGroup("/api/v1")
    .RequireAuthorization()                     // áp cho mọi endpoint con
    .WithOpenApi();

var products = api.MapGroup("/products").WithTags("Products");
products.MapGet("/", ProductHandlers.List);
products.MapGet("/{id:int}", ProductHandlers.Get).AllowAnonymous(); // ghi đè cho riêng endpoint
products.MapPost("/", ProductHandlers.Create)
        .AddEndpointFilter<ValidationFilter<CreateProductRequest>>();
products.MapDelete("/{id:int}", ProductHandlers.Delete).RequireAuthorization("AdminOnly");
```

Tổ chức code cho dự án lớn: mỗi feature một file có extension method `MapProductEndpoints(this IEndpointRouteBuilder app)`, handler là static method (không lambda dài trong `Program.cs`).

### 2.3. `TypedResults` vs `Results`

`Results.Ok(x)` trả `IResult` — kiểu trả về không cho biết status code nào có thể xảy ra. `TypedResults.Ok(x)` trả kiểu cụ thể `Ok<T>`; kết hợp `Results<T1, T2, ...>` (union type) thì:

- OpenAPI **tự sinh** đúng các response (200 với schema, 404…) mà không cần `.Produces<T>()`.
- Unit test kiểm tra kiểu kết quả **mạnh kiểu**, không phải ép kiểu.
- Compiler báo lỗi nếu trả về kiểu không khai báo.

```csharp
using Microsoft.AspNetCore.Http.HttpResults;

public static class ProductHandlers
{
    public static async Task<Results<Ok<ProductDto>, NotFound>> Get(
        int id, AppDbContext db, CancellationToken ct)
    {
        var p = await db.Products.FindAsync([id], ct);
        return p is null
            ? TypedResults.NotFound()
            : TypedResults.Ok(new ProductDto(p.Id, p.Name, p.Price));
    }

    public static async Task<Results<Created<ProductDto>, ValidationProblem>> Create(
        CreateProductRequest req, AppDbContext db, CancellationToken ct)
    {
        var entity = new Product { Name = req.Name, Price = req.Price };
        db.Products.Add(entity);
        await db.SaveChangesAsync(ct);
        var dto = new ProductDto(entity.Id, entity.Name, entity.Price);
        return TypedResults.Created($"/api/v1/products/{dto.Id}", dto);
    }

    public static async Task<Ok<List<ProductDto>>> List(AppDbContext db, CancellationToken ct) =>
        TypedResults.Ok(await db.Products
            .Select(p => new ProductDto(p.Id, p.Name, p.Price))
            .ToListAsync(ct));

    public static async Task<NoContent> Delete(int id, AppDbContext db, CancellationToken ct)
    {
        await db.Products.Where(p => p.Id == id).ExecuteDeleteAsync(ct); // EF Core 7+
        return TypedResults.NoContent();
    }
}
public record CreateProductRequest(string Name, decimal Price);
public record ProductDto(int Id, string Name, decimal Price);

// Test mạnh kiểu:
// var result = await ProductHandlers.Get(1, db, default);
// Assert.IsType<Ok<ProductDto>>(result.Result);
```

### 2.4. Endpoint filters

Endpoint filter (.NET 7+) là bản Minimal API của action filter: bọc quanh handler, đọc được tham số, có thể short-circuit hoặc sửa kết quả.

```csharp
using FluentValidation;

// Filter generic: validate tham số kiểu T bằng FluentValidation
public sealed class ValidationFilter<T>(IValidator<T> validator) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var arg = ctx.Arguments.OfType<T>().FirstOrDefault();
        if (arg is null) return TypedResults.BadRequest("Thiếu body");

        var result = await validator.ValidateAsync(arg, ctx.HttpContext.RequestAborted);
        if (!result.IsValid)
            return TypedResults.ValidationProblem(result.ToDictionary()); // short-circuit, 400

        return await next(ctx);   // gọi filter tiếp theo / handler
    }
}

// Filter dạng lambda: đo thời gian handler
products.MapGet("/slow", async () => { await Task.Delay(300); return "ok"; })
    .AddEndpointFilter(async (ctx, next) =>
    {
        var sw = System.Diagnostics.Stopwatch.StartNew();
        var result = await next(ctx);
        ctx.HttpContext.Response.Headers["X-Handler-ms"] = sw.ElapsedMilliseconds.ToString();
        return result;
    });
```

Nhiều filter chạy theo thứ tự đăng ký (filter đăng ký ở group bọc ngoài filter ở endpoint). Filter đăng ký trên group áp dụng cho mọi endpoint con.

## 3. Xử lý lỗi tập trung: `IExceptionHandler`, ProblemDetails (RFC 7807)

### 3.1. ProblemDetails – chuẩn cho body lỗi

Mỗi API tự chế format lỗi riêng (`{ "error": "..." }`, `{ "message": ..., "code": ... }`) khiến client khổ sở. **RFC 7807** (cập nhật thành **RFC 9457** năm 2023) định nghĩa format chuẩn, content type `application/problem+json`:

```json
{
  "type": "https://example.com/errors/insufficient-stock",
  "title": "Không đủ hàng",
  "status": 409,
  "detail": "Sản phẩm 42 chỉ còn 3, yêu cầu 5.",
  "instance": "/api/v1/orders",
  "traceId": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
  "productId": 42
}
```

| Field | Ý nghĩa |
|---|---|
| `type` | URI định danh loại lỗi (ổn định, client switch theo nó) |
| `title` | Mô tả ngắn, cố định cho mỗi type |
| `status` | HTTP status code |
| `detail` | Chi tiết cho lần xảy ra này |
| `instance` | URI của request gặp lỗi |

Được phép thêm field mở rộng (`traceId`, `errors`, `productId`).

### 3.2. Bật ProblemDetails trong ASP.NET Core

```csharp
builder.Services.AddProblemDetails(options =>
{
    // Thêm thông tin chung vào MỌI ProblemDetails
    options.CustomizeProblemDetails = ctx =>
    {
        ctx.ProblemDetails.Instance = $"{ctx.HttpContext.Request.Method} {ctx.HttpContext.Request.Path}";
        ctx.ProblemDetails.Extensions["traceId"] = ctx.HttpContext.TraceIdentifier;
    };
});

var app = builder.Build();
app.UseExceptionHandler();   // exception chưa bắt → ProblemDetails 500
app.UseStatusCodePages();    // 404/405 không có body → cũng thành ProblemDetails
```

### 3.3. `IExceptionHandler` (.NET 8)

Trước .NET 8, người ta viết middleware tự `try/catch` hoặc lambda trong `UseExceptionHandler`. .NET 8 có interface **`IExceptionHandler`**: đăng ký nhiều handler, chạy lần lượt tới khi một handler trả `true` (đã xử lý).

```csharp
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

// Exception nghiệp vụ của bạn
public abstract class DomainException(string message) : Exception(message);
public sealed class NotFoundException(string resource, object key)
    : DomainException($"{resource} '{key}' không tồn tại");
public sealed class ConflictException(string message) : DomainException(message);

// Handler 1: lỗi nghiệp vụ → 404/409 với ProblemDetails
public sealed class DomainExceptionHandler(IProblemDetailsService problemDetails) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        if (ex is not DomainException domainEx) return false;     // không phải việc của mình → handler kế tiếp

        int status = domainEx switch
        {
            NotFoundException => StatusCodes.Status404NotFound,
            ConflictException => StatusCodes.Status409Conflict,
            _ => StatusCodes.Status400BadRequest
        };
        http.Response.StatusCode = status;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            Exception = ex,
            ProblemDetails = new ProblemDetails
            {
                Status = status,
                Title = status == 404 ? "Không tìm thấy" : "Xung đột dữ liệu",
                Detail = domainEx.Message,
                Type = $"https://example.com/errors/{status}"
            }
        });
    }
}

// Handler 2 (cuối): mọi lỗi khác → 500, KHÔNG lộ chi tiết nội bộ
public sealed class GlobalExceptionHandler(
    IProblemDetailsService problemDetails,
    ILogger<GlobalExceptionHandler> logger,
    IHostEnvironment env) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        logger.LogError(ex, "Lỗi không mong đợi khi xử lý {Path}", http.Request.Path);
        http.Response.StatusCode = StatusCodes.Status500InternalServerError;
        return await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            Exception = ex,
            ProblemDetails = new ProblemDetails
            {
                Status = 500,
                Title = "Đã có lỗi xảy ra",
                // Chỉ hiện chi tiết ở Development — production không lộ stack trace/SQL
                Detail = env.IsDevelopment() ? ex.ToString() : "Vui lòng thử lại sau hoặc liên hệ hỗ trợ kèm traceId."
            }
        });
    }
}

// Đăng ký: THỨ TỰ đăng ký = thứ tự chạy
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<DomainExceptionHandler>();
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();

var app = builder.Build();
app.UseExceptionHandler();   // đặt đầu pipeline
```

Thử: endpoint ném `new NotFoundException("Order", 42)` → client nhận 404 với `"detail": "Order '42' không tồn tại"` và `traceId`; ném `NullReferenceException` → 500 với thông điệp chung, log đầy đủ stack trace ở server.

### 3.4. Exception hay Result pattern?

Dùng exception cho luồng nghiệp vụ dự kiến (không tìm thấy, hết hàng) là chủ đề tranh luận. Exception tốn chi phí (stack trace) và làm luồng điều khiển ẩn. Nhiều team dùng **Result pattern** (`Result<T>` chứa thành công hoặc lỗi) cho lỗi nghiệp vụ dự kiến, và chỉ dùng exception cho lỗi thật sự bất ngờ; `IExceptionHandler` là lưới an toàn cuối cùng. Nêu được đánh đổi này là điểm cộng khi phỏng vấn.

| Cách | Ưu | Nhược |
|---|---|---|
| Exception + handler tập trung | Code gọn, ít if | Chi phí, luồng ẩn |
| Result pattern | Tường minh, nhanh | Dài dòng hơn |

## Tự kiểm tra

<details class="qa"><summary><code>[ApiController]</code> mang lại những hành vi gì?</summary>

Bắt buộc attribute routing; suy luận nguồn binding (kiểu phức tạp từ body, đơn giản từ route/query); tự trả 400 `ValidationProblemDetails` khi ModelState không hợp lệ; trả ProblemDetails cho status lỗi; multipart/form-data suy luận cho `IFormFile`.

</details>

<details class="qa"><summary>Vì sao nên dùng FluentValidation thay vì DataAnnotations? Tích hợp thế nào cho đúng?</summary>

FluentValidation tách rule khỏi DTO, hỗ trợ rule phức tạp, phụ thuộc giữa field, rule async (kiểm tra DB), inject service, dễ unit test. Gói auto-validation `FluentValidation.AspNetCore` không còn khuyến nghị; nên gọi `ValidateAsync` tường minh hoặc viết action filter/endpoint filter dùng chung trả `ValidationProblem`.

</details>

<details class="qa"><summary>Kể các loại filter MVC theo thứ tự và một ví dụ dùng mỗi loại.</summary>

Authorization (kiểm tra quyền tuỳ biến) → Resource (cache, chặn trước model binding) → Action (validate, audit quanh action) → Exception (chuyển exception trong MVC thành response) → Result (thêm header, bọc kết quả trước khi ghi). Filter khác middleware ở chỗ biết action và tham số đã bind.

</details>

<details class="qa"><summary><code>TypedResults</code> khác <code>Results</code> thế nào? Lợi ích?</summary>

`Results.X` trả `IResult` chung; `TypedResults.X` trả kiểu cụ thể (`Ok<T>`, `NotFound`…). Kết hợp `Results<T1,T2>` làm kiểu trả về: OpenAPI tự sinh metadata response chính xác, unit test kiểm tra kiểu mạnh, compiler chặn trả về kiểu không khai báo.

</details>

<details class="qa"><summary>Thiết kế xử lý lỗi tập trung cho API production như thế nào?</summary>

`AddProblemDetails` + `UseExceptionHandler` đặt đầu pipeline + các `IExceptionHandler` (.NET 8) theo thứ tự: handler cho exception nghiệp vụ map sang 400/404/409, handler cuối cho lỗi bất ngờ trả 500 thông điệp chung. Mọi lỗi trả `application/problem+json` chuẩn RFC 9457 kèm `traceId`; không lộ stack trace ở production; log đầy đủ phía server. `UseStatusCodePages` để 404/405 cũng thành ProblemDetails.

</details>

<details class="qa"><summary>Over-posting là gì, phòng tránh ra sao?</summary>

Client gửi thêm field không mong muốn (`isAdmin`, `balance`) và model binding gán vào entity → leo thang quyền/sửa dữ liệu trái phép. Phòng tránh: dùng DTO input riêng chỉ chứa field được phép, map tường minh sang entity; không bind trực tiếp vào entity EF.

</details>

## Nhớ nhanh

- Model binding: phức tạp → body, đơn giản → route/query; một body mỗi request; dùng DTO, không bind entity.
- `[ApiController]` tự trả 400 `ValidationProblemDetails`.
- FluentValidation: rule tách riêng, async, test được; gọi tường minh hoặc qua filter.
- Filter MVC: Authorization → Resource → Action → Exception → Result; filter biết action, middleware thì không.
- Minimal API: `MapGroup` gom cấu hình; endpoint filter = action filter của Minimal API.
- `TypedResults` + `Results<...>` → OpenAPI chính xác, test mạnh kiểu.
- Lỗi tập trung: `AddProblemDetails` + `UseExceptionHandler` + `IExceptionHandler` (.NET 8), trả `application/problem+json`.
- Production không lộ stack trace; luôn kèm `traceId`.

[← Về Tuần 2](/weeks/week-2)
