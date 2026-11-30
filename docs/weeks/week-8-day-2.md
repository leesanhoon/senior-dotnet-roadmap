# Tuần 8 · Ngày 2 – Mock interview kỹ thuật 1

::: info Hôm nay học gì
Biết và **nói ra được dưới áp lực thời gian** là hai kỹ năng khác nhau. Hôm nay bạn tự tổ chức một buổi phỏng vấn thử 60 phút về C# và ASP.NET Core (kiến thức tuần 1–2), ghi âm, chấm điểm theo rubric, rồi ôn lại đúng chỗ yếu. Bài có sẵn kịch bản, ngân hàng câu hỏi kèm đáp án mẫu và mẫu phiếu chấm. Thời lượng: ~120 phút (60 phút phỏng vấn, 30 phút nghe lại, 30 phút ôn).
:::

## Checklist hôm nay

<Task id="w8-4">Bấm giờ 60 phút: 30 phút câu hỏi C#/ASP.NET Core ngẫu nhiên từ tuần 1–2</Task>

<Task id="w8-5">Ghi âm, nghe lại, đánh dấu câu trả lời yếu</Task>

<Task id="w8-6">Ôn lại phần yếu</Task>

## 1. Buổi phỏng vấn thử 60 phút

### 1.1. Chuẩn bị (10 phút trước giờ)

- Phòng yên tĩnh, điện thoại bật ghi âm (hoặc ghi màn hình nếu phỏng vấn online).
- Một tờ giấy/whiteboard để vẽ.
- Người đóng vai interviewer: bạn bè, đồng nghiệp, hoặc một trợ lý AI với prompt bên dưới. Nếu tự làm một mình: dùng đoạn code chọn câu ngẫu nhiên ở mục 1.4 để không "chọn câu dễ".
- Đóng mọi tài liệu. Không tra cứu.

Prompt cho AI đóng vai interviewer:

```text
Bạn là interviewer Senior .NET tại một công ty fintech. Phỏng vấn tôi 30 phút về C# và
ASP.NET Core. Mỗi lượt hỏi đúng MỘT câu, chờ tôi trả lời, rồi hỏi đào sâu 1–2 lần
("vì sao?", "nếu… thì sao?", "bạn đã gặp trong thực tế chưa?") trước khi sang câu mới.
Không giải thích đáp án trong lúc phỏng vấn. Cuối buổi chấm từng câu theo thang 1–4
(chính xác, chiều sâu, ví dụ thực tế, đánh đổi) và liệt kê 3 điểm cần cải thiện.
```

### 1.2. Kịch bản 60 phút

| Phút | Phần | Nội dung |
|---|---|---|
| 0–5 | Mở đầu | Giới thiệu bản thân 2 phút (đã chuẩn bị) |
| 5–35 | Kỹ thuật | 8–10 câu C#/.NET + ASP.NET Core, có câu hỏi đào sâu |
| 35–50 | Tình huống | 1 câu debug/thiết kế nhỏ (mục 1.5) |
| 50–55 | Behavioral | 1 câu STAR ngẫu nhiên từ 6 câu chuyện |
| 55–60 | Hỏi ngược | Bạn hỏi interviewer 2 câu |

Giới thiệu bản thân mẫu (2 phút, cấu trúc **hiện tại → quá khứ → tương lai**):

> "Em là Hoon, 6 năm làm backend .NET, hiện là developer chính của nhóm thanh toán ở công ty X — hệ thống xử lý khoảng 30 nghìn giao dịch mỗi ngày trên ASP.NET Core và SQL Server, chạy trên Azure. Gần đây em dẫn dắt việc tách module thanh toán ra khỏi monolith, giảm thời gian release từ 2 ngày xuống 2 giờ. Trước đó em làm 3 năm ở công ty Y, xây các API tích hợp với đối tác ngân hàng. Em đang tìm vị trí Senior nơi em có thể chịu trách nhiệm thiết kế hệ thống và giúp team nâng chất lượng — và sản phẩm của anh chị ở quy mô lớn hơn là điều em muốn thử thách."

### 1.3. Ngân hàng 20 câu hỏi kèm đáp án mẫu

Đây là đáp án ở mức Senior — **chỉ mở sau khi đã trả lời thành tiếng**. Mỗi đáp án kèm câu hỏi đào sâu mà interviewer thật hay hỏi tiếp.

<details class="qa"><summary>Q1. Value type và reference type khác nhau thế nào? struct nằm trên stack đúng không?</summary>

Value type chứa trực tiếp dữ liệu, gán là sao chép; reference type chứa tham chiếu tới object trên managed heap, gán là sao chép tham chiếu. "Struct luôn trên stack" là **sai**: struct là biến cục bộ thì thường nằm trên stack (hoặc thanh ghi), nhưng struct là field của class, phần tử mảng, hoặc bị capture trong lambda/async thì nằm trên heap cùng object chứa nó. Boxing xảy ra khi ép value type thành `object`/interface → cấp phát heap.

*Đào sâu:* "Khi nào dùng struct?" → nhỏ (≤ 16 byte gợi ý), bất biến (`readonly struct`), ngữ nghĩa giá trị, tránh boxing; `record struct` cho value object nhỏ.

</details>

<details class="qa"><summary>Q2. GC của .NET hoạt động thế nào? Gen 0/1/2 và LOH là gì?</summary>

GC thế hệ dựa trên giả thuyết "đa số object chết trẻ". Object mới vào Gen 0; sống sót qua một lần thu gom thì lên Gen 1, rồi Gen 2. Thu Gen 0 rất rẻ và thường xuyên; Gen 2 (full GC) đắt. Object ≥ 85.000 byte vào **Large Object Heap**, được thu cùng Gen 2 và mặc định không nén → phân mảnh. Workstation vs Server GC (Server: heap mỗi core, throughput cao, tốn RAM); background GC giảm thời gian dừng.

*Đào sâu:* "Giảm áp lực GC thế nào?" → `ArrayPool<T>`, `Span<T>`, tránh LINQ/boxing trên hot path, tái sử dụng buffer, `RecyclableMemoryStream`.

</details>

<details class="qa"><summary>Q3. async/await hoạt động bên trong ra sao? Có tạo thread mới không?</summary>

Compiler biến method `async` thành state machine. Tại `await` một task chưa hoàn thành, method đăng ký continuation và **trả thread về** pool; khi I/O xong, continuation chạy tiếp (trên thread pool, hoặc SynchronizationContext nếu có — ASP.NET Core không có). Async I/O **không** tạo thread mới; lợi ích là thread không bị chặn trong lúc chờ → server phục vụ nhiều request hơn với ít thread.

*Đào sâu:* "Vì sao `.Result` nguy hiểm?" → chặn thread (thread pool starvation), deadlock trong môi trường có SynchronizationContext (WinForms, ASP.NET cũ).

</details>

<details class="qa"><summary>Q4. Task và ValueTask khác gì? Khi nào dùng ValueTask?</summary>

`Task` là class → cấp phát heap mỗi lần (trừ task đã cache). `ValueTask` là struct, tránh cấp phát khi kết quả thường có **đồng bộ** (cache hit). Ràng buộc: chỉ await **một lần**, không await đồng thời, không `.Result` khi chưa xong. Dùng cho hot path có tỉ lệ hoàn thành đồng bộ cao (đọc từ buffer, cache); mặc định vẫn dùng `Task`.

</details>

<details class="qa"><summary>Q5. IEnumerable và IQueryable khác nhau thế nào? Lỗi hay gặp?</summary>

`IEnumerable` chạy LINQ-to-Objects trong bộ nhớ bằng delegate; `IQueryable` giữ **expression tree** để provider (EF Core) dịch sang SQL. Lỗi: gọi `AsEnumerable()`/`ToList()` quá sớm → kéo cả bảng về rồi lọc trong RAM; truyền `IEnumerable` vào hàm lọc thay vì `IQueryable`; multiple enumeration chạy query nhiều lần.

</details>

<details class="qa"><summary>Q6. Vòng đời DI Singleton/Scoped/Transient? Captive dependency là gì?</summary>

Singleton: một instance cho cả app. Scoped: một instance mỗi scope (mỗi HTTP request). Transient: mỗi lần resolve một instance mới. **Captive dependency**: singleton giữ một scoped (vd: DbContext) → scoped bị "nhốt" sống mãi, dùng chung giữa các request → lỗi thread-safety, dữ liệu cũ. ASP.NET Core bật `ValidateScopes` trong Development để phát hiện. Trong singleton/background service cần scoped thì tạo scope bằng `IServiceScopeFactory`.

</details>

<details class="qa"><summary>Q7. Middleware pipeline hoạt động thế nào? Thứ tự quan trọng ra sao?</summary>

Pipeline là chuỗi delegate, mỗi middleware nhận `HttpContext` và `next`, có thể xử lý trước/sau khi gọi `next` hoặc chặn (short-circuit). Thứ tự đăng ký = thứ tự thực thi chiều vào, ngược lại chiều ra. Thứ tự điển hình: exception handler → HSTS/HTTPS → static files → routing → CORS → authentication → authorization → rate limiter → endpoint. Đặt sai (authorization trước authentication) → user luôn bị coi là anonymous.

</details>

<details class="qa"><summary>Q8. Minimal API và Controller — bạn chọn cái nào?</summary>

Minimal API: ít nghi thức, nhanh hơn chút, hợp microservice và vertical slice; có route group, endpoint filter, `TypedResults`, hỗ trợ AOT tốt hơn. Controller: quy ước rõ, model binding/filter phong phú, quen thuộc với team lớn. Chọn theo team và quy mô; điều quan trọng là tổ chức code theo feature và nhất quán.

</details>

<details class="qa"><summary>Q9. Xác thực JWT trong ASP.NET Core diễn ra thế nào? Thu hồi token ra sao?</summary>

Middleware `JwtBearer` đọc header `Authorization: Bearer`, kiểm chữ ký bằng khoá công khai (lấy qua metadata/JWKS của issuer), kiểm `iss`, `aud`, `exp`, `nbf`, rồi tạo `ClaimsPrincipal`. JWT là stateless nên không thu hồi tức thì được: dùng access token ngắn hạn (5–15 phút) + refresh token có thể thu hồi (lưu server, xoay vòng), hoặc danh sách chặn `jti` trong Redis khi cần.

</details>

<details class="qa"><summary>Q10. Xử lý lỗi toàn cục trong API thế nào?</summary>

`AddProblemDetails()` + `UseExceptionHandler()` + `IExceptionHandler` (từ .NET 8) để map exception sang `ProblemDetails` (RFC 7807/9457) với status code đúng; không lộ stack trace ở production; kèm `traceId` để tra log. Lỗi nghiệp vụ dự đoán được nên trả Result/`TypedResults.Problem` thay vì ném exception.

</details>

<details class="qa"><summary>Q11. Options pattern: IOptions, IOptionsSnapshot, IOptionsMonitor?</summary>

`IOptions<T>`: singleton, đọc một lần. `IOptionsSnapshot<T>`: scoped, đọc lại mỗi request (không dùng được trong singleton). `IOptionsMonitor<T>`: singleton, nhận thay đổi qua `CurrentValue`/`OnChange`. Thêm `ValidateDataAnnotations().ValidateOnStart()` để fail ngay lúc khởi động khi cấu hình sai.

</details>

<details class="qa"><summary>Q12. Rate limiting trong ASP.NET Core có những thuật toán nào?</summary>

Middleware có sẵn từ .NET 7: fixed window, sliding window, token bucket, concurrency limiter; partition theo user/IP/API key; trả 429 kèm `Retry-After`. Lưu ý: limiter mặc định là **trong bộ nhớ mỗi instance** — nhiều pod cần limiter phân tán (Redis) hoặc giới hạn ở API gateway.

</details>

<details class="qa"><summary>Q13. HttpClient dùng sai thế nào? IHttpClientFactory giải quyết gì?</summary>

`new HttpClient()` mỗi request → cạn socket (TIME_WAIT); một HttpClient static sống mãi → không nhận thay đổi DNS. `IHttpClientFactory` quản lý pool `HttpMessageHandler` có thời hạn, hỗ trợ typed client, cấu hình tập trung và resilience (`AddStandardResilienceHandler`: retry, timeout, circuit breaker). Thay thế khác: `SocketsHttpHandler` với `PooledConnectionLifetime`.

</details>

<details class="qa"><summary>Q14. <code>Span&lt;T&gt;</code> và <code>Memory&lt;T&gt;</code> dùng để làm gì?</summary>

`Span<T>` là `ref struct` trỏ tới vùng nhớ liên tục (mảng, stack, native) để cắt/đọc **không cấp phát**; chỉ sống trên stack nên không dùng trong async hay làm field class. `Memory<T>` là bản tương tự lưu được trên heap, dùng qua `await`. Ứng dụng: parse chuỗi/giao thức, xử lý buffer hiệu năng cao.

</details>

<details class="qa"><summary>Q15. record khác class thế nào? Dùng record cho entity EF Core được không?</summary>

`record` có so sánh bằng theo giá trị, `ToString` tự sinh, `with` để sao chép không thay đổi; hợp cho DTO, value object, message. Entity EF Core có danh tính theo Id và thay đổi trạng thái → so sánh bằng theo giá trị gây lỗi change tracking/hash; nên dùng `class` cho entity.

</details>

<details class="qa"><summary>Q16. CancellationToken trong ASP.NET Core dùng thế nào?</summary>

Nhận `CancellationToken` trong handler (bind từ `HttpContext.RequestAborted`) và truyền xuống mọi lời gọi I/O (EF Core, HttpClient). Client huỷ request → dừng công việc thừa, tiết kiệm tài nguyên DB. Với thao tác ghi quan trọng đã bắt đầu, cân nhắc không huỷ giữa chừng để tránh trạng thái dở dang.

</details>

<details class="qa"><summary>Q17. lock, SemaphoreSlim, Interlocked — khi nào dùng cái nào?</summary>

`Interlocked`: thao tác nguyên tử trên một biến (đếm). `lock` (hoặc `System.Threading.Lock` từ .NET 9): vùng găng đồng bộ ngắn, **không await bên trong**. `SemaphoreSlim`: giới hạn N luồng đồng thời và hỗ trợ `WaitAsync` cho code async. Đồng bộ giữa nhiều instance cần khoá phân tán (Redis, DB).

</details>

<details class="qa"><summary>Q18. <code>Channel&lt;T&gt;</code> là gì? So với BlockingCollection?</summary>

Hàng đợi producer/consumer bất đồng bộ trong bộ nhớ, hỗ trợ bounded (backpressure với `FullMode`) và unbounded, API async `WriteAsync/ReadAllAsync`, không chặn thread. `BlockingCollection` chặn thread → không hợp code async. Dùng cho pipeline xử lý nền trong một process; cần bền vững/qua nhiều process thì dùng message broker.

</details>

<details class="qa"><summary>Q19. Hosted service / BackgroundService — lưu ý gì khi chạy nhiều instance?</summary>

`BackgroundService.ExecuteAsync` chạy cùng vòng đời app; phải tôn trọng `stoppingToken`, bắt exception (từ .NET 8 exception chưa bắt mặc định làm dừng host), tạo scope để dùng DbContext. Chạy nhiều pod → job chạy N lần: cần leader election/khoá phân tán, hoặc chuyển sang scheduler riêng (Hangfire, Quartz cluster, Kubernetes CronJob).

</details>

<details class="qa"><summary>Q20. Output caching và response caching khác nhau thế nào?</summary>

Response caching dựa trên header HTTP (`Cache-Control`), tôn trọng yêu cầu client và chủ yếu hữu ích cho cache trung gian. Output caching (.NET 7+) do server quyết định, lưu response trên server (bộ nhớ hoặc Redis), hỗ trợ tag để xoá cache, chống "cache stampede" bằng cách khoá request trùng. API thường dùng output caching hoặc cache dữ liệu (`HybridCache` .NET 9).

</details>

### 1.4. Chọn câu ngẫu nhiên khi tự luyện

Đoạn C# nhỏ (chạy bằng `dotnet run` trong project console hoặc C# REPL) để chọn 9 câu ngẫu nhiên không trùng:

```csharp
// Chọn ngẫu nhiên 9 câu trong 20 câu, in theo thứ tự để hỏi
var picked = Enumerable.Range(1, 20)
    .OrderBy(_ => Random.Shared.Next())
    .Take(9)
    .ToList();

Console.WriteLine("Câu hỏi hôm nay: " + string.Join(", ", picked.Select(i => $"Q{i}")));
// Ví dụ kết quả: Câu hỏi hôm nay: Q7, Q14, Q3, Q19, Q1, Q11, Q16, Q9, Q5
```

### 1.5. Câu tình huống (15 phút)

> "API đặt hàng thỉnh thoảng chậm tới 30 giây vào giờ cao điểm, CPU chỉ 20%. Log có nhiều request treo. Bạn điều tra thế nào?"

Đáp án mẫu theo trình tự:
1. **Thu hẹp**: chậm ở mọi endpoint hay một endpoint? Có trùng giờ deploy/khuyến mãi? Xem trace (OpenTelemetry) phần nào chiếm thời gian.
2. **Giả thuyết CPU thấp + treo** → thread pool starvation (sync-over-async `.Result`), cạn connection pool DB, chờ khoá DB, HttpClient tới đối tác không timeout.
3. **Kiểm chứng**: `dotnet-counters monitor` xem `threadpool-queue-length`, `threadpool-thread-count` tăng dần; metric pool connection; `dotnet-dump` + `clrstack` xem thread đang chặn ở đâu; SQL Server `sys.dm_exec_requests` xem wait type.
4. **Sửa**: bỏ `.Result`/`.Wait()`, thêm timeout + circuit breaker cho lời gọi ngoài, tối ưu query giữ khoá lâu.
5. **Phòng**: alert theo latency p99 và độ dài hàng đợi thread pool, analyzer cấm sync-over-async, load test trước sự kiện.

## 2. Ghi âm, nghe lại, đánh dấu câu yếu

### 2.1. Vì sao phải nghe lại?

Lúc nói, bạn **cảm thấy** mình trả lời ổn. Nghe lại mới thấy: "ờ… ừm" mỗi 5 giây, nói vòng vo 1 phút mới vào ý, dùng sai thuật ngữ, thiếu ví dụ. Đây là cách duy nhất để sửa thói quen nói.

### 2.2. Rubric chấm từng câu (thang 1–4)

| Tiêu chí | 1 – Yếu | 4 – Tốt |
|---|---|---|
| Chính xác | Sai hoặc mơ hồ | Đúng, dùng thuật ngữ chuẩn |
| Chiều sâu | Chỉ định nghĩa | Giải thích được bên trong, vì sao |
| Ví dụ thực tế | Không có | Ví dụ cụ thể từ dự án |
| Đánh đổi | Không nêu | Nêu khi nào không dùng, phương án khác |
| Trình bày | Lan man, > 3 phút | Có cấu trúc, 1–2 phút |

Câu đạt ≥ 16/20 là tốt; 11–15 cần đánh bóng; ≤ 10 phải ôn lại kiến thức.

### 2.3. Phiếu ghi chép khi nghe lại

```md
## Mock 1 – C#/ASP.NET Core – dd/mm

| Câu | Điểm /20 | Vấn đề | Việc cần làm |
|---|---|---|---|
| Q3 async/await | 12 | Không giải thích được state machine; nói "tạo thread mới" (sai) | Đọc lại W1, nói lại 3 lần |
| Q6 DI lifetime | 17 | Thiếu ví dụ captive dependency | Chuẩn bị ví dụ DbContext trong singleton |
| Q13 HttpClient | 9 | Quên PooledConnectionLifetime, không nói resilience | Ôn W2 + flashcard |
| Tình huống | 13 | Không nhắc dotnet-counters | Ghi danh sách công cụ chẩn đoán |

Thói quen nói: "ờ" ~25 lần; mở đầu vòng vo ở Q2, Q7.
Thời gian trung bình mỗi câu: 2 phút 40 (mục tiêu ≤ 2 phút).
```

Đánh dấu thêm khi nghe: ⏱ quá dài, ❓ thiếu chắc chắn/đoán, ✗ sai kiến thức, 💡 thiếu ví dụ.

## 3. Ôn lại phần yếu

### 3.1. Quy trình 30 phút

1. Lấy 3 câu điểm thấp nhất trong phiếu.
2. Với mỗi câu: mở lại bài học ngày tương ứng ở tuần 1–2, đọc đúng phần liên quan (≤ 5 phút).
3. Viết lại **dàn ý 4 bước** của câu trả lời ra giấy: định nghĩa → bên trong/vì sao → ví dụ → đánh đổi.
4. Nói lại thành tiếng, bấm giờ ≤ 2 phút, ghi âm lần 2 và so với lần 1.
5. Câu còn yếu → thêm vào danh sách ôn ở Ngày 7 và ôn flashcard chủ đề "C#/.NET", "ASP.NET Core".

### 3.2. Ví dụ dàn ý sửa cho câu yếu

Câu Q3 sau khi sửa:

```text
1. Định nghĩa : async/await = cú pháp để viết code bất đồng bộ trông như tuần tự.
2. Bên trong  : compiler sinh state machine; await task chưa xong → đăng ký continuation,
                trả thread về pool; I/O xong → continuation chạy trên thread pool.
                Không tạo thread mới cho I/O.
3. Ví dụ      : API gọi DB + đối tác; trước đây dùng .Result → thread pool starvation
                giờ cao điểm; chuyển sang async end-to-end, throughput tăng ~3 lần.
4. Đánh đổi   : chi phí state machine nhỏ; CPU-bound không lợi gì (dùng Task.Run có
                cân nhắc); tránh async void, sync-over-async; ValueTask cho hot path.
```

Kỹ thuật giúp nhớ lâu: tự giải thích cho "người không biết gì" (Feynman), và **ôn lại sau 1 ngày, 3 ngày** — đúng nguyên lý hộp Leitner của trang flashcard.

## Tự kiểm tra

<details class="qa"><summary>Khi không biết câu trả lời trong buổi phỏng vấn, bạn nên làm gì?</summary>

Nói thật là không chắc, rồi **suy luận thành tiếng** từ những gì đã biết ("em chưa dùng X, nhưng nếu nó giải quyết vấn đề Y thì em đoán nó hoạt động…"), và nói cách bạn sẽ tìm hiểu. Interviewer đánh giá cao tư duy và sự trung thực hơn câu trả lời bịa.

</details>

<details class="qa"><summary>Câu trả lời kỹ thuật lý tưởng dài bao lâu và có cấu trúc gì?</summary>

1–2 phút, theo 4 bước: định nghĩa → cách hoạt động/vì sao → ví dụ thực tế → đánh đổi. Dừng lại và để interviewer chọn hướng đào sâu, thay vì nói hết mọi thứ mình biết.

</details>

<details class="qa"><summary>Vì sao nên ghi âm thay vì chỉ tự nhẩm?</summary>

Nhẩm trong đầu bỏ qua các lỗ hổng (câu chưa nghĩ xong đã cảm thấy hiểu). Ghi âm lộ ra: thời lượng thật, từ đệm, chỗ ấp úng, thuật ngữ sai, thiếu ví dụ — và cho phép so sánh tiến bộ giữa các lần.

</details>

<details class="qa"><summary>Interviewer hỏi đào sâu liên tục "vì sao?" — họ đang tìm gì?</summary>

Kiểm tra bạn hiểu thật hay học thuộc, tìm giới hạn kiến thức, và xem bạn xử lý khi không chắc. Trả lời dựa trên nguyên lý (cơ chế bên trong, đánh đổi), thừa nhận khi đến giới hạn hiểu biết.

</details>

<details class="qa"><summary>Đoạn giới thiệu bản thân nên có cấu trúc thế nào?</summary>

Hiện tại (vai trò, hệ thống, quy mô) → quá khứ (1–2 thành tựu có số liệu) → tương lai (vì sao vị trí/công ty này). 1,5–2 phút, không đọc lại CV, gắn với yêu cầu của vị trí.

</details>

## Nhớ nhanh

- Kịch bản 60 phút: giới thiệu 5 → kỹ thuật 30 → tình huống 15 → STAR 5 → hỏi ngược 5.
- Câu trả lời 1–2 phút, 4 bước: định nghĩa → bên trong → ví dụ → đánh đổi.
- Chọn câu ngẫu nhiên để không né câu khó; đóng mọi tài liệu.
- Ghi âm, chấm theo rubric 5 tiêu chí, ghi phiếu: điểm, vấn đề, việc cần làm.
- Không biết → nói thật + suy luận thành tiếng.
- Ôn đúng 3 câu yếu nhất, viết dàn ý, nói lại, so ghi âm.
- Bẫy hay gặp: "struct luôn ở stack", "async tạo thread mới", captive dependency, `new HttpClient()`.

[← Về Tuần 8](/weeks/week-8)
