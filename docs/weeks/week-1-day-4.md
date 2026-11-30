# Tuần 1 · Ngày 4 – async/await

::: info Hôm nay học gì
async/await là chủ đề bị hỏi nhiều nhất trong phỏng vấn .NET — và cũng là nguồn bug production phổ biến nhất (deadlock, thread pool starvation, exception bị nuốt). Bài này mở nắp xem compiler biến method async thành gì, SynchronizationContext và `ConfigureAwait` hoạt động ra sao, rồi đi qua `ValueTask`, `async void`, cancellation, chạy song song và stream bất đồng bộ. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w1-10">Đọc: state machine của async/await, SynchronizationContext, <code>ConfigureAwait(false)</code></Task>

<Task id="w1-11"><code>Task</code> vs <code>ValueTask</code>, <code>async void</code>, deadlock do <code>.Result</code>/<code>.Wait()</code></Task>

<Task id="w1-12"><code>CancellationToken</code>, <code>Task.WhenAll</code>/<code>WhenAny</code>, <code>IAsyncEnumerable</code></Task>

## 1. State machine, SynchronizationContext, `ConfigureAwait(false)`

### 1.1. Vì sao cần async?

Một request web gọi DB mất 50ms. Với code đồng bộ, thread xử lý request **ngồi chờ** 50ms không làm gì — nhưng vẫn chiếm 1MB stack và một slot trong thread pool. 1000 request đồng thời = 1000 thread bị chặn. Với async, trong lúc chờ I/O, thread được trả về pool để phục vụ request khác. Khi DB trả kết quả (OS báo qua I/O completion port / epoll), phần còn lại của method được chạy tiếp trên một thread pool bất kỳ.

::: tip Câu chốt
**Không có thread nào đang chờ trong lúc I/O bất đồng bộ diễn ra** ("There is no thread" – Stephen Cleary). async cho **khả năng mở rộng** (scalability), không làm một request đơn lẻ nhanh hơn.
:::

### 1.2. Compiler biến method async thành gì

Xét method:

```csharp
public async Task<int> GetLengthAsync(HttpClient http, string url)
{
    Console.WriteLine("Bắt đầu");
    string body = await http.GetStringAsync(url);
    Console.WriteLine("Xong");
    return body.Length;
}
```

Compiler viết lại thành (đơn giản hoá) một **struct state machine** implement `IAsyncStateMachine`:

```csharp
// Mã do compiler sinh (rút gọn để hiểu, không phải code bạn viết)
struct GetLengthAsyncStateMachine : IAsyncStateMachine
{
    public int state;                                  // -1: đang chạy, 0: chờ await thứ nhất
    public AsyncTaskMethodBuilder<int> builder;        // tạo và hoàn thành Task trả về
    public HttpClient http; public string url;         // tham số → field
    private string body;                               // biến cục bộ sống qua await → field
    private TaskAwaiter<string> awaiter;

    public void MoveNext()
    {
        try
        {
            if (state == 0) goto Resume;
            Console.WriteLine("Bắt đầu");
            awaiter = http.GetStringAsync(url).GetAwaiter();
            if (!awaiter.IsCompleted)                  // chưa xong → đăng ký continuation và RETURN
            {
                state = 0;
                builder.AwaitUnsafeOnCompleted(ref awaiter, ref this); // box state machine lên heap lần đầu
                return;                                // thread được trả về caller
            }
        Resume:
            body = awaiter.GetResult();                // lấy kết quả hoặc ném exception
            Console.WriteLine("Xong");
            builder.SetResult(body.Length);            // hoàn thành Task<int>
        }
        catch (Exception ex)
        {
            builder.SetException(ex);                  // exception được lưu vào Task
        }
    }
    public void SetStateMachine(IAsyncStateMachine sm) { }
}
```

Những điều rút ra:

1. Code **trước await đầu tiên chạy đồng bộ** trên thread gọi.
2. Nếu task được await **đã hoàn thành** (`IsCompleted == true`), không có gì xảy ra — chạy tiếp đồng bộ, không trả thread, không cấp phát state machine lên heap (*fast path*).
3. Nếu chưa xong: lưu `state`, đăng ký `MoveNext` làm continuation, return. Lần đầu suspend, state machine (struct) bị box lên heap.
4. Exception không ném ra ngay mà lưu vào `Task`, ném lại khi `await` (đã unwrap, không phải `AggregateException`).
5. Biến cục bộ sống qua `await` trở thành field → vì thế `Span<T>` (ref struct) không thể vắt qua `await`.

### 1.3. SynchronizationContext

Câu hỏi: sau `await`, phần còn lại chạy trên **thread nào**? Câu trả lời: mặc định `await` *capture* "ngữ cảnh hiện tại" và quay về đó:

- Nếu `SynchronizationContext.Current != null` → post continuation vào context đó.
- Ngược lại nếu `TaskScheduler.Current` không phải mặc định → dùng scheduler đó.
- Ngược lại → chạy trên thread pool.

| Môi trường | SynchronizationContext | Ý nghĩa |
|---|---|---|
| WinForms / WPF / MAUI | Có (UI thread) | Continuation quay về UI thread để cập nhật control |
| ASP.NET (cũ, .NET Framework) | `AspNetSynchronizationContext` | Một request chỉ chạy một luồng tại một thời điểm, giữ HttpContext |
| ASP.NET Core | **Không có** | Continuation chạy trên thread pool bất kỳ |
| Console, Worker Service | Không có | Thread pool |

```csharp
// WPF: sau await vẫn ở UI thread nên gán Text được
private async void LoadButton_Click(object sender, RoutedEventArgs e)
{
    var data = await _api.GetDataAsync();   // UI không bị đơ trong lúc chờ
    ResultText.Text = data;                 // chạy trên UI thread nhờ SynchronizationContext
}
```

### 1.4. `ConfigureAwait(false)`

`ConfigureAwait(false)` nói: "không cần quay về context đã capture, chạy tiếp trên thread pool cũng được".

```csharp
// Code THƯ VIỆN (NuGet, shared lib): không biết sẽ được gọi từ UI hay không
public async Task<Config> LoadConfigAsync(string path, CancellationToken ct = default)
{
    string json = await File.ReadAllTextAsync(path, ct).ConfigureAwait(false);
    // Từ đây chạy trên thread pool, không đụng UI thread
    return System.Text.Json.JsonSerializer.Deserialize<Config>(json)!;
}
public record Config(string Name);
```

Lợi ích: (1) tránh tốn chi phí post về UI thread, (2) **tránh deadlock** khi caller lỡ chặn bằng `.Result` (xem phần 2).

Khi nào dùng?

| Loại code | `ConfigureAwait(false)`? |
|---|---|
| Thư viện dùng chung | Nên dùng ở mọi await |
| Code UI cần quay về UI thread | Không dùng |
| Code ứng dụng ASP.NET Core | Không cần (không có context), không hại |

.NET 8 bổ sung `ConfigureAwait(ConfigureAwaitOptions)` cho `Task`, ví dụ `ConfigureAwaitOptions.SuppressThrowing` (await mà không ném exception) hay `ForceYielding`.

::: warning Hiểu lầm hay gặp
`ConfigureAwait(false)` **không** đảm bảo code sau nó chạy trên thread khác — nếu task đã hoàn thành sẵn, code chạy tiếp đồng bộ ngay trên thread hiện tại (vẫn trong context cũ). Nó cũng chỉ áp dụng cho **một** await, không phải cả method.
:::

## 2. `Task` vs `ValueTask`, `async void`, deadlock do `.Result`/`.Wait()`

### 2.1. `Task` vs `ValueTask`

`Task<T>` là class → mỗi method async hoàn thành bất đồng bộ cần cấp phát một `Task` (runtime có cache cho vài giá trị phổ biến như `Task<bool>` true/false, `Task.CompletedTask`). Trên hot path mà **thường hoàn thành đồng bộ** (ví dụ cache hit), cấp phát này là lãng phí.

`ValueTask<T>` là struct, bọc **hoặc** một giá trị `T` có sẵn, **hoặc** một `Task<T>`, **hoặc** một `IValueTaskSource<T>` (cho phép tái sử dụng object, như socket của Kestrel).

```csharp
public class ProductService(IProductRepository repo)
{
    private readonly Dictionary<int, Product> _cache = new();

    // 95% lần gọi trúng cache → trả ValueTask có giá trị sẵn, không cấp phát
    public ValueTask<Product> GetAsync(int id, CancellationToken ct)
    {
        if (_cache.TryGetValue(id, out var p))
            return ValueTask.FromResult(p);
        return new ValueTask<Product>(LoadAsync(id, ct)); // trường hợp hiếm: bọc Task
    }

    private async Task<Product> LoadAsync(int id, CancellationToken ct)
    {
        var p = await repo.FindAsync(id, ct);
        _cache[id] = p;
        return p;
    }
}
public record Product(int Id, string Name);
public interface IProductRepository { Task<Product> FindAsync(int id, CancellationToken ct); }
```

Ràng buộc của `ValueTask` (vì nó có thể bọc object được tái sử dụng):

1. Chỉ **await một lần**.
2. Không await **đồng thời** từ nhiều nơi.
3. Không gọi `.Result`/`.GetAwaiter().GetResult()` khi chưa hoàn thành.
4. Cần dùng nhiều lần / `WhenAll` → gọi `.AsTask()`.

| | `Task` | `ValueTask` |
|---|---|---|
| Kiểu | Class | Struct |
| Await nhiều lần | Được | Không |
| Cấp phát khi đồng bộ | Có (trừ cache) | Không |
| Mặc định nên dùng | **Có** | Chỉ khi đo thấy lợi |

### 2.2. `async void`

Method `async void` không trả về gì để await. Hệ quả:

- Caller **không biết khi nào xong**, không chờ được.
- Exception không có `Task` để chứa → được ném thẳng lên `SynchronizationContext`; nếu không có (ASP.NET Core, console) → ném trên thread pool → **crash process**.
- Không test được dễ dàng.

```csharp
// SAI: exception làm sập app, caller không chờ được
public async void SendEmail(string to)
{
    await Task.Delay(100);
    throw new InvalidOperationException("SMTP lỗi");
}

// ĐÚNG
public async Task SendEmailAsync(string to, CancellationToken ct)
{
    await Task.Delay(100, ct);
}
```

Ngoại lệ duy nhất hợp lệ: **event handler** (chữ ký `void` do framework quy định, như `Button_Click`). Khi đó bọc toàn bộ thân trong `try/catch`. Bẫy ẩn: truyền lambda async vào tham số kiểu `Action` (ví dụ `list.ForEach(async x => await ...)`) → lambda trở thành `async void`.

### 2.3. Deadlock do `.Result` / `.Wait()`

Kịch bản kinh điển trên WinForms/WPF hoặc ASP.NET cũ:

```csharp
// Event handler trên UI thread
private void Button_Click(object sender, EventArgs e)
{
    var text = GetDataAsync().Result;   // (1) UI thread bị CHẶN chờ Task
    label.Text = text;
}

private async Task<string> GetDataAsync()
{
    await Task.Delay(1000);             // (2) capture UI SynchronizationContext
    return "xong";                      // (3) continuation muốn chạy trên UI thread...
}                                       //     ...nhưng UI thread đang bị chặn ở (1) → DEADLOCK
```

```
 UI thread: ── .Result ──▶ [chờ Task xong] ◀──────────┐
                                                       │ cần UI thread để hoàn thành
 Continuation của await ──▶ post vào UI context ───────┘  → không ai nhường ai
```

Cách sửa, theo thứ tự ưu tiên:

1. **Async all the way**: `private async void Button_Click(...) { label.Text = await GetDataAsync(); }`.
2. Trong thư viện, dùng `ConfigureAwait(false)` ở mọi await (giảm rủi ro khi caller chặn).
3. Thật sự buộc phải gọi đồng bộ (Main cũ, constructor): `Task.Run(() => GetDataAsync()).GetAwaiter().GetResult()` — chạy trên thread pool không có context. Đây là giải pháp chữa cháy.

Trong **ASP.NET Core** không có SynchronizationContext nên không deadlock kiểu này — nhưng `.Result` vẫn **chặn một thread pool thread**. Dưới tải, nhiều request cùng chặn → thread pool cạn, phải tạo thêm thread rất chậm (khoảng 1–2 thread/giây sau ngưỡng) → **thread pool starvation**: latency tăng vọt, health check timeout (học sâu ở Ngày 5).

So sánh cách lấy kết quả đồng bộ:

| Cách | Exception ném ra |
|---|---|
| `.Result` / `.Wait()` | `AggregateException` bọc ngoài |
| `.GetAwaiter().GetResult()` | Exception gốc |
| `await` | Exception gốc (khuyên dùng) |

## 3. `CancellationToken`, `Task.WhenAll`/`WhenAny`, `IAsyncEnumerable`

### 3.1. `CancellationToken` – huỷ hợp tác

.NET dùng mô hình huỷ **hợp tác** (cooperative): bên yêu cầu huỷ gọi `CancellationTokenSource.Cancel()`, bên thực thi tự kiểm tra token và dừng. Không có cơ chế "giết" task từ bên ngoài.

```csharp
public async Task<List<Order>> ExportAsync(CancellationToken ct)
{
    var result = new List<Order>();
    for (int page = 0; page < 100; page++)
    {
        ct.ThrowIfCancellationRequested();              // kiểm tra trong vòng lặp CPU
        var batch = await _repo.GetPageAsync(page, ct); // truyền tiếp xuống I/O
        result.AddRange(batch);
    }
    return result;
}

// Bên gọi: huỷ sau 5 giây
using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));
try
{
    var orders = await service.ExportAsync(cts.Token);
}
catch (OperationCanceledException)
{
    Console.WriteLine("Đã huỷ / quá thời gian");
}
```

Trong ASP.NET Core, nhận token qua tham số action — nó là `HttpContext.RequestAborted`, bị huỷ khi client ngắt kết nối:

```csharp
app.MapGet("/report", async (ReportService svc, CancellationToken ct) =>
    Results.Ok(await svc.BuildAsync(ct)));
```

Kết hợp nhiều nguồn huỷ (request bị huỷ **hoặc** timeout riêng):

```csharp
using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
using var linked = CancellationTokenSource.CreateLinkedTokenSource(requestToken, timeoutCts.Token);
await CallPartnerApiAsync(linked.Token);   // nhớ dispose linked CTS (tránh leak đăng ký)
```

Quy ước: tham số `CancellationToken ct = default` đặt **cuối cùng**; luôn truyền tiếp xuống mọi API async; catch `OperationCanceledException` (lớp cha của `TaskCanceledException`).

### 3.2. `Task.WhenAll` – chạy song song nhiều I/O

```csharp
// Tuần tự: tổng thời gian = a + b + c
var user = await GetUserAsync(id, ct);
var orders = await GetOrdersAsync(id, ct);
var points = await GetPointsAsync(id, ct);

// Song song: tổng thời gian ≈ max(a, b, c)
Task<User> userTask = GetUserAsync(id, ct);       // bắt đầu chạy ngay khi gọi
Task<List<Order>> ordersTask = GetOrdersAsync(id, ct);
Task<int> pointsTask = GetPointsAsync(id, ct);
await Task.WhenAll(userTask, ordersTask, pointsTask);
var dto = new Dashboard(userTask.Result, ordersTask.Result, pointsTask.Result); // .Result an toàn: đã xong
```

Xử lý lỗi: nếu nhiều task lỗi, `await Task.WhenAll(...)` chỉ ném **exception đầu tiên**; muốn xem hết thì giữ biến task tổng và đọc `.Exception.InnerExceptions`:

```csharp
var all = Task.WhenAll(tasks);
try { await all; }
catch
{
    foreach (var ex in all.Exception!.InnerExceptions)
        Console.WriteLine(ex.Message);
}
```

::: danger Bẫy EF Core
Không chạy song song nhiều query trên **cùng một `DbContext`** — nó không thread-safe, sẽ ném "A second operation was started on this context". Mỗi task cần context riêng (`IDbContextFactory`).
:::

Giới hạn mức song song khi có hàng nghìn phần tử: đừng `WhenAll` 10.000 HTTP call cùng lúc; dùng `Parallel.ForEachAsync` với `MaxDegreeOfParallelism` hoặc `SemaphoreSlim` (Ngày 5).

### 3.3. `Task.WhenAny` – ai xong trước

Dùng cho timeout tự chế, lấy kết quả nhanh nhất từ nhiều nguồn (hedging), xử lý theo thứ tự hoàn thành.

```csharp
// Gọi 2 replica, lấy kết quả nào về trước, huỷ cái còn lại
using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
Task<string> a = CallReplicaAsync("A", cts.Token);
Task<string> b = CallReplicaAsync("B", cts.Token);
Task<string> winner = await Task.WhenAny(a, b);
cts.Cancel();                    // huỷ request chậm hơn
string result = await winner;    // await để lấy kết quả (hoặc ném lỗi của nó)
```

`WhenAny` **không ném exception** — nó trả về task hoàn thành đầu tiên (kể cả task lỗi); phải await task đó để lấy kết quả/lỗi. Với timeout, .NET 6+ có sẵn `task.WaitAsync(TimeSpan.FromSeconds(2), ct)` gọn hơn. .NET 9 thêm `Task.WhenEach` để duyệt task theo thứ tự hoàn thành bằng `await foreach`.

### 3.4. `IAsyncEnumerable<T>` – stream bất đồng bộ

Khi dữ liệu đến dần (đọc DB theo trang, đọc file dòng, nhận message), trả `List<T>` buộc phải đợi hết và giữ tất cả trong RAM. `IAsyncEnumerable<T>` (C# 8) cho phép `yield return` từng phần tử với `await` ở giữa:

```csharp
using System.Runtime.CompilerServices;

public async IAsyncEnumerable<Order> StreamOrdersAsync(
    [EnumeratorCancellation] CancellationToken ct = default) // nhận token từ WithCancellation
{
    int page = 0;
    while (true)
    {
        var batch = await _repo.GetPageAsync(page++, ct);
        if (batch.Count == 0) yield break;
        foreach (var o in batch)
            yield return o;            // phát từng phần tử, không giữ toàn bộ trong RAM
    }
}

// Tiêu thụ
await foreach (var order in StreamOrdersAsync().WithCancellation(ct))
{
    Console.WriteLine(order.Id);
}
```

Trong ASP.NET Core, trả `IAsyncEnumerable<T>` từ endpoint → `System.Text.Json` stream JSON array ra response dần dần. EF Core: `db.Orders.AsAsyncEnumerable()`.

| Kiểu trả về | Khi nào |
|---|---|
| `Task<List<T>>` | Ít dữ liệu, cần toàn bộ |
| `IAsyncEnumerable<T>` | Nhiều dữ liệu, xử lý dần |
| `Channel<T>` | Producer/consumer tách biệt (Ngày 5) |

## Tự kiểm tra

<details class="qa"><summary>Mô tả điều gì xảy ra khi thực thi tới <code>await</code>.</summary>

Gọi `GetAwaiter()` trên task. Nếu đã xong → chạy tiếp đồng bộ. Nếu chưa → state machine lưu trạng thái (biến cục bộ đã thành field), đăng ký `MoveNext` làm continuation (capture SynchronizationContext nếu có), rồi return — thread được trả về caller/pool. Khi task xong, continuation chạy tiếp từ điểm đã lưu trên context đã capture hoặc thread pool. Exception được lưu vào Task và ném lại khi await.

</details>

<details class="qa"><summary>ASP.NET Core có cần <code>ConfigureAwait(false)</code> không?</summary>

Code ứng dụng ASP.NET Core không có SynchronizationContext nên không bắt buộc, không gây deadlock kiểu UI. Nhưng code thư viện dùng chung (có thể chạy trong WPF, ASP.NET cũ) vẫn nên dùng ở mọi await. Nó không đảm bảo đổi thread nếu task đã xong sẵn.

</details>

<details class="qa"><summary>Giải thích deadlock do <code>.Result</code> và cách sửa.</summary>

Thread có SynchronizationContext (UI) gọi `.Result` → bị chặn. Method async bên trong đã capture context, continuation cần chạy trên chính thread đó → hai bên chờ nhau. Sửa: async all the way; thư viện dùng `ConfigureAwait(false)`; bất đắc dĩ thì `Task.Run(...).GetAwaiter().GetResult()`. Ở ASP.NET Core không deadlock nhưng gây thread pool starvation.

</details>

<details class="qa"><summary>Khi nào dùng <code>ValueTask</code>? Rủi ro?</summary>

Khi method nằm trên hot path và thường hoàn thành đồng bộ (cache hit, buffer có sẵn), hoặc dùng `IValueTaskSource` để tái sử dụng object. Rủi ro: chỉ await một lần, không await đồng thời, không `.Result` khi chưa xong; cần nhiều lần thì `.AsTask()`. Mặc định vẫn dùng `Task`.

</details>

<details class="qa"><summary>Vì sao tránh <code>async void</code>? Có trường hợp nào được dùng?</summary>

Không await được, không biết khi nào xong, exception không có Task chứa nên ném lên context/thread pool → có thể crash process; khó test. Chỉ dùng cho event handler, có try/catch toàn bộ. Cẩn thận lambda async truyền vào `Action` (như `List.ForEach`) ngầm thành async void.

</details>

<details class="qa"><summary><code>Task.WhenAll</code> xử lý exception thế nào? Có bẫy gì với EF Core?</summary>

`await Task.WhenAll` ném exception đầu tiên; tất cả lỗi nằm trong `.Exception.InnerExceptions` của task tổng. Các task vẫn chạy hết dù một cái lỗi. Bẫy: không chạy song song nhiều query trên cùng DbContext vì không thread-safe — dùng `IDbContextFactory` tạo context riêng mỗi task.

</details>

## Nhớ nhanh

- `await` không tạo thread; nó trả thread về và đăng ký continuation. async = scalability, không phải tốc độ.
- Compiler sinh struct state machine; code trước await đầu chạy đồng bộ; task đã xong → fast path.
- SynchronizationContext: có ở UI/ASP.NET cũ, **không** có ở ASP.NET Core.
- Thư viện: `ConfigureAwait(false)`; code UI cần quay về UI thread thì không.
- `.Result` + context = deadlock; trên ASP.NET Core = thread pool starvation. Async all the way.
- `ValueTask`: chỉ await 1 lần; mặc định dùng `Task`.
- `async void` chỉ cho event handler.
- Luôn truyền `CancellationToken`; `WhenAll` để song song I/O; `WhenAny` để race/hedging; `IAsyncEnumerable` + `[EnumeratorCancellation]` để stream.

[← Về Tuần 1](/weeks/week-1)
