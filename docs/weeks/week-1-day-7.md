# Tuần 1 · Ngày 7 – Ôn tập

::: info Hôm nay học gì
Không học kiến thức mới. Hôm nay biến những gì đã đọc trong 6 ngày thành thứ bạn **nói ra được** mạch lạc trong 1–2 phút — vì phỏng vấn chấm điểm câu trả lời bằng lời, không phải những gì bạn "hiểu trong đầu". Bài gồm: bảng tóm tắt toàn tuần, bộ câu hỏi tổng hợp có đáp án mẫu, cách luyện nói, hướng dẫn ôn flashcard và mẫu nhật ký tuần. Thời lượng ước tính: 90–120 phút.
:::

## Checklist hôm nay

<Task id="w1-19">Trả lời thành tiếng toàn bộ câu hỏi phỏng vấn tuần 1</Task>

<Task id="w1-20">Ôn flashcard chủ đề C#/.NET</Task>

<Task id="w1-21">Viết nhật ký tuần: đã chắc gì, còn yếu gì</Task>

## 1. Trả lời thành tiếng toàn bộ câu hỏi phỏng vấn tuần 1

### 1.1. Bảng tóm tắt toàn tuần

| Ngày | Chủ đề | Ý cốt lõi phải nói được |
|---|---|---|
| 1 | CLR & kiểu dữ liệu | IL → JIT tiered + PGO; R2R/AOT; value vs reference; boxing; các loại struct/record |
| 2 | Bộ nhớ & GC | Gen0/1/2, LOH ≥ 85K, POH, Server/Workstation; Dispose pattern, SafeHandle; 4 kiểu leak |
| 3 | Span & hiệu năng | `Span<T>`/`Memory<T>`, stackalloc có ngưỡng, ArrayPool; StringBuilder, intern, string.Create; BenchmarkDotNet |
| 4 | async/await | State machine; SyncContext; ConfigureAwait; ValueTask; async void; deadlock; cancellation; WhenAll/Any; IAsyncEnumerable |
| 5 | Threading | lock/SemaphoreSlim/Interlocked/volatile; ConcurrentDictionary, Channel, Parallel.ForEachAsync; race/deadlock/starvation |
| 6 | C# hiện đại & LINQ | Deferred execution; IEnumerable vs IQueryable; pattern matching; NRT; variance; delegate/event; expression tree; source generator |

Các "sợi chỉ" nối các ngày — interviewer Senior rất thích hỏi chéo:

```
 ref struct (D1) ──▶ Span<T> (D3) ──▶ không qua await vì state machine (D4)
 Boxing (D1) ──▶ áp lực GC (D2) ──▶ generics tránh boxing (D6)
 Closure (D6) ──▶ memory leak (D2) ──▶ static lambda (D3)
 .Result (D4) ──▶ deadlock SyncContext (D4) ──▶ thread pool starvation (D5)
 Reflection (D6) ──▶ Native AOT không hỗ trợ (D1) ──▶ source generator (D6)
 Expression tree (D6) ──▶ IQueryable ──▶ EF Core dịch SQL (Tuần 3)
```

### 1.2. Cách luyện nói

Đọc hiểu và nói ra là hai kỹ năng khác nhau. Quy trình cho mỗi câu hỏi:

1. **Đọc câu hỏi, đóng đáp án.** Bấm đồng hồ 2 phút.
2. **Nói thành tiếng** (không lẩm nhẩm) theo khung **Định nghĩa → Vì sao tồn tại → Hoạt động bên trong → Khi nào dùng/không dùng → Ví dụ thực tế/bẫy**.
3. **Ghi âm** bằng điện thoại. Nghe lại: có ấp úng không? Có dùng đúng thuật ngữ không? Có lan man quá 2 phút không?
4. **Mở đáp án**, đánh dấu ý còn thiếu. Nói lại lần 2.
5. Câu nào nói lần 2 vẫn vấp → ghi vào mục "Còn yếu" của nhật ký.

::: tip Mẹo ăn điểm Senior
Sau phần định nghĩa, luôn thêm **một câu từ kinh nghiệm thực tế**: "Ở dự án trước, tôi gặp thread pool starvation do một thư viện gọi `.Result`, phát hiện qua dotnet-counters thấy queue length tăng mà CPU thấp…". Một câu chuyện cụ thể có giá trị hơn ba định nghĩa chuẩn sách.
:::

Ví dụ một câu trả lời mẫu theo khung (câu "Boxing là gì?"):

> **Định nghĩa**: Boxing là khi một value type được chuyển sang `object` hoặc interface — runtime cấp phát một object mới trên heap và sao chép giá trị vào. Unboxing là lấy ra, có kiểm tra kiểu.
> **Vì sao quan trọng**: mỗi lần boxing là một lần cấp phát, tạo áp lực cho GC; trên hot path có thể tạo hàng triệu object rác.
> **Hay gặp ở đâu**: collection không generic, gán struct vào biến interface, tham số kiểu `object` như `string.Format`, struct làm key dictionary mà không implement `IEquatable<T>`.
> **Cách tránh**: generics với constraint, `IEquatable<T>`, `record struct`.
> **Thực tế**: tôi từng thấy allocation rate giảm rõ rệt chỉ nhờ thêm `IEquatable<T>` cho một struct dùng làm key cache.

### 1.3. Bộ câu hỏi tổng hợp

Ngoài các câu "Tự kiểm tra" của ngày 1–6 và mục câu hỏi ở [trang Tuần 1](/weeks/week-1), luyện thêm 10 câu tổng hợp dưới đây — nhiều câu hỏi chéo nhiều ngày.

<details class="qa"><summary>Kể toàn bộ hành trình từ khi bấm <code>dotnet run</code> tới khi một method chạy bằng mã máy.</summary>

Roslyn biên dịch C# thành IL + metadata trong assembly. Host khởi động CLR, nạp assembly, type loader dựng method table. Khi method được gọi lần đầu, stub gọi JIT biên dịch IL ở Tier 0 (nhanh, ít tối ưu) — trừ khi đã có mã ReadyToRun. Method được gọi đủ nhiều thì JIT lại ở Tier 1 với tối ưu đầy đủ và dữ liệu Dynamic PGO; vòng lặp dài dùng OSR. Với Native AOT thì không có bước JIT — mọi thứ đã là mã máy từ lúc publish.

</details>

<details class="qa"><summary>Một API có RAM tăng dần rồi bị OOM sau vài ngày. Bạn điều tra thế nào?</summary>

1) `dotnet-counters` xác nhận GC heap tăng (không phải native memory) và xem LOH size, Gen2 count. 2) Chụp 2 `dotnet-gcdump` cách nhau một khoảng có tải, so sánh kiểu object tăng. 3) Xem đường tới GC root của kiểu đó. Nghi phạm thường gặp: cache/static dictionary không giới hạn, event không huỷ đăng ký, closure giữ object lớn, timer không dispose, captive dependency, DbContext sống lâu. Nếu LOH lớn: buffer lớn tạo liên tục → `ArrayPool`. Sau khi sửa, chạy lại load test để xác nhận heap ổn định.

</details>

<details class="qa"><summary>Vì sao <code>Span&lt;T&gt;</code> không dùng được trong method async? Thay bằng gì?</summary>

Biến cục bộ sống qua `await` bị compiler chuyển thành field của state machine, mà state machine có thể bị box lên heap khi suspend. `Span<T>` là `ref struct` — chỉ được sống trên stack vì có thể trỏ vào bộ nhớ stack — nên không thể là field đó. Dùng `Memory<T>` để truyền qua await rồi lấy `.Span` trong đoạn xử lý đồng bộ, hoặc tách phần dùng Span ra method đồng bộ riêng. C# 13 cho phép khai báo ref struct trong async miễn là không vắt qua await.

</details>

<details class="qa"><summary>Phân biệt deadlock do <code>.Result</code> trên WPF và hiện tượng chậm do <code>.Result</code> trên ASP.NET Core.</summary>

WPF có SynchronizationContext gắn UI thread: UI thread bị chặn ở `.Result`, continuation của await cần quay về UI thread → chờ nhau vĩnh viễn (deadlock thật). ASP.NET Core không có SynchronizationContext nên continuation chạy trên thread pool — không deadlock, nhưng mỗi `.Result` chặn một thread pool thread; dưới tải, pool cạn và tăng thread chậm → thread pool starvation, latency cao, CPU thấp. Cả hai đều sửa bằng async all the way.

</details>

<details class="qa"><summary>Thiết kế một counter đếm request thread-safe, và một cache token làm mới khi hết hạn. Chọn công cụ đồng bộ nào?</summary>

Counter: `Interlocked.Increment` trên field `long` — nhanh nhất, không lock. Cache token: refresh cần gọi HTTP (await) nên không dùng `lock`; dùng `SemaphoreSlim(1,1)` với `WaitAsync`, fast path kiểm tra token còn hạn trước khi vào semaphore, double-check bên trong, `Release` trong `finally`. Nếu chạy nhiều instance mà cần chung token thì cache phân tán (Redis), chấp nhận mỗi instance refresh riêng hoặc dùng distributed lock.

</details>

<details class="qa"><summary>Khi nào bạn chọn <code>struct</code> thay vì <code>class</code>? Rủi ro của struct là gì?</summary>

Chọn struct khi kiểu nhỏ (khoảng ≤ 16 byte), biểu diễn một giá trị, bất biến, tạo rất nhiều (để giảm cấp phát heap). Nên khai báo `readonly struct` hoặc `readonly record struct`. Rủi ro: copy khi gán/truyền (struct lớn tốn), defensive copy khi không readonly, boxing khi qua interface/object, struct mutable gây bug khó hiểu (sửa bản sao), `Equals` mặc định chậm dùng reflection nếu không override.

</details>

<details class="qa"><summary>Dispose pattern: khi nào cần finalizer? <code>SafeHandle</code> giúp gì?</summary>

Chỉ cần finalizer khi class trực tiếp giữ handle unmanaged thô (`IntPtr`). Finalizer đắt: object sống thêm một vòng GC, chạy trên một thread finalizer duy nhất, không xác định thời điểm. Pattern: `Dispose()` gọi `Dispose(true)` + `GC.SuppressFinalize`, finalizer gọi `Dispose(false)`, chỉ dọn managed khi `disposing == true`. `SafeHandle` bọc handle với finalizer critical do runtime đảm bảo, đếm tham chiếu chống handle recycling — dùng nó thì class của bạn không cần finalizer.

</details>

<details class="qa"><summary>Viết hàm gọi 1000 URL, tối đa 10 request đồng thời, hỗ trợ huỷ. Có những cách nào?</summary>

Cách gọn nhất: `Parallel.ForEachAsync(urls, new ParallelOptions { MaxDegreeOfParallelism = 10, CancellationToken = ct }, async (url, token) => ...)`. Cách thủ công: `SemaphoreSlim(10)` + `WaitAsync(ct)` trong mỗi task + `Task.WhenAll`. Cách pipeline: `Channel<string>` bounded với 10 consumer. Không nên `Task.WhenAll` 1000 task không giới hạn (đè đối tác, cạn socket), không dùng `Parallel.ForEach` với lambda async (thành async void). Dùng `IHttpClientFactory` cho HttpClient.

</details>

<details class="qa"><summary>Đoạn <code>db.Orders.AsEnumerable().Where(o =&gt; o.Total &gt; 100).Take(10)</code> có vấn đề gì?</summary>

`AsEnumerable()` chuyển từ `IQueryable` sang `IEnumerable`, nên `Where`/`Take` sau đó là LINQ to Objects chạy trong bộ nhớ. EF sẽ sinh `SELECT * FROM Orders` (cả bảng), stream từng dòng về rồi lọc trong RAM — chậm, tốn bộ nhớ và DB. Bỏ `AsEnumerable()` để `Where` + `Take` được dịch thành `WHERE Total > 100` + `TOP(10)`/`OFFSET FETCH`, thêm `Select` projection và `ToListAsync`.

</details>

<details class="qa"><summary>Vì sao ứng dụng Native AOT thường cần source generator? Cho ví dụ.</summary>

Native AOT không có JIT và trim code không được tham chiếu tĩnh, nên reflection động (tìm kiểu theo tên, `Reflection.Emit`, serializer dựa reflection) không hoạt động hoặc bị cắt mất. Source generator sinh code cần thiết lúc build nên tham chiếu tĩnh và AOT-safe. Ví dụ: `JsonSerializerContext` cho System.Text.Json, `[GeneratedRegex]`, `[LoggerMessage]`, configuration binding source generator, request delegate generator của Minimal API.

</details>

## 2. Ôn flashcard chủ đề C#/.NET

Trang [Flashcards](/flashcards) dùng phương pháp **Leitner** (lặp lại ngắt quãng): thẻ trả lời đúng lên hộp cao hơn và giãn lịch ôn (1 → 2 → 4 → 8 → 16 ngày), thẻ sai quay về hộp 1 để ôn sớm. Tiến độ lưu trong trình duyệt của bạn.

### 2.1. Các bước

1. Mở trang [Flashcards](/flashcards).
2. Ở ô chọn chủ đề, chọn **C#/.NET** (thay vì "Tất cả chủ đề").
3. Với mỗi thẻ: **tự trả lời thành tiếng trước** — câu ngắn gọn 1–3 ý — rồi mới bấm để lật.
4. Chấm trung thực: chỉ bấm **✓ Nhớ rồi** khi bạn nói ra đủ ý chính; thiếu ý quan trọng thì bấm **✗ Chưa nhớ**.
5. Ôn tới khi hiện thông báo hết thẻ cần ôn hôm nay.

### 2.2. Biến flashcard thành bài luyện sâu

- Thẻ nào bấm "Chưa nhớ" → mở lại bài ngày tương ứng, đọc lại đúng mục đó (5 phút), rồi ghi vào nhật ký.
- Với thẻ đã nhớ, thử "nâng cấp" câu trả lời: thêm *vì sao* và *ví dụ thực tế*. Ví dụ thẻ "Ngưỡng vào LOH?" — không chỉ nói 85.000 byte mà nói thêm vì sao LOH phân mảnh và bạn xử lý thế nào.
- Ôn flashcard mỗi ngày 10 phút trong các tuần sau (kể cả khi đang học tuần khác) — thẻ tuần 1 sẽ quay lại theo lịch giãn cách, đó là cách ghi nhớ dài hạn.

## 3. Viết nhật ký tuần: đã chắc gì, còn yếu gì

Nhật ký giúp bạn (1) nhìn thấy tiến bộ, (2) biết chính xác cần ôn gì trước buổi phỏng vấn thật, (3) có sẵn "câu chuyện" để kể khi được hỏi kinh nghiệm.

### 3.1. Cách tự đánh giá

Với mỗi chủ đề, chấm theo thang 3 mức:

| Mức | Tiêu chí |
|---|---|
| ✅ Chắc | Giải thích được cho người khác trong 2 phút, trả lời được câu hỏi "vì sao" tiếp theo, có ví dụ |
| 🟡 Tạm | Nói được định nghĩa nhưng vấp khi bị hỏi sâu |
| 🔴 Yếu | Chưa nói được mạch lạc / phải xem đáp án |

### 3.2. Mẫu nhật ký điền sẵn gợi ý

Tạo file theo hướng dẫn ở trang [Nhật ký](/journal/) (ví dụ `docs/journal/week-1.md`), hoặc ghi vào sổ tay riêng:

```md
# Nhật ký tuần 1 (dd/mm – dd/mm) – C# & .NET Runtime

## Đã làm
- Đọc xong 6 bài ngày 1–6, làm hết "Tự kiểm tra"
- Chạy benchmark Split vs Span: Span nhanh ~3x, 0 B allocated
- Viết demo Channel 1 producer / 3 consumer, xử lý 10.000 job

## Đã chắc (giải thích được cho người khác)
- ✅ Value vs reference type, boxing và cách tránh
- ✅ async/await state machine, vì sao .Result gây deadlock/starvation
- ✅ IEnumerable vs IQueryable, deferred execution

## Còn yếu / cần ôn lại
- 🟡 Dispose pattern đầy đủ (hay quên vì sao có tham số disposing)
- 🔴 Covariance/contravariance — chưa tự nghĩ ra ví dụ
- 🟡 Server GC vs Workstation, DATAS

## Câu hỏi mở
- Khi nào thực sự nên bật Native AOT cho service hiện tại của mình?
- Đo thread pool starvation trên môi trường staging thế nào?

## Câu chuyện thực tế có thể kể
- Lần gặp memory leak do event handler ở dự án X: triệu chứng, cách tìm, cách sửa

## Kế hoạch tuần sau
- Tuần 2: ASP.NET Core. Mỗi sáng ôn 10 phút flashcard C#/.NET
- Ôn lại mục 🔴 vào tối thứ 4
```

### 3.3. Gợi ý hành động sau khi viết

- Mỗi mục 🔴: lên lịch đọc lại vào giữa tuần sau (đặt nhắc).
- Mỗi mục ✅: thử giải thích cho một đồng nghiệp hoặc viết một đoạn ngắn — dạy lại là cách kiểm tra tốt nhất.
- Đánh dấu tiến độ ở trang [Tiến độ](/progress).

## Tự kiểm tra

<details class="qa"><summary>Bạn có thể nói trôi chảy 1 phút về mỗi ngày 1–6 mà không nhìn tài liệu không?</summary>

Thử ngay: mỗi ngày nói 1 phút theo cột "Ý cốt lõi" của bảng tóm tắt. Nếu ngày nào dưới 30 giây đã cạn ý → ghi vào mục "Còn yếu" và đọc lại phần "Nhớ nhanh" của bài ngày đó.

</details>

<details class="qa"><summary>Bạn đã có ít nhất 2 câu chuyện thực tế liên quan tới runtime/async để kể chưa?</summary>

Gợi ý chủ đề: một lần tối ưu hiệu năng (giảm cấp phát, dùng Span/ArrayPool), một lần xử lý bug concurrency (race condition, deadlock, starvation), một lần điều tra memory leak. Viết theo khung tình huống → hành động → kết quả có số liệu. Nếu chưa có, tạo từ các bài thực hành tuần này (benchmark, demo Channel).

</details>

<details class="qa"><summary>Chủ đề nào trong tuần dễ bị hỏi "đào sâu" nhất?</summary>

async/await (state machine, SynchronizationContext, ConfigureAwait, deadlock, ValueTask) và GC (generations, LOH, leak, Dispose). Đây là hai chủ đề phải ở mức ✅ trước khi chuyển sang tuần 2.

</details>

<details class="qa"><summary>Bạn sẽ trả lời thế nào khi được hỏi một câu không biết chắc?</summary>

Thành thật nói phần mình chắc chắn, sau đó suy luận thành tiếng dựa trên nguyên lý ("tôi chưa dùng X, nhưng dựa trên cách GC hoạt động thì tôi đoán…"), và nói cách bạn sẽ kiểm chứng (đọc source, viết benchmark, đo bằng dotnet-counters). Interviewer Senior đánh giá cao cách tư duy hơn là thuộc lòng.

</details>

## Nhớ nhanh

- Trả lời theo khung: Định nghĩa → Vì sao → Bên trong → Khi nào dùng/không → Ví dụ thực tế.
- Luyện nói thành tiếng, ghi âm, giới hạn 2 phút/câu.
- Nắm các "sợi chỉ" nối chủ đề: ref struct ↔ Span ↔ await; boxing ↔ GC ↔ generics; .Result ↔ deadlock ↔ starvation; reflection ↔ AOT ↔ source generator.
- Flashcard: chọn chủ đề C#/.NET, trả lời trước khi lật, chấm trung thực, ôn mỗi ngày 10 phút.
- Nhật ký: chấm ✅/🟡/🔴, ghi câu chuyện thực tế, lên lịch ôn mục 🔴.
- async/await và GC phải đạt ✅ trước khi sang tuần 2.

[← Về Tuần 1](/weeks/week-1)
