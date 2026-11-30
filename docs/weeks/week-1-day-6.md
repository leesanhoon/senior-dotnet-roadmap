# Tuần 1 · Ngày 6 – C# hiện đại & LINQ

::: info Hôm nay học gì
Bài này gom những tính năng ngôn ngữ mà bạn dùng hằng ngày nhưng thường chỉ hiểu "bề mặt": LINQ chạy lúc nào và chạy ở đâu (bộ nhớ hay database), pattern matching và nullable reference types, generics với constraint và variance, rồi đi xuống delegate, event, expression tree, reflection và source generator. Hiểu sâu những thứ này giúp bạn giải thích được vì sao EF Core dịch được lambda sang SQL, hay vì sao Native AOT cần source generator. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w1-16">LINQ deferred execution, <code>IEnumerable</code> vs <code>IQueryable</code></Task>

<Task id="w1-17">Pattern matching, nullable reference types, generics + constraints, covariance/contravariance</Task>

<Task id="w1-18">Delegate, <code>Func</code>/<code>Action</code>, event, expression tree, reflection & source generator</Task>

## 1. LINQ deferred execution, `IEnumerable` vs `IQueryable`

### 1.1. Deferred execution (thực thi trì hoãn)

Phần lớn toán tử LINQ (`Where`, `Select`, `OrderBy`, `Skip`, `Take`…) **không chạy ngay**. Chúng chỉ xây một "công thức" (pipeline của các iterator). Dữ liệu chỉ thực sự được xử lý khi bạn **duyệt** (enumerate): `foreach`, `ToList()`, `ToArray()`, `Count()`, `First()`, `Sum()`…

```csharp
var numbers = new List<int> { 1, 2, 3 };
var query = numbers.Where(n =>
{
    Console.WriteLine($"Kiểm tra {n}");
    return n > 1;
});                                   // chưa in gì cả

numbers.Add(4);                       // thêm sau khi "tạo" query
foreach (var n in query) Console.WriteLine($"→ {n}");
// Kiểm tra 1, Kiểm tra 2, → 2, Kiểm tra 3, → 3, Kiểm tra 4, → 4
// Query thấy cả phần tử 4 vì chỉ chạy lúc foreach
```

Bên trong, `Where` là một iterator dùng `yield return` (compiler sinh state machine tương tự async). Mỗi phần tử "chảy" qua cả pipeline từng cái một (*streaming*), không tạo danh sách trung gian.

| Nhóm | Ví dụ | Khi nào chạy |
|---|---|---|
| Deferred, streaming | `Where`, `Select`, `Take` | Khi duyệt, từng phần tử |
| Deferred, non-streaming | `OrderBy`, `GroupBy`, `Reverse` | Khi duyệt, phải đọc hết nguồn trước |
| Immediate | `ToList`, `Count`, `First`, `Sum`, `Any` | Ngay lập tức |

### 1.2. Bẫy: multiple enumeration

```csharp
IEnumerable<Order> pending = orders.Where(o => o.Status == "Pending"); // deferred

if (pending.Any())                       // duyệt lần 1
{
    Console.WriteLine(pending.Count());  // duyệt lần 2
    foreach (var o in pending) { }       // duyệt lần 3
}
// Với List trong RAM: tốn CPU gấp 3. Với IQueryable (EF Core): 3 câu SQL!
// Với nguồn chỉ đọc được 1 lần (stream, generator ngẫu nhiên): kết quả sai.

// SỬA: materialize một lần
var pendingList = orders.Where(o => o.Status == "Pending").ToList();
```

Một bẫy khác: closure capture biến thay đổi sau khi tạo query:

```csharp
int minAmount = 100;
var big = orders.Where(o => o.Amount > minAmount);
minAmount = 1000;                     // query dùng 1000, không phải 100!
var result = big.ToList();
```

### 1.3. `IEnumerable<T>` vs `IQueryable<T>`

| | `IEnumerable<T>` | `IQueryable<T>` |
|---|---|---|
| Nhận vào | Delegate `Func<T,bool>` | `Expression<Func<T,bool>>` |
| Chạy ở đâu | Trong bộ nhớ (LINQ to Objects) | Provider dịch (SQL, OData…) |
| Namespace extension | `Enumerable` | `Queryable` |
| Ví dụ nguồn | `List`, mảng | `DbSet` của EF Core |

`IQueryable<T>` kế thừa `IEnumerable<T>`, nhưng extension method của `Queryable` nhận **expression tree** (cây biểu thức mô tả code dưới dạng dữ liệu) thay vì delegate. Provider (EF Core) duyệt cây đó để sinh SQL.

```csharp
// EF Core: toàn bộ được dịch thành 1 câu SQL có WHERE, ORDER BY, OFFSET/FETCH
var page = await db.Orders
    .Where(o => o.CustomerId == customerId && o.Amount > 100)
    .OrderByDescending(o => o.CreatedAt)
    .Select(o => new OrderDto(o.Id, o.Amount))   // chỉ SELECT 2 cột
    .Skip(20).Take(20)
    .ToListAsync(ct);

// SAI: chuyển sang IEnumerable quá sớm → kéo CẢ BẢNG về RAM rồi mới lọc
IEnumerable<Order> all = db.Orders;              // ngầm "hạ cấp" thành IEnumerable
var bad = all.Where(o => o.Amount > 100).ToList(); // SELECT * FROM Orders, lọc trong RAM

// Bẫy tương tự: AsEnumerable()/ToList() trước Where, hoặc repository trả IEnumerable
```

Câu hỏi thiết kế hay gặp: **repository nên trả `IQueryable` hay không?** Trả `IQueryable` linh hoạt nhưng rò rỉ chi tiết persistence ra ngoài (caller có thể viết query không dịch được, N+1, khó kiểm soát). Nhiều team chọn trả `Task<List<T>>`/DTO cụ thể hoặc dùng Specification pattern. Không có đáp án tuyệt đối — nêu được đánh đổi là đủ điểm.

::: warning EF Core không dịch được
Nếu lambda gọi method C# tuỳ ý (ví dụ `o => MyHelper.IsVip(o)`), EF Core không dịch được sang SQL và ném `InvalidOperationException` ("could not be translated"). Từ EF Core 3.0 không còn tự chuyển sang lọc trong bộ nhớ (client evaluation) ở mệnh đề Where nữa.
:::

## 2. Pattern matching, nullable reference types, generics + constraints, variance

### 2.1. Pattern matching

Từ C# 7 đến C# 11, pattern matching đã thành công cụ biểu đạt điều kiện rất mạnh.

```csharp
public abstract record Shape;
public record Circle(double Radius) : Shape;
public record Rectangle(double W, double H) : Shape;
public record Triangle(double A, double B, double C) : Shape;

static double Area(Shape s) => s switch
{
    Circle { Radius: <= 0 }        => throw new ArgumentException("Bán kính phải > 0"), // property pattern + relational
    Circle c                       => Math.PI * c.Radius * c.Radius,                    // type pattern
    Rectangle(var w, var h) when w == h => w * w,                                      // positional + guard
    Rectangle(var w, var h)        => w * h,
    Triangle(var a, var b, var c)  => Heron(a, b, c),
    null                           => throw new ArgumentNullException(nameof(s)),
    _                              => throw new NotSupportedException()                 // discard
};
static double Heron(double a, double b, double c)
{
    var p = (a + b + c) / 2;
    return Math.Sqrt(p * (p - a) * (p - b) * (p - c));
}

// Logical patterns (C# 9): and, or, not
static string Classify(int age) => age switch
{
    < 0 => "không hợp lệ",
    >= 0 and < 18 => "vị thành niên",
    >= 18 and < 60 => "người lớn",
    _ => "cao tuổi"
};

// is not null — cách kiểm tra null không bị ảnh hưởng bởi toán tử == bị overload
if (customer is not null && customer is { Address.City: "Hà Nội" }) // extended property pattern (C# 10)
    Console.WriteLine("Khách Hà Nội");

// List pattern (C# 11)
int[] arr = { 1, 2, 3, 4 };
if (arr is [1, .., var last]) Console.WriteLine($"Bắt đầu bằng 1, kết thúc bằng {last}");
```

Lợi ích: compiler cảnh báo khi switch expression **không bao phủ hết** trường hợp, code khai báo rõ ràng hơn chuỗi `if/else` + cast.

### 2.2. Nullable reference types (NRT)

Từ C# 8, bật `<Nullable>enable</Nullable>` (mặc định trong template .NET 6+): kiểu tham chiếu **mặc định là không null**; muốn cho phép null phải ghi `string?`. Compiler phân tích luồng (flow analysis) và **cảnh báo** khi có thể dereference null.

```csharp
public class Customer
{
    public required string Name { get; init; }   // required (C# 11): bắt buộc gán khi khởi tạo
    public string? Phone { get; set; }           // có thể null
}

static int PhoneLength(Customer c)
{
    // return c.Phone.Length;      // cảnh báo CS8602: có thể null
    if (c.Phone is null) return 0;
    return c.Phone.Length;         // OK: compiler biết đã kiểm tra
}

static string Normalize(string? input) => input?.Trim() ?? "";  // ?. và ??

// Attribute hỗ trợ phân tích luồng
static bool TryFind(int id, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out Customer? c)
{
    c = id == 1 ? new Customer { Name = "Hoon" } : null;
    return c is not null;
}
```

Điều quan trọng cần nói khi phỏng vấn: NRT là **phân tích tĩnh lúc biên dịch**, không thay đổi runtime — `string` và `string?` cùng là một kiểu lúc chạy, dữ liệu từ JSON/DB vẫn có thể null. Toán tử `!` (null-forgiving) chỉ tắt cảnh báo, không kiểm tra gì. Nên bật `<WarningsAsErrors>nullable</WarningsAsErrors>` ở dự án mới.

### 2.3. Generics và constraints

Generics cho phép viết code mạnh kiểu tái sử dụng mà không boxing (Ngày 1). **Constraint** giới hạn kiểu được truyền vào, đổi lại cho phép dùng thành viên của kiểu đó.

| Constraint | Ý nghĩa |
|---|---|
| `where T : class` / `class?` | Reference type |
| `where T : struct` | Value type không nullable |
| `where T : notnull` | Không null (class hoặc struct) |
| `where T : unmanaged` | Struct không chứa reference |
| `where T : new()` | Có constructor không tham số |
| `where T : BaseClass, IFoo` | Kế thừa / implement |
| `where T : allows ref struct` | (C# 13) Cho phép ref struct |

```csharp
public interface IEntity { int Id { get; } }

public class InMemoryRepository<T> where T : class, IEntity
{
    private readonly Dictionary<int, T> _items = new();
    public void Add(T item) => _items[item.Id] = item;   // dùng được .Id nhờ constraint IEntity
    public T? Get(int id) => _items.GetValueOrDefault(id);
}

// Generic math (C# 11 / .NET 7): static abstract member trong interface
static T Sum<T>(IEnumerable<T> values) where T : System.Numerics.INumber<T>
{
    T total = T.Zero;
    foreach (var v in values) total += v;
    return total;
}
Console.WriteLine(Sum(new[] { 1, 2, 3 }));       // 6
Console.WriteLine(Sum(new[] { 1.5m, 2.5m }));    // 4.0
```

### 2.4. Covariance và contravariance

Variance trả lời: nếu `Cat : Animal`, thì `IEnumerable<Cat>` có dùng được ở chỗ cần `IEnumerable<Animal>` không?

- **Covariance (`out T`)**: cho phép kiểu "hẹp hơn" thay cho "rộng hơn". `T` chỉ xuất hiện ở vị trí **trả ra**. Ví dụ `IEnumerable<out T>`, `IReadOnlyList<out T>`, `Func<out TResult>`.
- **Contravariance (`in T`)**: chiều ngược lại. `T` chỉ ở vị trí **nhận vào**. Ví dụ `Action<in T>`, `IComparer<in T>`, `IEqualityComparer<in T>`.
- **Invariance**: `List<T>`, `IList<T>` — T vừa vào vừa ra nên không được biến đổi.

```csharp
class Animal { public string Name = ""; }
class Cat : Animal { }

IEnumerable<Cat> cats = new List<Cat> { new() { Name = "Mun" } };
IEnumerable<Animal> animals = cats;          // OK: covariance — chỉ đọc ra Animal, an toàn

Action<Animal> feedAnimal = a => Console.WriteLine($"Cho {a.Name} ăn");
Action<Cat> feedCat = feedAnimal;            // OK: contravariance — hàm nhận Animal thì nhận Cat được

// List<Animal> list = new List<Cat>();      // LỖI: nếu được, ta có thể list.Add(new Dog()) vào list mèo

// Tự định nghĩa
public interface IProducer<out T> { T Produce(); }
public interface IConsumer<in T> { void Consume(T item); }
```

Variance chỉ áp dụng cho **interface và delegate** generic, và chỉ với **reference type** (`IEnumerable<int>` không thành `IEnumerable<object>` được vì cần boxing). Mảng trong .NET có covariance "lỗi thiết kế": `object[] arr = new string[1]; arr[0] = 1;` biên dịch được nhưng ném `ArrayTypeMismatchException` lúc chạy.

## 3. Delegate, `Func`/`Action`, event, expression tree, reflection & source generator

### 3.1. Delegate

Delegate là **kiểu tham chiếu đại diện cho một method** có chữ ký xác định — "con trỏ hàm an toàn kiểu". Bên trong, delegate giữ target object (với instance method) + method, và có thể là **multicast** (chứa danh sách nhiều method).

```csharp
public delegate decimal DiscountRule(decimal amount);  // khai báo kiểu delegate

DiscountRule vip = a => a * 0.9m;
DiscountRule holiday = a => a - 50;
Console.WriteLine(vip(1000));       // 900

// Multicast: gọi lần lượt; với delegate có giá trị trả về, chỉ lấy kết quả CUỐI
Action log = () => Console.WriteLine("A");
log += () => Console.WriteLine("B");
log();                              // A, B
```

### 3.2. `Func` và `Action`

Thay vì tự khai báo delegate, dùng kiểu có sẵn:

| Kiểu | Chữ ký | Ví dụ |
|---|---|---|
| `Action` | không tham số, void | `Action a = () => ...` |
| `Action<T1..T16>` | có tham số, void | `Action<string>` |
| `Func<TResult>` | trả về TResult | `Func<int>` |
| `Func<T1..T16,TResult>` | tham số + trả về | `Func<int,bool>` |
| `Predicate<T>` | trả bool | dùng trong `List.Find` |

```csharp
// Higher-order function: nhận hàm làm tham số
static async Task<T> RetryAsync<T>(Func<Task<T>> action, int maxAttempts = 3)
{
    for (int attempt = 1; ; attempt++)
    {
        try { return await action(); }
        catch when (attempt < maxAttempts)          // exception filter
        {
            await Task.Delay(TimeSpan.FromMilliseconds(200 * attempt));
        }
    }
}
var html = await RetryAsync(() => http.GetStringAsync("https://example.com"));
```

Lưu ý hiệu năng: lambda capture biến → cấp phát closure mỗi lần (Ngày 2); lambda không capture được compiler cache thành static → không cấp phát.

### 3.3. Event

`event` là delegate được **bọc quyền truy cập**: bên ngoài chỉ được `+=` / `-=`, chỉ class khai báo mới được gọi (raise) hoặc gán đè. Không có `event`, bất kỳ ai cũng có thể `OnChanged = null` xoá hết subscriber hoặc tự gọi.

```csharp
public class OrderService
{
    public event EventHandler<OrderPlacedEventArgs>? OrderPlaced;  // quy ước: EventHandler<TEventArgs>

    public void Place(int orderId)
    {
        // ... lưu đơn ...
        OrderPlaced?.Invoke(this, new OrderPlacedEventArgs(orderId)); // ?. an toàn khi chưa ai đăng ký
    }
}
public class OrderPlacedEventArgs(int orderId) : EventArgs { public int OrderId { get; } = orderId; }

var svc = new OrderService();
svc.OrderPlaced += (s, e) => Console.WriteLine($"Gửi email cho đơn {e.OrderId}");
svc.Place(42);
```

Nhớ: subscriber phải `-=` khi hết vòng đời (memory leak – Ngày 2). Exception trong một handler sẽ chặn các handler sau. Trong ứng dụng server, event in-process thường được thay bằng mediator (MediatR notification, Tuần 4) hoặc message bus.

### 3.4. Expression tree

`Expression<Func<T,bool>>` trông giống lambda, nhưng compiler **không biên dịch thành IL để chạy** mà sinh code tạo **cấu trúc dữ liệu cây** mô tả biểu thức. Đó là cách EF Core "đọc" được lambda của bạn để dịch sang SQL.

```csharp
using System.Linq.Expressions;

Func<int, bool> func = x => x > 5;                    // delegate: chỉ chạy được
Expression<Func<int, bool>> expr = x => x > 5;        // cây: đọc được, phân tích được

Console.WriteLine(expr.Body);                         // (x > 5)
var body = (BinaryExpression)expr.Body;
Console.WriteLine(body.NodeType);                     // GreaterThan
Console.WriteLine(body.Left);                         // x
Console.WriteLine(body.Right);                        // 5

Func<int, bool> compiled = expr.Compile();            // biên dịch cây thành delegate (tốn kém, nên cache)
Console.WriteLine(compiled(10));                      // True

// Tự xây cây động: điều kiện lọc theo tên property truyền vào lúc chạy
static Expression<Func<T, bool>> PropertyEquals<T>(string propName, object value)
{
    var param = Expression.Parameter(typeof(T), "e");                // e
    var prop = Expression.Property(param, propName);                 // e.Status
    var constant = Expression.Constant(value, prop.Type);            // "Paid"
    var equal = Expression.Equal(prop, constant);                    // e.Status == "Paid"
    return Expression.Lambda<Func<T, bool>>(equal, param);           // e => e.Status == "Paid"
}
// db.Orders.Where(PropertyEquals<Order>("Status", "Paid")) → EF dịch được sang SQL
```

Ứng dụng: ORM, filter động từ UI, AutoMapper projection, mocking (Moq `Setup(x => x.Get(1))`).

### 3.5. Reflection

Reflection đọc **metadata** lúc chạy: liệt kê kiểu, property, method, attribute; tạo instance, gọi method theo tên.

```csharp
using System.Reflection;

var type = typeof(Customer);
foreach (PropertyInfo p in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
    Console.WriteLine($"{p.Name}: {p.PropertyType.Name}");

object obj = Activator.CreateInstance(type)!;                 // tạo instance động
type.GetProperty("Phone")!.SetValue(obj, "0909");            // gán property theo tên
var attrs = type.GetCustomAttributes(inherit: true);          // đọc attribute
```

Ai dùng: DI container, serializer, ORM, model binding, test framework, plugin. Nhược điểm:

- **Chậm** (lookup metadata, kiểm tra quyền, boxing tham số) — cache `PropertyInfo`/`MethodInfo`, hoặc compile thành delegate.
- Mất an toàn kiểu, lỗi chỉ lộ lúc chạy, refactor đổi tên không bắt được.
- **Không tương thích trimming/Native AOT** (code bị cắt vì không ai tham chiếu tĩnh).

### 3.6. Source generator

Source generator (Roslyn, .NET 5+; nên dùng *incremental generator* `IIncrementalGenerator`) là plugin chạy **trong lúc biên dịch**, đọc code của bạn và **sinh thêm file C#** vào compilation. Thay vì reflection lúc chạy → code được sinh sẵn lúc build: nhanh, AOT-friendly, lỗi bắt sớm, xem được code sinh ra.

Các source generator có sẵn trong .NET bạn nên biết:

```csharp
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

// 1) System.Text.Json: sinh code serialize, không reflection → bắt buộc với Native AOT
[JsonSerializable(typeof(Customer))]
public partial class AppJsonContext : JsonSerializerContext { }
// dùng: JsonSerializer.Serialize(customer, AppJsonContext.Default.Customer);

// 2) Regex: sinh code so khớp lúc build thay vì parse pattern lúc chạy
public static partial class Validators
{
    [GeneratedRegex(@"^\d{10}$")]
    public static partial Regex PhoneRegex();
}

// 3) Logging: sinh code log hiệu năng cao, không boxing, kiểm tra IsEnabled sẵn
public static partial class Log
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Đơn {OrderId} đã thanh toán {Amount}")]
    public static partial void OrderPaid(ILogger logger, int orderId, decimal amount);
}
```

Từ khoá `partial` là "chỗ cắm": bạn khai báo chữ ký, generator viết phần thân. Ngoài ra còn có configuration binding generator, `[LibraryImport]` cho P/Invoke, và thư viện cộng đồng như Mapperly (mapping), Mediator.

| Kỹ thuật | Lúc nào | Tốc độ | AOT |
|---|---|---|---|
| Reflection | Runtime | Chậm | Kém |
| Expression tree `Compile()` | Runtime | Nhanh sau compile | Hạn chế |
| Source generator | Build time | Nhanh nhất | Tốt |

## Tự kiểm tra

<details class="qa"><summary>Deferred execution là gì? Nêu 2 bẫy hay gặp.</summary>

Toán tử LINQ như `Where`/`Select` chỉ xây pipeline, chỉ chạy khi duyệt (`foreach`, `ToList`, `Count`…). Bẫy: (1) multiple enumeration — duyệt nhiều lần chạy lại nhiều lần, với EF là nhiều câu SQL; (2) closure capture biến bị đổi sau khi tạo query nên kết quả khác mong đợi; ngoài ra nguồn dữ liệu bị sửa giữa chừng. Sửa: materialize một lần bằng `ToList()` khi cần dùng lại.

</details>

<details class="qa"><summary>Khác biệt cốt lõi giữa <code>IEnumerable</code> và <code>IQueryable</code>?</summary>

`IEnumerable<T>` dùng extension của `Enumerable` nhận delegate, chạy trong bộ nhớ. `IQueryable<T>` dùng extension của `Queryable` nhận expression tree, provider dịch sang ngôn ngữ khác (SQL). Lỗi nghiêm trọng: chuyển sang IEnumerable quá sớm (AsEnumerable, ToList, kiểu trả về repository) khiến lọc/phân trang diễn ra trong RAM sau khi kéo cả bảng.

</details>

<details class="qa"><summary>Nullable reference types có ngăn được <code>NullReferenceException</code> lúc chạy không?</summary>

Không hoàn toàn. NRT chỉ là phân tích tĩnh lúc biên dịch, sinh cảnh báo; runtime không phân biệt `string` và `string?`. Dữ liệu từ JSON, DB, reflection, hoặc code dùng `!` vẫn có thể null. Vẫn cần validate ở biên (API input), `ArgumentNullException.ThrowIfNull`, và bật warnings-as-errors để tận dụng.

</details>

<details class="qa"><summary>Giải thích covariance và contravariance kèm ví dụ trong BCL.</summary>

Covariance (`out T`): `IEnumerable<Cat>` dùng được làm `IEnumerable<Animal>` vì T chỉ được trả ra. Contravariance (`in T`): `Action<Animal>` dùng được làm `Action<Cat>` vì T chỉ được nhận vào. `List<T>` invariant vì T vừa vào vừa ra. Chỉ áp dụng cho interface/delegate generic với reference type. Mảng có covariance không an toàn (`ArrayTypeMismatchException`).

</details>

<details class="qa"><summary>Expression tree khác delegate thế nào và vì sao EF Core cần nó?</summary>

Delegate là code đã biên dịch, chỉ chạy được. Expression tree là cấu trúc dữ liệu mô tả code, có thể duyệt, phân tích, biến đổi, hoặc `Compile()` thành delegate. EF Core duyệt cây của `Where(o => o.Amount > 100)` để sinh `WHERE Amount > 100` — với delegate thì không thể biết bên trong lambda làm gì.

</details>

<details class="qa"><summary>Vì sao .NET hiện đại chuyển từ reflection sang source generator?</summary>

Reflection chạy lúc runtime: chậm, lỗi lộ muộn, không thân thiện trimming/Native AOT. Source generator sinh code lúc build: nhanh như code viết tay, lỗi bắt khi biên dịch, AOT-safe, debug được code sinh. Ví dụ: `JsonSerializerContext`, `[GeneratedRegex]`, `[LoggerMessage]`, configuration binding, `[LibraryImport]`.

</details>

## Nhớ nhanh

- LINQ deferred: chỉ chạy khi duyệt; tránh multiple enumeration, materialize một lần.
- `IEnumerable` = delegate + bộ nhớ; `IQueryable` = expression tree + provider (SQL). Đừng hạ cấp sớm.
- Switch expression + property/relational/logical/list pattern; compiler cảnh báo thiếu trường hợp.
- NRT là phân tích tĩnh; `!` chỉ tắt cảnh báo; vẫn validate ở biên.
- Constraint mở khoá thành viên; generic math với `INumber<T>`.
- `out T` covariance (trả ra), `in T` contravariance (nhận vào); chỉ interface/delegate, reference type.
- `event` = delegate có kiểm soát truy cập; nhớ `-=`.
- Expression tree cho ORM/filter động; reflection chậm và không AOT; source generator là hướng hiện đại.

[← Về Tuần 1](/weeks/week-1)
