# Tuần 6 · Ngày 1 – Khung trả lời system design

::: info Hôm nay học gì
Vòng system design không chấm "đáp án đúng" mà chấm **cách bạn suy nghĩ**: làm rõ yêu cầu, ước lượng bằng con số, chọn kiến trúc có lý do và nói rõ đánh đổi. Hôm nay bạn học khung 6 bước để không bao giờ "đứng hình" trước tấm bảng trắng, luyện ước lượng nhanh QPS/dung lượng/băng thông, và nắm nền tảng scale: dọc vs ngang, stateless, load balancer. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w6-1">Học khung 6 bước (xem trang [System Design](/interview/system-design))</Task>

<Task id="w6-2">Ước lượng nhanh: QPS, dung lượng, băng thông (back-of-the-envelope)</Task>

<Task id="w6-3">Scale dọc vs ngang, stateless service, load balancer</Task>

## 1. Khung 6 bước cho 45 phút

### 1.1. Người phỏng vấn thực sự chấm gì

| Tiêu chí | Điểm cao khi bạn… | Điểm thấp khi bạn… |
|---|---|---|
| Làm rõ vấn đề | Hỏi phạm vi, quy mô, ưu tiên | Lao vào vẽ ngay |
| Định lượng | Có con số dẫn dắt thiết kế | Nói "rất nhiều user" |
| Thiết kế | Đơn giản trước, mở rộng có lý do | Ném mọi công nghệ hot vào |
| Chiều sâu | Đào sâu 1–2 điểm khó | Lướt bề mặt mọi thứ |
| Đánh đổi | Nêu phương án khác và vì sao không chọn | Coi lựa chọn của mình là duy nhất |
| Giao tiếp | Dẫn dắt, kiểm tra lại với người hỏi | Nói một mạch, không tương tác |

Senior được kỳ vọng **dẫn dắt** buổi phỏng vấn: bạn chủ động đề xuất phần nào đi sâu, chứ không chờ hỏi.

### 1.2. Sáu bước và phân bổ thời gian

```
 0'        5'        10'       15'            25'                  40'     45'
 ├─ 1.Yêu ─┼─ 2.Ước ─┼─ 3.API ─┼─ 4.Thiết kế ──┼─ 5.Đi sâu ─────────┼─ 6.TK ─┤
 │  cầu    │  lượng  │  + Data │  tổng thể     │  1–2 phần khó      │       │
```

**Bước 1 – Làm rõ yêu cầu (5 phút).** Chia hai loại:
- **Chức năng (functional)**: hệ thống làm gì? Chọn 3–4 chức năng cốt lõi, nói rõ cái gì **ngoài phạm vi**.
- **Phi chức năng (non-functional)**: quy mô (DAU, số bản ghi), latency, availability, consistency (mạnh hay cuối cùng?), độ bền dữ liệu, bảo mật, chi phí.

Câu hỏi mẫu: "Bao nhiêu người dùng hoạt động mỗi ngày? Tỷ lệ đọc/ghi? Có cần realtime không? Dữ liệu giữ bao lâu? Mất dữ liệu có chấp nhận được không? Một vùng hay đa vùng?" Nếu người phỏng vấn bảo "bạn tự giả định", hãy **nói giả định ra và viết lên bảng**.

**Bước 2 – Ước lượng (5 phút).** QPS đọc/ghi (trung bình + đỉnh), dung lượng lưu trữ theo năm, băng thông, bộ nhớ cache. Mục đích: **con số quyết định kiến trúc** (1 DB đủ hay phải shard? cần cache không?). Xem mục 2.

**Bước 3 – API và mô hình dữ liệu (5 phút).** Liệt kê 3–5 endpoint chính (method, path, input, output), các bảng/collection chính với khoá và index quan trọng. Chọn loại DB sơ bộ (SQL vs NoSQL) với lý do.

**Bước 4 – Thiết kế tổng thể (10 phút).** Vẽ sơ đồ khối: client → CDN → load balancer → service (stateless) → cache → DB → queue → worker. Đi qua **một luồng đọc và một luồng ghi** trên sơ đồ để chứng minh nó chạy được. Bắt đầu **đơn giản** (một DB, một service) rồi mới mở rộng theo con số ở bước 2.

**Bước 5 – Đi sâu (15 phút).** Chọn 1–2 phần khó nhất của bài (sinh ID, fan-out, chống bán vượt, nhất quán...). Đề xuất: "Tôi nghĩ phần khó nhất là X, tôi đi sâu vào đó được không?". Thảo luận phương án, đánh đổi, xử lý lỗi (timeout, retry, idempotency), hot spot, scale DB.

**Bước 6 – Tổng kết (5 phút).** Điểm nghẽn còn lại, cách giám sát (metric/alert chính), xử lý sự cố (một AZ chết?), hướng mở rộng khi tải ×10, các đánh đổi đã chọn.

### 1.3. Mẫu câu dẫn dắt

- "Trước khi thiết kế, cho tôi hỏi vài câu để chốt phạm vi…"
- "Tôi sẽ giả định 10 triệu DAU, đọc gấp 100 lần ghi — anh/chị thấy hợp lý không?"
- "Tôi bắt đầu với phiên bản đơn giản nhất chạy được, rồi ta tìm điểm nghẽn."
- "Ở đây có hai lựa chọn: A và B. Tôi chọn A vì… đánh đổi là…"
- "Với con số 40.000 QPS đọc, một Postgres không chịu nổi, nên tôi thêm cache…"
- "Còn khoảng 10 phút, tôi muốn đi sâu vào phần sinh ID, hay anh/chị muốn tập trung chỗ khác?"

::: warning Lỗi phổ biến
- Thiết kế cho Google-scale khi đề bài là 10.000 người dùng (over-engineering).
- Dùng microservice, Kafka, Kubernetes không có lý do.
- Im lặng suy nghĩ quá lâu — hãy "nghĩ thành tiếng".
- Không quản lý thời gian: hết 30 phút vẫn ở bước yêu cầu.
- Không bao giờ nhắc đến lỗi: service chết, mạng chậm, dữ liệu trùng.
:::

### 1.4. Checklist tự chấm sau mỗi lần luyện

Dùng checklist ở trang [System Design](/interview/system-design): hỏi yêu cầu, có con số, stateless, cache + invalidation, chọn DB và cách scale, xử lý lỗi, giám sát, đánh đổi. Mỗi mục thiếu là một điểm cần luyện.

## 2. Ước lượng nhanh (back-of-the-envelope)

### 2.1. Các con số phải thuộc

**Thời gian:**
- 1 ngày = 86.400 giây ≈ **10⁵ giây** (làm tròn để nhẩm nhanh).
- 1 tháng ≈ 2,5 × 10⁶ giây; 1 năm ≈ 3 × 10⁷ giây.
- **1 triệu request/ngày ≈ 12 QPS** (10⁶ / 86.400). Dễ nhớ: "1M/ngày ≈ 10 QPS".

**Lũy thừa 2 và dung lượng:**

| Đơn vị | Giá trị xấp xỉ |
|---|---|
| 1 KB | 10³ byte |
| 1 MB | 10⁶ byte |
| 1 GB | 10⁹ byte |
| 1 TB | 10¹² byte |
| 1 PB | 10¹⁵ byte |

**Độ trễ (latency) cấp độ lớn:**

| Thao tác | Thời gian |
|---|---|
| Đọc L1 cache | ~1 ns |
| Đọc RAM | ~100 ns |
| Đọc SSD ngẫu nhiên | ~100 µs |
| Round-trip trong datacenter | ~0,5 ms |
| Redis GET (qua mạng) | ~0,5–1 ms |
| Query DB có index | ~1–10 ms |
| Đọc 1 MB tuần tự từ SSD | ~1 ms |
| Round-trip liên lục địa | ~150 ms |

**Năng lực ước chừng 1 node (để chọn số máy):**

| Thành phần | Ước chừng |
|---|---|
| API ASP.NET Core (I/O nhẹ) | 5.000–20.000 RPS / instance |
| PostgreSQL/SQL Server (đọc đơn giản) | ~10.000 QPS / node |
| PostgreSQL (ghi) | vài nghìn TPS / node |
| Redis | ~100.000 ops/s / node |
| Kafka | ~100 MB/s / broker |

Đây là cấp độ lớn để lập luận, không phải số đo chính xác — nói rõ điều đó khi dùng.

### 2.2. Quy trình 4 bước

1. **QPS**: DAU × số thao tác/người/ngày ÷ 10⁵ → QPS trung bình; **đỉnh = ×2 đến ×5** (tuỳ tính mùa vụ).
2. **Lưu trữ**: số bản ghi mới/ngày × kích thước bản ghi × số ngày giữ × hệ số nhân bản (thường ×3).
3. **Băng thông**: QPS × kích thước response (ra) và QPS ghi × kích thước request (vào).
4. **Cache**: quy tắc 80/20 — cache 20% dữ liệu "nóng" của một ngày.

### 2.3. Ví dụ làm mẫu: mạng xã hội chia sẻ ảnh

Giả định: 10 triệu DAU; mỗi người xem 50 ảnh/ngày, 10% người đăng 1 ảnh/ngày; ảnh trung bình 500 KB; metadata 1 KB; giữ 5 năm.

```
Đọc (xem ảnh):   10M × 50 = 5 × 10⁸ lượt/ngày ÷ 10⁵ ≈ 5.000 QPS, đỉnh ×3 ≈ 15.000 QPS
Ghi (đăng ảnh):  10M × 10% = 10⁶ ảnh/ngày ÷ 10⁵ ≈ 10 QPS, đỉnh ≈ 30 QPS
Tỷ lệ đọc/ghi ≈ 500 : 1  → hệ thống đọc nhiều → cache + CDN là trọng tâm

Lưu ảnh/ngày:    10⁶ × 500 KB = 500 GB/ngày
5 năm:           500 GB × 365 × 5 ≈ 900 TB ≈ 1 PB (chưa tính bản sao) → object storage (S3/Blob)
Metadata 5 năm:  10⁶ × 1 KB × 1.800 ngày ≈ 1,8 TB → một cụm SQL có thể chịu (cân nhắc shard sau)

Băng thông ra:   5.000 QPS × 500 KB = 2,5 GB/s (≈ 20 Gbps) trung bình → bắt buộc CDN
Băng thông vào:  10 QPS × 500 KB = 5 MB/s → nhỏ

Cache metadata:  20% × (5 × 10⁸ lượt × 1 KB) ≈ 100 GB → vài node Redis
```

Kết luận rút ra từ số: (1) ảnh để object storage + CDN, (2) metadata SQL + cache Redis, (3) ghi ít nên không cần sharding ngay. Đó là cách **con số dẫn dắt thiết kế**.

### 2.4. Công cụ nhẩm bằng C#

Viết một đoạn nhỏ giúp luyện nhẩm và kiểm tra lại kết quả:

```csharp
// Chạy bằng: dotnet new console -n Estimate && dán vào Program.cs && dotnet run
const double SecondsPerDay = 86_400;

static string Human(double bytes) => bytes switch
{
    >= 1e15 => $"{bytes / 1e15:F1} PB",
    >= 1e12 => $"{bytes / 1e12:F1} TB",
    >= 1e9  => $"{bytes / 1e9:F1} GB",
    >= 1e6  => $"{bytes / 1e6:F1} MB",
    _       => $"{bytes / 1e3:F1} KB"
};

double dau = 10_000_000;           // người dùng hoạt động/ngày
double readsPerUser = 50;          // lượt xem/người/ngày
double writeRatio = 0.1;           // 10% người đăng 1 ảnh/ngày
double objectSize = 500_000;       // 500 KB
double peakFactor = 3;
int retentionDays = 365 * 5;

double readQps = dau * readsPerUser / SecondsPerDay;
double writeQps = dau * writeRatio / SecondsPerDay;
double storagePerDay = dau * writeRatio * objectSize;

Console.WriteLine($"Read QPS  trung bình {readQps:N0}, đỉnh {readQps * peakFactor:N0}");
Console.WriteLine($"Write QPS trung bình {writeQps:N0}, đỉnh {writeQps * peakFactor:N0}");
Console.WriteLine($"Lưu trữ/ngày {Human(storagePerDay)}, 5 năm {Human(storagePerDay * retentionDays)}");
Console.WriteLine($"Băng thông ra {Human(readQps * objectSize)}/s");
```

**Kết quả mong đợi:** Read QPS ~5.787 (đỉnh ~17.361), Write QPS ~12, lưu trữ 500 GB/ngày, ~912 TB/5 năm, băng thông ra ~2,9 GB/s — khớp với ước lượng nhẩm ở trên (sai số do làm tròn 10⁵).

::: tip Khi nhẩm trong phỏng vấn
Làm tròn mạnh tay (86.400 → 10⁵), viết từng dòng lên bảng, nói đơn vị rõ ràng, và **rút ra kết luận** sau mỗi con số ("15.000 QPS đọc → cần cache"). Người phỏng vấn không cần số chính xác, họ cần thấy bạn dùng số để ra quyết định.
:::

## 3. Scale dọc vs ngang, stateless service, load balancer

### 3.1. Scale dọc và scale ngang

- **Scale dọc (vertical / scale up)**: máy to hơn — thêm CPU, RAM, SSD nhanh hơn.
- **Scale ngang (horizontal / scale out)**: thêm máy, chia tải.

| Tiêu chí | Scale dọc | Scale ngang |
|---|---|---|
| Độ phức tạp | Thấp, không sửa code | Cao: LB, stateless, dữ liệu phân tán |
| Giới hạn | Trần phần cứng | Gần như không giới hạn |
| Chịu lỗi | Một điểm chết | Một node chết, node khác gánh |
| Chi phí | Tăng phi tuyến ở cấu hình cao | Tuyến tính, dùng máy phổ thông |
| Downtime khi nâng | Thường có | Không (thêm node nóng) |

Thực tế Senior: **scale dọc trước cho DB** (rẻ về độ phức tạp, một máy 64 core/512 GB RAM chịu được rất nhiều), **scale ngang cho tầng ứng dụng** ngay từ đầu (vì stateless thì gần như miễn phí). Chỉ shard DB khi thật sự vượt giới hạn một node.

### 3.2. Stateless service

Service **stateless** không giữ trạng thái của client giữa các request trong bộ nhớ của instance: mọi request có thể đến **bất kỳ** instance nào. Trạng thái được đẩy ra ngoài: DB, Redis, token phía client.

Những thứ làm ASP.NET Core vô tình **stateful**:

| Trạng thái ngầm | Hậu quả khi có nhiều instance | Cách xử lý |
|---|---|---|
| Session in-memory | Mất session khi sang instance khác | Redis session hoặc JWT/cookie |
| `IMemoryCache` cho dữ liệu cần nhất quán | Mỗi instance một bản khác nhau | `IDistributedCache`/`HybridCache` + invalidation |
| Data Protection keys mặc định | Cookie mã hoá ở A, B không giải mã được | Lưu key chung (Redis/Blob/DB) |
| File upload vào ổ đĩa local | Instance khác không thấy file | Object storage |
| SignalR connection | Tin nhắn không tới client ở instance khác | Redis backplane / Azure SignalR |
| Background job chạy ở mọi instance | Job chạy trùng N lần | Distributed lock, hoặc worker riêng |

```csharp
var builder = WebApplication.CreateBuilder(args);

// 1) Data Protection: chia sẻ key giữa các instance (gói Microsoft.AspNetCore.DataProtection.StackExchangeRedis)
var redis = ConnectionMultiplexer.Connect(builder.Configuration.GetConnectionString("Redis")!);
builder.Services.AddDataProtection()
    .SetApplicationName("shop")                  // các instance phải cùng tên ứng dụng
    .PersistKeysToStackExchangeRedis(redis, "DataProtection-Keys");

// 2) Session/cache phân tán dùng Redis (gói Microsoft.Extensions.Caching.StackExchangeRedis)
builder.Services.AddStackExchangeRedisCache(o => o.ConnectionMultiplexerFactory =
    () => Task.FromResult<IConnectionMultiplexer>(redis));
builder.Services.AddSession(); // session giờ nằm trong Redis, không trong RAM instance

// 3) Health check để load balancer biết instance nào sẵn sàng
builder.Services.AddHealthChecks();

var app = builder.Build();
app.UseSession();
app.MapHealthChecks("/health/ready");
app.MapGet("/", (HttpContext ctx) =>
{
    // Bất kỳ instance nào cũng đọc được cùng session
    var n = (ctx.Session.GetInt32("visits") ?? 0) + 1;
    ctx.Session.SetInt32("visits", n);
    return $"Instance {Environment.MachineName} – lượt {n}";
});
app.Run();
```

**Kết quả mong đợi:** chạy 2 instance sau load balancer, F5 nhiều lần: tên instance đổi qua lại nhưng số lượt tăng liên tục.

### 3.3. Load balancer

Load balancer (LB) phân phối request tới các instance khoẻ mạnh.

**L4 vs L7:**

| Tiêu chí | L4 (transport) | L7 (application) |
|---|---|---|
| Nhìn thấy | IP, port (TCP/UDP) | HTTP: path, header, cookie |
| Định tuyến | Theo connection | Theo request, theo URL |
| Tính năng | Nhanh, đơn giản | TLS termination, routing, WAF |
| Ví dụ | Azure Load Balancer, AWS NLB | Nginx, YARP, Azure App Gateway, AWS ALB |

**Thuật toán phân phối:**
- **Round robin**: lần lượt từng instance. Đơn giản, giả định các request như nhau.
- **Least connections / least requests**: chọn instance đang ít việc nhất — tốt khi request dài ngắn khác nhau.
- **Power of two choices**: chọn ngẫu nhiên 2, lấy cái ít tải hơn — gần tối ưu, rẻ (mặc định của YARP).
- **Hash (IP / key)**: cùng khoá luôn đến cùng instance — dùng cho cache cục bộ, nhưng mất cân bằng khi instance thay đổi (xem consistent hashing ở Ngày 2).

**Health check:** LB gọi định kỳ `/health/ready`; instance trả lỗi bị loại khỏi vòng. Phân biệt **liveness** (process còn sống → nếu không, restart) và **readiness** (sẵn sàng nhận traffic → nếu không, tạm ngừng gửi request).

**Sticky session** (session affinity): LB gửi cùng client tới cùng instance (qua cookie). Là "băng cá nhân" cho app stateful; nhược điểm: mất cân bằng tải, instance chết là mất session. Senior nên ưu tiên làm service stateless thay vì dựa vào sticky session (ngoại lệ hợp lý: WebSocket/SignalR không có backplane).

**Bản thân LB cũng phải dự phòng**: chạy cặp active-passive với IP ảo, hoặc dùng LB được quản lý của cloud (đã HA sẵn). Trên cùng còn có DNS (có thể phân phối nhiều vùng, GeoDNS) và CDN.

```
             DNS (GeoDNS)
                 │
        ┌────────┴────────┐
      [CDN]            [CDN]
        │
   [L7 LB / API Gateway] (2+ instance, HA)
     │       │       │
  [API-1] [API-2] [API-3]   ← stateless, autoscale theo CPU/RPS
     └───────┼───────┘
        [Redis]  [DB primary] ── [read replica]
```

### 3.4. Autoscaling

Khi service stateless, thêm/bớt instance tự động theo metric: CPU, RPS, độ dài queue (KEDA trên Kubernetes cho worker theo số message). Lưu ý: thời gian khởi động instance mới (startup .NET, warm-up cache, JIT) — đó là lý do có Native AOT và ReadyToRun (Ngày 6); scale trước cho sự kiện biết trước (flash sale).

## Tự kiểm tra

<details class="qa"><summary>Bạn sẽ làm gì trong 5 phút đầu của buổi system design?</summary>

Làm rõ yêu cầu: chốt 3–4 chức năng cốt lõi và cái gì ngoài phạm vi; hỏi phi chức năng: quy mô người dùng, tỷ lệ đọc/ghi, latency mục tiêu, availability, mức nhất quán, thời gian giữ dữ liệu. Nói giả định thành tiếng và viết lên bảng, xác nhận với người phỏng vấn trước khi ước lượng.

</details>

<details class="qa"><summary>50 triệu DAU, mỗi người 20 request/ngày. QPS trung bình và đỉnh là bao nhiêu?</summary>

50 × 10⁶ × 20 = 10⁹ request/ngày ÷ 10⁵ ≈ **10.000 QPS** trung bình; đỉnh ×3 ≈ **30.000 QPS**. Kết luận: cần nhiều instance API sau LB (mỗi instance vài nghìn RPS → khoảng 10 instance có dự phòng), cache cho luồng đọc.

</details>

<details class="qa"><summary>Khi nào scale dọc là lựa chọn đúng?</summary>

Khi chưa chạm trần phần cứng và độ phức tạp của phân tán không đáng: đặc biệt với database quan hệ — tăng cấu hình primary, thêm read replica trước khi nghĩ đến sharding. Cũng hợp với hệ thống nhỏ, giai đoạn đầu. Nhược điểm: một điểm lỗi, giới hạn trần, nâng cấp có thể downtime.

</details>

<details class="qa"><summary>Kể các nguồn trạng thái ngầm khiến app ASP.NET Core không scale ngang được.</summary>

Session in-memory, `IMemoryCache` cho dữ liệu cần nhất quán, Data Protection keys lưu local (cookie/antiforgery lỗi khi sang instance khác), file lưu ổ đĩa local, SignalR không backplane, background job chạy ở mọi instance, biến static giữ trạng thái. Giải pháp: đẩy trạng thái ra Redis/DB/object storage, chia sẻ key, backplane, distributed lock.

</details>

<details class="qa"><summary>L4 và L7 load balancer khác nhau thế nào? Sticky session có nên dùng?</summary>

L4 phân phối theo connection TCP/UDP, nhanh, không hiểu HTTP. L7 hiểu HTTP nên định tuyến theo path/header, TLS termination, WAF, phân phối theo từng request. Sticky session chỉ là cách chữa cháy cho app stateful: gây mất cân bằng và mất session khi instance chết — nên làm service stateless; ngoại lệ là WebSocket khi chưa có backplane.

</details>

## Nhớ nhanh

- 6 bước: yêu cầu (5') → ước lượng (5') → API + data (5') → tổng thể (10') → đi sâu (15') → tổng kết (5').
- Luôn nói giả định thành tiếng; bắt đầu đơn giản, mở rộng theo con số; mỗi lựa chọn đi kèm đánh đổi.
- 1 ngày ≈ 10⁵ s; 1M request/ngày ≈ 12 QPS; đỉnh ×2–×5; RAM 100 ns, SSD 100 µs, DC 0,5 ms.
- Lưu trữ = bản ghi/ngày × kích thước × số ngày × bản sao; cache ≈ 20% dữ liệu nóng.
- Scale dọc cho DB trước, scale ngang cho tầng app ngay từ đầu.
- Stateless: session/cache/key/file/SignalR/job phải ra ngoài instance.
- LB: L4 vs L7; round robin, least conn, power of two; health check liveness vs readiness; tránh sticky session.

[← Về Tuần 6](/weeks/week-6)
