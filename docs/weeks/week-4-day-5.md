# Tuần 4 · Ngày 5 – CQRS & MediatR

::: info Hôm nay học gì
CQRS tách đường **ghi** (command) khỏi đường **đọc** (query) để mỗi bên được tối ưu theo cách riêng. Kết hợp với MediatR và pipeline behavior, bạn có một kiến trúc use case gọn gàng: handler chỉ chứa nghiệp vụ, còn validation/logging/transaction được áp dụng một lần cho mọi request. Cuối bài là cuộc tranh luận kinh điển: lỗi nghiệp vụ nên ném **exception** hay trả **Result**? Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-13">CQRS: tách command/query, mức độ (cùng DB → tách DB)</Task>

<Task id="w4-14">MediatR pipeline behaviors: validation, logging, transaction</Task>

<Task id="w4-15">Result pattern vs exception cho lỗi nghiệp vụ</Task>

## 1. CQRS: tách command/query, mức độ (cùng DB → tách DB)

### 1.1 Từ CQS đến CQRS

**CQS** (Command–Query Separation, Bertrand Meyer) ở mức **method**: một method hoặc **thay đổi trạng thái** (command, trả `void`) hoặc **trả dữ liệu** (query, không side effect) — không làm cả hai. `Stack.Pop()` vi phạm CQS (vừa xoá vừa trả về) — một ngoại lệ chấp nhận được.

**CQRS** (Command Query Responsibility Segregation, Greg Young) nâng ý tưởng lên mức **kiến trúc**: dùng **mô hình khác nhau** cho ghi và đọc.

Vấn đề nó giải quyết: một mô hình duy nhất phục vụ cả hai nhu cầu trái ngược nhau:

| | Ghi (command) | Đọc (query) |
|---|---|---|
| Mục tiêu | Đúng nghiệp vụ, bảo vệ invariant | Nhanh, đúng hình dạng màn hình |
| Mô hình lý tưởng | Aggregate giàu hành vi (DDD) | DTO phẳng, JOIN/tổng hợp sẵn |
| Tần suất | Thường ít | Thường nhiều gấp 10–100 lần |
| Công cụ | EF Core + tracking | Projection, Dapper, view, read DB |

Ép một mô hình làm cả hai → aggregate bị thêm thuộc tính chỉ để hiển thị, `Include` cả đồ thị để vẽ một bảng, DTO mapping chằng chịt.

### 1.2 Command và query trong code

```csharp
// COMMAND: ý định thay đổi, tên mệnh lệnh, trả về tối thiểu (Id hoặc không gì)
public sealed record PlaceOrderCommand(Guid CustomerId, IReadOnlyList<PlaceOrderLine> Lines);
public sealed record PlaceOrderLine(Guid ProductId, int Quantity);

public sealed class PlaceOrderHandler(ShopDbContext db, IPriceCatalog prices)
{
    public async Task<Guid> HandleAsync(PlaceOrderCommand cmd, CancellationToken ct)
    {
        var order = Order.Create(new CustomerId(cmd.CustomerId));
        foreach (var l in cmd.Lines)
            order.AddLine(l.ProductId, l.Quantity, await prices.GetPriceAsync(l.ProductId, ct)); // logic trong aggregate
        db.Orders.Add(order);
        await db.SaveChangesAsync(ct);
        return order.Id.Value;
    }
}
public interface IPriceCatalog { Task<Money> GetPriceAsync(Guid productId, CancellationToken ct); }

// QUERY: không side effect, trả đúng DTO màn hình cần, bỏ qua domain model
public sealed record GetCustomerOrdersQuery(Guid CustomerId, int Page, int PageSize);
public sealed record OrderListItem(Guid Id, DateTime CreatedAt, decimal Total, int LineCount, string Status);

public sealed class GetCustomerOrdersHandler(IDbConnectionFactory connections)
{
    public async Task<IReadOnlyList<OrderListItem>> HandleAsync(GetCustomerOrdersQuery q, CancellationToken ct)
    {
        using var conn = connections.Create();
        // Dapper + SQL tối ưu, đọc thẳng bảng – không load aggregate, không tracking
        var rows = await conn.QueryAsync<OrderListItem>(new CommandDefinition("""
            SELECT o.Id, o.CreatedAt,
                   SUM(l.Quantity * l.UnitPrice) AS Total,
                   COUNT(l.Id) AS LineCount, o.Status
            FROM dbo.Orders o
            LEFT JOIN dbo.OrderLines l ON l.OrderId = o.Id
            WHERE o.CustomerId = @CustomerId
            GROUP BY o.Id, o.CreatedAt, o.Status
            ORDER BY o.CreatedAt DESC
            OFFSET @Skip ROWS FETCH NEXT @Take ROWS ONLY
            """, new { q.CustomerId, Skip = (q.Page - 1) * q.PageSize, Take = q.PageSize }, cancellationToken: ct));
        return rows.AsList();
    }
}
public interface IDbConnectionFactory { System.Data.IDbConnection Create(); }
```

Quy ước API: command → `POST/PUT/DELETE`, trả `201/204` (+ Id); query → `GET`, cache được.

### 1.3 Các mức độ CQRS

CQRS **không** đồng nghĩa với "hai database" hay "event sourcing". Có nhiều mức, chọn mức thấp nhất đáp ứng nhu cầu:

```
Mức 0: Một mô hình cho tất cả (CRUD thông thường)
Mức 1: Tách code path – cùng DB, cùng bảng
        Command → Aggregate (EF Core tracking)
        Query   → Projection/Dapper trên cùng bảng
Mức 2: Cùng DB, có read model riêng
        Query đọc từ view / indexed view / bảng phi chuẩn hoá
        được cập nhật cùng transaction hoặc bằng domain event
Mức 3: Tách DB đọc riêng
        Write DB (SQL Server) ──event/outbox/CDC──► Read DB (Elasticsearch, Redis, Mongo, replica)
        → eventual consistency
Mức 4: + Event Sourcing ở phía ghi (lưu chuỗi event thay vì trạng thái)
```

| Mức | Độ phức tạp | Nhất quán đọc | Khi nào |
|---|---|---|---|
| 1. Tách code path | Thấp | Tức thì | Mặc định hợp lý cho hầu hết dự án |
| 2. Read model cùng DB | Trung bình | Tức thì/gần tức thì | Màn hình đọc cần tổng hợp nặng |
| 3. Read DB riêng | Cao | Eventual | Tải đọc cực lớn, full-text search, scale đọc độc lập |
| 4. Event Sourcing | Rất cao | Eventual | Cần audit trail đầy đủ, tái dựng trạng thái theo thời gian |

Mức 3 kéo theo nhiều bài toán: đồng bộ (outbox, CDC – Change Data Capture), xử lý trễ ("tôi vừa tạo đơn sao danh sách chưa có?"), rebuild read model khi đổi schema, giám sát độ trễ. Giảm vấn đề "read-your-own-writes": sau command trả về dữ liệu đã cập nhật hoặc version để client tự cập nhật giao diện; hoặc đọc từ write DB cho ngay người vừa ghi.

::: warning Bẫy phỏng vấn
"CQRS có bắt buộc dùng MediatR / hai DB / event sourcing không?" — Không cả ba. CQRS chỉ là tách mô hình ghi và đọc. MediatR là một cách tổ chức handler; hai DB và event sourcing là các mức nâng cao, chỉ dùng khi có lý do đo được.
:::

## 2. MediatR pipeline behaviors: validation, logging, transaction

### 2.1 MediatR cơ bản

MediatR là thư viện cài đặt **mediator pattern** (Ngày 2) trong process: bạn gửi một request, nó tìm đúng handler qua DI.

```bash
dotnet add package MediatR
dotnet add package FluentValidation.DependencyInjectionExtensions
```

::: tip Về giấy phép
Từ phiên bản 13 (2025), MediatR chuyển sang mô hình giấy phép thương mại (miễn phí cho một số đối tượng như cá nhân/công ty nhỏ). Bản 12.x vẫn dùng theo giấy phép Apache 2.0. Khi phỏng vấn, hiểu **pattern** quan trọng hơn thư viện; nhiều team dùng thư viện thay thế hoặc tự viết dispatcher vài chục dòng. API trong bài theo MediatR 12.
:::

```csharp
using MediatR;

// Request + response
public sealed record CreateProductCommand(string Name, decimal Price) : IRequest<Guid>;

// Handler
public sealed class CreateProductHandler(ShopDbContext db) : IRequestHandler<CreateProductCommand, Guid>
{
    public async Task<Guid> Handle(CreateProductCommand cmd, CancellationToken ct)
    {
        var p = new Product(cmd.Name, Money.Vnd(cmd.Price));
        db.Products.Add(p);
        await db.SaveChangesAsync(ct);
        return p.Id;
    }
}

// Đăng ký: quét assembly chứa handler
builder.Services.AddMediatR(cfg => cfg.RegisterServicesFromAssemblyContaining<CreateProductHandler>());

// Endpoint mỏng
app.MapPost("/products", async (CreateProductCommand cmd, ISender sender, CancellationToken ct) =>
{
    var id = await sender.Send(cmd, ct);
    return Results.Created($"/products/{id}", new { id });
});
```

`ISender.Send` → đúng một handler. `IPublisher.Publish(INotification)` → nhiều handler (dùng cho domain event).

### 2.2 Pipeline behavior là gì

`IPipelineBehavior<TRequest, TResponse>` bọc quanh handler — giống **middleware** của ASP.NET Core nhưng ở mức use case (Chain of Responsibility + Decorator). Mỗi behavior làm việc trước/sau rồi gọi `next()`.

```
Send(cmd) ─► Logging ─► Validation ─► Transaction ─► Handler
          ◄─────────◄────────────◄─────────────◄── response
```

Thứ tự đăng ký = thứ tự bọc (đăng ký trước là lớp ngoài cùng).

### 2.3 Logging behavior

```csharp
public sealed class LoggingBehavior<TRequest, TResponse>(ILogger<LoggingBehavior<TRequest, TResponse>> log)
    : IPipelineBehavior<TRequest, TResponse> where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken ct)
    {
        var name = typeof(TRequest).Name;
        var sw = Stopwatch.StartNew();
        log.LogInformation("Bắt đầu {Request}", name);
        try
        {
            var response = await next();
            log.LogInformation("Xong {Request} trong {Elapsed} ms", name, sw.ElapsedMilliseconds);
            return response;
        }
        catch (Exception ex)
        {
            log.LogError(ex, "Lỗi {Request} sau {Elapsed} ms", name, sw.ElapsedMilliseconds);
            throw;
        }
    }
}
```

Lưu ý: đừng log nguyên `request` nếu có dữ liệu nhạy cảm (mật khẩu, số thẻ). Log tên + id cần thiết, hoặc dùng structured logging với destructuring có lọc.

### 2.4 Validation behavior với FluentValidation

```csharp
using FluentValidation;

public sealed class CreateProductValidator : AbstractValidator<CreateProductCommand>
{
    public CreateProductValidator()
    {
        RuleFor(x => x.Name).NotEmpty().MaximumLength(200);
        RuleFor(x => x.Price).GreaterThan(0).WithMessage("Giá phải lớn hơn 0");
    }
}

public sealed class ValidationBehavior<TRequest, TResponse>(IEnumerable<IValidator<TRequest>> validators)
    : IPipelineBehavior<TRequest, TResponse> where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken ct)
    {
        if (!validators.Any()) return await next();          // request không có validator

        var context = new ValidationContext<TRequest>(request);
        var results = await Task.WhenAll(validators.Select(v => v.ValidateAsync(context, ct)));
        var failures = results.SelectMany(r => r.Errors).Where(f => f is not null).ToList();

        if (failures.Count != 0)
            throw new ValidationException(failures);           // middleware sẽ map thành 400
        return await next();
    }
}

// Map ValidationException → 400 ProblemDetails (IExceptionHandler, .NET 8)
public sealed class ValidationExceptionHandler : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        if (ex is not ValidationException ve) return false;
        var errors = ve.Errors.GroupBy(e => e.PropertyName)
                              .ToDictionary(g => g.Key, g => g.Select(e => e.ErrorMessage).ToArray());
        http.Response.StatusCode = StatusCodes.Status400BadRequest;
        await http.Response.WriteAsJsonAsync(new HttpValidationProblemDetails(errors), ct);
        return true;
    }
}
```

### 2.5 Transaction behavior

Bọc **command** trong một transaction; query thì bỏ qua. Dùng một marker interface để phân biệt:

```csharp
public interface ICommand<out TResponse> : IRequest<TResponse> { }   // command dùng interface này

public sealed record CreateProductCommand2(string Name, decimal Price) : ICommand<Guid>;

public sealed class TransactionBehavior<TRequest, TResponse>(ShopDbContext db, ILogger<TransactionBehavior<TRequest, TResponse>> log)
    : IPipelineBehavior<TRequest, TResponse> where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken ct)
    {
        // Query hoặc đã ở trong transaction (command lồng nhau) → đi tiếp
        if (request is not ICommand<TResponse> || db.Database.CurrentTransaction is not null)
            return await next();

        // Tương thích EnableRetryOnFailure: bọc trong execution strategy (Tuần 3 Ngày 4)
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(ct);
            var response = await next();
            await db.SaveChangesAsync(ct);   // handler có thể không cần tự gọi SaveChanges
            await tx.CommitAsync(ct);
            log.LogDebug("Commit transaction cho {Request}", typeof(TRequest).Name);
            return response;
        });
    }
}
```

### 2.6 Đăng ký và thứ tự

```csharp
builder.Services.AddValidatorsFromAssemblyContaining<CreateProductValidator>();
builder.Services.AddExceptionHandler<ValidationExceptionHandler>();
builder.Services.AddProblemDetails();

builder.Services.AddMediatR(cfg =>
{
    cfg.RegisterServicesFromAssemblyContaining<CreateProductHandler>();
    cfg.AddOpenBehavior(typeof(LoggingBehavior<,>));      // ngoài cùng: log cả lỗi validation
    cfg.AddOpenBehavior(typeof(ValidationBehavior<,>));   // validate trước khi mở transaction
    cfg.AddOpenBehavior(typeof(TransactionBehavior<,>));  // trong cùng, sát handler
});

var app = builder.Build();
app.UseExceptionHandler();
```

**Kết quả mong đợi**: `POST /products` với `{"name":"","price":0}` → `400` kèm `errors.Name` và `errors.Price`, log có "Lỗi CreateProductCommand"; request hợp lệ → `201`, log "Xong ... trong N ms", dữ liệu được commit trong một transaction.

Behavior hữu ích khác: authorization theo request, caching cho query (`ICacheableQuery`), đo hiệu năng cảnh báo request chậm, idempotency cho command (lưu key đã xử lý).

| Behavior | Đặt ở | Lý do |
|---|---|---|
| Logging/metrics | Ngoài cùng | Ghi nhận mọi kết quả kể cả lỗi validation |
| Authorization | Sau logging | Chặn sớm trước khi tốn công |
| Validation | Trước transaction | Không mở transaction cho request sai |
| Transaction | Sát handler | Transaction ngắn nhất có thể |

## 3. Result pattern vs exception cho lỗi nghiệp vụ

### 3.1 Hai loại lỗi

- **Lỗi kỹ thuật / bất thường**: mất kết nối DB, timeout, bug (`NullReferenceException`), cấu hình sai. Không dự kiến, caller thường không xử lý được tại chỗ → **exception** là phù hợp, để middleware chung bắt, log, trả 500.
- **Lỗi nghiệp vụ dự kiến**: hết hàng, sai mật khẩu, không đủ số dư, email đã tồn tại. Đây là **kết quả hợp lệ** của nghiệp vụ, xảy ra thường xuyên, caller **cần** xử lý.

Câu hỏi tranh luận: lỗi loại hai nên ném exception (`DomainException`) hay trả về giá trị biểu diễn thành công/thất bại (**Result**)?

### 3.2 Cách 1: exception cho lỗi nghiệp vụ

```csharp
public sealed class InsufficientStockException(Guid productId) : DomainException($"Sản phẩm {productId} không đủ hàng");

public void Reserve(int qty)
{
    if (qty > OnHand) throw new InsufficientStockException(ProductId);
    OnHand -= qty;
}

// Một chỗ chung map exception → HTTP
public sealed class DomainExceptionHandler : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        if (ex is not DomainException de) return false;
        http.Response.StatusCode = StatusCodes.Status422UnprocessableEntity;
        await http.Response.WriteAsJsonAsync(new ProblemDetails { Title = "Vi phạm quy tắc nghiệp vụ", Detail = de.Message, Status = 422 }, ct);
        return true;
    }
}
```

Ưu: code ngắn, aggregate giữ được invariant tuyệt đối (không thể "quên" kiểm tra kết quả), lan truyền tự động qua nhiều tầng. Nhược: luồng điều khiển **ẩn** (chữ ký method không cho biết có thể thất bại thế nào), exception **tốn** (chụp stack trace — chậm hàng chục đến hàng trăm lần so với return khi bị ném thường xuyên), dễ thành "goto" xuyên tầng.

### 3.3 Cách 2: Result pattern

```csharp
public sealed record Error(string Code, string Message, ErrorType Type = ErrorType.Validation)
{
    public static readonly Error None = new("", "");
    public static Error NotFound(string code, string msg) => new(code, msg, ErrorType.NotFound);
    public static Error Conflict(string code, string msg) => new(code, msg, ErrorType.Conflict);
}
public enum ErrorType { Validation, NotFound, Conflict }

public class Result
{
    public bool IsSuccess { get; }
    public Error Error { get; }
    public bool IsFailure => !IsSuccess;

    protected Result(bool ok, Error error)
    {
        if (ok && error != Error.None || !ok && error == Error.None)
            throw new ArgumentException("Trạng thái Result không hợp lệ");
        (IsSuccess, Error) = (ok, error);
    }
    public static Result Success() => new(true, Error.None);
    public static Result Failure(Error e) => new(false, e);
    public static Result<T> Success<T>(T value) => new(value, true, Error.None);
    public static Result<T> Failure<T>(Error e) => new(default, false, e);
}

public sealed class Result<T> : Result
{
    private readonly T? _value;
    internal Result(T? value, bool ok, Error e) : base(ok, e) => _value = value;
    public T Value => IsSuccess ? _value! : throw new InvalidOperationException("Không có giá trị khi thất bại");

    public static implicit operator Result<T>(T value) => Success(value);     // return value; gọn
    public static implicit operator Result<T>(Error error) => Failure<T>(error);
}

// Lỗi nghiệp vụ được khai báo tập trung, có mã – client dựa vào Code để xử lý
public static class OrderErrors
{
    public static Error NotFound(Guid id) => Error.NotFound("Order.NotFound", $"Không tìm thấy đơn {id}");
    public static readonly Error Empty = new("Order.Empty", "Không thể gửi đơn trống");
    public static readonly Error NotDraft = Error.Conflict("Order.NotDraft", "Chỉ gửi được đơn nháp");
}

// Domain trả Result thay vì ném
public Result Submit()
{
    if (Status != OrderStatus.Draft) return Result.Failure(OrderErrors.NotDraft);
    if (_lines.Count == 0) return Result.Failure(OrderErrors.Empty);
    Status = OrderStatus.Submitted;
    return Result.Success();
}

// Handler: chữ ký nói rõ có thể thất bại
public sealed record SubmitOrderCommand(Guid OrderId) : IRequest<Result>;

public sealed class SubmitOrderHandler(IOrderRepository orders, IUnitOfWork uow) : IRequestHandler<SubmitOrderCommand, Result>
{
    public async Task<Result> Handle(SubmitOrderCommand cmd, CancellationToken ct)
    {
        var order = await orders.GetAsync(new OrderId(cmd.OrderId), ct);
        if (order is null) return OrderErrors.NotFound(cmd.OrderId);

        var result = order.Submit();
        if (result.IsFailure) return result;

        await uow.SaveChangesAsync(ct);
        return Result.Success();
    }
}

// API: map Result → ProblemDetails ở MỘT chỗ
public static class ResultExtensions
{
    public static IResult ToHttp(this Result r) => r.IsSuccess
        ? Results.NoContent()
        : Results.Problem(
            title: r.Error.Code, detail: r.Error.Message,
            statusCode: r.Error.Type switch
            {
                ErrorType.NotFound => 404,
                ErrorType.Conflict => 409,
                _ => 400
            });
}

app.MapPost("/orders/{id:guid}/submit", async (Guid id, ISender s, CancellationToken ct)
    => (await s.Send(new SubmitOrderCommand(id), ct)).ToHttp());
```

(Trong ví dụ Result, `Error.None` có `Type = Validation` mặc định; phép so sánh `!=` của record so theo giá trị nên vẫn đúng. Thư viện có sẵn: FluentResults, ErrorOr, Ardalis.Result — hoặc tự viết như trên.)

### 3.4 So sánh và khuyến nghị

| Tiêu chí | Exception | Result |
|---|---|---|
| Chữ ký method | Không thể hiện lỗi | Thể hiện rõ có thể thất bại |
| Hiệu năng khi lỗi thường xuyên | Kém (stack trace) | Tốt |
| Lượng code | Ít | Nhiều hơn (`if (r.IsFailure) return r;`) |
| Gom nhiều lỗi validation | Khó | Dễ (danh sách Error) |
| Rủi ro | Luồng ẩn, bắt nhầm | Quên kiểm tra kết quả |

Khuyến nghị thực tế:

- **Exception** cho lỗi kỹ thuật và **vi phạm invariant không nên xảy ra** (lỗi lập trình — caller đã phải kiểm tra trước). Constructor value object ném exception là hợp lý.
- **Result** cho lỗi nghiệp vụ **dự kiến** mà caller cần phản ứng (hết hàng, trùng email, không đủ quyền theo nghiệp vụ), đặc biệt ở ranh giới use case.
- Dù chọn gì: **nhất quán** trong cả team, và chuẩn hoá đầu ra HTTP bằng **ProblemDetails** (RFC 9457) với mã lỗi ổn định để client xử lý.
- Validation behavior cũng có thể trả `Result` thay vì ném `ValidationException` (dùng ràng buộc `where TResponse : Result`) nếu team đi theo hướng Result toàn phần.

Câu trả lời mẫu: *"Tôi dùng exception cho những gì bất thường, Result cho những gì nghiệp vụ dự kiến xảy ra. Result làm chữ ký trung thực và rẻ hơn khi lỗi thường xuyên, đổi lại code dài hơn chút. Quan trọng nhất là cả team thống nhất và mọi lỗi đều ra ProblemDetails với mã lỗi ổn định."*

## Tự kiểm tra

<details class="qa"><summary>CQRS là gì? Có bắt buộc hai database không?</summary>

Tách mô hình ghi (command: aggregate, invariant, transaction) khỏi mô hình đọc (query: DTO tối ưu cho màn hình, projection/Dapper). Không bắt buộc hai DB: mức 1 là cùng DB khác code path (mặc định hợp lý); mức 2 là read model trong cùng DB; mức 3 là read DB riêng đồng bộ qua outbox/CDC với eventual consistency; mức 4 thêm event sourcing. Chọn mức thấp nhất đáp ứng nhu cầu đo được.

</details>

<details class="qa"><summary>Khi tách read DB riêng, bạn xử lý vấn đề "vừa tạo xong mà danh sách chưa thấy" thế nào?</summary>

Đó là eventual consistency / read-your-own-writes. Cách: command trả về dữ liệu đã tạo để UI tự chèn vào danh sách; trả version/timestamp để client chờ read model bắt kịp; với chính người vừa ghi, đọc từ write DB trong một khoảng ngắn; giảm độ trễ đồng bộ và giám sát lag; thiết kế UX phù hợp ("đang xử lý").

</details>

<details class="qa"><summary>Pipeline behavior trong MediatR là gì? Bạn sắp xếp thứ tự các behavior thế nào?</summary>

Lớp bọc quanh handler, giống middleware ở mức use case, dùng cho cross-cutting concern. Thứ tự đăng ký = thứ tự bọc: logging/metrics ngoài cùng (ghi nhận mọi kết quả), authorization, validation (trước khi mở transaction), transaction sát handler (giữ transaction ngắn). Transaction chỉ áp cho command (marker interface), bọc trong execution strategy nếu bật retry.

</details>

<details class="qa"><summary>Validation đặt ở đâu khi dùng MediatR và DDD?</summary>

Hai lớp: validation **đầu vào** (định dạng, bắt buộc, độ dài) bằng FluentValidation trong pipeline behavior trước handler → 400 với lỗi theo field; **invariant nghiệp vụ** trong aggregate/value object (luôn kiểm tra dù gọi từ đâu) → 409/422. Không dựa vào validation đầu vào để bảo vệ invariant.

</details>

<details class="qa"><summary>Exception hay Result cho lỗi nghiệp vụ? Bảo vệ lựa chọn của bạn.</summary>

Exception cho lỗi bất thường/kỹ thuật và vi phạm không nên xảy ra; Result cho lỗi nghiệp vụ dự kiến mà caller phải xử lý — chữ ký trung thực, không tốn chi phí stack trace, gom được nhiều lỗi; đổi lại code dài hơn và có rủi ro quên kiểm tra. Quan trọng là nhất quán và map ra ProblemDetails với mã lỗi ổn định ở một chỗ.

</details>

<details class="qa"><summary>Nhược điểm của MediatR là gì? Không dùng MediatR thì tổ chức CQRS thế nào?</summary>

Thêm gián tiếp (khó "Go to definition" từ endpoint đến handler), overhead nhỏ, dễ lạm dụng gửi request lồng nhau, phụ thuộc thư viện và giấy phép thương mại từ bản 13. Thay thế: inject handler trực tiếp vào endpoint (`SubmitOrderHandler h`), tự viết interface `ICommandHandler<TCommand, TResult>` + decorator (Scrutor) cho logging/validation/transaction, hoặc endpoint filter của minimal API cho validation.

</details>

## Nhớ nhanh

- CQS ở mức method; CQRS ở mức kiến trúc: mô hình ghi ≠ mô hình đọc.
- Command: aggregate + transaction, trả tối thiểu; query: projection/Dapper, không side effect.
- Mức CQRS: tách code path → read model cùng DB → read DB riêng (eventual) → event sourcing.
- CQRS không bắt buộc MediatR, hai DB hay event sourcing.
- Pipeline: Logging → (Auth) → Validation → Transaction → Handler.
- Validation đầu vào ở pipeline (400); invariant trong domain (409/422).
- Exception cho bất thường; Result cho lỗi nghiệp vụ dự kiến; nhất quán + ProblemDetails.

[← Về Tuần 4](/weeks/week-4)
