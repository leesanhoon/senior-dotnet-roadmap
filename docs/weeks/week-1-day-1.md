# Tuần 1 · Ngày 1 – CLR & kiểu dữ liệu

::: info Hôm nay học gì
Bài này trả lời câu hỏi nền tảng nhất: code C# của bạn thực sự chạy như thế nào, và dữ liệu nằm ở đâu trong bộ nhớ. Senior bị hỏi về JIT, Native AOT, boxing hay `ref struct` vì những thứ này quyết định hiệu năng, thời gian khởi động và cách bạn thiết kế kiểu dữ liệu. Thời lượng ước tính: 75–90 phút.
:::

## Checklist hôm nay

<Task id="w1-1">Đọc: CLR, JIT, IL, Tiered compilation, ReadyToRun/Native AOT</Task>

<Task id="w1-2">Phân biệt value type vs reference type, stack vs heap, boxing/unboxing</Task>

<Task id="w1-3">Ôn <code>struct</code>, <code>record</code>, <code>record struct</code>, <code>readonly struct</code>, <code>ref struct</code></Task>

## 1. CLR, IL, JIT, Tiered compilation, ReadyToRun & Native AOT

### 1.1. Từ file `.cs` đến mã máy

Khi bạn chạy `dotnet build`, compiler C# (Roslyn) **không** sinh ra mã máy x64/ARM. Nó sinh ra **IL** (Intermediate Language, còn gọi CIL/MSIL) — một tập lệnh trung gian dạng stack-based, độc lập CPU — cùng với **metadata** (mô tả kiểu, method, field, attribute). IL + metadata được đóng gói trong file `.dll` (gọi là *assembly*).

Lúc chạy, **CLR** (Common Language Runtime — runtime của .NET, cài đặt cụ thể hiện nay là CoreCLR) nạp assembly, kiểm tra kiểu, và dùng **JIT** (Just-In-Time compiler, tên là RyuJIT) dịch IL của từng method sang mã máy **ngay lần đầu method đó được gọi**.

```
 Program.cs ──Roslyn──▶ App.dll (IL + metadata)
                               │
                       dotnet App.dll
                               ▼
         ┌───────────────── CLR ──────────────────┐
         │ Type loader → JIT (RyuJIT) → mã máy    │
         │ GC  · Exception handling · Thread pool │
         │ Type safety · Interop (P/Invoke)       │
         └─────────────────────────────────────────┘
```

CLR cung cấp các dịch vụ mà bạn dùng mỗi ngày mà không để ý:

| Dịch vụ | Ý nghĩa |
|---|---|
| Garbage Collector | Tự thu hồi bộ nhớ managed |
| Type safety | Không ép kiểu sai, không đọc ngoài mảng |
| Exception handling | Cơ chế try/catch/finally thống nhất |
| Thread pool | Quản lý thread dùng chung |
| Interop | Gọi code native (P/Invoke, COM) |

Bạn có thể xem IL bằng công cụ như ILSpy hoặc trang sharplab.io. Ví dụ method đơn giản:

```csharp
// C#
static int Add(int a, int b) => a + b;

// IL tương ứng (rút gọn):
// ldarg.0   // đẩy a lên evaluation stack
// ldarg.1   // đẩy b lên evaluation stack
// add       // lấy 2 giá trị, cộng, đẩy kết quả
// ret       // trả về
```

### 1.2. Vì sao lại cần IL + JIT thay vì biên dịch thẳng ra mã máy?

- **Đa nền tảng**: cùng một `.dll` chạy trên Windows/Linux/macOS, x64/ARM64.
- **Tối ưu theo máy thật**: JIT biết CPU đang chạy hỗ trợ AVX2/AVX-512 hay không và sinh lệnh phù hợp.
- **Tối ưu theo dữ liệu thật**: với Dynamic PGO (bật mặc định từ .NET 8), JIT quan sát hành vi lúc chạy (nhánh nào hay đi, kiểu cụ thể nào hay được gọi qua interface) rồi biên dịch lại tốt hơn — điều mà compiler tĩnh không làm được.

Cái giá: **thời gian khởi động** (phải JIT nhiều method lúc đầu) và **bộ nhớ** cho JIT.

### 1.3. Tiered compilation

Nếu JIT tối ưu tối đa ngay lần đầu, khởi động sẽ rất chậm. Nếu JIT nhanh nhưng không tối ưu, code chạy lâu dài sẽ chậm. **Tiered compilation** (mặc định từ .NET Core 3.0) giải quyết bằng cách biên dịch nhiều tầng:

```
 Lần gọi đầu ──▶ Tier 0 (JIT nhanh, gần như không tối ưu)
                     │  method được gọi ≥ 30 lần
                     │  (+ có thể qua tầng instrumented để thu PGO)
                     ▼
                 Tier 1 (JIT tối ưu đầy đủ, dùng dữ liệu PGO)
```

- **Tier 0**: biên dịch rất nhanh, giúp app khởi động nhanh.
- **Tier 1**: method "nóng" (gọi nhiều) được biên dịch lại ở nền với tối ưu đầy đủ: inline, loại bỏ bounds check, devirtualization…
- **OSR** (On-Stack Replacement): method có vòng lặp dài chạy ở Tier 0 có thể được "nhảy" sang bản tối ưu ngay giữa vòng lặp, không phải chờ lần gọi sau.

Cấu hình trong `.csproj`:

```xml
<PropertyGroup>
  <!-- Tắt hẳn tiered: mọi method JIT tối ưu ngay (khởi động chậm hơn) -->
  <TieredCompilation>false</TieredCompilation>
  <!-- Hoặc: bỏ qua Tier 0 cho method có vòng lặp -->
  <TieredCompilationQuickJitForLoops>true</TieredCompilationQuickJitForLoops>
  <!-- Dynamic PGO (mặc định bật từ .NET 8) -->
  <TieredPGO>true</TieredPGO>
</PropertyGroup>
```

::: tip Liên hệ benchmark
Đây là lý do BenchmarkDotNet luôn có giai đoạn *warmup*: đo khi method còn ở Tier 0 sẽ cho kết quả sai lệch.
:::

### 1.4. ReadyToRun (R2R)

**ReadyToRun** là biên dịch trước (AOT một phần): lúc publish, mã máy được sinh sẵn và nhúng vào `.dll` **cùng với IL**. Khi chạy, CLR dùng ngay mã máy có sẵn → khởi động nhanh hơn. Mã R2R chất lượng tương đương Tier 0+ (không tối ưu tối đa vì phải tương thích nhiều CPU), nên method nóng **vẫn được JIT lại lên Tier 1**.

```bash
dotnet publish -c Release -r linux-x64 -p:PublishReadyToRun=true
```

Đánh đổi: file to hơn (chứa cả IL lẫn mã máy), phải publish theo RID (runtime identifier) cụ thể.

### 1.5. Native AOT

**Native AOT** (ổn định từ .NET 7, hỗ trợ ASP.NET Core Minimal API từ .NET 8) biên dịch **toàn bộ** app thành một file thực thi native, **không có JIT** lúc chạy, không cần cài .NET runtime.

```bash
dotnet publish -c Release -r linux-x64 -p:PublishAot=true
```

Lợi ích: khởi động cực nhanh (vài chục ms), bộ nhớ thấp, file nhỏ — rất hợp serverless, container scale-to-zero, CLI tool.

Hạn chế (hay bị hỏi):

- **Không sinh code lúc chạy**: không `Reflection.Emit`, không nạp assembly động.
- **Trimming**: code không được tham chiếu tĩnh sẽ bị cắt → reflection dựa trên tên kiểu dễ vỡ. Phải dùng **source generator** (ví dụ `System.Text.Json` source generation, `JsonSerializerContext`).
- Một số thư viện chưa tương thích (EF Core hỗ trợ AOT còn hạn chế, MVC controllers chưa hỗ trợ — dùng Minimal API).
- Không có Dynamic PGO → throughput đỉnh có thể thấp hơn JIT.

### 1.6. So sánh nhanh

| Cách | Khởi động | Throughput đỉnh | Hạn chế |
|---|---|---|---|
| JIT (mặc định) | Chậm nhất | Cao nhất (PGO) | Cần runtime |
| ReadyToRun | Nhanh hơn | Cao (vẫn JIT lại) | File to |
| Native AOT | Rất nhanh | Khá cao | Không reflection động |

::: warning Bẫy phỏng vấn
"Native AOT luôn nhanh hơn JIT?" — **Sai**. AOT thắng về khởi động và bộ nhớ; với service chạy lâu, JIT + Dynamic PGO thường đạt throughput bằng hoặc cao hơn.
:::

## 2. Value type vs reference type, stack vs heap, boxing/unboxing

### 2.1. Định nghĩa đúng

- **Value type**: biến *chứa trực tiếp dữ liệu*. Gán = sao chép toàn bộ giá trị. Gồm: `int`, `double`, `bool`, `char`, `decimal`, `DateTime`, `Guid`, `enum`, mọi `struct`, tuple `(int, string)` (là `ValueTuple`).
- **Reference type**: biến *chứa tham chiếu* (giống con trỏ được quản lý) tới object trên **managed heap**. Gán = sao chép tham chiếu, hai biến cùng trỏ một object. Gồm: `class`, `string`, mảng (kể cả `int[]`), `delegate`, `record` (class), interface.

```csharp
struct PointS { public int X; }
class PointC { public int X; }

var s1 = new PointS { X = 1 };
var s2 = s1;          // sao chép giá trị
s2.X = 99;
Console.WriteLine(s1.X); // 1 — s1 không bị ảnh hưởng

var c1 = new PointC { X = 1 };
var c2 = c1;          // sao chép tham chiếu
c2.X = 99;
Console.WriteLine(c1.X); // 99 — cùng một object
```

### 2.2. "Value type nằm trên stack" — câu nói chỉ đúng một nửa

Đây là câu mà interviewer thích bắt bẻ. Chính xác hơn: **value type nằm ở nơi chứa nó**.

| Value type được khai báo ở đâu | Nằm ở đâu |
|---|---|
| Biến cục bộ, tham số | Stack (hoặc register) |
| Field của một class | Inline trong object, trên heap |
| Phần tử của mảng | Inline trong mảng, trên heap |
| Biến cục bộ bị lambda/async capture | Trên heap (trong closure/state machine) |
| Bị boxing | Trên heap |

Còn reference type: object luôn ở heap (trừ khi JIT tối ưu *escape analysis* — .NET 9/10 bắt đầu cho phép stack-allocate một số object không thoát khỏi method, nhưng đó là chi tiết tối ưu), còn **biến tham chiếu** thì nằm ở nơi chứa nó (stack nếu là biến cục bộ).

```
 Stack (method Main)          Managed heap
 ┌───────────────┐            ┌──────────────────────────┐
 │ s1: X=1       │            │ PointC obj: [header][MT] │
 │ s2: X=99      │   ┌──────▶ │             X=99         │
 │ c1: ref ──────┼───┤        └──────────────────────────┘
 │ c2: ref ──────┼───┘
 └───────────────┘
```

Mỗi object trên heap có overhead: **object header** (8 byte trên x64, dùng cho lock, hash code) + **method table pointer** (8 byte, trỏ tới thông tin kiểu). Vì vậy một object rỗng tối thiểu ~24 byte trên x64. Đây là lý do triệu object nhỏ tốn bộ nhớ đáng kể.

### 2.3. Stack vs heap

| Tiêu chí | Stack | Managed heap |
|---|---|---|
| Cấp phát | Dịch con trỏ stack, cực rẻ | Rẻ (bump pointer) nhưng tạo việc cho GC |
| Thu hồi | Tự động khi method return | GC thu hồi |
| Kích thước | Nhỏ (~1 MB/thread mặc định) | Lớn |
| Phạm vi | Theo thread, theo method | Dùng chung mọi thread |

Cấp phát trên heap của .NET thực ra rất nhanh (chỉ tăng con trỏ trong vùng allocation context). Chi phí thật nằm ở **GC sau đó** — sẽ học kỹ ở Ngày 2.

### 2.4. Boxing và unboxing

**Boxing**: chuyển value type thành `object` hoặc interface. CLR cấp phát một object mới trên heap, sao chép giá trị vào. **Unboxing**: lấy giá trị ra, kèm kiểm tra kiểu (sai kiểu → `InvalidCastException`).

```csharp
int n = 42;
object o = n;        // boxing: cấp phát trên heap
int m = (int)o;      // unboxing: kiểm tra kiểu + copy
// long l = (long)o; // InvalidCastException! phải unbox đúng kiểu int trước
```

Boxing ẩn — những chỗ hay gặp:

```csharp
// 1) Collection không generic
var list = new System.Collections.ArrayList();
list.Add(1); // boxing

// 2) Gọi method interface trên struct qua biến interface
IComparable cmp = 5; // boxing

// 3) Nối chuỗi / format với value type (bản cũ). Từ C# 10, string interpolation
//    dùng DefaultInterpolatedStringHandler nên $"{n}" KHÔNG còn boxing.
string s = string.Format("{0}", n); // boxing vì tham số là object

// 4) Enum.HasFlag trước .NET Core 2.1, so sánh struct qua Equals(object)
// 5) struct không override Equals/GetHashCode dùng làm key Dictionary
//    → ValueType.Equals mặc định dùng reflection, chậm (và có thể boxing)
```

Cách tránh: dùng **generics** (`List<int>` không boxing), constraint `where T : struct`, implement `IEquatable<T>` cho struct, dùng `record struct` (tự sinh `Equals` mạnh kiểu).

```csharp
// Generic + constraint: gọi CompareTo không boxing vì JIT sinh code riêng cho mỗi value type
static T Max<T>(T a, T b) where T : IComparable<T> =>
    a.CompareTo(b) >= 0 ? a : b;

Console.WriteLine(Max(3, 7)); // 7, không cấp phát
```

::: tip Ý ăn điểm
JIT sinh **một bản code riêng cho mỗi value type** khi dùng generic (`List<int>`, `List<double>` có code riêng), còn mọi reference type dùng chung một bản (`__Canon`). Đó là lý do generic với struct vừa không boxing vừa được tối ưu cụ thể.
:::

### 2.5. Lỗi thường gặp

- Struct lớn (vài chục byte trở lên) truyền theo giá trị liên tục → tốn copy. Dùng `in`/`ref readonly` hoặc chuyển sang class.
- Struct mutable trong `List<T>`: `list[0].X = 5` không biên dịch được vì indexer trả về bản sao.
- Dùng struct làm key dictionary mà không override `Equals`/`GetHashCode`.

## 3. `struct`, `record`, `record struct`, `readonly struct`, `ref struct`

### 3.1. `struct`

Value type do người dùng định nghĩa. Microsoft khuyến nghị dùng struct khi: kích thước nhỏ (khoảng ≤ 16 byte), về mặt logic là *một giá trị* (như `Point`, `Money`), bất biến, không bị boxing thường xuyên.

```csharp
public struct Point
{
    public int X { get; set; }
    public int Y { get; set; }
    // Từ C# 10 được khai báo constructor không tham số
    public Point() { X = 0; Y = 0; }
}
```

Lưu ý: `default(Point)` luôn là mọi field bằng 0, không gọi constructor.

### 3.2. `record` (record class)

Reference type, nhưng compiler tự sinh: **so sánh theo giá trị** (`Equals`, `==`, `GetHashCode` dựa trên các property), `ToString()` đẹp, **deconstruct**, và biểu thức `with` để tạo bản sao có sửa đổi.

```csharp
public record Customer(string Name, string Email);

var a = new Customer("Hoon", "hoon@x.vn");
var b = new Customer("Hoon", "hoon@x.vn");
Console.WriteLine(a == b);           // True — so sánh theo giá trị
Console.WriteLine(ReferenceEquals(a, b)); // False — 2 object khác nhau
var c = a with { Email = "new@x.vn" };    // bản sao, a không đổi
Console.WriteLine(c);  // Customer { Name = Hoon, Email = new@x.vn }
var (name, email) = c; // deconstruct
```

Hợp với: DTO, message/event, value object trong DDD. Lưu ý: property của positional record là `init` — bất biến *nông* (shallow). Nếu record chứa `List<string>`, list đó vẫn sửa được và `Equals` so sánh list theo **tham chiếu**.

### 3.3. `record struct` (C# 10)

Value type + tiện ích record. Mặc định **mutable** (property là `get; set;`), thêm `readonly` để bất biến.

```csharp
public readonly record struct Money(decimal Amount, string Currency);

var m1 = new Money(100, "VND");
var m2 = m1 with { Amount = 200 };
Console.WriteLine(m1 == m2); // False
```

`Equals` được sinh mạnh kiểu, không dùng reflection như `ValueType.Equals` mặc định → nhanh và không boxing.

### 3.4. `readonly struct`

Đảm bảo mọi field đều readonly. Lợi ích hiệu năng quan trọng: tránh **defensive copy**. Khi bạn gọi method trên một struct qua tham chiếu chỉ đọc (field `readonly`, tham số `in`), compiler không chắc method đó có sửa struct không nên **sao chép ngầm** struct trước khi gọi. Nếu struct là `readonly`, compiler biết chắc an toàn và bỏ bản sao.

```csharp
public readonly struct Vector3
{
    public readonly double X, Y, Z;
    public Vector3(double x, double y, double z) => (X, Y, Z) = (x, y, z);
    public double Length() => Math.Sqrt(X * X + Y * Y + Z * Z);
}

// Tham số 'in' = truyền theo tham chiếu chỉ đọc, không copy 24 byte.
// Vì Vector3 là readonly struct nên gọi Length() không bị defensive copy.
static double Len(in Vector3 v) => v.Length();
```

Có thể đánh dấu từng method là `readonly` trên struct thường (`public readonly double Length()`) nếu không muốn cả struct readonly.

### 3.5. `ref struct`

Kiểu **chỉ được sống trên stack**. Ví dụ nổi tiếng: `Span<T>`, `ReadOnlySpan<T>`, `Utf8JsonReader`. Vì sao cần? `Span<T>` có thể trỏ vào bộ nhớ stack (`stackalloc`); nếu nó lọt lên heap rồi method return, nó sẽ trỏ vào vùng nhớ đã chết. Compiler cấm mọi đường khiến ref struct thoát lên heap:

- Không làm field của class hoặc struct thường (chỉ được làm field của ref struct khác).
- Không boxing, không ép sang `object`.
- Không bị lambda capture; trước C# 13 không dùng được trong method `async` hay iterator (C# 13 cho phép khai báo trong async/iterator miễn là không vắt qua `await`/`yield`).
- Trước C# 13 không implement interface; C# 13 (.NET 9) cho phép implement interface và dùng làm generic argument với ràng buộc `allows ref struct`.

```csharp
public ref struct LineSplitter
{
    private ReadOnlySpan<char> _rest;
    public LineSplitter(ReadOnlySpan<char> text) => _rest = text;

    // Trả về dòng kế tiếp mà không cấp phát string mới
    public bool TryNext(out ReadOnlySpan<char> line)
    {
        if (_rest.IsEmpty) { line = default; return false; }
        int idx = _rest.IndexOf('\n');
        if (idx < 0) { line = _rest; _rest = default; return true; }
        line = _rest[..idx];
        _rest = _rest[(idx + 1)..];
        return true;
    }
}

var splitter = new LineSplitter("a\nbb\nccc");
while (splitter.TryNext(out var line))
    Console.WriteLine(line.Length); // 1, 2, 3 — không cấp phát chuỗi con
```

### 3.6. Bảng chọn kiểu

| Kiểu | Bộ nhớ | So sánh | Dùng khi |
|---|---|---|---|
| `class` | Heap | Tham chiếu | Entity, service, có identity |
| `struct` | Inline | Field (chậm nếu không override) | Giá trị nhỏ |
| `record` | Heap | Giá trị | DTO, message, value object |
| `record struct` | Inline | Giá trị (nhanh) | Giá trị nhỏ cần equality |
| `readonly struct` | Inline | Tự định nghĩa | Giá trị bất biến, hot path |
| `ref struct` | Chỉ stack | Không có | Wrapper bộ nhớ, parser |

::: danger Bẫy hay gặp
`record` dùng làm **entity EF Core** là ý tưởng tồi: entity có identity (Id), còn record so sánh theo mọi property và `with` tạo object mới làm change tracker rối. Record hợp với DTO/value object hơn.
:::

## Tự kiểm tra

<details class="qa"><summary>IL là gì và vì sao .NET không biên dịch thẳng ra mã máy?</summary>

IL là tập lệnh trung gian, độc lập CPU, được Roslyn sinh ra cùng metadata. Lúc chạy JIT dịch IL sang mã máy cho đúng CPU hiện tại. Lợi ích: một assembly chạy đa nền tảng, JIT tận dụng tập lệnh của CPU thật (AVX…) và tối ưu theo hành vi lúc chạy (Dynamic PGO). Nhược điểm: tốn thời gian khởi động → có ReadyToRun và Native AOT để bù.

</details>

<details class="qa"><summary>Tiered compilation hoạt động thế nào? Ảnh hưởng gì khi đo hiệu năng?</summary>

Lần gọi đầu method được JIT nhanh ở Tier 0 (ít tối ưu). Khi method được gọi đủ nhiều (~30 lần), runtime JIT lại ở nền lên Tier 1 với tối ưu đầy đủ, có dữ liệu PGO. Vòng lặp dài dùng OSR để chuyển sang bản tối ưu. Khi đo hiệu năng phải warmup, nếu không sẽ đo code Tier 0 — BenchmarkDotNet tự làm việc này.

</details>

<details class="qa"><summary>Khi nào chọn Native AOT, khi nào không?</summary>

Chọn khi cần khởi động nhanh, ít RAM, không cài runtime: serverless, container scale-to-zero, CLI, sidecar. Không chọn khi app dựa nhiều vào reflection động, `Reflection.Emit`, plugin nạp động, MVC controllers, hoặc thư viện chưa trim-safe. Với service chạy dài hạn, JIT + PGO có thể cho throughput tốt hơn.

</details>

<details class="qa"><summary>"Value type luôn nằm trên stack" — đúng hay sai?</summary>

Sai. Value type nằm ở nơi chứa nó: biến cục bộ thì ở stack/register; field của class hoặc phần tử mảng thì inline trên heap; bị lambda/async capture hoặc bị boxing thì lên heap. Điểm khác biệt cốt lõi là **ngữ nghĩa sao chép**, không phải vị trí bộ nhớ.

</details>

<details class="qa"><summary>Boxing là gì? Kể 3 chỗ boxing ẩn và cách tránh.</summary>

Boxing là bọc value type vào object mới trên heap khi chuyển sang `object`/interface. Chỗ ẩn: collection không generic (`ArrayList`), gán struct vào biến interface, `string.Format`/tham số kiểu `object`, struct làm key dictionary không có `IEquatable<T>`. Cách tránh: generics với constraint, implement `IEquatable<T>`, dùng `record struct`, string interpolation (C# 10+ dùng handler, không boxing).

</details>

<details class="qa"><summary>Vì sao <code>Span&lt;T&gt;</code> là <code>ref struct</code>? Hệ quả là gì?</summary>

Vì `Span<T>` có thể trỏ vào bộ nhớ stack hoặc bộ nhớ native; nếu được lên heap nó có thể sống lâu hơn vùng nhớ đó → dangling pointer. `ref struct` buộc nó chỉ sống trên stack: không làm field của class, không boxing, không bị lambda capture, không vắt qua `await`. Cần lưu trữ lâu hoặc dùng qua async thì dùng `Memory<T>`.

</details>

## Nhớ nhanh

- C# → Roslyn → IL + metadata → CLR nạp → JIT (RyuJIT) dịch method sang mã máy lúc gọi lần đầu.
- Tiered: Tier 0 (nhanh) → Tier 1 (tối ưu, PGO) khi method nóng; OSR cho vòng lặp dài. Benchmark phải warmup.
- ReadyToRun = mã máy dựng sẵn + IL, khởi động nhanh, vẫn JIT lại method nóng. Native AOT = không JIT, không reflection động, cần source generator.
- Value type: sao chép giá trị, nằm *nơi chứa nó*. Reference type: sao chép tham chiếu, object trên heap (header + method table ~16 byte overhead).
- Boxing = cấp phát heap ẩn; tránh bằng generics, `IEquatable<T>`, `record struct`.
- `record` = reference type so sánh theo giá trị, có `with`; `record struct` = value type tương tự.
- `readonly struct` + tham số `in` → tránh defensive copy.
- `ref struct` chỉ sống trên stack (`Span<T>`), không lên heap, không qua `await`.

[← Về Tuần 1](/weeks/week-1)
