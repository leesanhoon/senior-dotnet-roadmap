# Tuần 1 · Ngày 5 – Threading

::: info Hôm nay học gì
Khi nhiều thread cùng đụng vào dữ liệu chung, mọi thứ có thể sai theo cách không tái hiện được trên máy dev. Bài này đi qua các công cụ đồng bộ (`lock`, `SemaphoreSlim`, `Interlocked`, `volatile`), các cấu trúc dữ liệu đồng thời và pipeline producer/consumer bằng `Channel<T>`, rồi phân tích ba lỗi kinh điển: race condition, deadlock và thread pool starvation — kèm cách chẩn đoán. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w1-13"><code>lock</code>/<code>Monitor</code>, <code>SemaphoreSlim</code>, <code>Interlocked</code>, <code>volatile</code></Task>

<Task id="w1-14">Concurrent collections, <code>Channel&lt;T&gt;</code>, <code>Parallel.ForEachAsync</code></Task>

<Task id="w1-15">Race condition, deadlock, thread pool starvation</Task>

## 1. `lock`/`Monitor`, `SemaphoreSlim`, `Interlocked`, `volatile`

### 1.1. Vấn đề gốc: thao tác không nguyên tử

`counter++` trông như một lệnh, nhưng thực ra là 3 bước: **đọc** giá trị vào register, **cộng 1**, **ghi** lại. Hai thread xen kẽ:

```
 Thread A: đọc 5 ───────── cộng → 6 ── ghi 6
 Thread B:       đọc 5 ── cộng → 6 ──────────── ghi 6
 Kết quả: 6 (mất một lần tăng — đáng lẽ là 7)
```

```csharp
int counter = 0;
Parallel.For(0, 1_000_000, _ => counter++);
Console.WriteLine(counter); // thường < 1.000.000, mỗi lần chạy một khác
```

Thêm vào đó, compiler/JIT/CPU được phép **sắp xếp lại** lệnh đọc/ghi bộ nhớ và cache giá trị trong register, nên thread này có thể không "thấy" giá trị thread kia vừa ghi. Đồng bộ hoá giải quyết cả hai: **tính nguyên tử** (atomicity) và **tính nhìn thấy** (visibility/memory ordering).

### 1.2. `lock` và `Monitor`

`lock (obj) { ... }` là cú pháp gọn cho `Monitor.Enter`/`Monitor.Exit` trong `try/finally`:

```csharp
// Compiler dịch lock thành:
bool taken = false;
try
{
    Monitor.Enter(_sync, ref taken);
    // vùng găng (critical section)
}
finally
{
    if (taken) Monitor.Exit(_sync);
}
```

Đặc điểm:

- **Loại trừ lẫn nhau**: tại một thời điểm chỉ một thread trong vùng găng.
- **Reentrant**: thread đang giữ lock có thể `lock` lại cùng object (đếm số lần).
- Gắn với **thread** → không thể `await` bên trong `lock` (compiler báo lỗi CS1996), vì sau await có thể chạy trên thread khác.
- Tạo memory barrier đầy đủ → giải quyết cả visibility.
- Spin một chút rồi mới chặn thread (block) nếu phải chờ.

```csharp
public class BankAccount
{
    private readonly object _sync = new();   // object riêng, private, readonly
    private decimal _balance;

    public bool Withdraw(decimal amount)
    {
        lock (_sync)                          // kiểm tra-và-sửa phải nằm trong cùng lock
        {
            if (_balance < amount) return false;
            _balance -= amount;
            return true;
        }
    }
    public void Deposit(decimal amount) { lock (_sync) _balance += amount; }
}
```

Quy tắc chọn object khoá: **private readonly object riêng**. Không `lock(this)`, `lock(typeof(X))`, `lock("chuỗi")` — code bên ngoài cũng có thể khoá cùng object đó → deadlock khó lường. Không lock trên value type (bị boxing mỗi lần thành object mới → không khoá gì cả; compiler báo lỗi).

**.NET 9** giới thiệu kiểu `System.Threading.Lock` chuyên dụng, nhanh hơn và rõ ý nghĩa hơn:

```csharp
private readonly Lock _lock = new();   // .NET 9 / C# 13
public void Add(int x)
{
    lock (_lock) { /* ... */ }         // compiler dùng Lock.EnterScope() thay cho Monitor
}
```

Monitor còn có `Monitor.TryEnter(obj, timeout)` (tránh chờ vô hạn) và `Monitor.Wait/Pulse` (điều kiện chờ) — ít dùng trực tiếp trong code hiện đại.

### 1.3. `SemaphoreSlim`

Semaphore cho phép **tối đa N** thread/task vào cùng lúc. Với N = 1 nó là "lock dùng được với async" nhờ `WaitAsync()`.

```csharp
public class TokenProvider
{
    private readonly SemaphoreSlim _gate = new(1, 1); // tối đa 1 người vào
    private string? _token;
    private DateTime _expires;

    public async Task<string> GetTokenAsync(CancellationToken ct)
    {
        if (_token is not null && _expires > DateTime.UtcNow) return _token; // fast path

        await _gate.WaitAsync(ct);         // chờ bất đồng bộ, không chặn thread
        try
        {
            // double-check: có thể task khác vừa refresh xong trong lúc ta chờ
            if (_token is null || _expires <= DateTime.UtcNow)
            {
                _token = await FetchNewTokenAsync(ct);   // được phép await trong vùng găng
                _expires = DateTime.UtcNow.AddMinutes(55);
            }
            return _token;
        }
        finally
        {
            _gate.Release();                // luôn Release trong finally
        }
    }
    private static Task<string> FetchNewTokenAsync(CancellationToken ct) => Task.FromResult("abc");
}
```

Dùng N > 1 để **giới hạn đồng thời** (throttling), ví dụ tối đa 10 request tới API đối tác:

```csharp
var throttle = new SemaphoreSlim(10);
var tasks = urls.Select(async url =>
{
    await throttle.WaitAsync();
    try { return await http.GetStringAsync(url); }
    finally { throttle.Release(); }
});
string[] pages = await Task.WhenAll(tasks);
```

Lưu ý: `SemaphoreSlim` **không reentrant** — task đang giữ mà gọi `WaitAsync` lần nữa sẽ tự deadlock. Nó chỉ hoạt động trong một process; đồng bộ giữa nhiều instance cần distributed lock (Redis, DB).

### 1.4. `Interlocked`

Thao tác nguyên tử ở mức lệnh CPU (như `lock xadd`, `cmpxchg` trên x86) cho **một biến đơn**, không cần lock, nhanh nhất.

```csharp
private long _requestCount;
public void OnRequest() => Interlocked.Increment(ref _requestCount);
public long Read() => Interlocked.Read(ref _requestCount); // đọc long nguyên tử (quan trọng trên 32-bit)

// Compare-And-Swap: chỉ gán nếu giá trị hiện tại bằng giá trị mong đợi
private int _initialized; // 0 = chưa, 1 = rồi
public void InitOnce()
{
    if (Interlocked.CompareExchange(ref _initialized, 1, 0) == 0)
    {
        Console.WriteLine("Chỉ một thread chạy được dòng này");
    }
}

// Mẫu vòng lặp CAS để cập nhật phức tạp không khoá: theo dõi giá trị lớn nhất
private int _max;
public void TrackMax(int value)
{
    int current;
    do
    {
        current = _max;
        if (value <= current) return;
    } while (Interlocked.CompareExchange(ref _max, value, current) != current);
}
```

Các hàm: `Increment`, `Decrement`, `Add`, `Exchange`, `CompareExchange`, `Read`, và từ .NET 5 có `And`/`Or`.

### 1.5. `volatile`

`volatile` trên field đảm bảo **visibility và thứ tự** (đọc có ngữ nghĩa acquire, ghi có ngữ nghĩa release): compiler/JIT không cache giá trị trong register, không đảo lệnh qua nó. **Không** đảm bảo nguyên tử cho `++`.

```csharp
public class Worker
{
    private volatile bool _stop;     // không có volatile, JIT có thể "hoist" đọc ra ngoài vòng lặp
                                     // → vòng lặp chạy mãi dù thread khác đã đặt _stop = true
    public void Run()
    {
        while (!_stop) { /* làm việc */ }
    }
    public void Stop() => _stop = true;
}
```

Thực tế: dùng `volatile` rất hiếm. Cờ dừng → dùng `CancellationToken`. Bộ đếm → `Interlocked`. Logic phức tạp → `lock`. Có thể dùng `Volatile.Read/Write` cho từng lần truy cập thay vì đánh dấu field.

### 1.6. Bảng chọn công cụ

| Công cụ | Dùng khi | Async? | Chi phí |
|---|---|---|---|
| `Interlocked` | Một biến số đơn | – | Thấp nhất |
| `lock` / `Lock` | Vùng găng ngắn, đồng bộ | Không | Thấp |
| `SemaphoreSlim` | Có await bên trong, giới hạn N | Có | Trung bình |
| `ReaderWriterLockSlim` | Đọc rất nhiều, ghi ít | Không | Trung bình |
| `volatile` | Cờ đơn giản (hiếm) | – | Rất thấp |

## 2. Concurrent collections, `Channel<T>`, `Parallel.ForEachAsync`

### 2.1. Concurrent collections

`List<T>`, `Dictionary<TKey,TValue>` **không thread-safe** khi có ghi đồng thời — có thể hỏng cấu trúc nội bộ, thậm chí `Dictionary` rơi vào vòng lặp vô hạn chiếm 100% CPU. Namespace `System.Collections.Concurrent` cung cấp:

| Kiểu | Đặc điểm | Dùng cho |
|---|---|---|
| `ConcurrentDictionary` | Khoá phân đoạn, đọc không khoá | Cache, đếm theo key |
| `ConcurrentQueue` | FIFO, lock-free | Hàng đợi việc |
| `ConcurrentStack` | LIFO, lock-free | Pool object |
| `ConcurrentBag` | Ưu tiên theo thread | Producer = consumer |
| `BlockingCollection` | Chặn khi rỗng/đầy | Code cũ (thay bằng Channel) |

Bẫy kinh điển với `ConcurrentDictionary`:

```csharp
var cache = new ConcurrentDictionary<string, Report>();

// 1) "Kiểm tra rồi thêm" không nguyên tử nếu tách 2 lệnh
if (!cache.ContainsKey(key)) cache[key] = Build(key);  // SAI: 2 thread có thể cùng Build

// 2) GetOrAdd nguyên tử khi THÊM, nhưng factory có thể chạy NHIỀU lần đồng thời
var r = cache.GetOrAdd(key, k => Build(k));            // Build có thể bị gọi 2 lần, 1 kết quả bị bỏ

// 3) Muốn factory chạy đúng 1 lần: bọc Lazy<T>
var lazyCache = new ConcurrentDictionary<string, Lazy<Report>>();
Report report = lazyCache.GetOrAdd(key, k => new Lazy<Report>(() => Build(k))).Value;

// Cập nhật nguyên tử dựa trên giá trị cũ
var counts = new ConcurrentDictionary<string, int>();
counts.AddOrUpdate("vn", 1, (_, old) => old + 1);
```

Lưu ý: `.Count`, `.Keys`, `.ToArray()` khoá toàn bộ dictionary — gọi liên tục trên hot path làm chậm. Với dữ liệu chỉ đọc sau khi khởi tạo, dùng `FrozenDictionary` (.NET 8) — đọc nhanh hơn hẳn và an toàn đa luồng tự nhiên. Với collection bất biến cần cập nhật thỉnh thoảng: `ImmutableDictionary` + `Interlocked.Exchange` để thay cả tham chiếu.

### 2.2. `Channel<T>` – producer/consumer bất đồng bộ

`System.Threading.Channels` là hàng đợi hỗ trợ `async` hoàn toàn: consumer `await` khi rỗng, producer `await` khi đầy (với bounded channel) — gọi là **backpressure** (áp lực ngược): producer nhanh tự bị làm chậm thay vì làm tràn RAM.

```
 Producer(s) ──WriteAsync──▶ [ Channel (bounded 100) ] ──ReadAllAsync──▶ Consumer(s)
             ◀── chờ khi đầy                              chờ khi rỗng ──▶
```

Ví dụ hoàn chỉnh (console app chạy được): 1 producer, 3 consumer, xử lý 10.000 job, hỗ trợ huỷ.

```csharp
using System.Threading.Channels;

var channel = Channel.CreateBounded<int>(new BoundedChannelOptions(100)
{
    FullMode = BoundedChannelFullMode.Wait, // producer chờ khi đầy (backpressure)
    SingleWriter = true,                    // gợi ý tối ưu
    SingleReader = false
});

using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(30));
int processed = 0;

// Producer
var producer = Task.Run(async () =>
{
    try
    {
        for (int i = 1; i <= 10_000; i++)
            await channel.Writer.WriteAsync(i, cts.Token);
    }
    finally
    {
        channel.Writer.Complete();          // báo "không còn dữ liệu" → consumer thoát vòng lặp
    }
});

// 3 consumer
var consumers = Enumerable.Range(1, 3).Select(id => Task.Run(async () =>
{
    await foreach (var job in channel.Reader.ReadAllAsync(cts.Token))
    {
        await Task.Delay(1, cts.Token);     // giả lập I/O
        Interlocked.Increment(ref processed);
    }
    Console.WriteLine($"Consumer {id} kết thúc");
})).ToArray();

await producer;
await Task.WhenAll(consumers);
Console.WriteLine($"Đã xử lý {processed} job"); // Đã xử lý 10000 job
```

Trong ASP.NET Core, mẫu phổ biến: endpoint ghi job vào channel (singleton) rồi trả 202 Accepted ngay; một `BackgroundService` đọc channel và xử lý. Lưu ý: channel nằm trong RAM → mất job khi process chết; việc quan trọng cần queue bền vững (RabbitMQ, Azure Service Bus — Tuần 5).

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `CreateUnbounded` | Không giới hạn — nguy cơ hết RAM |
| `CreateBounded` + `Wait` | Producer chờ (backpressure) |
| `DropOldest` / `DropNewest` | Bỏ phần tử (telemetry chấp nhận mất) |
| `DropWrite` | Bỏ phần tử đang ghi |

### 2.3. `Parallel.ForEachAsync` (.NET 6+)

Xử lý một tập phần tử với **mức song song giới hạn**, hỗ trợ async body và cancellation — thay cho mẫu `SemaphoreSlim + WhenAll` tự viết.

```csharp
var userIds = Enumerable.Range(1, 500);

await Parallel.ForEachAsync(userIds,
    new ParallelOptions { MaxDegreeOfParallelism = 8, CancellationToken = ct },
    async (id, token) =>
    {
        var profile = await http.GetFromJsonAsync<Profile>($"/users/{id}", token);
        await SaveAsync(profile!, token);
    });
```

So sánh các cách chạy song song:

| Cách | Loại việc | Giới hạn song song |
|---|---|---|
| `Task.WhenAll` | I/O, số lượng nhỏ | Không |
| `Parallel.ForEachAsync` | I/O, số lượng lớn | Có |
| `Parallel.For/ForEach` | CPU-bound đồng bộ | Có (mặc định số core) |
| PLINQ `AsParallel()` | CPU-bound, kiểu truy vấn | Có |

::: warning
Không dùng `Parallel.ForEach` (bản đồng bộ) với lambda `async` — lambda thành `async void`, vòng lặp kết thúc trước khi việc xong và exception bị mất. Dùng `Parallel.ForEachAsync`.
:::

## 3. Race condition, deadlock, thread pool starvation

### 3.1. Race condition

**Race condition**: kết quả phụ thuộc vào thứ tự/thời điểm thực thi của các thread. Dạng hay gặp:

1. **Read-modify-write**: `counter++`, `balance -= x` (đã thấy ở trên).
2. **Check-then-act**: kiểm tra rồi hành động, trạng thái đổi ở giữa.

```csharp
// Check-then-act trong nghiệp vụ: 2 request đặt cùng 1 ghế
if (!await db.Bookings.AnyAsync(b => b.SeatId == seatId))   // cả 2 cùng thấy "trống"
{
    db.Bookings.Add(new Booking { SeatId = seatId });        // cả 2 cùng thêm
    await db.SaveChangesAsync();
}
```

Lock trong process **không cứu được** khi app chạy nhiều instance. Giải pháp đúng ở tầng dữ liệu: **unique constraint** trên `SeatId` (bắt lỗi trùng → trả 409), optimistic concurrency (rowversion), hoặc `UPDATE ... WHERE Status = 'Available'` rồi kiểm tra số dòng bị ảnh hưởng. Đây là câu trả lời Senior mà interviewer mong đợi.

Cách phát hiện: race condition hiếm khi lộ trên máy dev. Dùng stress test, chạy test song song nhiều lần, code review tìm state dùng chung (field static, singleton có field mutable).

### 3.2. Deadlock

Deadlock xảy ra khi đủ **4 điều kiện Coffman**: loại trừ lẫn nhau, giữ-và-chờ, không thể giành lại, chờ vòng tròn. Ví dụ kinh điển — khoá theo thứ tự ngược nhau:

```csharp
// Thread 1: chuyển A → B       Thread 2: chuyển B → A
void Transfer(Account from, Account to, decimal amt)
{
    lock (from.Sync)          // T1 giữ A          | T2 giữ B
    lock (to.Sync)            // T1 chờ B ...      | T2 chờ A ... → DEADLOCK
    {
        from.Balance -= amt; to.Balance += amt;
    }
}

// SỬA: luôn khoá theo thứ tự toàn cục (ví dụ theo Id) → phá điều kiện chờ vòng tròn
void TransferSafe(Account from, Account to, decimal amt)
{
    var (first, second) = from.Id < to.Id ? (from, to) : (to, from);
    lock (first.Sync)
    lock (second.Sync)
    {
        from.Balance -= amt; to.Balance += amt;
    }
}
public class Account { public int Id; public decimal Balance; public readonly object Sync = new(); }
```

Cách phòng tránh:

- Khoá theo thứ tự cố định.
- Giữ lock ngắn nhất có thể, **không gọi code bên ngoài** (event, callback, I/O) khi đang giữ lock.
- Dùng timeout: `Monitor.TryEnter(obj, TimeSpan)`, `SemaphoreSlim.WaitAsync(timeout)`.
- Async: không `.Result`/`.Wait()` (deadlock SynchronizationContext — Ngày 4).
- Ở DB: deadlock giữa transaction (SQL Server chọn "nạn nhân" và rollback) → truy cập bảng theo thứ tự thống nhất, transaction ngắn, retry (Tuần 3).

Chẩn đoán process bị treo: `dotnet-dump collect -p <PID>` rồi `dotnet-dump analyze`, lệnh `clrstack -all` (xem stack mọi thread) và `syncblk` (ai đang giữ Monitor nào).

### 3.3. Thread pool starvation

**Thread pool** là tập thread dùng chung, chạy continuation của async, work item, timer callback, và request ASP.NET Core. Số thread tối thiểu mặc định = số core. Khi mọi thread bận, thread pool **tăng thêm thread rất từ từ** (thuật toán hill-climbing, khi bị chặn thì tiêm khoảng 1 thread mỗi 0,5–1 giây) để tránh tạo quá nhiều thread.

Starvation xảy ra khi các thread pool thread bị **chặn đồng bộ** chờ việc mà chính việc đó lại cần thread pool để hoàn thành:

```csharp
// Mỗi request chặn 1 thread pool thread
app.MapGet("/bad", () =>
{
    var data = httpClient.GetStringAsync("https://partner/api").Result; // sync-over-async
    return data;
});
// 200 request đồng thời trên máy 8 core: 8 thread đều bị chặn chờ HTTP;
// continuation của các HTTP call đó cũng cần thread pool để chạy → xếp hàng.
// Pool tiêm thêm ~1-2 thread/giây → latency vài giây đến vài chục giây.
```

Triệu chứng:

- Latency tăng vọt nhưng **CPU thấp**.
- `ThreadPool Queue Length` tăng, `ThreadPool Thread Count` tăng chậm đều.
- Health check timeout → Kubernetes restart pod → càng tệ.

Chẩn đoán:

```bash
dotnet-counters monitor -p <PID> --counters System.Runtime
# Theo dõi: ThreadPool Thread Count, ThreadPool Queue Length, ThreadPool Completed Work Item Count
dotnet-dump collect -p <PID>     # xem stack: nhiều thread kẹt ở Task.Wait / .Result / Monitor.Enter
```

Cách sửa:

| Nguyên nhân | Sửa |
|---|---|
| `.Result`/`.Wait()` | Async all the way |
| I/O đồng bộ (`File.ReadAllText`, ADO đồng bộ) | Dùng API async |
| `Thread.Sleep` trong request | `await Task.Delay` |
| Việc CPU dài trên request thread | Đẩy ra background/queue |
| Lock tranh chấp nặng | Giảm phạm vi lock |

`ThreadPool.SetMinThreads` chỉ là giải pháp tạm thời để "câu giờ", không sửa gốc rễ.

::: tip Câu hỏi phỏng vấn kinh điển
"API chạy bình thường, đến giờ cao điểm thì latency tăng lên 30 giây nhưng CPU chỉ 20%. Bạn điều tra thế nào?" — Nghĩ ngay tới thread pool starvation (hoặc cạn connection pool DB). Kiểm tra counters thread pool, chụp dump xem thread kẹt ở đâu, tìm sync-over-async.
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao không thể <code>await</code> trong <code>lock</code>? Thay bằng gì?</summary>

`lock` dùng `Monitor` gắn với thread sở hữu; sau await continuation có thể chạy trên thread khác và `Monitor.Exit` từ thread khác sẽ lỗi; giữ lock xuyên I/O cũng làm chặn lâu. Compiler cấm. Dùng `SemaphoreSlim(1,1)` với `await WaitAsync()` và `Release()` trong `finally`. Lưu ý SemaphoreSlim không reentrant.

</details>

<details class="qa"><summary><code>volatile</code> có làm <code>count++</code> an toàn không?</summary>

Không. `volatile` chỉ đảm bảo visibility/thứ tự (không cache trong register, không đảo lệnh), không làm read-modify-write thành nguyên tử. Dùng `Interlocked.Increment` hoặc `lock`.

</details>

<details class="qa"><summary><code>ConcurrentDictionary.GetOrAdd</code> có đảm bảo factory chỉ chạy một lần?</summary>

Không. Việc thêm vào dictionary là nguyên tử, nhưng factory chạy ngoài lock nên có thể bị gọi nhiều lần đồng thời, chỉ một kết quả được giữ. Nếu factory đắt hoặc có side effect, lưu `Lazy<T>` làm value để chỉ một lần thực thi.

</details>

<details class="qa"><summary><code>Channel&lt;T&gt;</code> là gì, khác <code>ConcurrentQueue</code> ra sao?</summary>

Channel là hàng đợi producer/consumer hỗ trợ async: consumer `await` khi rỗng, bounded channel cho producer `await` khi đầy (backpressure), có `Complete()` để báo kết thúc. `ConcurrentQueue` chỉ là cấu trúc dữ liệu thread-safe, consumer phải tự polling. Channel trong RAM nên không bền vững.

</details>

<details class="qa"><summary>Thread pool starvation là gì, triệu chứng và cách sửa?</summary>

Các thread pool thread bị chặn đồng bộ (sync-over-async, I/O đồng bộ, Sleep, lock) nên không còn thread chạy continuation/request mới; pool tiêm thread rất chậm. Triệu chứng: latency cao, CPU thấp, queue length tăng. Chẩn đoán bằng dotnet-counters và dump. Sửa: async all the way, API I/O async, đưa việc nặng ra background; SetMinThreads chỉ là tạm thời.

</details>

<details class="qa"><summary>Hai request đồng thời đặt cùng một ghế. Làm sao chống trùng khi app chạy nhiều instance?</summary>

Lock trong process không đủ. Đặt ràng buộc ở DB: unique index trên ghế/suất, bắt lỗi vi phạm để trả 409; hoặc update có điều kiện (`WHERE Status='Available'`) và kiểm tra số dòng ảnh hưởng; hoặc optimistic concurrency với rowversion. Distributed lock (Redis) là lựa chọn bổ sung nhưng DB constraint là chốt chặn cuối cùng.

</details>

## Nhớ nhanh

- `counter++` không nguyên tử; đồng bộ cần cả atomicity lẫn visibility.
- `lock` = Monitor, reentrant, gắn thread, không await bên trong; khoá trên private readonly object; .NET 9 có `Lock`.
- `SemaphoreSlim`: lock cho async (`WaitAsync`) và throttling N; không reentrant.
- `Interlocked` cho biến đơn, CAS loop cho cập nhật không khoá; `volatile` không làm `++` an toàn.
- `ConcurrentDictionary.GetOrAdd` có thể chạy factory nhiều lần → `Lazy<T>`.
- `Channel<T>` bounded = backpressure; `Writer.Complete()` để consumer kết thúc.
- `Parallel.ForEachAsync` + `MaxDegreeOfParallelism` cho I/O số lượng lớn.
- Deadlock: khoá theo thứ tự, không gọi ra ngoài khi giữ lock. Starvation: latency cao + CPU thấp → tìm sync-over-async.

[← Về Tuần 1](/weeks/week-1)
