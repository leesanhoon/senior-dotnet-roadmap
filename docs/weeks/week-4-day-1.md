# Tuần 4 · Ngày 1 – SOLID

::: info Hôm nay học gì
SOLID, DRY/KISS/YAGNI và coupling/cohesion là bộ "ngữ pháp" của thiết kế phần mềm mà gần như mọi buổi phỏng vấn Senior đều chạm tới. Người phỏng vấn không muốn nghe bạn đọc thuộc định nghĩa — họ muốn thấy bạn **nhận ra vấn đề trong code thật**, biết **refactor**, và biết **khi nào không nên áp dụng máy móc**. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w4-1">Ôn 5 nguyên tắc SOLID, có ví dụ vi phạm & cách sửa bằng C#</Task>

<Task id="w4-2">DRY, KISS, YAGNI, composition over inheritance</Task>

<Task id="w4-3">Coupling & cohesion</Task>

## 1. Năm nguyên tắc SOLID với ví dụ vi phạm & cách sửa

| Chữ | Tên | Một câu |
|---|---|---|
| S | Single Responsibility | Một module chỉ nên có **một lý do để thay đổi** |
| O | Open/Closed | Mở để mở rộng, đóng để sửa đổi |
| L | Liskov Substitution | Kiểu con thay thế được kiểu cha mà không làm sai chương trình |
| I | Interface Segregation | Client không bị ép phụ thuộc vào method nó không dùng |
| D | Dependency Inversion | Module cấp cao và cấp thấp cùng phụ thuộc vào **abstraction** |

Mục tiêu chung của cả năm: giảm **coupling** (phụ thuộc chặt), tăng **cohesion** (những gì liên quan nằm cùng nhau), để code dễ thay đổi và dễ test.

### 1.1 SRP – Single Responsibility Principle

Định nghĩa của Robert C. Martin: *"A module should have one, and only one, reason to change"* — chính xác hơn: *chịu trách nhiệm trước **một actor*** (một nhóm người dùng/bên liên quan). SRP **không** có nghĩa "class chỉ có một method".

**Vi phạm:**

```csharp
public class InvoiceService
{
    public decimal CalculateTotal(Invoice inv)              // quy tắc kế toán (actor: phòng Tài chính)
        => inv.Lines.Sum(l => l.Qty * l.Price) * 1.1m;

    public byte[] ExportPdf(Invoice inv)                    // định dạng in ấn (actor: bộ phận Vận hành)
    {
        var total = CalculateTotal(inv);
        // ... vẽ PDF bằng thư viện ...
        return Array.Empty<byte>();
    }

    public void Save(Invoice inv)                           // lưu trữ (actor: kỹ thuật/DBA)
    {
        using var conn = new SqlConnection("...");
        // ... INSERT ...
    }

    public void SendEmail(Invoice inv) { /* SMTP ... */ }   // thông báo (actor: Marketing/CSKH)
}
```

Bốn lý do thay đổi khác nhau: đổi thuế suất, đổi mẫu PDF, đổi DB, đổi nhà cung cấp email — đều sửa cùng một file, dễ xung đột merge, sửa một chỗ vỡ chỗ khác, khó test (`CalculateTotal` dính với SQL và SMTP).

**Sửa:**

```csharp
public class InvoiceCalculator                       // chỉ thay đổi khi quy tắc tính tiền đổi
{
    private const decimal VatRate = 0.1m;
    public decimal Total(Invoice inv) => inv.Lines.Sum(l => l.Qty * l.Price) * (1 + VatRate);
}

public interface IInvoiceRepository { Task SaveAsync(Invoice inv, CancellationToken ct); }
public interface IInvoicePdfRenderer { byte[] Render(Invoice inv, decimal total); }
public interface IInvoiceNotifier { Task NotifyAsync(Invoice inv, CancellationToken ct); }

// Điều phối use case – không chứa chi tiết kỹ thuật
public class IssueInvoiceHandler(
    InvoiceCalculator calc, IInvoiceRepository repo,
    IInvoicePdfRenderer pdf, IInvoiceNotifier notifier)
{
    public async Task<byte[]> HandleAsync(Invoice inv, CancellationToken ct)
    {
        var total = calc.Total(inv);
        await repo.SaveAsync(inv, ct);
        await notifier.NotifyAsync(inv, ct);
        return pdf.Render(inv, total);
    }
}
```

Dấu hiệu nhận ra vi phạm SRP: class tên chung chung (`Manager`, `Helper`, `Utils`), hàng nghìn dòng, constructor inject 8–10 dependency, mô tả class phải dùng chữ "và".

### 1.2 OCP – Open/Closed Principle

*Thêm hành vi mới bằng cách **thêm code mới**, không phải sửa code cũ đã ổn định.* Công cụ: đa hình (interface/abstract class), strategy, plugin, delegate.

**Vi phạm** — mỗi lần thêm phương thức giao hàng lại sửa `switch`:

```csharp
public class ShippingCalculator
{
    public decimal Calculate(Order order, string method) => method switch
    {
        "standard" => 30_000m,
        "express"  => order.Weight * 15_000m,
        "same-day" => 80_000m + order.Weight * 20_000m,
        // thêm "drone" → sửa class này, test lại toàn bộ
        _ => throw new NotSupportedException(method)
    };
}
```

**Sửa** — mỗi phương thức là một class, đăng ký qua DI:

```csharp
public interface IShippingStrategy
{
    string Method { get; }
    decimal Calculate(Order order);
}

public sealed class StandardShipping : IShippingStrategy
{
    public string Method => "standard";
    public decimal Calculate(Order order) => 30_000m;
}

public sealed class ExpressShipping : IShippingStrategy
{
    public string Method => "express";
    public decimal Calculate(Order order) => order.Weight * 15_000m;
}

public class ShippingCalculator(IEnumerable<IShippingStrategy> strategies)
{
    private readonly Dictionary<string, IShippingStrategy> _map =
        strategies.ToDictionary(s => s.Method);

    public decimal Calculate(Order order, string method)
        => _map.TryGetValue(method, out var s) ? s.Calculate(order)
           : throw new NotSupportedException(method);
}

// Program.cs – thêm "drone" chỉ cần một class mới + một dòng đăng ký
builder.Services.AddSingleton<IShippingStrategy, StandardShipping>();
builder.Services.AddSingleton<IShippingStrategy, ExpressShipping>();
builder.Services.AddSingleton<ShippingCalculator>();
```

::: tip Đừng áp OCP cho mọi `switch`
Một `switch` 3 nhánh ổn định, không ai thêm nhánh mới, đọc dễ hơn 4 class. OCP đáng giá ở **điểm biến đổi đã biết** (thường xuyên thêm loại mới) — không phải ở mọi chỗ "có thể sau này thay đổi".
:::

### 1.3 LSP – Liskov Substitution Principle

*Nếu S là kiểu con của T, mọi chỗ dùng T đều phải dùng được S mà **không bất ngờ**.* Kiểu con phải tôn trọng "hợp đồng" của kiểu cha:

- Không **siết chặt** điều kiện đầu vào (precondition).
- Không **nới lỏng** bảo đảm đầu ra (postcondition).
- Giữ các bất biến (invariant); không ném loại exception mới mà caller không lường trước.

**Vi phạm kinh điển — Hình vuông kế thừa Hình chữ nhật:**

```csharp
public class Rectangle
{
    public virtual int Width { get; set; }
    public virtual int Height { get; set; }
    public int Area => Width * Height;
}

public class Square : Rectangle
{
    public override int Width  { set { base.Width = base.Height = value; } }
    public override int Height { set { base.Width = base.Height = value; } }
}

void Resize(Rectangle r)
{
    r.Width = 5; r.Height = 4;
    Debug.Assert(r.Area == 20);   // Square cho ra 16 → vi phạm kỳ vọng của caller
}
```

**Vi phạm hay gặp trong .NET:**

```csharp
public class ReadOnlyRepository : IRepository<Product>
{
    public Task AddAsync(Product p) => throw new NotSupportedException(); // hợp đồng nói "Add được"
}
// Ngay cả BCL cũng có: ReadOnlyCollection<T> cài ICollection<T>.Add nhưng ném NotSupportedException.
```

**Sửa:** thiết kế lại phân cấp theo **hành vi**, không theo "is-a" trong đời thực.

```csharp
public interface IShape { int Area { get; } }
public sealed record Rectangle(int Width, int Height) : IShape { public int Area => Width * Height; }
public sealed record Square(int Side) : IShape { public int Area => Side * Side; }

// Tách interface đọc/ghi thay vì ném NotSupportedException
public interface IReadRepository<T> { Task<T?> GetAsync(int id); }
public interface IWriteRepository<T> : IReadRepository<T> { Task AddAsync(T item); }
```

Dấu hiệu vi phạm LSP: `throw new NotSupportedException()`/`NotImplementedException()` trong override, code caller phải `if (x is Square)`, override làm rỗng method cha.

### 1.4 ISP – Interface Segregation Principle

*Nhiều interface nhỏ, chuyên biệt tốt hơn một interface "béo".* Client chỉ phụ thuộc vào những gì nó thực sự dùng.

**Vi phạm:**

```csharp
public interface IUserService
{
    Task<User?> GetAsync(int id);
    Task<IReadOnlyList<User>> SearchAsync(string q);
    Task CreateAsync(User u);
    Task DeleteAsync(int id);
    Task ResetPasswordAsync(int id);
    Task<byte[]> ExportCsvAsync();
    Task SyncFromLdapAsync();
}
// Màn hình hồ sơ chỉ cần GetAsync nhưng phụ thuộc cả 7 method;
// mock trong test phải dựng đủ; đổi chữ ký ExportCsv → mọi client phải build lại.
```

**Sửa** — chia theo nhu cầu của client (role interface):

```csharp
public interface IUserReader  { Task<User?> GetAsync(int id); Task<IReadOnlyList<User>> SearchAsync(string q); }
public interface IUserWriter  { Task CreateAsync(User u); Task DeleteAsync(int id); }
public interface IUserExporter { Task<byte[]> ExportCsvAsync(); }

// Một class vẫn có thể cài nhiều interface
public class UserService : IUserReader, IUserWriter, IUserExporter { /* ... */ }

builder.Services.AddScoped<UserService>();
builder.Services.AddScoped<IUserReader>(sp => sp.GetRequiredService<UserService>());
builder.Services.AddScoped<IUserWriter>(sp => sp.GetRequiredService<UserService>());
```

ISP và CQRS có cùng tinh thần: tách phía đọc và phía ghi. Trong BCL: `IEnumerable<T>` → `IReadOnlyCollection<T>` → `ICollection<T>` là ví dụ phân tầng theo nhu cầu.

### 1.5 DIP – Dependency Inversion Principle

Hai mệnh đề:

1. Module cấp cao (chính sách nghiệp vụ) **không** phụ thuộc module cấp thấp (chi tiết kỹ thuật). Cả hai phụ thuộc vào **abstraction**.
2. Abstraction không phụ thuộc chi tiết; chi tiết phụ thuộc abstraction.

"Inversion" nghĩa là: **interface thuộc về phía sử dụng** (tầng nghiệp vụ định nghĩa `IOrderRepository` theo nhu cầu của nó), còn tầng hạ tầng cài đặt interface đó. Hướng phụ thuộc trong source code bị **đảo ngược** so với hướng gọi lúc chạy.

**Vi phạm:**

```csharp
public class OrderService
{
    private readonly SqlOrderRepository _repo = new();   // phụ thuộc cụ thể, tự new
    private readonly SmtpClient _smtp = new("smtp.x.com");

    public void Place(Order o)
    {
        _repo.Insert(o);
        _smtp.Send("shop@x.com", o.Email, "Đặt hàng thành công", "...");
    }
}
// Không test được nếu không có SQL Server và SMTP thật; đổi sang SendGrid → sửa OrderService.
```

**Sửa:**

```csharp
// Tầng Application/Domain định nghĩa abstraction theo nhu cầu của nó
public interface IOrderRepository { Task AddAsync(Order o, CancellationToken ct); }
public interface IEmailSender { Task SendAsync(string to, string subject, string body, CancellationToken ct); }

public class OrderService(IOrderRepository repo, IEmailSender email)
{
    public async Task PlaceAsync(Order o, CancellationToken ct)
    {
        await repo.AddAsync(o, ct);
        await email.SendAsync(o.Email, "Đặt hàng thành công", "...", ct);
    }
}

// Tầng Infrastructure cài đặt
public class EfOrderRepository(ShopDbContext db) : IOrderRepository
{
    public async Task AddAsync(Order o, CancellationToken ct) { db.Orders.Add(o); await db.SaveChangesAsync(ct); }
}
public class SendGridEmailSender : IEmailSender { /* ... */ public Task SendAsync(string to, string s, string b, CancellationToken ct) => Task.CompletedTask; }
```

```
Trước:  OrderService ──► SqlOrderRepository           (cao phụ thuộc thấp)
Sau:    OrderService ──► IOrderRepository ◄── EfOrderRepository
        (Application)    (Application)        (Infrastructure)
```

### 1.6 Dependency Inversion vs Dependency Injection vs IoC container

Ba khái niệm hay bị dùng lẫn lộn — phân biệt rõ là điểm cộng lớn khi phỏng vấn.

| Khái niệm | Loại | Trả lời câu hỏi |
|---|---|---|
| **Inversion of Control (IoC)** | Nguyên lý rộng | Ai điều khiển luồng? Framework gọi code của bạn ("Don't call us, we'll call you") |
| **Dependency Inversion (DIP)** | Nguyên tắc thiết kế | Phụ thuộc **hướng** về đâu? Về abstraction, interface do tầng cấp cao sở hữu |
| **Dependency Injection (DI)** | Kỹ thuật/pattern | Dependency **đến từ đâu**? Được truyền vào từ bên ngoài thay vì tự `new` |
| **IoC/DI container** | Công cụ | Ai **tự động** tạo và nối dependency, quản lý lifetime? (`Microsoft.Extensions.DependencyInjection`, Autofac) |

Quan hệ: DI là một cách hiện thực IoC (về mặt tạo đối tượng); DI thường được dùng để đạt DIP; container chỉ là công cụ tự động hoá DI.

Chúng **độc lập** với nhau:

```csharp
// DI nhưng KHÔNG DIP: inject class cụ thể – vẫn là DI (truyền từ ngoài), nhưng phụ thuộc chi tiết
public class ReportService(SqlReportRepository repo) { }

// DIP + DI nhưng KHÔNG container ("Pure DI" / poor man's DI) – composition root tự new
var service = new OrderService(new EfOrderRepository(db), new SendGridEmailSender());

// DIP + DI + container
builder.Services.AddScoped<IOrderRepository, EfOrderRepository>();
builder.Services.AddSingleton<IEmailSender, SendGridEmailSender>();
builder.Services.AddScoped<OrderService>();
```

Các hình thức DI:

- **Constructor injection** — mặc định, dependency bắt buộc, rõ ràng, bất biến.
- **Method injection** — dependency chỉ cần cho một thao tác (`[FromServices]` trong minimal API, tham số của `Invoke` trong middleware).
- **Property injection** — dependency tuỳ chọn; container mặc định của .NET không hỗ trợ (Autofac có).

**Composition root**: một nơi duy nhất (thường `Program.cs`) nơi mọi dependency được nối với nhau. Code nghiệp vụ không biết container tồn tại.

::: danger Anti-pattern: Service Locator
```csharp
public class OrderService(IServiceProvider sp)
{
    public void Place(Order o)
    {
        var repo = sp.GetRequiredService<IOrderRepository>(); // dependency ẩn
    }
}
```
Dependency bị giấu khỏi constructor → không nhìn chữ ký mà biết class cần gì, lỗi thiếu đăng ký chỉ lộ lúc chạy, test khó. Ngoại lệ hợp lý: hạ tầng/framework (factory, middleware tạo scope, `IServiceScopeFactory` trong BackgroundService).
:::

Lifetime trong container .NET (ôn từ Tuần 2): **Transient** (mỗi lần resolve một instance), **Scoped** (một instance mỗi scope/request), **Singleton** (một instance cả app). Quy tắc: service không được phụ thuộc service có lifetime **ngắn hơn** nó (captive dependency). .NET 8 có thêm **keyed services** (`AddKeyedSingleton<IShippingStrategy, ExpressShipping>("express")` + `[FromKeyedServices("express")]`) — một cách khác để chọn strategy.

## 2. DRY, KISS, YAGNI, composition over inheritance

SOLID nói về cấu trúc class; bốn nguyên tắc dưới đây nói về **mức độ** — làm bao nhiêu là đủ. Chúng thường được dùng để "phanh" việc áp dụng SOLID và pattern quá đà.

### 2.1 DRY – Don't Repeat Yourself

Định nghĩa gốc (sách *The Pragmatic Programmer*): *"Mỗi mẩu **tri thức** phải có một biểu diễn duy nhất, rõ ràng, có thẩm quyền trong hệ thống."* Điểm then chốt: DRY nói về **tri thức** (quy tắc nghiệp vụ, công thức, cấu hình), **không** phải về những dòng code trông giống nhau.

**Vi phạm DRY thật** — cùng một quy tắc nằm ở nhiều nơi:

```csharp
// Controller A
if (order.Total >= 500_000m) shippingFee = 0;
// Background job B
var free = order.Total >= 500_000m;
// Email template C: "Miễn phí vận chuyển cho đơn từ 500.000đ"
// → Marketing đổi ngưỡng thành 300.000đ: phải tìm và sửa 3 chỗ, sót 1 chỗ là bug.
```

**Sửa** — tri thức đặt đúng một chỗ:

```csharp
public sealed class ShippingPolicy(IOptions<ShippingOptions> opt)
{
    public bool IsFreeShipping(decimal total) => total >= opt.Value.FreeShippingThreshold;
}
public sealed class ShippingOptions { public decimal FreeShippingThreshold { get; set; } = 500_000m; }
```

**DRY sai cách** — gộp hai thứ *trông giống* nhưng là hai tri thức khác nhau:

```csharp
// Hai validator giống nhau hôm nay...
bool IsValidCustomerName(string s) => s.Length is > 0 and <= 100;
bool IsValidProductName(string s)  => s.Length is > 0 and <= 100;
// ...gộp thành IsValidName(string) → tháng sau tên sản phẩm cho phép 200 ký tự,
// tên khách thì không → hàm chung mọc thêm cờ bool "isProduct" → coupling vô cớ.
```

Quy tắc thực tế: **trùng lặp ngẫu nhiên** (coincidental duplication) tốt hơn **abstraction sai**. Như Sandi Metz nói: *"duplication is far cheaper than the wrong abstraction"*. Kết hợp với **Rule of Three**: lần đầu viết thẳng, lần hai chấp nhận trùng, lần ba — khi đã thấy rõ phần chung thật sự — mới trừu tượng hoá.

Ở mức microservices, DRY càng phải cẩn thận: thư viện "Common/Shared" dùng chung chứa model nghiệp vụ khiến mọi service phải deploy cùng nhau khi thư viện đổi — đánh mất lợi ích độc lập. Chia sẻ hạ tầng (logging, auth) thì được; chia sẻ model domain thì nên tránh.

### 2.2 KISS – Keep It Simple, Stupid

Chọn giải pháp **đơn giản nhất đáp ứng được yêu cầu hiện tại**. "Đơn giản" là dễ hiểu cho người đọc tiếp theo, không phải ít dòng nhất.

```csharp
// Không KISS: "thông minh" nhưng khó đọc
var r = xs.Aggregate(new Dictionary<string, int>(), (d, x) => { d[x.Cat] = d.GetValueOrDefault(x.Cat) + x.Qty; return d; });

// KISS
var r2 = xs.GroupBy(x => x.Cat).ToDictionary(g => g.Key, g => g.Sum(x => x.Qty));
```

KISS ở mức kiến trúc: monolith trước microservices, một DB trước nhiều DB, cron job trước workflow engine, `IMemoryCache` trước Redis cluster — cho đến khi số liệu chứng minh cần hơn.

### 2.3 YAGNI – You Aren't Gonna Need It

Đừng xây tính năng/khả năng mở rộng cho **yêu cầu tưởng tượng**. Mỗi dòng code "phòng khi sau này" có chi phí ngay: phải viết, test, đọc, bảo trì — trong khi khả năng dùng đến thấp, và khi nhu cầu thật xuất hiện thì hình dạng thường khác dự đoán.

Dấu hiệu vi phạm YAGNI (over-engineering):

- **Interface cho mọi class** dù chỉ một cài đặt, không phải I/O, không cần thay trong test (`IStringHelper`, `IDateFormatter`).
- **Lớp trừu tượng xếp chồng**: Controller → Service → Manager → Repository → GenericRepository → DbContext, mỗi lớp chỉ chuyển tiếp lời gọi.
- **Strategy/Factory/plugin cho thứ chưa từng thay đổi** ("phòng khi đổi DB sang Mongo").
- Cấu hình hoá mọi thứ, đa ngôn ngữ, đa tenant khi chưa có khách hàng nào cần.

```csharp
// Over-engineered: 5 file để in một câu chào
public interface IGreetingStrategyFactory { IGreetingStrategy Create(GreetingType t); }
public interface IGreetingStrategy { string Greet(string name); }
public class FormalGreetingStrategy : IGreetingStrategy { public string Greet(string n) => $"Kính chào {n}"; }

// Đủ dùng
public static string Greet(string name, bool formal) => formal ? $"Kính chào {name}" : $"Chào {name}";
```

YAGNI **không** áp dụng cho những thứ đắt nếu làm sau: bảo mật, logging/observability cơ bản, khả năng test, ranh giới module rõ ràng, thiết kế schema dữ liệu (đổi sau rất tốn kém). Refactor rẻ khi có test tốt — đó là điều kiện để dám YAGNI.

| Tình huống | Có nên thêm abstraction? |
|---|---|
| Gửi email, gọi payment gateway, đọc file | Có – I/O, cần fake trong test |
| `DateTime.Now` | Có – dùng `TimeProvider` (.NET 8) |
| Quy tắc tính thuế thay đổi theo quốc gia | Có – điểm biến đổi thật |
| Hàm định dạng tiền nội bộ | Không – static method là đủ |
| "Có thể đổi SQL Server sang Mongo" | Thường không – hiếm xảy ra, abstraction sẽ rò rỉ |

### 2.4 Composition over inheritance

*Ưu tiên ghép các object có hành vi nhỏ (has-a) thay vì kế thừa (is-a) để tái sử dụng code.*

Vấn đề của kế thừa:

- **Coupling chặt nhất** có thể: lớp con phụ thuộc vào chi tiết cài đặt của lớp cha ("fragile base class" — sửa lớp cha làm vỡ lớp con).
- **Bùng nổ tổ hợp**: cần "báo cáo PDF có cache và có log" → `CachedLoggedPdfReport`… mỗi tổ hợp một class.
- Chỉ kế thừa được **một** lớp trong C#; quan hệ cố định lúc biên dịch, không đổi được lúc chạy.
- Dễ vi phạm LSP khi kế thừa chỉ để "lấy code".

**Kế thừa sai cách:**

```csharp
public class ReportBase
{
    protected virtual string Load() => "data";
    public virtual byte[] Export() => Encoding.UTF8.GetBytes(Load());
}
public class PdfReport : ReportBase { public override byte[] Export() => /* PDF */ base.Export(); }
public class CachedPdfReport : PdfReport { /* thêm cache */ }
public class LoggedCachedPdfReport : CachedPdfReport { /* thêm log */ }
public class ExcelReport : ReportBase { }
public class CachedExcelReport : ExcelReport { }   // lặp lại logic cache!
```

**Composition:**

```csharp
public interface IReportSource { Task<ReportData> LoadAsync(CancellationToken ct); }
public interface IReportFormatter { byte[] Format(ReportData data); }   // Pdf, Excel...

public sealed class ReportGenerator(IReportSource source, IReportFormatter formatter)
{
    public async Task<byte[]> GenerateAsync(CancellationToken ct)
        => formatter.Format(await source.LoadAsync(ct));
}

// Cache/log là decorator bọc IReportSource – dùng chung cho mọi định dạng
public sealed class CachedReportSource(IReportSource inner, HybridCache cache) : IReportSource
{
    public async Task<ReportData> LoadAsync(CancellationToken ct)
        => await cache.GetOrCreateAsync("report:data", async c => await inner.LoadAsync(c), cancellationToken: ct);
}

public record ReportData(IReadOnlyList<string> Rows);
```

Giờ "PDF + cache + log" là **ghép** ba thành phần, không phải một class mới; đổi định dạng lúc chạy được; test từng mảnh riêng.

Kế thừa **vẫn hợp lý** khi: quan hệ is-a thật và ổn định, lớp cha được thiết kế để mở rộng (template method có chủ đích, ví dụ `BackgroundService`, `ControllerBase`, `DbContext`), hoặc phân cấp kiểu đóng (`abstract record Shape` với các kiểu con `sealed`). Mặc định nên đánh dấu class là `sealed` — mở kế thừa là một quyết định thiết kế, không phải mặc định.

| | Kế thừa | Composition |
|---|---|---|
| Quan hệ | is-a, cố định lúc biên dịch | has-a, đổi được lúc chạy |
| Coupling | Rất chặt (biết chi tiết cha) | Lỏng (qua interface) |
| Tái sử dụng | Một chiều, một cha | Ghép tự do nhiều thành phần |
| Hợp khi | Framework base class, phân cấp đóng | Hầu hết logic nghiệp vụ |

## 3. Coupling & cohesion

### 3.1 Định nghĩa

- **Coupling** (độ kết dính giữa các module): mức độ một module **phụ thuộc** vào module khác. Coupling cao → sửa A buộc phải sửa B, không test A riêng được, không deploy A riêng được.
- **Cohesion** (độ gắn kết bên trong module): mức độ các phần **bên trong** một module cùng phục vụ một mục đích. Cohesion cao → những gì thay đổi cùng nhau nằm cùng nhau.

Mục tiêu kinh điển: **low coupling, high cohesion**. Hai khái niệm đi cùng nhau: gom đúng thứ liên quan vào một chỗ (cohesion cao) thì tự nhiên giao tiếp giữa các chỗ ít đi (coupling thấp).

```
Coupling cao, cohesion thấp           Coupling thấp, cohesion cao
┌─────┐   ┌─────┐   ┌─────┐           ┌───────────┐     ┌───────────┐
│Order│◄─►│Util │◄─►│Email│           │ Ordering  │     │ Billing   │
│ +tax│   │ +tax│   │ +tax│           │ Order     │────►│ Invoice   │
└──┬──┘   └──┬──┘   └──┬──┘           │ OrderLine │ API │ Tax       │
   └────►┌───▼──┐◄─────┘              │ Pricing   │ hẹp │ Payment   │
         │  DB  │ (mọi thứ đọc/ghi    └───────────┘     └───────────┘
         └──────┘  thẳng mọi bảng)
```

### 3.2 Các dạng coupling (từ xấu đến chấp nhận được)

| Dạng | Ví dụ | Mức độ |
|---|---|---|
| Content | Sửa field private qua reflection; module khác ghi thẳng bảng của bạn | Tệ nhất |
| Common / global | Biến static toàn cục, Singleton thủ công, shared database | Rất tệ |
| Control | Truyền cờ `bool` điều khiển luồng bên trong hàm khác | Trung bình |
| Stamp | Truyền cả object lớn khi chỉ cần 1–2 field | Nhẹ |
| Data | Chỉ truyền dữ liệu cần thiết qua tham số/interface | Tốt |
| Message | Giao tiếp qua message/event bất đồng bộ | Lỏng nhất |

Ngoài ra còn **temporal coupling** (phải gọi `Init()` trước `Run()`), **coupling theo thời gian chạy** (gọi HTTP đồng bộ: B chết thì A chết theo) — rất quan trọng trong microservices (Tuần 5).

Ví dụ control coupling và cách sửa:

```csharp
// Control coupling: caller điều khiển nội bộ bằng cờ
public byte[] Export(Report r, bool asPdf, bool includeCharts) { /* if/else lồng nhau */ return []; }

// Sửa: tách hành vi, caller chọn bằng type/strategy
public interface IReportExporter { byte[] Export(Report r); }
public sealed class PdfExporter(bool includeCharts) : IReportExporter { public byte[] Export(Report r) => []; }
public sealed class CsvExporter : IReportExporter { public byte[] Export(Report r) => []; }
public record Report(string Title);
```

### 3.3 Các dạng cohesion

| Dạng | Ví dụ | Mức độ |
|---|---|---|
| Coincidental | `Utils` chứa `FormatDate`, `SendEmail`, `HashPassword` | Tệ nhất |
| Logical | `ExportService` xử lý mọi kiểu export khác nhau bằng `switch` | Thấp |
| Temporal | `Startup` gom mọi thứ "chạy lúc khởi động" | Thấp |
| Sequential / communicational | Các bước xử lý cùng một dữ liệu | Khá |
| Functional | Mọi thứ phục vụ đúng một nhiệm vụ (`PriceCalculator`) | Tốt nhất |

Liên hệ: SRP thực chất là quy tắc về **cohesion**; DIP/ISP giảm **coupling**. Ở mức kiến trúc, **tổ chức code theo tính năng** (feature folder, vertical slice — Ngày 3) thường cho cohesion cao hơn tổ chức theo tầng kỹ thuật (`Controllers/`, `Services/`, `Repositories/`): một tính năng thay đổi chỉ chạm một thư mục.

### 3.4 Đo và cảm nhận coupling/cohesion trong .NET

- **Fan-in/fan-out**: class được bao nhiêu class khác dùng / dùng bao nhiêu class khác. Constructor 8+ dependency → fan-out cao → nghi ngờ thiếu cohesion.
- Visual Studio *Code Metrics*: "Class Coupling", "Maintainability Index".
- **Test là thước đo tốt nhất**: phải mock 6 thứ để test một method → coupling cao.
- **Architecture test** (thư viện NetArchTest, ArchUnitNET) để khoá ranh giới:

```csharp
// Kiểm tra Domain không phụ thuộc Infrastructure/EF Core (chạy trong xUnit)
[Fact]
public void Domain_khong_phu_thuoc_ha_tang()
{
    var result = NetArchTest.Rules.Types.InAssembly(typeof(Order).Assembly)
        .ShouldNot().HaveDependencyOnAny("Microsoft.EntityFrameworkCore", "MyShop.Infrastructure")
        .GetResult();
    Assert.True(result.IsSuccessful);
}
```

- **Change coupling** từ git: những file luôn bị sửa cùng nhau trong các commit nhưng nằm ở module khác nhau → ranh giới sai.

### 3.5 Kỹ thuật giảm coupling

1. Phụ thuộc **interface hẹp** do phía sử dụng định nghĩa (DIP + ISP).
2. **Ẩn thông tin**: `private`/`internal`, không lộ collection có thể sửa (`IReadOnlyList<T>`), không lộ entity EF ra API (dùng DTO).
3. **Truyền đúng dữ liệu cần** (data coupling) thay vì cả object.
4. **Event/message** khi bên gửi không cần biết ai xử lý.
5. Mỗi module **sở hữu dữ liệu riêng**, module khác chỉ truy cập qua API công khai — không JOIN chéo bảng của nhau.
6. Đừng quá tay: coupling bằng 0 là không thể; mục tiêu là coupling **có chủ đích, ổn định và hiển thị rõ** (trên constructor, trong project reference).

## Tự kiểm tra

<details class="qa"><summary>SRP là gì? "Một lý do để thay đổi" nghĩa là gì trong thực tế?</summary>

Một module chỉ chịu trách nhiệm trước một actor (nhóm bên liên quan) → chỉ có một nguồn yêu cầu thay đổi. Ví dụ class hoá đơn vừa tính thuế (Tài chính), vừa xuất PDF (Vận hành), vừa lưu DB (Kỹ thuật) có ba lý do thay đổi → tách thành calculator, renderer, repository và handler điều phối. SRP không có nghĩa "mỗi class một method"; nó là quy tắc về cohesion.

</details>

<details class="qa"><summary>Cho ví dụ vi phạm LSP trong .NET và cách nhận ra.</summary>

Override ném `NotSupportedException` (repository chỉ đọc cài `IRepository.Add`, `ReadOnlyCollection<T>` qua `ICollection<T>.Add`), Square kế thừa Rectangle làm hỏng giả định "set Width không đổi Height". Dấu hiệu: override rỗng/ném exception, caller phải kiểm tra kiểu cụ thể (`is`). Sửa: thiết kế phân cấp theo hành vi, tách interface đọc/ghi, ưu tiên composition.

</details>

<details class="qa"><summary>Phân biệt Dependency Inversion, Dependency Injection và IoC container.</summary>

DIP là nguyên tắc: module cấp cao và cấp thấp cùng phụ thuộc abstraction, interface do phía sử dụng sở hữu. DI là kỹ thuật: dependency được truyền vào (constructor/method) thay vì tự `new`. IoC container là công cụ tự động tạo, nối dependency và quản lý lifetime. Có thể DI mà không DIP (inject class cụ thể), hoặc DIP + DI mà không container (Pure DI ở composition root). Service Locator là anti-pattern vì giấu dependency.

</details>

<details class="qa"><summary>DRY có phải là "không bao giờ để hai đoạn code giống nhau"? Cho ví dụ DRY sai cách.</summary>

Không. DRY nói về **tri thức** (một quy tắc nghiệp vụ chỉ nằm một chỗ), không phải về text giống nhau. Gộp hai đoạn trông giống nhưng thay đổi vì lý do khác nhau (validate tên khách và tên sản phẩm; model dùng chung giữa các microservice qua thư viện Common) tạo coupling vô cớ, sau đó hàm chung mọc thêm cờ `bool`. "Trùng lặp rẻ hơn abstraction sai" — áp dụng Rule of Three.

</details>

<details class="qa"><summary>Vì sao nên ưu tiên composition over inheritance? Khi nào kế thừa vẫn hợp lý?</summary>

Kế thừa là coupling chặt nhất (lớp con phụ thuộc chi tiết lớp cha, fragile base class), cố định lúc biên dịch, gây bùng nổ tổ hợp (Cached + Logged + Pdf...), C# chỉ một lớp cha. Composition ghép các thành phần nhỏ qua interface (strategy, decorator), đổi được lúc chạy, test riêng từng phần. Kế thừa hợp lý khi is-a thật và ổn định, base class thiết kế để mở rộng (`BackgroundService`, `DbContext`, `ControllerBase`) hoặc phân cấp kiểu đóng; mặc định đánh dấu `sealed`.

</details>

<details class="qa"><summary>Coupling và cohesion là gì? Làm sao bạn nhận ra một codebase có coupling cao?</summary>

Coupling: mức phụ thuộc giữa các module; cohesion: mức các phần trong một module cùng phục vụ một mục đích; mục tiêu low coupling – high cohesion. Dấu hiệu coupling cao: sửa một tính năng phải chạm nhiều project, constructor nhiều dependency, test phải mock rất nhiều, module đọc/ghi thẳng bảng của nhau, thư viện Common chứa model domain, các file ở module khác nhau luôn bị sửa cùng commit. Giảm bằng interface hẹp, ẩn thông tin, sở hữu dữ liệu riêng, event, architecture test để giữ ranh giới.

</details>

## Nhớ nhanh

- **S** một actor/một lý do thay đổi; **O** thêm class mới thay vì sửa `switch` (ở điểm biến đổi thật); **L** kiểu con không bất ngờ; **I** interface nhỏ theo client; **D** phụ thuộc abstraction do tầng cao sở hữu.
- IoC (nguyên lý) ⊃ DI (kỹ thuật) — DIP (hướng phụ thuộc) — container (công cụ); tránh Service Locator.
- DRY = một tri thức một chỗ; trùng lặp ngẫu nhiên tốt hơn abstraction sai; Rule of Three.
- KISS: giải pháp đơn giản nhất dễ đọc nhất; YAGNI: không xây cho yêu cầu tưởng tượng (trừ bảo mật, observability, schema).
- Composition > inheritance: ghép qua interface, decorator; `sealed` mặc định.
- Low coupling, high cohesion; SRP ≈ cohesion, DIP/ISP ≈ giảm coupling.
- Tổ chức theo tính năng tăng cohesion; architecture test khoá ranh giới.

[← Về Tuần 4](/weeks/week-4)
