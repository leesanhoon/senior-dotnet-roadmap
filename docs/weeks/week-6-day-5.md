# Tuần 6 · Ngày 5 – Đo hiệu năng .NET

::: info Hôm nay học gì
"Tối ưu mà không đo là đoán mò." Senior phải trả lời được: API chậm vì CPU, vì GC, vì chờ DB, hay vì thread pool đói? Hôm nay bạn làm chủ bộ công cụ chẩn đoán của .NET (`dotnet-counters`, `dotnet-trace`, `dotnet-dump`, `dotnet-gcdump`), đọc flame graph để tìm điểm nóng, và chạy load test bằng k6/NBomber để đo trước–sau một cách có kỷ luật. Thời lượng: ~90 phút, nên làm theo trên máy.
:::

## Checklist hôm nay

<Task id="w6-13"><code>dotnet-counters</code>, <code>dotnet-trace</code>, <code>dotnet-dump</code>, <code>dotnet-gcdump</code></Task>

<Task id="w6-14">Đọc flame graph (PerfView / Speedscope)</Task>

<Task id="w6-15">Load test với k6 hoặc NBomber</Task>

## 1. Bộ công cụ chẩn đoán .NET

### 1.1. Bức tranh tổng thể

Các công cụ này dùng **EventPipe** và **diagnostic port** của runtime — chạy được trên Windows, Linux, macOS, trong container, không cần Visual Studio.

| Công cụ | Trả lời câu hỏi | Chi phí khi chạy |
|---|---|---|
| `dotnet-counters` | Có gì bất thường? (CPU, GC, thread pool, RPS) | Rất thấp |
| `dotnet-trace` | Thời gian CPU tiêu vào đâu? Sự kiện gì xảy ra? | Thấp–trung bình |
| `dotnet-dump` | Tại thời điểm này process đang làm gì / giữ gì? | Đóng băng process lúc chụp |
| `dotnet-gcdump` | Heap chứa những đối tượng gì, ai giữ chúng? | Gây một lần GC đầy đủ |

Quy trình điều tra: **counters** để khoanh vùng → **trace** nếu là CPU/latency → **gcdump** nếu là bộ nhớ tăng → **dump** nếu treo/deadlock/crash hoặc cần xem stack của mọi thread.

```bash
dotnet tool install -g dotnet-counters
dotnet tool install -g dotnet-trace
dotnet tool install -g dotnet-dump
dotnet tool install -g dotnet-gcdump
dotnet-counters ps        # liệt kê process .NET và PID
```

### 1.2. App thử nghiệm có "bệnh"

Tạo API có sẵn 4 lỗi điển hình để luyện chẩn đoán:

```csharp
// dotnet new web -n SickApi && thay Program.cs
using System.Collections.Concurrent;
using System.Text;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();
var leak = new ConcurrentBag<byte[]>();

// 1) CPU nóng: nối chuỗi trong vòng lặp + regex dựng lại mỗi lần
app.MapGet("/cpu", () =>
{
    var s = "";
    for (var i = 0; i < 20_000; i++) s += i.ToString(); // O(n²) cấp phát
    return s.Length;
});

// 2) Rò rỉ bộ nhớ: giữ tham chiếu mãi mãi
app.MapGet("/leak", () =>
{
    leak.Add(new byte[100_000]);   // > 85KB → vào LOH
    return leak.Count;
});

// 3) Thread pool starvation: sync-over-async chặn thread
app.MapGet("/starve", () =>
{
    Task.Delay(500).Wait();         // chặn thread pool 500ms
    return "ok";
});

// 4) Deadlock kinh điển với lock lồng ngược chiều
object a = new(), b = new();
app.MapGet("/deadlock", () =>
{
    var t1 = Task.Run(() => { lock (a) { Thread.Sleep(100); lock (b) { } } });
    var t2 = Task.Run(() => { lock (b) { Thread.Sleep(100); lock (a) { } } });
    Task.WaitAll(t1, t2);
    return "không bao giờ tới đây";
});

app.Run();
```

```bash
dotnet run -c Release --urls http://localhost:5000
```

### 1.3. dotnet-counters – nhìn tổng quan realtime

```bash
# Theo dõi counters runtime + ASP.NET Core (từ .NET 8 có cả meter System.Runtime chuẩn OTel)
dotnet-counters monitor -n SickApi --counters System.Runtime,Microsoft.AspNetCore.Hosting

# Ghi ra file CSV để so sánh trước/sau
dotnet-counters collect -n SickApi --format csv -o before.csv
```

Các chỉ số quan trọng và ý nghĩa:

| Counter | Bất thường khi | Gợi ý |
|---|---|---|
| CPU usage | Cao liên tục | Dùng `dotnet-trace` tìm hàm nóng |
| GC Heap Size / Working Set | Tăng mãi không giảm | Rò rỉ → `dotnet-gcdump` |
| Gen 2 GC count | Tăng nhanh | Nhiều đối tượng sống lâu/LOH |
| % Time in GC | > 10–20% | Cấp phát quá nhiều |
| Allocation Rate | Hàng trăm MB/s | Giảm cấp phát (Ngày 6) |
| ThreadPool Thread Count | Tăng dần đều (~1/giây) | Starvation do chặn thread |
| ThreadPool Queue Length | > 0 kéo dài | Thread pool không theo kịp |
| Lock Contention Count | Cao | Tranh chấp `lock` |
| Exception Count | Cao | Exception dùng làm luồng điều khiển |

**Thực hành:** bắn tải vào `/starve` (dùng `hey`/`k6`, mục 3) và quan sát: `ThreadPool Queue Length` tăng, `ThreadPool Thread Count` tăng chậm từng bước (thuật toán hill-climbing chỉ thêm thread từ từ), latency tăng vọt dù CPU thấp — dấu hiệu đặc trưng của **thread pool starvation**.

### 1.4. dotnet-trace – CPU đi đâu

```bash
# Thu 30 giây CPU sampling (profile mặc định cpu-sampling), xuất định dạng Speedscope
dotnet-trace collect -n SickApi --profile cpu-sampling --duration 00:00:30 --format Speedscope

# Hoặc định dạng .nettrace để mở bằng PerfView / Visual Studio
dotnet-trace collect -n SickApi --duration 00:00:30

# Thu sự kiện GC chi tiết (cấp phát, nguyên nhân GC)
dotnet-trace collect -n SickApi --profile gc-verbose --duration 00:00:20
```

Trong lúc thu, bắn tải vào `/cpu`. File `.speedscope.json` mở bằng Speedscope (mục 2). Bạn sẽ thấy `String.Concat` và `Int32.ToString` chiếm phần lớn thời gian trong handler `/cpu`.

Mẹo: trên container không có công cụ, có thể bật biến môi trường `DOTNET_DiagnosticPorts` hoặc copy binary công cụ vào container; cũng có thể bật `DOTNET_EnableEventPipe=1` cùng `DOTNET_EventPipeOutputPath` để process tự ghi trace từ lúc khởi động.

### 1.5. dotnet-gcdump – ai đang chiếm bộ nhớ

```bash
# Bắn tải /leak một lúc, rồi chụp heap
dotnet-gcdump collect -n SickApi -o after-leak.gcdump
dotnet-gcdump report after-leak.gcdump | head -20
```

Kết quả mong đợi: `System.Byte[]` chiếm phần lớn heap. Mở `.gcdump` trong Visual Studio hoặc PerfView để xem **đường giữ (path to root)**: `ConcurrentBag<byte[]>` ← closure của lambda ← … ← static/root. Quy trình chuẩn tìm rò rỉ: chụp gcdump **hai lần** cách nhau vài phút dưới tải, so sánh kiểu nào tăng số lượng.

Lưu ý: gcdump gây một lần full GC và tạm dừng process — với heap vài chục GB có thể dừng vài giây; cân nhắc trên production.

### 1.6. dotnet-dump – chụp toàn bộ process

```bash
# Gọi /deadlock (request sẽ treo), rồi chụp dump
dotnet-dump collect -n SickApi -o hang.dmp
dotnet-dump analyze hang.dmp
```

Các lệnh SOS hay dùng trong `analyze`:

```
> clrstack -all          # stack managed của mọi thread
> syncblk                # ai đang giữ lock nào (Monitor) — tìm deadlock
> dumpheap -stat         # thống kê đối tượng trên heap theo kiểu
> gcroot <địa chỉ>       # vì sao đối tượng còn sống
> threadpool             # trạng thái thread pool, số work item chờ
> pe                     # exception gần nhất trên thread hiện tại
> dumpasync              # cây các async state machine đang chờ (hữu ích khi treo async)
```

Với `/deadlock`: `syncblk` cho thấy thread X giữ `a` chờ `b`, thread Y giữ `b` chờ `a`; `clrstack` của hai thread cho thấy dòng `lock`. Với `/starve`: `threadpool` cho thấy hàng chục work item trong queue, `clrstack -all` thấy rất nhiều thread đứng ở `Task.Wait`.

Thu dump tự động khi crash: đặt biến môi trường `DOTNET_DbgEnableMiniDump=1`, `DOTNET_DbgMiniDumpType=4` (full), `DOTNET_DbgMiniDumpName=/dumps/core.%p`.

::: warning Dump chứa dữ liệu nhạy cảm
Dump và gcdump chứa nội dung bộ nhớ: token, mật khẩu, dữ liệu khách hàng. Xử lý như dữ liệu mật: lưu nơi có kiểm soát truy cập, xoá sau khi phân tích.
:::

## 2. Đọc flame graph

### 2.1. Flame graph là gì

Profiler kiểu **sampling** chụp call stack của các thread vài nghìn lần mỗi giây. Flame graph gộp các stack giống nhau và vẽ:

- **Trục dọc**: độ sâu call stack — hàm gọi ở dưới, hàm được gọi ở trên.
- **Trục ngang**: **tỷ lệ số mẫu** (≈ tỷ lệ thời gian CPU). **Không phải trục thời gian**; thứ tự trái–phải thường là theo bảng chữ cái hoặc gộp.
- **Độ rộng** của một khung = tổng thời gian hàm đó **và mọi hàm nó gọi** (inclusive time).
- **Phần "đỉnh" không có gì đè lên** = thời gian hàm đó tự tiêu (exclusive/self time).

```
          ┌─────────┐
          │ToString │ ┌──────────────┐
  ┌───────┴─────────┴─┴ String.Concat┴──┐            ← hàm lá rộng = điểm nóng thực sự
  │      <Main>b__0 (handler /cpu)      │ ┌───────┐
  ├─────────────────────────────────────┴─┤JsonSer│
  │       RequestDelegate / middleware            │
  ├───────────────────────────────────────────────┤
  │           ThreadPoolWorkQueue.Dispatch        │
  └───────────────────────────────────────────────┘
   0%                                          100% mẫu
```

### 2.2. Cách đọc để tìm điểm nóng

1. **Tìm "cao nguyên" rộng ở đỉnh**: khung rộng mà phía trên trống → hàm tự tiêu nhiều CPU (vd `String.Concat`, `Regex` constructor, `SHA256`).
2. **Tìm "tháp" rộng**: đi từ dưới lên theo khung rộng nhất để biết đường gọi nào tốn nhất.
3. **Chú ý hàm runtime**: `GC`/`gc_heap::...` rộng → vấn đề cấp phát; `JIT_*` rộng lúc khởi động → JIT (xem ReadyToRun/AOT Ngày 6); `Monitor.Enter`/`SpinWait` → tranh chấp lock.
4. **So sánh trước–sau**: cùng tải, cùng thời lượng, xem khung nóng có hẹp đi không.

Lưu ý: CPU sampling chỉ thấy thời gian **chạy trên CPU**. Request chậm vì **chờ** (DB, HTTP, lock, `Task.Delay`) sẽ không hiện rõ trong flame graph CPU — dùng distributed tracing (Tuần 5) hoặc "thread time"/"wall clock" view của PerfView để thấy thời gian chờ.

### 2.3. Speedscope

Speedscope là trình xem flame graph chạy trong trình duyệt (mở trang speedscope rồi kéo file vào; dữ liệu xử lý cục bộ). Mở file `.speedscope.json` từ `dotnet-trace --format Speedscope`. Ba chế độ:

| Chế độ | Hiển thị | Dùng khi |
|---|---|---|
| Time Order | Stack theo thời gian thực | Xem diễn biến, giai đoạn |
| Left Heavy | Gộp stack giống nhau, rộng nhất bên trái | **Tìm điểm nóng** (dùng nhiều nhất) |
| Sandwich | Bảng hàm theo self/total time; chọn hàm xem caller/callee | Biết hàm nóng, cần biết ai gọi nó |

Quy trình: mở Left Heavy → chọn thread xử lý request → nhìn khung rộng nhất → chuyển Sandwich, sắp xếp theo Self để thấy top hàm tốn CPU.

### 2.4. PerfView

PerfView (Windows, miễn phí, của Microsoft) mạnh hơn cho phân tích sâu: mở `.nettrace` hoặc tự thu ETW. Các view chính:
- **CPU Stacks**: bảng By Name (self time) và Call Tree; chuột phải "Flame Graph".
- **GC Stats**: số lần GC, thời gian pause, nguyên nhân từng GC, cấp phát theo kiểu.
- **GC Heap Alloc Stacks**: ai cấp phát nhiều nhất (cần thu với `gc-verbose`).
- **Thread Time Stacks**: thời gian chờ (blocked) ngoài CPU.

Thuật ngữ PerfView: **Inc %** (inclusive), **Exc %** (exclusive/self), **Fold** (gộp hàm nhỏ vào cha cho dễ nhìn), **GroupPats** (gộp theo module).

### 2.5. Ví dụ diễn giải

Flame graph của `/cpu` dưới tải cho thấy: handler chiếm 95% mẫu; trong đó `String.Concat` 70% self, `Number.Int32ToDecStr` 15%; khung `gc_heap::allocate_more_space` 10%. Diễn giải: nối chuỗi trong vòng lặp tạo 20.000 chuỗi trung gian ngày càng dài → O(n²) sao chép + áp lực GC. Sửa: `StringBuilder` hoặc `string.Create`/`Span` (Ngày 6). Sau khi sửa, khung handler hẹp còn vài %, `gc_heap` gần như biến mất, RPS tăng nhiều lần.

## 3. Load test với k6 hoặc NBomber

### 3.1. Các loại kiểm thử tải

| Loại | Mục đích | Hình dạng tải |
|---|---|---|
| Smoke | Kịch bản chạy đúng | Vài VU, 1 phút |
| Load | Hành vi ở tải mong đợi | Tải thường/đỉnh dự kiến, 10–30 phút |
| Stress | Tìm điểm gãy | Tăng dần tới khi lỗi |
| Spike | Đột biến (flash sale) | Nhảy vọt trong vài giây |
| Soak | Rò rỉ theo thời gian | Tải vừa, nhiều giờ |

**Hai mô hình sinh tải** (bẫy phổ biến):
- **Closed model** (số người dùng ảo cố định, mỗi VU gửi xong mới gửi tiếp): khi server chậm, tải tự giảm → che giấu vấn đề (coordinated omission).
- **Open model** (tốc độ đến cố định, vd 500 request/s bất kể server): phản ánh thực tế với người dùng internet → nên dùng cho load/stress test.

Luôn đo **phân vị** (p95, p99), không chỉ trung bình; và chạy load generator trên máy **khác** máy chịu tải.

### 3.2. k6

k6 (Grafana) viết kịch bản bằng JavaScript, chạy bằng binary Go hiệu năng cao.

```javascript
// load-test.js — chạy: k6 run load-test.js
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  scenarios: {
    open_model: {
      executor: 'ramping-arrival-rate',  // open model: điều khiển số request/giây
      startRate: 50,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 1000,
      stages: [
        { target: 200, duration: '1m' },  // tăng lên 200 RPS
        { target: 200, duration: '3m' },  // giữ
        { target: 800, duration: '1m' },  // stress
        { target: 0, duration: '30s' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],                  // < 1% lỗi
    http_req_duration: ['p(95)<200', 'p(99)<500'],   // SLO latency; vi phạm → exit code ≠ 0 (dùng trong CI)
  },
};

export default function () {
  const res = http.get('http://localhost:5000/api/products/42', { tags: { name: 'GetProduct' } });
  check(res, { 'status 200': (r) => r.status === 200 });
}
```

**Kết quả mong đợi:** k6 in bảng tổng kết với `http_reqs` (tổng/tốc độ), `http_req_duration` (avg, p90, p95…), `http_req_failed`, và dấu ✓/✗ cho từng threshold. Có thể xuất về Prometheus/Grafana để vẽ theo thời gian.

### 3.3. NBomber

NBomber là framework load test viết bằng **C#/.NET** — hợp khi muốn tái sử dụng code (client, model, logic xác thực) hoặc test giao thức không phải HTTP (gRPC, SignalR, Kafka, DB). Lưu ý giấy phép: NBomber miễn phí cho cá nhân/học tập, dùng trong tổ chức cần license thương mại.

```csharp
// dotnet new console -n LoadTest && dotnet add package NBomber && dotnet add package NBomber.Http
using NBomber.CSharp;
using NBomber.Http.CSharp;

using var httpClient = new HttpClient();

var scenario = Scenario.Create("get_product", async context =>
{
    var request = Http.CreateRequest("GET", "http://localhost:5000/api/products/42")
        .WithHeader("Accept", "application/json");
    var response = await Http.Send(httpClient, request);
    return response; // NBomber tự ghi nhận OK/Fail theo status code
})
.WithoutWarmUp()
.WithLoadSimulations(
    Simulation.RampingInject(rate: 200, interval: TimeSpan.FromSeconds(1), during: TimeSpan.FromMinutes(1)), // open model tăng dần
    Simulation.Inject(rate: 200, interval: TimeSpan.FromSeconds(1), during: TimeSpan.FromMinutes(3))         // giữ 200 RPS
);

NBomberRunner
    .RegisterScenarios(scenario)
    .Run(); // in bảng kết quả + xuất báo cáo HTML/MD trong thư mục reports
```

### 3.4. Quy trình đo trước–sau có kỷ luật

1. **Môi trường ổn định**: build Release, tắt debugger, cùng máy/cấu hình, dữ liệu DB giống nhau, warm-up 1 phút (JIT, cache, connection pool).
2. **Baseline**: chạy kịch bản, lưu kết quả k6 + `dotnet-counters collect` CSV.
3. **Thay đổi một thứ** mỗi lần.
4. **Chạy lại cùng kịch bản**, so sánh: RPS tối đa ở SLO, p95/p99, CPU, allocation rate, % time in GC.
5. Lặp lại ≥ 3 lần để loại nhiễu; ghi kết quả vào bảng.

| Chỉ số | Trước | Sau |
|---|---|---|
| p95 latency @ 200 RPS | 180 ms | 45 ms |
| RPS tối đa giữ p99 < 500ms | 350 | 1.400 |
| Allocation rate | 420 MB/s | 35 MB/s |
| % Time in GC | 18% | 2% |

(Số trong bảng là ví dụ minh hoạ định dạng ghi chép, không phải kết quả đo.)

Với tối ưu ở mức hàm (micro), dùng **BenchmarkDotNet** (Tuần 1) thay vì load test; load test đo hệ thống tổng thể.

## Tự kiểm tra

<details class="qa"><summary>API chậm nhưng CPU chỉ 20%. Bạn nghi gì và dùng công cụ nào?</summary>

Nghi thời gian **chờ**: thread pool starvation (sync-over-async), chờ DB/HTTP chậm, tranh chấp lock, connection pool cạn. Dùng `dotnet-counters` xem ThreadPool Queue Length/Thread Count và Lock Contention; distributed tracing để thấy span chờ; `dotnet-dump` + `clrstack -all`/`threadpool` để thấy thread đang chặn ở đâu. CPU flame graph ít giúp vì không thấy thời gian chờ.

</details>

<details class="qa"><summary>Bộ nhớ process tăng dần qua nhiều giờ. Quy trình điều tra?</summary>

`dotnet-counters` xác nhận GC Heap Size (không chỉ Working Set) tăng sau các Gen 2 GC → rò rỉ managed. Chụp `dotnet-gcdump` hai lần cách nhau dưới tải, so sánh kiểu tăng số lượng, xem path to root để tìm ai giữ (static, event handler, cache không giới hạn, closure). Nếu heap không tăng mà working set tăng → nghi bộ nhớ native/unmanaged, dùng `dotnet-dump`.

</details>

<details class="qa"><summary>Đọc flame graph thế nào? Trục ngang có phải thời gian không?</summary>

Không. Trục ngang là tỷ lệ số mẫu (thời gian CPU) đã gộp, trục dọc là call stack. Khung rộng = tốn nhiều (inclusive); phần đỉnh không bị đè = self time. Tìm cao nguyên rộng ở đỉnh, đi theo tháp rộng từ dưới lên; chú ý khung GC/JIT/lock. Dùng chế độ Left Heavy và Sandwich trong Speedscope.

</details>

<details class="qa"><summary><code>dotnet-dump</code> và <code>dotnet-gcdump</code> khác nhau thế nào?</summary>

`dotnet-dump` chụp toàn bộ bộ nhớ process (managed + native, mọi thread stack) — dùng cho treo, deadlock, crash, phân tích bằng SOS; file lớn, chứa dữ liệu nhạy cảm. `dotnet-gcdump` chỉ chụp đồ thị đối tượng managed heap (kiểu, số lượng, tham chiếu) — nhỏ hơn, dùng cho phân tích bộ nhớ; gây một lần full GC.

</details>

<details class="qa"><summary>Closed model và open model trong load test khác gì? Vì sao quan trọng?</summary>

Closed: số VU cố định, mỗi VU chờ response mới gửi tiếp → server chậm thì tải giảm theo, che giấu latency thật (coordinated omission). Open: tốc độ đến cố định bất kể server → giống người dùng internet, lộ rõ hàng đợi và latency đuôi khi quá tải. Dùng open model (k6 `arrival-rate`, NBomber `Inject`) cho load/stress test.

</details>

## Nhớ nhanh

- counters (khoanh vùng) → trace (CPU) → gcdump (heap) → dump (treo/deadlock/crash).
- Starvation: CPU thấp, latency cao, ThreadPool Queue Length > 0, số thread tăng từ từ.
- SOS: `clrstack -all`, `syncblk`, `dumpheap -stat`, `gcroot`, `threadpool`, `dumpasync`.
- Flame graph: ngang = tỷ lệ mẫu (không phải thời gian), rộng = tốn; tìm cao nguyên ở đỉnh; CPU profile không thấy thời gian chờ.
- Speedscope: Left Heavy để tìm điểm nóng, Sandwich để xem caller/callee.
- Load test: open model, đo p95/p99, generator ở máy khác, warm-up, đổi một thứ mỗi lần.
- k6 thresholds dùng làm cổng CI; NBomber cho kịch bản C# và giao thức không phải HTTP.
- Dump chứa dữ liệu nhạy cảm — xử lý như bí mật.

[← Về Tuần 6](/weeks/week-6)
