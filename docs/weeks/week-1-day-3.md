# Tuần 1 · Ngày 3 – Span & hiệu năng

::: info Hôm nay học gì
Code .NET chậm thường không do thuật toán mà do **cấp phát thừa**: cắt chuỗi, tạo mảng tạm, nối chuỗi trong vòng lặp — mỗi thứ đẩy thêm việc cho GC. Hôm nay học bộ công cụ "zero-allocation" của .NET hiện đại (`Span<T>`, `Memory<T>`, `stackalloc`, `ArrayPool<T>`), cách làm việc với chuỗi hiệu quả, và tự đo bằng BenchmarkDotNet thay vì đoán. Thời lượng ước tính: 90 phút (có thực hành).
:::

## Checklist hôm nay

<Task id="w1-7"><code>Span&lt;T&gt;</code>, <code>Memory&lt;T&gt;</code>, <code>stackalloc</code>, <code>ArrayPool&lt;T&gt;</code></Task>

<Task id="w1-8"><code>StringBuilder</code>, string interning, <code>string.Create</code></Task>

<Task id="w1-9">Viết 1 benchmark nhỏ bằng BenchmarkDotNet so sánh 2 cách xử lý chuỗi</Task>

## 1. `Span<T>`, `Memory<T>`, `stackalloc`, `ArrayPool<T>`

### 1.1. Vấn đề cần giải quyết

Giả sử bạn parse dòng log `"2026-11-30|INFO|OrderCreated|12345"` để lấy mã đơn. Cách thông thường:

```csharp
string line = "2026-11-30|INFO|OrderCreated|12345";
string[] parts = line.Split('|');      // cấp phát 1 mảng + 4 string mới
int orderId = int.Parse(parts[3]);     // chỉ cần đúng 1 phần
```

Một dòng = 5 lần cấp phát. Xử lý 1 triệu dòng = 5 triệu object rác cho GC. Trước đây muốn tránh phải dùng con trỏ `unsafe` hoặc truyền cặp `(array, offset, length)` lủng củng. `Span<T>` (C# 7.2 / .NET Core 2.1) giải quyết gọn: **một "cửa sổ" an toàn, mạnh kiểu, nhìn vào một vùng nhớ liên tục mà không sao chép**.

### 1.2. `Span<T>` và `ReadOnlySpan<T>`

Bên trong, `Span<T>` chỉ gồm 2 thứ: một **managed reference** (`ref T`) tới phần tử đầu và một **độ dài**. Nó có thể trỏ vào:

- mảng managed (`T[]`),
- chuỗi (`ReadOnlySpan<char>` từ `string`),
- bộ nhớ stack (`stackalloc`),
- bộ nhớ native (con trỏ).

Cắt lát (`Slice`, toán tử range `[a..b]`) chỉ tạo span mới với ref + length khác → **O(1), không cấp phát**.

```csharp
string line = "2026-11-30|INFO|OrderCreated|12345";
ReadOnlySpan<char> span = line;                  // không copy
int lastPipe = span.LastIndexOf('|');
ReadOnlySpan<char> idPart = span[(lastPipe + 1)..]; // "12345" — vẫn trỏ vào line gốc
int orderId = int.Parse(idPart);                 // int.Parse có overload nhận ReadOnlySpan<char>
Console.WriteLine(orderId);                      // 12345, 0 cấp phát
```

Đa số API của BCL hiện có overload nhận span: `int.TryParse`, `DateTime.TryParse`, `Encoding.UTF8.GetBytes`, `Stream.Read(Span<byte>)`, `MemoryExtensions` (`IndexOf`, `Trim`, `StartsWith`, `SequenceEqual`, `Split` trên span từ .NET 8/9…).

Duyệt các phần tách bằng dấu phân cách mà không cấp phát:

```csharp
static int SumCsv(ReadOnlySpan<char> input)
{
    int sum = 0;
    while (true)
    {
        int comma = input.IndexOf(',');
        ReadOnlySpan<char> token = comma < 0 ? input : input[..comma];
        sum += int.Parse(token.Trim());
        if (comma < 0) break;
        input = input[(comma + 1)..];   // dịch cửa sổ, không copy
    }
    return sum;
}
Console.WriteLine(SumCsv("1, 2, 3, 40")); // 46
```

Vì `Span<T>` là `ref struct` (Ngày 1), nó có các hạn chế: không làm field của class, không boxing, không bị lambda capture, không vắt qua `await`.

### 1.3. `Memory<T>` và `ReadOnlyMemory<T>`

Khi cần lưu "cửa sổ" vào field, truyền qua `async`, đưa vào queue… dùng `Memory<T>`. Nó là `struct` bình thường (lên heap được), không trỏ được vào stack. Khi cần xử lý đồng bộ, lấy `.Span` ra.

```csharp
public class Chunk
{
    public ReadOnlyMemory<byte> Data { get; init; } // field được — Span thì không
}

static async Task<int> WriteChunkAsync(Stream s, ReadOnlyMemory<byte> data, CancellationToken ct)
{
    await s.WriteAsync(data, ct);       // Stream.WriteAsync nhận ReadOnlyMemory<byte>
    return CountZeros(data.Span);       // sau await, lấy Span xử lý đồng bộ
}

static int CountZeros(ReadOnlySpan<byte> bytes)
{
    int c = 0;
    foreach (var b in bytes) if (b == 0) c++;
    return c;
}
```

| | `Span<T>` | `Memory<T>` |
|---|---|---|
| Loại | `ref struct` | `struct` |
| Trỏ vào stack | Có | Không |
| Field class / async | Không | Có |
| Tốc độ truy cập | Nhanh nhất | Phải `.Span` |

Quy tắc: **tham số đồng bộ nhận `Span`/`ReadOnlySpan`, tham số async hoặc lưu trữ nhận `Memory`/`ReadOnlyMemory`**.

### 1.4. `stackalloc`

Cấp phát mảng nhỏ **trên stack**: tự giải phóng khi method return, GC không biết đến. Từ C# 7.2 gán thẳng vào `Span<T>` mà không cần `unsafe`.

```csharp
static string ToHex(ReadOnlySpan<byte> data)
{
    // Buffer nhỏ: dùng stack; lớn: thuê từ pool. Ngưỡng ~256–1024 byte là an toàn.
    const int StackLimit = 256;
    char[]? rented = null;
    Span<char> buffer = data.Length * 2 <= StackLimit
        ? stackalloc char[StackLimit]
        : (rented = System.Buffers.ArrayPool<char>.Shared.Rent(data.Length * 2));
    try
    {
        for (int i = 0; i < data.Length; i++)
            data[i].TryFormat(buffer[(i * 2)..], out _, "x2");
        return new string(buffer[..(data.Length * 2)]);
    }
    finally
    {
        if (rented is not null) System.Buffers.ArrayPool<char>.Shared.Return(rented);
    }
}
Console.WriteLine(ToHex(new byte[] { 0xDE, 0xAD, 0xBE, 0xEF })); // deadbeef
```

::: danger StackOverflow không bắt được
Stack mỗi thread chỉ ~1MB. `stackalloc` với kích thước do người dùng điều khiển (`stackalloc byte[request.Length]`) có thể gây `StackOverflowException` — **không catch được, process chết**. Luôn có ngưỡng cố định và fallback sang pool như ví dụ trên. Không `stackalloc` trong vòng lặp.
:::

### 1.5. `ArrayPool<T>`

Khi buffer lớn hoặc kích thước thay đổi, thuê mảng từ pool thay vì `new`, dùng xong trả lại.

```csharp
using System.Buffers;

static async Task<long> CopyAsync(Stream src, Stream dst, CancellationToken ct)
{
    byte[] buffer = ArrayPool<byte>.Shared.Rent(81920); // < 85K để không vào LOH nếu phải new
    long total = 0;
    try
    {
        int read;
        while ((read = await src.ReadAsync(buffer.AsMemory(0, buffer.Length), ct)) > 0)
        {
            await dst.WriteAsync(buffer.AsMemory(0, read), ct);
            total += read;
        }
        return total;
    }
    finally
    {
        ArrayPool<byte>.Shared.Return(buffer); // BẮT BUỘC trả trong finally
    }
}
```

Bẫy với `ArrayPool`:

1. `Rent(n)` trả mảng **có thể lớn hơn n** (làm tròn lên lũy thừa 2) → luôn tự lưu độ dài thật, đừng dùng `buffer.Length`.
2. Mảng thuê về **có dữ liệu cũ** của người dùng trước. Với dữ liệu nhạy cảm, `Return(buffer, clearArray: true)`.
3. Dùng mảng **sau khi đã Return** → bug cực khó tìm (người khác đang dùng chung).
4. Quên Return không gây leak nghiêm trọng (GC vẫn thu) nhưng mất lợi ích pool.

`MemoryPool<T>` tương tự nhưng trả `IMemoryOwner<T>` (implement `IDisposable`) — tiện dùng với `using`.

## 2. `StringBuilder`, string interning, `string.Create`

### 2.1. String là bất biến

`string` là reference type **immutable**: mọi phép "sửa" (`+`, `Replace`, `Substring`, `ToUpper`) tạo chuỗi mới. Nối trong vòng lặp:

```csharp
string s = "";
for (int i = 0; i < 10_000; i++)
    s += i;   // mỗi vòng tạo chuỗi mới và copy toàn bộ chuỗi cũ → O(n²) thời gian & rác
```

Lưu ý: compiler tối ưu `a + b + c` (một biểu thức) thành một lần `string.Concat(a, b, c)` — không có vấn đề. Vấn đề chỉ xuất hiện khi nối **qua nhiều câu lệnh/vòng lặp**.

### 2.2. `StringBuilder`

Giữ buffer nội bộ dạng danh sách các chunk `char[]`, `Append` ghi vào chunk, đầy thì thêm chunk mới (không copy lại dữ liệu cũ). `ToString()` mới tạo chuỗi cuối cùng.

```csharp
using System.Text;

var sb = new StringBuilder(capacity: 256);  // đoán trước capacity giảm số chunk
for (int i = 0; i < 10_000; i++)
{
    sb.Append(i).Append(',');               // Append(int) không boxing
}
sb.Length--;                                 // bỏ dấu phẩy cuối
string result = sb.ToString();

// C# 10+: interpolation vào StringBuilder không tạo chuỗi trung gian
sb.Clear();
int id = 5; decimal total = 120.5m;
sb.Append($"Order {id}: {total:N2}");
```

| Tình huống | Nên dùng |
|---|---|
| Nối vài chuỗi cố định | `+` hoặc `$"..."` |
| Nối danh sách có sẵn | `string.Join` |
| Nối trong vòng lặp, không biết trước số lượng | `StringBuilder` |
| Biết chính xác độ dài kết quả | `string.Create` |

Ở hot path có thể tái sử dụng `StringBuilder` qua `ObjectPool<StringBuilder>` (Microsoft.Extensions.ObjectPool).

### 2.3. String interning

**Intern pool** là bảng toàn cục mà CLR dùng để giữ **một bản duy nhất** cho mỗi giá trị chuỗi.

- Mọi **string literal** trong code đều được intern tự động.
- Chuỗi tạo lúc chạy (đọc file, nối, parse) **không** được intern, trừ khi gọi `string.Intern`.

```csharp
string a = "hello";
string b = "hel" + "lo";                 // hằng số, compiler gộp lúc biên dịch → cùng literal
string c = new string("hello".ToCharArray()); // tạo lúc chạy
Console.WriteLine(ReferenceEquals(a, b)); // True
Console.WriteLine(ReferenceEquals(a, c)); // False
Console.WriteLine(ReferenceEquals(a, string.Intern(c))); // True
Console.WriteLine(a == c);                // True — == so sánh nội dung
```

Khi nào intern thủ công? Khi có rất nhiều chuỗi trùng giá trị sống lâu (tên cột, mã quốc gia đọc từ file triệu dòng) để tiết kiệm RAM. Nhược điểm: intern pool **không bao giờ được giải phóng** suốt đời process → intern chuỗi do người dùng nhập là leak. Thay thế an toàn hơn: tự dùng `Dictionary<string,string>`/`HashSet<string>` làm pool có giới hạn, hoặc `FrozenSet` cho tập cố định.

::: warning Bẫy phỏng vấn
Không bao giờ dựa vào `ReferenceEquals` để so sánh chuỗi. `==` của `string` đã so sánh nội dung. Muốn không phân biệt hoa thường: `string.Equals(a, b, StringComparison.OrdinalIgnoreCase)` — đừng `a.ToLower() == b.ToLower()` (tạo 2 chuỗi rác, và sai với một số văn hoá như tiếng Thổ Nhĩ Kỳ).
:::

### 2.4. `string.Create`

Khi biết trước độ dài, `string.Create` cấp phát **đúng một lần** chuỗi kết quả và cho bạn ghi trực tiếp vào bộ nhớ của nó qua `Span<char>` — không cần buffer trung gian hay `StringBuilder`.

```csharp
// Tạo mã đơn dạng "ORD-000123-VN"
static string BuildOrderCode(int id, string country)
{
    const string prefix = "ORD-";
    int length = prefix.Length + 6 + 1 + country.Length;
    // state truyền vào để lambda là static, không capture → không cấp phát closure
    return string.Create(length, (id, country), static (span, state) =>
    {
        "ORD-".AsSpan().CopyTo(span);
        state.id.TryFormat(span[4..10], out _, "D6"); // ghi 6 chữ số
        span[10] = '-';
        state.country.AsSpan().CopyTo(span[11..]);
    });
}
Console.WriteLine(BuildOrderCode(123, "VN")); // ORD-000123-VN
```

Tại sao phải truyền `state` thay vì dùng biến ngoài? Nếu lambda capture biến, compiler tạo closure (cấp phát) — mất ý nghĩa tối ưu. Từ khoá `static` trên lambda buộc không capture.

Các công cụ liên quan: `string.Concat(ReadOnlySpan<char>, ...)`, `DefaultInterpolatedStringHandler`, `TryFormat` vào span, `ISpanFormattable`, `CompositeFormat` (.NET 8) để parse format string một lần.

## 3. Thực hành: benchmark 2 cách xử lý chuỗi bằng BenchmarkDotNet

### 3.1. Vì sao không dùng `Stopwatch`?

`Stopwatch` quanh một vòng lặp bị ảnh hưởng bởi: tiered JIT (đo code Tier 0), GC chạy ngẫu nhiên, dead code elimination (JIT xoá code mà kết quả không dùng), nhiễu hệ điều hành. **BenchmarkDotNet** tự làm: chạy process riêng, warmup, chạy nhiều vòng, tính thống kê (mean, error, stddev), và với `[MemoryDiagnoser]` đo cả **số byte cấp phát** — thường là con số quan trọng nhất.

### 3.2. Bước 1 – Tạo project

```bash
mkdir StringBench && cd StringBench
dotnet new console -f net8.0
dotnet add package BenchmarkDotNet
```

### 3.3. Bước 2 – Viết benchmark

Bài toán: từ chuỗi CSV `"id,name,amount"` lặp lại nhiều dòng, tính tổng cột `amount`. So sánh `string.Split` với cách duyệt `ReadOnlySpan<char>`.

```csharp
// Program.cs
using System.Text;
using BenchmarkDotNet.Attributes;
using BenchmarkDotNet.Running;

BenchmarkRunner.Run<CsvSumBenchmark>();

[MemoryDiagnoser]                 // đo byte cấp phát và số lần GC
public class CsvSumBenchmark
{
    private string _csv = "";

    [Params(100, 10_000)]          // chạy với 2 kích thước dữ liệu
    public int Rows;

    [GlobalSetup]                  // chạy 1 lần trước khi đo, không tính vào thời gian
    public void Setup()
    {
        var sb = new StringBuilder();
        var rnd = new Random(42);
        for (int i = 0; i < Rows; i++)
            sb.Append(i).Append(",Customer").Append(i).Append(',').Append(rnd.Next(1, 1000)).Append('\n');
        _csv = sb.ToString();
    }

    [Benchmark(Baseline = true)]
    public long WithSplit()
    {
        long total = 0;
        foreach (var line in _csv.Split('\n', StringSplitOptions.RemoveEmptyEntries))
        {
            var cols = line.Split(',');          // mảng + 3 string mỗi dòng
            total += int.Parse(cols[2]);
        }
        return total;                            // trả về để JIT không xoá code
    }

    [Benchmark]
    public long WithSpan()
    {
        long total = 0;
        ReadOnlySpan<char> rest = _csv;
        while (!rest.IsEmpty)
        {
            int nl = rest.IndexOf('\n');
            ReadOnlySpan<char> line = nl < 0 ? rest : rest[..nl];
            rest = nl < 0 ? ReadOnlySpan<char>.Empty : rest[(nl + 1)..];
            if (line.IsEmpty) continue;

            int lastComma = line.LastIndexOf(',');
            total += int.Parse(line[(lastComma + 1)..]); // parse thẳng từ span
        }
        return total;
    }
}
```

### 3.4. Bước 3 – Chạy (bắt buộc Release)

```bash
dotnet run -c Release
```

BenchmarkDotNet từ chối chạy ở Debug (vì kết quả vô nghĩa). Quá trình mất vài phút.

### 3.5. Kết quả mong đợi (dạng)

Con số cụ thể phụ thuộc máy; hình dạng kết quả thường như sau:

```
| Method    | Rows  | Mean        | Ratio | Allocated  | Alloc Ratio |
|---------- |------ |------------:|------:|-----------:|------------:|
| WithSplit | 100   |    ~8 μs    |  1.00 |   ~25 KB   |        1.00 |
| WithSpan  | 100   |    ~2 μs    |  ~0.3 |       0 B  |        0.00 |
| WithSplit | 10000 |  ~900 μs    |  1.00 |  ~2.5 MB   |        1.00 |
| WithSpan  | 10000 |  ~250 μs    |  ~0.3 |       0 B  |        0.00 |
```

Cách đọc:

- **Mean**: thời gian trung bình mỗi lần gọi. **Error/StdDev**: độ dao động — nếu StdDev lớn so với Mean, kết quả không đáng tin.
- **Ratio**: so với baseline.
- **Allocated**: byte cấp phát mỗi lần gọi. `0 B` là mục tiêu cho hot path.
- Cột **Gen0/Gen1** (số GC trên 1000 lần gọi) cho thấy áp lực GC.

### 3.6. Mở rộng (tự làm)

- Thêm benchmark thứ 3: dùng `MemoryExtensions.Split` trên span (.NET 9: `span.Split(',')` trả về enumerator các `Range`).
- So sánh nối chuỗi: `+=` trong vòng lặp vs `StringBuilder` vs `string.Join` vs `string.Create`.
- Thêm `[SimpleJob(RuntimeMoniker.Net80)]` và `[SimpleJob(RuntimeMoniker.Net90)]` để so sánh giữa các phiên bản runtime.
- Ghi kết quả + nhận xét vào nhật ký tuần: "tối ưu này đáng không khi code khó đọc hơn?"

::: tip Câu trả lời Senior
Đừng tối ưu bằng Span ở mọi nơi. Đo trước, tối ưu phần **hot path** (parser, middleware, serializer, vòng lặp xử lý hàng triệu bản ghi). Ở code nghiệp vụ thông thường, I/O tới DB/network chiếm 99% thời gian — tối ưu chuỗi không thay đổi gì.
:::

## Tự kiểm tra

<details class="qa"><summary><code>Span&lt;T&gt;</code> là gì, giải quyết vấn đề gì?</summary>

Là `ref struct` gồm managed ref + length, biểu diễn một vùng nhớ liên tục (mảng, chuỗi, stack, native) một cách an toàn kiểu. Cắt lát O(1) không cấp phát → parse/xử lý dữ liệu mà không tạo chuỗi/mảng con. Thay thế cho con trỏ unsafe và bộ ba (array, offset, count). Hạn chế: chỉ sống trên stack, không qua await.

</details>

<details class="qa"><summary>Khi nào dùng <code>Memory&lt;T&gt;</code> thay vì <code>Span&lt;T&gt;</code>?</summary>

Khi cần lưu vào field class, truyền qua method `async`, đưa vào collection hoặc lambda. `Memory<T>` là struct thường, không trỏ được vào stack. Khi xử lý đồng bộ thì lấy `.Span`. Quy ước API: đồng bộ nhận Span, async nhận Memory.

</details>

<details class="qa"><summary><code>stackalloc</code> có rủi ro gì? Cách dùng an toàn?</summary>

Stack nhỏ (~1MB); cấp phát lớn hoặc theo kích thước đầu vào gây `StackOverflowException` không bắt được, process chết. Dùng ngưỡng cố định nhỏ (vài trăm byte), vượt ngưỡng thì thuê từ `ArrayPool`; không đặt trong vòng lặp; gán vào `Span<T>` để không cần unsafe.

</details>

<details class="qa"><summary>Các bẫy khi dùng <code>ArrayPool&lt;T&gt;</code>?</summary>

Mảng trả về có thể lớn hơn yêu cầu → phải tự giữ độ dài; chứa dữ liệu cũ → dữ liệu nhạy cảm thì `clearArray: true`; dùng sau khi Return gây hỏng dữ liệu người khác; phải Return trong `finally`; không Return hai lần.

</details>

<details class="qa"><summary>String interning là gì? Có nên <code>string.Intern</code> chuỗi người dùng nhập?</summary>

CLR giữ một bảng chuỗi duy nhất; literal được intern tự động, chuỗi tạo lúc chạy thì không. `string.Intern` giúp tiết kiệm RAM khi có nhiều chuỗi trùng sống lâu. Không nên intern dữ liệu người dùng vì intern pool không bao giờ giải phóng → leak; dùng pool tự quản có giới hạn.

</details>

<details class="qa"><summary>Vì sao benchmark phải dùng BenchmarkDotNet chứ không phải <code>Stopwatch</code>?</summary>

BenchmarkDotNet xử lý warmup (tiered JIT), chạy nhiều lần, tách process, tính thống kê, chống dead code elimination, và đo cấp phát với `[MemoryDiagnoser]`. `Stopwatch` dễ đo nhầm code Tier 0, bị GC/OS làm nhiễu, và không cho biết cấp phát. Phải chạy ở Release.

</details>

## Nhớ nhanh

- `Span<T>` = ref + length, cắt lát không cấp phát; `ref struct` nên không qua await/field class.
- `Memory<T>` cho async/lưu trữ; lấy `.Span` khi xử lý.
- `stackalloc` chỉ cho buffer nhỏ có ngưỡng; lớn hơn thì `ArrayPool<T>.Shared.Rent/Return` trong `finally`.
- `Rent` có thể trả mảng lớn hơn và chứa dữ liệu cũ.
- `string` bất biến; nối trong vòng lặp dùng `StringBuilder`; biết độ dài thì `string.Create` với lambda `static`.
- Literal được intern tự động; `string.Intern` không giải phóng được.
- So sánh chuỗi không phân biệt hoa thường: `StringComparison.OrdinalIgnoreCase`.
- Đo bằng BenchmarkDotNet + `[MemoryDiagnoser]`, chạy Release; tối ưu hot path, không tối ưu khắp nơi.

[← Về Tuần 1](/weeks/week-1)
