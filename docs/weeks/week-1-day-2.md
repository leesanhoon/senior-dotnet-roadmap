# Tuần 1 · Ngày 2 – Bộ nhớ & GC

::: info Hôm nay học gì
Garbage Collector giúp bạn không phải `free` bộ nhớ, nhưng không giúp bạn khỏi memory leak, GC pause dài hay rò rỉ file handle/connection. Bài này đi từ cách GC chia thế hệ, LOH/POH, chế độ Server/Workstation, đến Dispose pattern và các kiểu leak kinh điển — những câu hỏi gần như chắc chắn gặp ở vòng Senior. Thời lượng ước tính: 80–90 phút.
:::

## Checklist hôm nay

<Task id="w1-4">Đọc: GC generations (0/1/2), LOH, POH, Workstation vs Server GC</Task>

<Task id="w1-5"><code>IDisposable</code>, <code>using</code>, finalizer, Dispose pattern, <code>SafeHandle</code></Task>

<Task id="w1-6">Memory leak hay gặp: event handler, static, closure, timer</Task>

## 1. GC generations, LOH, POH, Workstation vs Server GC

### 1.1. GC làm gì, nhìn từ gốc

Managed heap là vùng bộ nhớ mà `new` cấp phát. Cấp phát cực nhanh: runtime giữ một con trỏ "chỗ trống tiếp theo" và chỉ việc tăng nó (*bump pointer allocation*). Khi vùng cấp phát đầy, GC chạy:

1. **Mark**: bắt đầu từ các **GC root** — biến cục bộ đang sống trên stack, field `static`, handle (GCHandle), CPU register, hàng đợi finalizer — đi theo tham chiếu và đánh dấu mọi object còn *reachable*.
2. **Sweep/Compact**: object không được đánh dấu là rác. GC thường **nén** (compact): dời object sống lại gần nhau, cập nhật mọi tham chiếu → heap liền mạch, cấp phát tiếp vẫn bằng bump pointer.

Quan trọng: GC dựa trên **reachability**, không phải "còn dùng hay không". Object bạn không còn cần nhưng vẫn bị một root giữ tham chiếu → **không bao giờ được thu** → đó chính là memory leak trong .NET.

### 1.2. Vì sao chia thế hệ (generations)?

Quét toàn bộ heap mỗi lần rất đắt. GC .NET dựa trên **giả thuyết thế hệ** (generational hypothesis): *hầu hết object chết trẻ* (biến tạm, DTO của một request, chuỗi trung gian), object đã sống lâu thì có xu hướng sống tiếp (cache, singleton).

```
 new ──▶ Gen0 ──sống sót──▶ Gen1 ──sống sót──▶ Gen2
         (nhỏ, GC rất       (bộ đệm giữa)      (object sống lâu,
          thường xuyên)                         full GC đắt)
```

| Thế hệ | Chứa gì | Tần suất GC | Chi phí |
|---|---|---|---|
| Gen0 | Object mới | Rất thường | Rất rẻ |
| Gen1 | Sống qua 1 GC | Thường | Rẻ |
| Gen2 | Object sống lâu | Hiếm | Đắt (full GC) |

- GC Gen0 chỉ quét Gen0; GC Gen1 quét Gen0+1; GC Gen2 (full GC) quét tất cả.
- Làm sao GC Gen0 biết object Gen2 có trỏ xuống Gen0 không mà không quét Gen2? Nhờ **card table** + **write barrier**: mỗi lần gán tham chiếu vào field, runtime đánh dấu vùng nhớ đó là "bẩn", GC Gen0 chỉ cần quét các vùng bẩn của Gen2.
- **Mid-life crisis**: object sống vừa đủ lâu để lên Gen2 rồi mới chết (ví dụ cache có TTL 5 phút) → làm full GC thường xuyên. Đây là anti-pattern hiệu năng hay gặp.

Bạn có thể quan sát thế hệ:

```csharp
var obj = new object();
Console.WriteLine(GC.GetGeneration(obj)); // 0
GC.Collect();                              // chỉ để demo, KHÔNG gọi trong code thật
Console.WriteLine(GC.GetGeneration(obj)); // 1
GC.Collect();
Console.WriteLine(GC.GetGeneration(obj)); // 2
Console.WriteLine($"Gen0 đã chạy {GC.CollectionCount(0)} lần");
```

::: warning
Gần như không bao giờ gọi `GC.Collect()` trong production. Nó phá vỡ heuristic của GC, thăng hạng object không cần thiết và gây pause.
:::

### 1.3. LOH – Large Object Heap

Object có kích thước **≥ 85.000 byte** (thường là mảng lớn: `byte[]` 100KB, `List<T>` có mảng nội bộ lớn, chuỗi rất dài) được cấp phát thẳng vào **LOH**.

- LOH về mặt logic thuộc **Gen2** → chỉ được thu khi full GC.
- Mặc định **không compact** (vì dời object lớn tốn kém) → dùng free-list → **phân mảnh**: còn nhiều chỗ trống rải rác nhưng không đủ liền mạch cho mảng mới → heap phình.
- Cấp phát LOH đắt hơn (phải xoá trắng bộ nhớ lớn).

Kịch bản thực tế: API đọc file upload vào `MemoryStream` → mỗi request tạo mảng vài MB trên LOH → full GC liên tục, RAM tăng dần.

Giải pháp:

```csharp
using System.Buffers;

// Thuê buffer từ pool thay vì new byte[1_000_000] mỗi lần
byte[] buffer = ArrayPool<byte>.Shared.Rent(1_000_000);
try
{
    // dùng buffer... chú ý: Rent có thể trả mảng LỚN HƠN yêu cầu
}
finally
{
    ArrayPool<byte>.Shared.Return(buffer);
}

// Khi thật cần nén LOH một lần (ví dụ sau khi xử lý batch lớn):
System.Runtime.GCSettings.LargeObjectHeapCompactionMode =
    System.Runtime.GCLargeObjectHeapCompactionMode.CompactOnce;
GC.Collect();
```

Ngoài ra: `RecyclableMemoryStream` (thư viện Microsoft.IO.RecyclableMemoryStream), stream thẳng thay vì đọc hết vào bộ nhớ, `System.IO.Pipelines`.

### 1.4. POH – Pinned Object Heap (.NET 5+)

Khi truyền buffer managed cho code native hoặc cho I/O của OS, buffer phải **pinned** (ghim) — GC không được dời nó trong lúc native đang dùng. Object bị ghim giữa Gen0 làm GC không compact được vùng đó → phân mảnh.

**POH** là heap riêng cho object được ghim từ đầu, tách chúng khỏi Gen0/1/2:

```csharp
// Cấp phát mảng trực tiếp trên POH, ghim vĩnh viễn, không cản trở compact
byte[] ioBuffer = GC.AllocateArray<byte>(4096, pinned: true);
// hoặc không cần xoá trắng:
byte[] fast = GC.AllocateUninitializedArray<byte>(4096, pinned: true);
```

Dùng cho buffer sống lâu dùng với socket/native. Runtime (Kestrel, Sockets) đã dùng nội bộ; code ứng dụng hiếm khi cần.

### 1.5. Workstation vs Server GC, Concurrent/Background GC

| Chế độ | Heap & thread GC | Ưu tiên | Mặc định cho |
|---|---|---|---|
| Workstation | 1 heap, GC trên thread gây ra | Ít RAM, độ trễ | Desktop, console |
| Server | 1 heap + 1 thread GC mỗi core | Throughput | ASP.NET Core |

- **Server GC** dùng nhiều RAM hơn hẳn (mỗi core một heap, Gen0 budget lớn). Trong container giới hạn CPU/RAM, điều này có thể gây ngạc nhiên.
- **DATAS** (Dynamic Adaptation To Application Sizes): bật mặc định với Server GC từ **.NET 9**, tự điều chỉnh số heap theo tải → giảm mạnh RAM cho app tải nhẹ.
- **Background GC** (mặc định bật): Gen2 được thu song song với thread của app; Gen0/1 vẫn phải dừng (*stop-the-world*) nhưng rất ngắn.

Cấu hình trong `.csproj`:

```xml
<PropertyGroup>
  <ServerGarbageCollector>true</ServerGarbageCollector>
  <ConcurrentGarbageCollection>true</ConcurrentGarbageCollection>
  <!-- .NET 9: tắt DATAS nếu muốn hành vi Server GC cũ -->
  <GarbageCollectionAdaptationMode>0</GarbageCollectionAdaptationMode>
</PropertyGroup>
```

Hoặc biến môi trường: `DOTNET_gcServer=1`, `DOTNET_GCHeapHardLimit=0x20000000` (giới hạn heap 512MB).

### 1.6. Quan sát GC trong thực tế

```bash
dotnet tool install -g dotnet-counters
dotnet-counters monitor -p <PID> --counters System.Runtime
# Xem: GC Heap Size, Gen 0/1/2 GC Count, % Time in GC, LOH Size, Allocation Rate
```

Chỉ số đáng lo: `% Time in GC` cao kéo dài (> 10–20%), Gen2 count tăng nhanh, allocation rate hàng trăm MB/s với API đơn giản.

## 2. `IDisposable`, `using`, finalizer, Dispose pattern, `SafeHandle`

### 2.1. Vấn đề: GC không biết tài nguyên unmanaged

GC chỉ quản lý **bộ nhớ managed**. File handle, socket, DB connection, mutex, bộ nhớ native… là tài nguyên của OS. Object `FileStream` có thể chỉ chiếm vài chục byte trên heap, GC không có lý do gì để vội thu nó, trong khi file vẫn bị khoá. Connection pool có thể cạn trong vài giây nếu connection không được trả.

→ Cần cơ chế giải phóng **chủ động, xác định thời điểm** (deterministic): `IDisposable.Dispose()`.

### 2.2. `using` statement và `using` declaration

```csharp
// using statement: Dispose ở cuối block, kể cả khi có exception
using (var conn = new SqlConnection(cs))
{
    conn.Open();
    // ...
} // conn.Dispose() ở đây

// using declaration (C# 8): Dispose khi ra khỏi scope bao quanh
void Process(string path)
{
    using var stream = File.OpenRead(path);
    using var reader = new StreamReader(stream);
    Console.WriteLine(reader.ReadLine());
} // reader.Dispose() rồi stream.Dispose() — thứ tự ngược khai báo

// Async: IAsyncDisposable
await using var db = new AppDbContext();
```

Compiler dịch `using` thành `try { ... } finally { x?.Dispose(); }`.

### 2.3. Finalizer

Finalizer (cú pháp `~ClassName()`) là "lưới an toàn": nếu dev quên `Dispose`, GC sẽ gọi finalizer trước khi thu object để giải phóng tài nguyên unmanaged.

Nhưng finalizer **rất đắt**:

1. Object có finalizer được ghi vào *finalization queue* ngay khi tạo.
2. Khi GC thấy nó chết, không thu ngay mà chuyển sang *f-reachable queue* → object **sống thêm ít nhất một lần GC** và bị thăng hạng (thường lên Gen1/Gen2).
3. Một **thread finalizer duy nhất** chạy lần lượt các finalizer — nếu một finalizer bị treo, mọi finalizer khác kẹt, bộ nhớ tăng.
4. Không đảm bảo thứ tự, không đảm bảo thời điểm, không được dùng object managed khác (có thể đã bị finalize).

→ Chỉ viết finalizer khi class **trực tiếp** giữ handle unmanaged thô (`IntPtr`). Trong 99% trường hợp: dùng `SafeHandle` và **không viết finalizer**.

### 2.4. Dispose pattern đầy đủ

Pattern chuẩn cho class *có thể bị kế thừa* và giữ tài nguyên:

```csharp
public class ResourceHolder : IDisposable
{
    private readonly FileStream _stream;          // managed resource implement IDisposable
    private IntPtr _nativeBuffer;                 // unmanaged thô (chỉ để minh hoạ)
    private bool _disposed;

    public ResourceHolder(string path)
    {
        _stream = File.OpenRead(path);
        _nativeBuffer = System.Runtime.InteropServices.Marshal.AllocHGlobal(1024);
    }

    public void Dispose()
    {
        Dispose(disposing: true);
        GC.SuppressFinalize(this); // đã dọn rồi → GC khỏi chạy finalizer, object chết sớm
    }

    protected virtual void Dispose(bool disposing)
    {
        if (_disposed) return;          // Dispose phải gọi được nhiều lần an toàn
        if (disposing)
        {
            // Chỉ khi gọi từ Dispose(): được phép đụng object managed khác
            _stream.Dispose();
        }
        // Luôn dọn unmanaged (cả từ Dispose lẫn finalizer)
        if (_nativeBuffer != IntPtr.Zero)
        {
            System.Runtime.InteropServices.Marshal.FreeHGlobal(_nativeBuffer);
            _nativeBuffer = IntPtr.Zero;
        }
        _disposed = true;
    }

    ~ResourceHolder() => Dispose(disposing: false); // lưới an toàn

    public int ReadByte()
    {
        ObjectDisposedException.ThrowIf(_disposed, this); // .NET 7+
        return _stream.ReadByte();
    }
}
```

Tại sao tham số `disposing`? Khi chạy từ finalizer, các object managed mà ta tham chiếu có thể đã bị finalize/thu rồi, nên chỉ được dọn unmanaged.

Phiên bản đơn giản cho class `sealed` chỉ giữ tài nguyên managed (trường hợp phổ biến nhất):

```csharp
public sealed class ReportWriter : IDisposable
{
    private readonly StreamWriter _writer;
    public ReportWriter(string path) => _writer = new StreamWriter(path);
    public void Write(string line) => _writer.WriteLine(line);
    public void Dispose() => _writer.Dispose(); // không cần finalizer, không cần SuppressFinalize
}
```

### 2.5. `SafeHandle` – cách hiện đại

`SafeHandle` (và các lớp con như `SafeFileHandle`, `SafeWaitHandle`) bọc handle native, **tự có finalizer critical** được runtime đảm bảo chạy, đếm tham chiếu để tránh *handle recycling attack*, và an toàn khi có exception bất đồng bộ.

```csharp
using Microsoft.Win32.SafeHandles;
using System.Runtime.InteropServices;

// Tự định nghĩa SafeHandle cho buffer native
public sealed class NativeBufferHandle : SafeHandleZeroOrMinusOneIsInvalid
{
    public NativeBufferHandle(int size) : base(ownsHandle: true)
        => SetHandle(Marshal.AllocHGlobal(size));

    protected override bool ReleaseHandle()
    {
        Marshal.FreeHGlobal(handle);
        return true;
    }
}

// Class dùng nó KHÔNG cần finalizer
public sealed class NativeBuffer : IDisposable
{
    private readonly NativeBufferHandle _handle = new(1024);
    public void Dispose() => _handle.Dispose();
}
```

### 2.6. `IAsyncDisposable`

Cho tài nguyên cần dọn bất đồng bộ (flush xuống network, đóng kết nối có bắt tay): `DbContext`, `Utf8JsonWriter`, `HttpResponse` body stream, `ServiceProvider`.

```csharp
public sealed class BatchUploader : IAsyncDisposable
{
    private readonly List<string> _pending = new();
    public void Add(string item) => _pending.Add(item);

    public async ValueTask DisposeAsync()
    {
        // flush phần còn lại trước khi huỷ
        if (_pending.Count > 0) await UploadAsync(_pending);
    }
    private static Task UploadAsync(List<string> items) => Task.Delay(10);
}

await using var up = new BatchUploader();
up.Add("x");
```

### 2.7. So sánh

| Cơ chế | Ai gọi | Khi nào | Dùng cho |
|---|---|---|---|
| `Dispose()` | Code của bạn | Xác định | Mọi tài nguyên |
| `DisposeAsync()` | Code (`await using`) | Xác định | Dọn cần I/O |
| Finalizer | Thread finalizer | Không xác định | Lưới an toàn cho unmanaged thô |
| `SafeHandle` | Runtime | Xác định + an toàn | Bọc handle native |

::: tip DI container và Dispose
Trong ASP.NET Core, service đăng ký vào DI mà implement `IDisposable` sẽ được container dispose khi scope kết thúc (scoped/transient) hoặc khi app tắt (singleton). **Đừng** tự `Dispose` service được inject. Nhưng transient disposable resolve từ root provider sẽ bị giữ tới khi app tắt → leak.
:::

## 3. Memory leak hay gặp: event handler, static, closure, timer

Nhắc lại định nghĩa: leak trong .NET = object không còn cần nhưng **vẫn reachable từ một GC root**. Dưới đây là các thủ phạm kinh điển.

### 3.1. Event handler không huỷ đăng ký

`publisher.SomeEvent += subscriber.Handler` → delegate trong publisher giữ tham chiếu tới `subscriber`. Nếu publisher sống lâu (singleton, static), mọi subscriber sống theo.

```csharp
public class PriceFeed // singleton, sống suốt app
{
    public event EventHandler<decimal>? PriceChanged;
    public void Publish(decimal p) => PriceChanged?.Invoke(this, p);
}

public class PriceWidget : IDisposable // tạo mỗi khi mở màn hình
{
    private readonly PriceFeed _feed;
    private readonly byte[] _bigData = new byte[1_000_000];

    public PriceWidget(PriceFeed feed)
    {
        _feed = feed;
        _feed.PriceChanged += OnPrice;   // feed giữ tham chiếu tới widget
    }
    private void OnPrice(object? s, decimal p) => Console.WriteLine(p);

    // SỬA: huỷ đăng ký khi widget không còn dùng
    public void Dispose() => _feed.PriceChanged -= OnPrice;
}
```

Quên `-=` → mỗi lần mở màn hình leak 1MB. Ngoài huỷ đăng ký, có thể dùng *weak event pattern* (WPF `WeakEventManager`) khi vòng đời khó kiểm soát.

### 3.2. Static và cache không giới hạn

Field `static` là GC root sống suốt đời app.

```csharp
public static class BadCache
{
    // Mỗi key mới thêm vào, không bao giờ bị xoá → phình mãi
    private static readonly Dictionary<string, Report> _cache = new();
    public static Report Get(string key) =>
        _cache.TryGetValue(key, out var r) ? r : _cache[key] = Load(key);
    private static Report Load(string k) => new Report();
}
public class Report { }
```

Sửa: dùng `IMemoryCache` với `SizeLimit` + expiration, hoặc `HybridCache` (.NET 9). Một biến thể khác: singleton service giữ `List<T>` "log tạm", dictionary theo userId/sessionId không bao giờ dọn.

### 3.3. Closure giữ object ngoài ý muốn

Lambda capture biến → compiler tạo class ẩn (*display class*) chứa biến đó. Nếu lambda sống lâu (đăng ký vào event, lưu vào cache, timer), mọi thứ nó capture cũng sống lâu — kể cả `this`.

```csharp
public class OrderProcessor
{
    private readonly byte[] _hugeBuffer = new byte[10_000_000];

    public void Register(PriceFeed feed)
    {
        // Lambda dùng _hugeBuffer → capture 'this' → feed (singleton) giữ cả OrderProcessor
        feed.PriceChanged += (s, p) => Console.WriteLine(_hugeBuffer.Length + p);
    }
}
```

Một bẫy tinh vi: nhiều lambda trong cùng method **dùng chung một display class**. Lambda A chỉ capture biến nhỏ nhưng vì lambda B capture biến lớn trong cùng scope, A cũng giữ biến lớn. Dùng `static` lambda (C# 9) để compiler báo lỗi nếu vô tình capture:

```csharp
Func<int, int> square = static x => x * x; // không được capture gì
```

### 3.4. Timer

`System.Threading.Timer` được runtime giữ (qua timer queue) cho tới khi dispose; callback của nó giữ `this`.

```csharp
public sealed class Poller : IDisposable
{
    private readonly Timer _timer;
    public Poller()
    {
        // Timer giữ callback → giữ Poller. Không Dispose → chạy mãi, leak mãi
        _timer = new Timer(_ => Poll(), null, TimeSpan.Zero, TimeSpan.FromSeconds(5));
    }
    private void Poll() => Console.WriteLine("poll");
    public void Dispose() => _timer.Dispose();
}
```

Trong code mới, ưu tiên `PeriodicTimer` trong `BackgroundService` — vòng đời gắn với `CancellationToken`, dễ kiểm soát:

```csharp
public class PollWorker : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            Console.WriteLine("poll");
        }
    }
}
```

### 3.5. Các thủ phạm khác cần kể khi phỏng vấn

- **Captive dependency**: singleton giữ scoped service (học kỹ Tuần 2).
- `HttpClient` tạo mới liên tục → không phải leak bộ nhớ mà là cạn socket.
- `CancellationTokenSource` liên kết (`CreateLinkedTokenSource`) không dispose → đăng ký callback tích tụ trên token cha sống lâu.
- `ThreadLocal<T>`, `AsyncLocal<T>` giữ object lớn.
- Không dispose `IServiceScope` tạo thủ công.
- EF Core `DbContext` sống lâu → change tracker tích tụ hàng nghìn entity.

### 3.6. Quy trình điều tra leak

```bash
# 1. Xác nhận: heap tăng đều không giảm sau GC
dotnet-counters monitor -p <PID> --counters System.Runtime

# 2. Chụp heap 2 lần cách nhau (ví dụ trước và sau 1000 request)
dotnet tool install -g dotnet-gcdump
dotnet-gcdump collect -p <PID> -o before.gcdump
# ... tạo tải ...
dotnet-gcdump collect -p <PID> -o after.gcdump

# 3. Mở bằng Visual Studio / PerfView, so sánh: kiểu nào tăng số lượng?
#    Xem "paths to root" để biết ai đang giữ nó.
```

Với dump đầy đủ: `dotnet-dump collect` rồi `dotnet-dump analyze` với lệnh SOS `dumpheap -stat`, `gcroot <địa chỉ>`.

## Tự kiểm tra

<details class="qa"><summary>Giải thích GC generations và vì sao thiết kế như vậy.</summary>

Dựa trên giả thuyết đa số object chết trẻ. Object mới vào Gen0; sống sót qua GC thì lên Gen1, rồi Gen2. GC Gen0 chỉ quét vùng nhỏ nên rất rẻ và chạy thường xuyên; full GC (Gen2) đắt nên hiếm. Card table + write barrier giúp GC thế hệ trẻ biết tham chiếu từ Gen2 xuống mà không quét Gen2. Anti-pattern: object sống "nửa vời" lên Gen2 rồi mới chết (mid-life crisis) → full GC nhiều.

</details>

<details class="qa"><summary>LOH là gì, vì sao gây vấn đề, xử lý thế nào?</summary>

Object ≥ 85.000 byte vào LOH, thuộc Gen2 nên chỉ thu khi full GC, mặc định không compact → phân mảnh và RAM phình; cấp phát còn phải xoá trắng vùng lớn. Xử lý: `ArrayPool<T>`, `RecyclableMemoryStream`, streaming thay vì buffer toàn bộ, tránh `List<T>` tăng dần tới kích thước lớn (đặt capacity), khi cần thì `CompactOnce`.

</details>

<details class="qa"><summary>Server GC khác Workstation GC thế nào? Lưu ý gì khi chạy trong container?</summary>

Server GC: mỗi core một heap và một thread GC, Gen0 budget lớn → throughput cao, dùng nhiều RAM; mặc định cho ASP.NET Core. Workstation: một heap, tiết kiệm RAM, phù hợp desktop. Trong container giới hạn RAM, Server GC có thể chiếm nhiều bộ nhớ → cân nhắc `GCHeapHardLimit`, giới hạn số heap, hoặc dựa vào DATAS (mặc định từ .NET 9) để tự co theo tải.

</details>

<details class="qa"><summary>Vì sao cần cả <code>Dispose</code> lẫn finalizer? Tại sao gọi <code>GC.SuppressFinalize</code>?</summary>

`Dispose` giải phóng xác định, do code gọi. Finalizer là lưới an toàn nếu quên Dispose, chỉ cho unmanaged. Object có finalizer phải sống thêm một vòng GC và chờ thread finalizer — đắt. `GC.SuppressFinalize(this)` trong `Dispose()` báo GC bỏ qua finalizer vì đã dọn rồi, object được thu ngay lần GC tới. Thực tế nên dùng `SafeHandle` và không tự viết finalizer.

</details>

<details class="qa"><summary>Kể 4 nguyên nhân memory leak trong .NET và cách điều tra.</summary>

Event handler không `-=` trên publisher sống lâu; static collection/cache không giới hạn; closure capture `this`/object lớn và được lưu lâu; `Timer` không dispose; ngoài ra captive dependency, `DbContext` sống lâu. Điều tra: `dotnet-counters` xác nhận heap tăng, `dotnet-gcdump` chụp 2 snapshot so sánh kiểu tăng, xem đường tới root (gcroot) để tìm ai giữ.

</details>

<details class="qa"><summary>POH dùng để làm gì?</summary>

Pinned Object Heap (.NET 5+) chứa object được ghim từ lúc tạo (`GC.AllocateArray(..., pinned: true)`), dùng cho buffer truyền cho native/I/O sống lâu. Tách ra để object ghim không nằm giữa Gen0 cản trở compact gây phân mảnh.

</details>

## Nhớ nhanh

- Leak trong .NET = object vẫn reachable từ GC root (stack, static, handle, finalizer queue).
- Gen0 → Gen1 → Gen2; GC Gen0 rẻ, full GC đắt. Tránh object "sống nửa vời".
- LOH ≥ 85.000 byte, thu cùng Gen2, không compact mặc định → dùng `ArrayPool<T>`.
- POH cho buffer pinned. Server GC: throughput, nhiều RAM; Workstation: tiết kiệm; .NET 9 có DATAS.
- `using` = try/finally gọi Dispose. Finalizer đắt, chỉ là lưới an toàn; dùng `SafeHandle` thay vì tự viết.
- Dispose pattern: `Dispose(bool disposing)`, `GC.SuppressFinalize`, idempotent, `ObjectDisposedException.ThrowIf`.
- Thủ phạm leak: event không `-=`, static/cache vô hạn, closure capture `this`, timer không dispose.
- Công cụ: `dotnet-counters`, `dotnet-gcdump`, `dotnet-dump` (gcroot).

[← Về Tuần 1](/weeks/week-1)
