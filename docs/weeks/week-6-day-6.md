# Tuần 6 · Ngày 6 – Tối ưu

::: info Hôm nay học gì
Sau khi đo được (Ngày 5), bước tiếp theo là sửa đúng chỗ. Hôm nay đi qua ba nhóm tối ưu mà Senior .NET hay được hỏi: giảm cấp phát bộ nhớ trên hot path, tối ưu I/O (async, connection pool, batch, keyset pagination), và tối ưu khởi động/bộ nhớ bằng Native AOT và trimming — kèm câu hỏi quan trọng nhất: **khi nào KHÔNG nên** tối ưu. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w6-16">Giảm cấp phát: pooling, <code>Span</code>, tránh LINQ trên hot path</Task>

<Task id="w6-17">Async I/O, connection pool, batch, pagination keyset</Task>

<Task id="w6-18">Tối ưu startup & bộ nhớ: Native AOT, trimming (biết khi nào nên dùng)</Task>

## 1. Giảm cấp phát

### 1.1. Vì sao cấp phát quan trọng

Cấp phát trên managed heap rất rẻ (tăng con trỏ), nhưng **dọn dẹp thì không**: nhiều cấp phát → GC chạy thường xuyên hơn → CPU cho GC và các lần tạm dừng. Đối tượng sống đủ lâu để lên Gen 2, hoặc mảng ≥ 85.000 byte (LOH), khiến GC đắt hơn nhiều. Trên API chịu tải cao, giảm allocation rate thường cải thiện cả throughput lẫn p99 latency.

Nguyên tắc: **chỉ tối ưu hot path đã đo được** (code chạy hàng nghìn lần/giây: serialize, parse, middleware, vòng lặp xử lý). Code chạy một lần lúc khởi động hay màn hình admin thì ưu tiên dễ đọc.

Đo cấp phát bằng `[MemoryDiagnoser]` của BenchmarkDotNet (cột `Allocated`), `dotnet-counters` (Allocation Rate), hoặc trace `gc-verbose` (Ngày 5).

### 1.2. Span&lt;T&gt; và cắt chuỗi không cấp phát

`Span<T>`/`ReadOnlySpan<T>` là "cửa sổ" vào vùng nhớ liên tục (mảng, chuỗi, stack, bộ nhớ native) **không sao chép**. `Substring` tạo chuỗi mới; `AsSpan().Slice` thì không.

```csharp
// Bài toán: parse header "userId=42;tenant=acme;role=admin" để lấy userId — gọi mỗi request

// ❌ Cấp phát: Split tạo mảng + nhiều chuỗi con, Substring tạo thêm chuỗi
static int ParseSlow(string header)
{
    foreach (var part in header.Split(';'))
    {
        var kv = part.Split('=');
        if (kv[0] == "userId") return int.Parse(kv[1]);
    }
    return -1;
}

// ✅ Không cấp phát: duyệt bằng ReadOnlySpan<char>
static int ParseFast(ReadOnlySpan<char> header)
{
    while (!header.IsEmpty)
    {
        var sep = header.IndexOf(';');
        var part = sep < 0 ? header : header[..sep];
        var eq = part.IndexOf('=');
        if (eq > 0 && part[..eq].SequenceEqual("userId"))
            return int.Parse(part[(eq + 1)..]);       // int.Parse có overload nhận span
        header = sep < 0 ? ReadOnlySpan<char>.Empty : header[(sep + 1)..];
    }
    return -1;
}
```

Từ .NET 8 còn có `MemoryExtensions.Split(ReadOnlySpan<char>, Span<Range>, char)` để tách không cấp phát. Giới hạn của `Span<T>`: là `ref struct` nên không đặt làm field của class, không dùng qua `await` → khi cần lưu hoặc async thì dùng `Memory<T>`.

### 1.3. Pooling: ArrayPool, ObjectPool, StringBuilder

Thay vì cấp phát bộ đệm mới mỗi lần, **mượn và trả**:

```csharp
using System.Buffers;

public static async Task<long> CopyWithChecksumAsync(Stream src, Stream dst, CancellationToken ct)
{
    // Mượn buffer 80 KB (dưới ngưỡng LOH) từ pool dùng chung
    var buffer = ArrayPool<byte>.Shared.Rent(81_920);
    try
    {
        long sum = 0;
        int read;
        while ((read = await src.ReadAsync(buffer.AsMemory(), ct)) > 0)
        {
            foreach (var b in buffer.AsSpan(0, read)) sum += b; // chỉ dùng phần đã đọc!
            await dst.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        return sum;
    }
    finally
    {
        ArrayPool<byte>.Shared.Return(buffer); // luôn trả, kể cả khi lỗi
    }
}
```

Bẫy với `ArrayPool`: mảng thuê có thể **lớn hơn** kích thước yêu cầu và chứa **dữ liệu cũ** → luôn dùng độ dài thực tế; không dùng mảng sau khi đã trả; với dữ liệu nhạy cảm, `Return(buffer, clearArray: true)`.

`ObjectPool<T>` (gói `Microsoft.Extensions.ObjectPool`) cho đối tượng đắt khởi tạo; ví dụ pool `StringBuilder`:

```csharp
using Microsoft.Extensions.ObjectPool;

var provider = new DefaultObjectPoolProvider();
ObjectPool<StringBuilder> sbPool = provider.CreateStringBuilderPool(); // tự Clear khi trả

string BuildCsvLine(IReadOnlyList<string> fields)
{
    var sb = sbPool.Get();
    try
    {
        for (var i = 0; i < fields.Count; i++)
        {
            if (i > 0) sb.Append(',');
            sb.Append(fields[i]);
        }
        return sb.ToString(); // chỉ cấp phát chuỗi kết quả
    }
    finally { sbPool.Return(sb); }
}
```

Các kỹ thuật khác: `string.Create` dựng chuỗi trực tiếp vào bộ nhớ đích; `stackalloc` cho buffer nhỏ (≤ vài trăm byte) trên stack; `RecyclableMemoryStream` (Microsoft.IO) thay `MemoryStream` cho stream lớn; serialize JSON thẳng ra `Stream`/`IBufferWriter<byte>` thay vì ra chuỗi rồi ghi; `System.Text.Json` source generator.

### 1.4. Tránh LINQ trên hot path

LINQ rất tốt cho đa số code, nhưng mỗi toán tử cấp phát enumerator/delegate, lambda bắt biến (closure) cấp phát object, và đi qua interface ngăn JIT tối ưu.

```csharp
// ❌ Trên hot path: closure bắt 'threshold' + enumerator Where + Select + mảng ToList
List<int> GetIdsLinq(Order[] orders, decimal threshold) =>
    orders.Where(o => o.Total > threshold).Select(o => o.Id).ToList();

// ✅ Vòng lặp thường: biết trước dung lượng, không closure
List<int> GetIdsLoop(Order[] orders, decimal threshold)
{
    var result = new List<int>(orders.Length);
    foreach (var o in orders)
        if (o.Total > threshold) result.Add(o.Id);
    return result;
}

// Một số mẫu "rẻ" hơn
bool hasBig = Array.Exists(orders, o => o.Total > 1_000); // vẫn delegate nhưng không enumerator
var count = orders.Length;          // thay vì orders.Count() trên IEnumerable
```

Những thói quen nhỏ mà hiệu quả:
- `Any()` thay vì `Count() > 0`; với `List`/mảng dùng `.Count`/`.Length`.
- Lambda `static` (`static o => o.Total > 1000`) để trình biên dịch báo lỗi nếu vô tình bắt biến.
- Tránh `foreach` qua `IEnumerable<T>` khi kiểu thật là `List<T>` (enumerator struct bị boxing qua interface).
- Khởi tạo `List`/`Dictionary` với capacity khi biết trước.
- `.NET 8/9` đã tối ưu nhiều toán tử LINQ (vd `Sum`, `Min`, `Max` vector hoá trên mảng) — luôn đo, đừng đoán.

Benchmark minh hoạ để tự chạy:

```csharp
// dotnet add package BenchmarkDotNet ; chạy: dotnet run -c Release
using BenchmarkDotNet.Attributes;
using BenchmarkDotNet.Running;

BenchmarkRunner.Run<FilterBench>();

[MemoryDiagnoser]
public class FilterBench
{
    private Order[] _orders = default!;
    [GlobalSetup] public void Setup() =>
        _orders = Enumerable.Range(0, 1_000).Select(i => new Order(i, i * 3m)).ToArray();

    [Benchmark(Baseline = true)]
    public List<int> Linq() => _orders.Where(o => o.Total > 1500).Select(o => o.Id).ToList();

    [Benchmark]
    public List<int> Loop()
    {
        var r = new List<int>(_orders.Length);
        foreach (var o in _orders) if (o.Total > 1500) r.Add(o.Id);
        return r;
    }
}
public record Order(int Id, decimal Total);
```

**Kết quả mong đợi:** `Loop` nhanh hơn và cột `Allocated` nhỏ hơn `Linq` (LINQ có thêm enumerator/delegate và các lần mở rộng List). Mức chênh cụ thể tuỳ máy và phiên bản .NET — đọc bảng kết quả của chính bạn.

## 2. Async I/O, connection pool, batch, keyset pagination

### 2.1. Async I/O đúng cách

Async giúp **thread không bị chặn** khi chờ I/O → một server phục vụ được nhiều request đồng thời với ít thread. Async không làm một request nhanh hơn; nó tăng **khả năng chịu tải**.

Quy tắc:
- **Async từ đầu đến cuối**: không `.Result`, `.Wait()`, `GetAwaiter().GetResult()` trên đường request (gây thread pool starvation — Ngày 5).
- Không bọc code CPU-bound trong `Task.Run` trong ASP.NET Core (chỉ chuyển việc sang thread khác cùng pool, thêm chi phí).
- Truyền `CancellationToken` (`HttpContext.RequestAborted`) xuống DB/HTTP để dừng việc khi client bỏ đi.
- Chạy song song các I/O độc lập: `await Task.WhenAll(a, b)` — nhưng **không** song song trên cùng một `DbContext` (không thread-safe).
- `ValueTask` cho phương thức thường hoàn tất đồng bộ (cache hit) trên hot path.

```csharp
// ✅ Hai lời gọi độc lập chạy song song: tổng thời gian ≈ max, không phải tổng
app.MapGet("/dashboard/{userId:int}", async (int userId, IOrdersClient orders,
    IProfileClient profiles, CancellationToken ct) =>
{
    var ordersTask = orders.GetRecentAsync(userId, ct);
    var profileTask = profiles.GetAsync(userId, ct);
    await Task.WhenAll(ordersTask, profileTask);
    return new { profile = profileTask.Result, orders = ordersTask.Result }; // .Result an toàn: đã hoàn tất
});
```

### 2.2. Connection pool

Mở kết nối DB tốn kém (TCP, TLS, xác thực). ADO.NET (`SqlClient`, `Npgsql`) **tự pool** kết nối theo connection string: `Open()` lấy từ pool, `Dispose()` trả về pool.

| Vấn đề | Triệu chứng | Nguyên nhân / Cách xử lý |
|---|---|---|
| Pool cạn | `Timeout expired... max pool size was reached` | Rò kết nối (quên dispose), query chậm giữ lâu, sync-over-async; tăng `Max Pool Size` chỉ là chữa cháy |
| Pool phân mảnh | Nhiều pool nhỏ | Connection string khác nhau mỗi request (vd nhúng user) |
| Quá nhiều kết nối tới DB | DB từ chối/chậm | N instance × Max Pool Size (mặc định 100) vượt giới hạn DB → giới hạn pool, dùng PgBouncer |
| Socket exhaustion HTTP | Hết port, `SocketException` | `new HttpClient()` mỗi request → dùng `IHttpClientFactory` |

```csharp
// Connection string có cấu hình pool rõ ràng (SQL Server)
// "Server=...;Database=Shop;Min Pool Size=10;Max Pool Size=200;Connect Timeout=5;..."

// DbContext pooling: tái sử dụng instance DbContext (giảm chi phí khởi tạo), khác với connection pool
builder.Services.AddDbContextPool<AppDbContext>(o =>
    o.UseSqlServer(builder.Configuration.GetConnectionString("Default")), poolSize: 1024);
```

Tính toán kích thước pool: số kết nối thật sự cần ≈ throughput × thời gian giữ kết nối. 2.000 query/s × 5 ms = 10 kết nối đồng thời trung bình — pool 100 là dư; nếu thấy cạn pool thì vấn đề là **giữ kết nối quá lâu**, không phải pool nhỏ.

### 2.3. Batch – giảm số round-trip

Mỗi round-trip tới DB ~0,5–1 ms cộng chi phí xử lý. 10.000 câu INSERT riêng lẻ = 10.000 round-trip.

| Kỹ thuật | Dùng khi |
|---|---|
| EF Core `SaveChanges` (tự batch nhiều lệnh/round-trip) | Vài chục – vài nghìn entity |
| `ExecuteUpdate`/`ExecuteDelete` | Cập nhật hàng loạt theo điều kiện, không load entity |
| `SqlBulkCopy` / `COPY` (Npgsql binary import) | Hàng chục nghìn – triệu dòng |
| Gộp đọc (`WHERE Id IN (...)`) | Tránh N+1 |
| Gom message/ghi theo lô trong `Channel<T>` | Ghi log/metric/event tần suất cao |

```csharp
// Nhập 100.000 dòng: SqlBulkCopy nhanh hơn rất nhiều so với Add + SaveChanges
public static async Task BulkInsertAsync(string connStr, IEnumerable<PriceRow> rows, CancellationToken ct)
{
    var table = new DataTable();
    table.Columns.Add("Sku", typeof(string));
    table.Columns.Add("Price", typeof(decimal));
    foreach (var r in rows) table.Rows.Add(r.Sku, r.Price);

    await using var conn = new SqlConnection(connStr);
    await conn.OpenAsync(ct);
    using var bulk = new SqlBulkCopy(conn) { DestinationTableName = "dbo.Prices", BatchSize = 5_000 };
    bulk.ColumnMappings.Add("Sku", "Sku");
    bulk.ColumnMappings.Add("Price", "Price");
    await bulk.WriteToServerAsync(table, ct);
}
public record PriceRow(string Sku, decimal Price);
```

Lưu ý batch quá lớn: transaction dài giữ khoá lâu, log DB phình — chia lô vài nghìn dòng.

### 2.4. Keyset pagination

**Offset pagination** (`OFFSET 100000 ROWS FETCH NEXT 20`) bắt DB đọc rồi bỏ 100.000 dòng → trang càng sâu càng chậm; dữ liệu chèn thêm trong lúc lật trang gây trùng/sót.

**Keyset (seek) pagination**: nhớ khoá của phần tử cuối trang trước, lấy các dòng "sau" khoá đó — dùng index seek, thời gian **không đổi** dù ở trang nào.

| Tiêu chí | Offset | Keyset |
|---|---|---|
| Hiệu năng trang sâu | Giảm tuyến tính | Hằng số (index seek) |
| Nhảy tới trang N | Được | Không (chỉ trước/sau) |
| Ổn định khi dữ liệu thay đổi | Trùng/sót | Ổn định |
| Hợp với | Admin, ít dữ liệu | Feed, API công khai, infinite scroll |

```csharp
// Sắp xếp theo (CreatedAt DESC, Id DESC) — Id để phá hoà khi trùng CreatedAt
// Index cần có: CREATE INDEX IX_Orders_Created ON Orders(CreatedAt DESC, Id DESC)
public record OrderCursor(DateTime CreatedAt, long Id);

public async Task<(List<OrderDto> Items, string? Next)> GetPageAsync(
    string? cursor, int pageSize, CancellationToken ct)
{
    var query = db.Orders.AsNoTracking();

    if (cursor is not null)
    {
        var c = JsonSerializer.Deserialize<OrderCursor>(Convert.FromBase64String(cursor))!;
        // "Sau" phần tử cuối theo thứ tự giảm dần
        query = query.Where(o => o.CreatedAt < c.CreatedAt
                              || (o.CreatedAt == c.CreatedAt && o.Id < c.Id));
    }

    var items = await query
        .OrderByDescending(o => o.CreatedAt).ThenByDescending(o => o.Id)
        .Take(pageSize + 1)                                   // lấy dư 1 để biết còn trang sau
        .Select(o => new OrderDto(o.Id, o.CreatedAt, o.Total))
        .ToListAsync(ct);

    string? next = null;
    if (items.Count > pageSize)
    {
        items.RemoveAt(pageSize);
        var last = items[^1];
        next = Convert.ToBase64String(JsonSerializer.SerializeToUtf8Bytes(new OrderCursor(last.CreatedAt, last.Id)));
    }
    return (items, next); // cursor mờ (opaque) để client không phụ thuộc cấu trúc
}
public record OrderDto(long Id, DateTime CreatedAt, decimal Total);
```

**Kết quả mong đợi:** với bảng vài triệu dòng, mọi trang trả về trong vài ms; execution plan là *Index Seek* thay vì *Scan*.

## 3. Native AOT và trimming

### 3.1. Khởi động của ứng dụng .NET thông thường

App .NET bình thường chứa IL; lúc chạy, **JIT** biên dịch phương thức thành mã máy khi gọi lần đầu (Tiered compilation: tier 0 nhanh, tier 1 tối ưu sau). Hệ quả: khởi động tốn thời gian JIT, cần runtime đầy đủ, bộ nhớ cao hơn. Các mức tối ưu:

| Kỹ thuật | Cách làm | Hiệu quả | Hạn chế |
|---|---|---|---|
| ReadyToRun (R2R) | Biên dịch trước một phần, vẫn có JIT | Khởi động nhanh hơn, tương thích gần như 100% | File to hơn |
| Trimming | Cắt bỏ code không dùng | File nhỏ hơn | Reflection có thể vỡ |
| Native AOT | Biên dịch toàn bộ ra mã máy, không JIT | Khởi động rất nhanh, RAM thấp, file đơn | Nhiều giới hạn (dưới đây) |

### 3.2. Trimming

Trimmer (ILLink) phân tích tĩnh, bỏ các kiểu/phương thức không được tham chiếu. Vấn đề: code dùng **reflection** (`Type.GetType("...")`, `Activator.CreateInstance`, serializer dựa reflection, DI quét assembly) gọi tới thứ trimmer tưởng không dùng → lỗi lúc chạy. Trimmer phát **cảnh báo** (IL2026, IL2070…) — phải xử lý hết, không được bỏ qua.

```xml
<PropertyGroup>
  <PublishTrimmed>true</PublishTrimmed>
  <!-- Cảnh báo đã bật mặc định khi trim; xử lý bằng cách sửa code hoặc chú thích -->
</PropertyGroup>
```

Cách làm code thân thiện với trimming: dùng source generator thay reflection (System.Text.Json `JsonSerializerContext`, `LoggerMessage`, Regex generator, config binding generator), chú thích `[DynamicallyAccessedMembers]` để báo trimmer giữ lại thành viên.

### 3.3. Native AOT

```bash
dotnet new webapiaot -n AotApi   # template minimal API sẵn sàng cho AOT
cd AotApi && dotnet publish -c Release -r linux-x64
```

```xml
<PropertyGroup>
  <PublishAot>true</PublishAot>
  <InvariantGlobalization>true</InvariantGlobalization> <!-- bỏ ICU nếu không cần văn hoá -->
</PropertyGroup>
```

```csharp
// Program.cs của app AOT: JSON phải dùng source generator
using System.Text.Json.Serialization;

var builder = WebApplication.CreateSlimBuilder(args); // builder tối giản cho AOT
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.TypeInfoResolverChain.Insert(0, AppJsonContext.Default));

var app = builder.Build();
app.MapGet("/todos/{id:int}", (int id) => new Todo(id, "Học Native AOT", false));
app.Run();

public record Todo(int Id, string Title, bool Done);

[JsonSerializable(typeof(Todo))]
[JsonSerializable(typeof(Todo[]))]
internal partial class AppJsonContext : JsonSerializerContext;
```

**Kết quả mong đợi:** thư mục `bin/Release/net9.0/linux-x64/publish/` có một file thực thi native, không cần cài .NET runtime; khởi động cỡ vài chục ms và bộ nhớ thấp hơn đáng kể so với bản JIT (đo trên máy bạn bằng `time ./AotApi` và `ps`/`dotnet-counters`). Cần toolchain native (clang/gcc trên Linux, MSVC trên Windows) khi publish.

**Giới hạn của Native AOT (.NET 8/9):**
- Không nạp assembly động, không `Reflection.Emit`, reflection bị hạn chế (như trimming).
- ASP.NET Core: hỗ trợ minimal API, gRPC, health check, JWT...; **không** hỗ trợ MVC controllers, Razor Pages, Blazor Server, SignalR (một phần).
- EF Core: hỗ trợ AOT còn ở mức thử nghiệm (compiled model, precompiled query) — chưa nên dùng cho production phức tạp; Dapper có bản AOT (Dapper.AOT).
- Nhiều thư viện bên thứ ba chưa tương thích → kiểm tra cảnh báo khi publish.
- Thời gian build lâu hơn; debug/profiling khác bản JIT; không có tiered PGO động nên throughput **đỉnh** có thể thấp hơn JIT một chút ở app chạy lâu.

### 3.4. Khi nào nên dùng

| Tình huống | Nên dùng? |
|---|---|
| Serverless (Azure Functions, Lambda) — cold start quan trọng | ✅ Native AOT |
| Microservice nhỏ, scale-to-zero, autoscale nhanh | ✅ Native AOT |
| CLI tool, sidecar, container mật độ cao (RAM giới hạn) | ✅ Native AOT |
| API lớn dùng MVC, EF Core, nhiều thư viện reflection | ❌ Dùng R2R + tối ưu thường |
| Service chạy lâu, quan tâm throughput đỉnh | ❌ JIT với Dynamic PGO thường tốt hơn |
| Muốn giảm khởi động mà không đổi code | ✅ ReadyToRun (`<PublishReadyToRun>true</PublishReadyToRun>`) |

Các tối ưu bộ nhớ khác không cần AOT: chọn chế độ GC phù hợp (Server GC mặc định cho ASP.NET Core — throughput cao, RAM nhiều; Workstation GC hoặc `DOTNET_GCHeapHardLimit` cho container nhỏ); **DATAS** (Dynamic Adaptation To Application Sizes) — bật mặc định từ .NET 9 với Server GC, tự điều chỉnh số heap theo tải giúp giảm bộ nhớ khi tải thấp; image container chiseled để nhỏ gọn.

::: tip Câu trả lời mẫu
"Native AOT cho khởi động nhanh và bộ nhớ thấp, rất hợp serverless và microservice nhỏ autoscale nhanh. Nhưng nó loại bỏ reflection động, MVC, nhiều thư viện, và EF Core chưa hỗ trợ đầy đủ. Với API nghiệp vụ lớn, tôi dùng ReadyToRun, tối ưu cấp phát và cấu hình GC, rồi đo; chỉ chuyển sang AOT khi cold start là vấn đề có số liệu."
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao giảm cấp phát lại cải thiện latency p99?</summary>

Cấp phát nhiều → GC chạy thường xuyên; mỗi lần GC (đặc biệt Gen 2/LOH) tốn CPU và có thể tạm dừng các thread → request trúng lúc GC bị chậm, thể hiện ở p99. Giảm cấp phát (Span, pooling, tránh LINQ/closure trên hot path) giảm tần suất và chi phí GC, giảm cả CPU lẫn latency đuôi.

</details>

<details class="qa"><summary>Những bẫy khi dùng <code>ArrayPool</code>?</summary>

Mảng thuê có thể lớn hơn yêu cầu và chứa dữ liệu cũ → luôn dùng độ dài thực tế; phải trả trong `finally`; không dùng mảng sau khi trả (lỗi khó tìm do người khác đang dùng); trả hai lần là lỗi; dữ liệu nhạy cảm thì `clearArray: true`; không trả mảng không thuê từ pool.

</details>

<details class="qa"><summary>Lỗi "max pool size was reached" — bạn xử lý thế nào?</summary>

Không tăng Max Pool Size ngay. Tìm nguyên nhân giữ kết nối lâu: quên dispose, query chậm (xem plan/index), transaction dài, sync-over-async gây starvation khiến kết nối không được trả kịp, gọi HTTP bên trong lúc mở kết nối. Kiểm tra tổng kết nối = số instance × pool so với giới hạn DB. Kích thước cần ≈ throughput × thời gian giữ kết nối.

</details>

<details class="qa"><summary>Keyset pagination khác offset thế nào? Nhược điểm?</summary>

Keyset lọc theo khoá của phần tử cuối trang trước (`WHERE (CreatedAt, Id) < cursor`) trên index → index seek, thời gian không đổi ở mọi trang, ổn định khi dữ liệu thay đổi. Offset phải đọc và bỏ N dòng → trang sâu chậm, dễ trùng/sót. Nhược điểm keyset: không nhảy tới trang bất kỳ, cần thứ tự sắp xếp xác định (thêm Id phá hoà) và index phù hợp.

</details>

<details class="qa"><summary>Khi nào bạn chọn Native AOT, khi nào không?</summary>

Chọn khi cold start và bộ nhớ là vấn đề đo được: serverless, scale-to-zero, CLI, container mật độ cao, microservice nhỏ dùng minimal API. Không chọn cho app dùng MVC/Razor, EF Core phức tạp, nhiều thư viện reflection, hoặc service chạy lâu cần throughput đỉnh (JIT + Dynamic PGO tốt hơn). Lựa chọn trung gian: ReadyToRun.

</details>

## Nhớ nhanh

- Chỉ tối ưu hot path đã đo; đo bằng `[MemoryDiagnoser]`, Allocation Rate, % Time in GC.
- `Span`/`ReadOnlySpan` cắt dữ liệu không sao chép; `Memory` khi cần async/lưu field.
- `ArrayPool`: thuê/trả trong `finally`, dùng độ dài thực; `ObjectPool` cho `StringBuilder`.
- Hot path: vòng lặp thay LINQ, lambda `static`, capacity khởi tạo, tránh closure.
- Async từ đầu tới cuối; `Task.WhenAll` cho I/O độc lập; không song song trên một DbContext.
- Pool cạn = giữ kết nối lâu; `IHttpClientFactory` cho HTTP; `AddDbContextPool`.
- Batch: `SaveChanges`, `ExecuteUpdate`, `SqlBulkCopy`; keyset pagination với `(CreatedAt, Id)` + index.
- Native AOT: khởi động nhanh, RAM thấp; mất reflection động/MVC; ReadyToRun là phương án an toàn.

[← Về Tuần 6](/weeks/week-6)
