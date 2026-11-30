# Tuần 1 – C# & .NET Runtime

::: tip Mục tiêu tuần
Hiểu .NET chạy thế nào bên dưới: bộ nhớ, GC, async/await, threading. Senior bị hỏi "tại sao" chứ không chỉ "cái gì".
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – CLR & kiểu dữ liệu

👉 [**Vào học bài Ngày 1**](/weeks/week-1-day-1)


<Task id="w1-1">Đọc: CLR, JIT, IL, Tiered compilation, ReadyToRun/Native AOT</Task>

<Task id="w1-2">Phân biệt value type vs reference type, stack vs heap, boxing/unboxing</Task>

<Task id="w1-3">Ôn <code>struct</code>, <code>record</code>, <code>record struct</code>, <code>readonly struct</code>, <code>ref struct</code></Task>


### Ngày 2 – Bộ nhớ & GC

👉 [**Vào học bài Ngày 2**](/weeks/week-1-day-2)


<Task id="w1-4">Đọc: GC generations (0/1/2), LOH, POH, Workstation vs Server GC</Task>

<Task id="w1-5"><code>IDisposable</code>, <code>using</code>, finalizer, Dispose pattern, <code>SafeHandle</code></Task>

<Task id="w1-6">Memory leak hay gặp: event handler, static, closure, timer</Task>


### Ngày 3 – Span & hiệu năng

👉 [**Vào học bài Ngày 3**](/weeks/week-1-day-3)


<Task id="w1-7"><code>Span&lt;T&gt;</code>, <code>Memory&lt;T&gt;</code>, <code>stackalloc</code>, <code>ArrayPool&lt;T&gt;</code></Task>

<Task id="w1-8"><code>StringBuilder</code>, string interning, <code>string.Create</code></Task>

<Task id="w1-9">Viết 1 benchmark nhỏ bằng BenchmarkDotNet so sánh 2 cách xử lý chuỗi</Task>


### Ngày 4 – async/await

👉 [**Vào học bài Ngày 4**](/weeks/week-1-day-4)


<Task id="w1-10">Đọc: state machine của async/await, SynchronizationContext, <code>ConfigureAwait(false)</code></Task>

<Task id="w1-11"><code>Task</code> vs <code>ValueTask</code>, <code>async void</code>, deadlock do <code>.Result</code>/<code>.Wait()</code></Task>

<Task id="w1-12"><code>CancellationToken</code>, <code>Task.WhenAll</code>/<code>WhenAny</code>, <code>IAsyncEnumerable</code></Task>


### Ngày 5 – Threading

👉 [**Vào học bài Ngày 5**](/weeks/week-1-day-5)


<Task id="w1-13"><code>lock</code>/<code>Monitor</code>, <code>SemaphoreSlim</code>, <code>Interlocked</code>, <code>volatile</code></Task>

<Task id="w1-14">Concurrent collections, <code>Channel&lt;T&gt;</code>, <code>Parallel.ForEachAsync</code></Task>

<Task id="w1-15">Race condition, deadlock, thread pool starvation</Task>


### Ngày 6 – C# hiện đại & LINQ

👉 [**Vào học bài Ngày 6**](/weeks/week-1-day-6)


<Task id="w1-16">LINQ deferred execution, <code>IEnumerable</code> vs <code>IQueryable</code></Task>

<Task id="w1-17">Pattern matching, nullable reference types, generics + constraints, covariance/contravariance</Task>

<Task id="w1-18">Delegate, <code>Func</code>/<code>Action</code>, event, expression tree, reflection & source generator</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-1-day-7)


<Task id="w1-19">Trả lời thành tiếng toàn bộ câu hỏi phỏng vấn tuần 1</Task>

<Task id="w1-20">Ôn flashcard chủ đề C#/.NET</Task>

<Task id="w1-21">Viết nhật ký tuần: đã chắc gì, còn yếu gì</Task>


## Kiến thức cốt lõi

### Value type vs Reference type
- **Value type** (`struct`, `int`, `enum`…): chứa trực tiếp dữ liệu, sao chép khi gán. Nằm trên stack *nếu là biến cục bộ*, nằm inline trong object nếu là field của class.
- **Reference type** (`class`, `string`, mảng…): biến chứa tham chiếu tới object trên managed heap.
- **Boxing**: đưa value type vào `object`/interface → cấp phát trên heap → tốn GC. Gặp khi dùng `ArrayList`, `string.Format` với value type, gọi interface trên struct.

### Garbage Collector
- Heap chia **Gen0 → Gen1 → Gen2**; object sống sót qua GC được "thăng hạng". Giả thuyết: phần lớn object chết trẻ.
- **LOH** (≥ 85.000 byte) chỉ thu khi Gen2, mặc định không nén → phân mảnh. Giải pháp: `ArrayPool`, tái sử dụng buffer.
- **Server GC** (mặc định ASP.NET Core): 1 heap/core, throughput cao. **Workstation GC**: độ trễ thấp cho app desktop.
- GC **không** giải phóng tài nguyên unmanaged → cần `IDisposable`.

### async/await
- Compiler biến method `async` thành **state machine**; `await` đăng ký continuation và trả thread về pool — *không tạo thread mới*.
- Code I/O-bound dùng `async`; CPU-bound dùng `Task.Run` (ở tầng gọi, không phải trong thư viện).
- **Deadlock kinh điển**: gọi `.Result` trong môi trường có `SynchronizationContext` (WinForms/WPF/ASP.NET cũ). ASP.NET Core không có SyncContext nhưng `.Result` vẫn gây **thread pool starvation**.
- `ValueTask` khi kết quả thường có sẵn đồng bộ (cache hit) để tránh cấp phát; **không được await 2 lần**.

```csharp
// Sai: async void nuốt exception, không await được
async void Bad() { await Task.Delay(1); throw new Exception(); }

// Đúng: trả Task, truyền CancellationToken
async Task<User?> GetAsync(int id, CancellationToken ct) =>
    await _db.Users.FirstOrDefaultAsync(u => u.Id == id, ct);
```

### Span&lt;T&gt;
- `Span<T>` là `ref struct` trỏ vào vùng nhớ liên tục (mảng, stack, unmanaged) — cắt lát **không cấp phát**. Chỉ sống trên stack, không dùng trong `async`.
- `Memory<T>` là bản dùng được trên heap/async.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Khác nhau giữa <code>class</code>, <code>struct</code> và <code>record</code>?</summary>

- `class`: reference type, so sánh theo tham chiếu.
- `struct`: value type, sao chép khi gán; hợp với dữ liệu nhỏ (≤16 byte), bất biến.
- `record` (class): reference type nhưng **so sánh theo giá trị**, có `with`, `ToString` sẵn — hợp với DTO/value object.
- `record struct`: value type + tiện ích của record.

Ý ăn điểm: nói về chi phí sao chép struct lớn, boxing khi struct chạy qua interface, và `readonly struct` để tránh defensive copy.

</details>

<details class="qa"><summary>Giải thích GC generations. Khi nào object vào LOH và vì sao cần quan tâm?</summary>

Gen0/1/2 dựa trên giả thuyết object chết trẻ; GC Gen0 rất rẻ, Gen2 (full GC) đắt. Object ≥ 85KB vào LOH, chỉ thu cùng Gen2 và mặc định không nén → phân mảnh, tăng bộ nhớ. Cách xử lý: `ArrayPool<T>`, `RecyclableMemoryStream`, tránh tạo mảng lớn liên tục; có thể bật `GCSettings.LargeObjectHeapCompactionMode` khi thật cần.

</details>

<details class="qa"><summary>async/await có tạo thread mới không? Điều gì xảy ra khi gặp <code>await</code>?</summary>

Không. Nếu task chưa xong, method lưu trạng thái vào state machine, đăng ký continuation rồi **trả thread về caller/thread pool**. Khi I/O xong, continuation chạy trên thread pool (hoặc SynchronizationContext đã capture). Nhờ vậy server phục vụ nhiều request hơn với ít thread.

</details>

<details class="qa"><summary>Vì sao <code>.Result</code>/<code>.Wait()</code> nguy hiểm?</summary>

1) Deadlock khi có SynchronizationContext (UI, ASP.NET classic): thread chờ kết quả, còn continuation lại cần chính thread đó. 2) Trong ASP.NET Core: chặn thread pool thread → nhiều request cùng làm vậy gây **thread pool starvation**, latency tăng vọt. 3) Exception bị bọc trong `AggregateException`. Giải pháp: async xuyên suốt (async all the way).

</details>

<details class="qa"><summary><code>Task</code> vs <code>ValueTask</code> — khi nào dùng cái nào?</summary>

Mặc định dùng `Task`. Dùng `ValueTask` khi method **thường hoàn thành đồng bộ** (vd đọc cache) và nằm trên hot path, để tránh cấp phát. Ràng buộc: chỉ await **một lần**, không await đồng thời, không gọi `.Result` khi chưa xong. Cần nhiều lần thì `.AsTask()`.

</details>

<details class="qa"><summary><code>IEnumerable</code> vs <code>IQueryable</code>?</summary>

`IEnumerable<T>` chạy LINQ **trong bộ nhớ** (delegate). `IQueryable<T>` giữ **expression tree** để provider (EF Core) dịch sang SQL. Lỗi hay gặp: gọi `.AsEnumerable()`/`.ToList()` quá sớm làm kéo cả bảng về rồi mới lọc. Cả hai đều deferred execution — enumerate nhiều lần sẽ chạy query nhiều lần.

</details>

<details class="qa"><summary>Kể các nguyên nhân memory leak trong app .NET và cách điều tra.</summary>

Nguyên nhân: đăng ký event mà không huỷ, static collection phình to, cache không giới hạn, closure giữ object, `HttpClient`/`Timer` không dispose, singleton giữ scoped service. Điều tra: `dotnet-counters` (theo dõi heap size/GC), `dotnet-gcdump` hoặc `dotnet-dump` + phân tích bằng Visual Studio/PerfView, so sánh 2 snapshot để thấy kiểu object tăng.

</details>

<details class="qa"><summary><code>lock</code> hoạt động thế nào? Vì sao không dùng <code>lock</code> với <code>await</code> bên trong?</summary>

`lock` = `Monitor.Enter/Exit`, gắn với **thread**. Sau `await` code có thể chạy trên thread khác → không thể thả lock đúng, nên compiler cấm. Dùng `SemaphoreSlim(1,1)` với `WaitAsync()`. Với thao tác đơn giản dùng `Interlocked`. .NET 9 có kiểu `System.Threading.Lock` mới.

</details>

## Bài thực hành

1. **Benchmark**: viết hàm tách chuỗi CSV theo 2 cách (`string.Split` vs `Span<char>`), đo bằng BenchmarkDotNet với `[MemoryDiagnoser]`. Ghi kết quả vào nhật ký.
2. **Producer/Consumer**: dùng `Channel<T>` dựng 1 producer + 3 consumer xử lý 10.000 job, hỗ trợ `CancellationToken`, tắt êm (graceful shutdown).
3. **Tái hiện deadlock**: tạo app console giả lập SynchronizationContext, gọi `.Result` để thấy deadlock, rồi sửa.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [Microsoft Learn – Fundamentals of garbage collection](https://learn.microsoft.com/dotnet/standard/garbage-collection/fundamentals)
- [Stephen Toub – How async/await really works](https://devblogs.microsoft.com/dotnet/how-async-await-really-works/)
- [Memory&lt;T&gt; and Span&lt;T&gt; usage guidelines](https://learn.microsoft.com/dotnet/standard/memory-and-spans/memory-t-usage-guidelines)
- Sách: *C# in Depth* (Jon Skeet), *Pro .NET Memory Management* (Konrad Kokosa)
