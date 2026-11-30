# Tuần 6 · Ngày 2 – Các khối xây dựng

::: info Hôm nay học gì
Hầu hết đề system design được ráp từ cùng một bộ "viên gạch": cache, CDN, replication, sharding, consistent hashing, queue và rate limiter. Hiểu sâu từng viên gạch — nó giải quyết gì, đánh đổi gì, hỏng thế nào — giúp bạn lắp ghép tự tin thay vì học thuộc lời giải. Hôm nay đi qua từng khối với code .NET/Redis minh hoạ. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w6-4">Cache nhiều tầng, CDN</Task>

<Task id="w6-5">Sharding, replication, read replica, consistent hashing</Task>

<Task id="w6-6">Queue, rate limiter (token bucket, sliding window)</Task>

## 1. Cache nhiều tầng và CDN

### 1.1. Vì sao nhiều tầng

Mỗi tầng cache chặn bớt request trước khi nó đi tới tầng đắt hơn. Request càng bị trả lời sớm thì càng nhanh và càng rẻ.

```
Trình duyệt ── HTTP cache (Cache-Control)                ~0 ms
    │ miss
   CDN ─────── cache tại edge gần người dùng             ~10–30 ms
    │ miss
 Gateway ───── output cache / response cache             ~1 ms
    │ miss
  API ──────── L1: in-process (IMemoryCache)             ~100 ns
    │ miss     L2: distributed (Redis)                   ~1 ms
    │ miss
   DB ──────── buffer pool của DB                        ~1–10 ms (+ disk nếu miss)
```

Tỷ lệ trúng cache (hit ratio) quan trọng hơn bạn nghĩ: tăng hit ratio từ 90% lên 99% giảm tải DB **10 lần** (từ 10% xuống 1% request lọt xuống).

### 1.2. L1 + L2 trong ASP.NET Core: HybridCache

Từ .NET 9, `HybridCache` (gói `Microsoft.Extensions.Caching.Hybrid`) gộp L1 in-memory + L2 distributed (Redis) và **tự chống cache stampede** (nhiều request cùng miss một key chỉ gọi factory một lần trong mỗi process).

```csharp
builder.Services.AddStackExchangeRedisCache(o =>
    o.Configuration = builder.Configuration.GetConnectionString("Redis")); // L2
builder.Services.AddHybridCache(o =>
{
    o.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(10),      // TTL ở L2
        LocalCacheExpiration = TimeSpan.FromMinutes(1) // TTL ở L1 ngắn hơn → giảm dữ liệu cũ giữa các instance
    };
});

public class ProductService(HybridCache cache, AppDbContext db)
{
    public ValueTask<ProductDto?> GetAsync(int id, CancellationToken ct) =>
        cache.GetOrCreateAsync(
            $"product:{id}",
            async token => await db.Products
                .Where(p => p.Id == id)
                .Select(p => new ProductDto(p.Id, p.Name, p.Price))
                .FirstOrDefaultAsync(token),
            tags: ["products"],              // để xoá theo nhóm
            cancellationToken: ct);

    public async Task UpdatePriceAsync(int id, decimal price, CancellationToken ct)
    {
        await db.Products.Where(p => p.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, price), ct);
        await cache.RemoveAsync($"product:{id}", ct); // invalidate sau khi ghi DB
    }
}
public record ProductDto(int Id, string Name, decimal Price);
```

Lưu ý: L1 ở mỗi instance có thể lệch nhau trong khoảng `LocalCacheExpiration` sau khi dữ liệu đổi. Nếu cần lan truyền xoá tức thì, dùng Redis pub/sub để báo các instance xoá L1, hoặc giữ L1 TTL rất ngắn.

### 1.3. Các vấn đề kinh điển (đã học ở Tuần 3, nhắc lại góc system design)

| Vấn đề | Mô tả | Cách xử lý |
|---|---|---|
| Stampede | Key nóng hết hạn, nghìn request cùng đánh DB | Lock/single-flight, refresh sớm, TTL ngẫu nhiên |
| Hot key | Một key nhận lượng truy cập khổng lồ | L1 cục bộ, nhân bản key (`key#1..n`) |
| Penetration | Truy vấn key không tồn tại liên tục | Cache giá trị rỗng, Bloom filter |
| Avalanche | Nhiều key hết hạn cùng lúc | Jitter TTL, cache warming |
| Lệch dữ liệu | Cache cũ sau khi ghi DB | Xoá cache sau ghi, TTL, CDC để invalidate |

### 1.4. CDN – Content Delivery Network

CDN là mạng máy chủ **edge** đặt ở nhiều điểm (PoP) gần người dùng, lưu bản sao nội dung từ **origin** (máy chủ gốc của bạn).

- **Nội dung tĩnh**: ảnh, JS, CSS, video → luôn qua CDN. Đặt tên file có hash (`app.3f9a1c.js`) và `Cache-Control: public, max-age=31536000, immutable` — khi đổi nội dung thì đổi tên, không cần purge.
- **Nội dung động** cũng có thể cache ngắn hạn (vài giây) cho API công khai đọc nhiều (bảng giá, trang sản phẩm), hoặc chỉ dùng CDN để tăng tốc kết nối (TLS kết thúc ở edge, đường truyền tối ưu về origin).
- **Pull CDN** (phổ biến): miss thì CDN tự lấy từ origin. **Push CDN**: bạn chủ động đẩy nội dung lên.
- **Invalidation**: purge theo URL/tag — chậm (giây tới phút) và có thể tốn phí; ưu tiên versioned URL.
- Bảo mật: chỉ cho CDN truy cập origin (origin shield, header bí mật), dùng signed URL cho nội dung riêng tư.

Origin ASP.NET Core cần đặt header đúng:

```csharp
// Tệp tĩnh có hash trong tên → cache 1 năm tại trình duyệt và CDN
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
        ctx.Context.Response.Headers.CacheControl = "public,max-age=31536000,immutable"
});

// API công khai: cho CDN cache 30 giây, trình duyệt không cache
app.MapGet("/api/prices", () => Results.Ok(new { btc = 1 }))
   .AddEndpointFilter(async (ctx, next) =>
   {
       ctx.HttpContext.Response.Headers.CacheControl = "public,max-age=0,s-maxage=30";
       return await next(ctx);
   });
```

`s-maxage` chỉ áp dụng cho shared cache (CDN, proxy), `max-age` cho trình duyệt. Với dữ liệu theo người dùng: `Cache-Control: private` để CDN không lưu.

## 2. Sharding, replication, read replica, consistent hashing

### 2.1. Replication (nhân bản)

Lưu **cùng dữ liệu** trên nhiều node để: tăng khả năng đọc, chịu lỗi (failover), đặt gần người dùng.

| Mô hình | Cách hoạt động | Đánh đổi |
|---|---|---|
| Leader–follower | Ghi vào leader, follower sao chép | Phổ biến nhất; follower trễ |
| Multi-leader | Nhiều nơi nhận ghi (đa vùng) | Xung đột ghi phải giải quyết |
| Leaderless | Ghi/đọc nhiều node theo quorum (Cassandra, Dynamo) | W + R > N để đọc thấy bản mới |

**Đồng bộ vs bất đồng bộ:**
- **Synchronous**: leader chờ follower xác nhận mới báo thành công — không mất dữ liệu khi leader chết, nhưng ghi chậm và kẹt nếu follower chết.
- **Asynchronous**: leader báo thành công ngay — nhanh, nhưng leader chết có thể mất vài giao dịch cuối, và follower **trễ** (replication lag).
- Thực tế: semi-sync (ít nhất 1 follower đồng bộ), hoặc SQL Server Always On availability group với replica synchronous-commit trong cùng vùng, asynchronous-commit sang vùng khác.

### 2.2. Read replica và replication lag

Read replica = follower phục vụ đọc. Hợp với hệ thống đọc nhiều. Vấn đề chính: **đọc dữ liệu cũ** do lag.

Kịch bản kinh điển: người dùng cập nhật hồ sơ (ghi vào primary), trang reload đọc từ replica chưa kịp cập nhật → "lưu không được à?". Cách xử lý **read-your-writes**:
- Đọc từ primary trong vài giây sau khi người dùng đó ghi (lưu thời điểm ghi cuối trong cookie/session).
- Đọc từ primary cho dữ liệu của chính người dùng, replica cho dữ liệu người khác.
- So sánh vị trí log (LSN) của replica với vị trí khi ghi.

Trong EF Core, cách đơn giản là tách hai `DbContext` (hoặc hai connection string):

```csharp
// Context ghi → primary; context đọc → replica (SQL Server: ApplicationIntent=ReadOnly định tuyến sang secondary)
builder.Services.AddDbContext<WriteDbContext>(o =>
    o.UseSqlServer(builder.Configuration.GetConnectionString("Primary")));
builder.Services.AddDbContext<ReadDbContext>(o =>
    o.UseSqlServer(builder.Configuration.GetConnectionString("Replica")) // "...;ApplicationIntent=ReadOnly"
     .UseQueryTrackingBehavior(QueryTrackingBehavior.NoTracking));

// Truy vấn danh sách (chấp nhận trễ vài giây) dùng ReadDbContext;
// command và "đọc ngay sau khi ghi" dùng WriteDbContext.
```

Đây chính là CQRS ở mức hạ tầng (Tuần 4).

### 2.3. Sharding (phân mảnh ngang)

Khi **ghi** hoặc **dung lượng** vượt một node, chia dữ liệu thành nhiều phần (shard), mỗi shard nằm trên node khác nhau, mỗi shard thường lại có replica riêng.

| Chiến lược | Cách chia | Ưu / nhược |
|---|---|---|
| Range | Theo khoảng khoá (A–F, G–M…) hoặc thời gian | Query khoảng dễ; dễ hot spot (dữ liệu mới dồn 1 shard) |
| Hash | `hash(key) % N` | Phân bố đều; đổi N phải di chuyển gần hết dữ liệu |
| Consistent hash | Vòng băm | Đổi số node chỉ di chuyển ~1/N dữ liệu |
| Directory | Bảng tra key → shard | Linh hoạt; bảng tra là điểm phụ thuộc |

**Chọn shard key** là quyết định quan trọng nhất:
- Phân bố đều (cardinality cao, không lệch).
- Phần lớn query chứa shard key (tránh **scatter-gather** — hỏi mọi shard rồi gộp).
- Dữ liệu cần transaction cùng nhau nằm cùng shard (vd shard theo `TenantId` hoặc `UserId`).

**Chi phí của sharding** (nói rõ khi phỏng vấn):
- Mất JOIN và transaction xuyên shard.
- Unique constraint toàn cục khó (cần ID toàn cục: Snowflake, UUIDv7).
- Rebalancing khi thêm shard, hot shard (người nổi tiếng).
- Vận hành, backup, migration schema phức tạp gấp N.

Vì vậy thứ tự ưu tiên: tối ưu query/index → scale dọc → read replica + cache → tách DB theo chức năng (mỗi service DB riêng) → **mới đến sharding**. Các lựa chọn có sharding sẵn: Azure Cosmos DB (partition key), Citus cho PostgreSQL, Azure SQL Hyperscale (scale lớn mà không shard thủ công), MongoDB.

### 2.4. Consistent hashing

Vấn đề với `hash(key) % N`: thêm 1 node (N=4 → 5) thì khoảng 80% key đổi node → cache miss hàng loạt / di chuyển dữ liệu khổng lồ.

**Consistent hashing**: đặt cả node và key lên một vòng tròn băm (0 … 2³²−1). Key thuộc về node đầu tiên gặp khi đi theo chiều kim đồng hồ.

```
              0
        N3 ●     ● k1 → N1
      k4 ●          ● N1
   N2 ●              
        ● k3     ● k2 → N2? (đi tiếp theo chiều kim đồng hồ tới node gần nhất)
              2^31
Thêm N4 giữa N1 và N2 → chỉ các key nằm giữa N1 và N4 chuyển sang N4.
```

- Thêm/bớt node chỉ di chuyển khoảng **K/N** key.
- **Virtual node**: mỗi node vật lý đặt 100–200 điểm trên vòng → phân bố đều hơn, node mạnh có thể nhận nhiều điểm hơn.
- Dùng trong: Redis Cluster (biến thể: 16.384 hash slot), Cassandra, DynamoDB, load balancer theo key, Memcached client.

Cài đặt minh hoạ bằng C#:

```csharp
using System.IO.Hashing; // gói System.IO.Hashing (XxHash32 nhanh, phân bố tốt)
using System.Text;

public sealed class ConsistentHashRing
{
    private readonly SortedDictionary<uint, string> _ring = new();
    private uint[] _keys = [];
    private readonly int _virtualNodes;

    public ConsistentHashRing(int virtualNodes = 150) => _virtualNodes = virtualNodes;

    private static uint Hash(string s) => XxHash32.HashToUInt32(Encoding.UTF8.GetBytes(s));

    public void AddNode(string node)
    {
        for (var i = 0; i < _virtualNodes; i++)
            _ring[Hash($"{node}#{i}")] = node;   // mỗi node vật lý = nhiều điểm trên vòng
        _keys = _ring.Keys.ToArray();
    }

    public void RemoveNode(string node)
    {
        for (var i = 0; i < _virtualNodes; i++)
            _ring.Remove(Hash($"{node}#{i}"));
        _keys = _ring.Keys.ToArray();
    }

    public string GetNode(string key)
    {
        var h = Hash(key);
        // Tìm điểm đầu tiên >= h (nhị phân); vượt cuối thì quay về đầu vòng
        var idx = Array.BinarySearch(_keys, h);
        if (idx < 0) idx = ~idx;
        if (idx == _keys.Length) idx = 0;
        return _ring[_keys[idx]];
    }
}

// Thử nghiệm: đo tỷ lệ key bị di chuyển khi thêm node
var ring = new ConsistentHashRing();
foreach (var n in new[] { "cache-1", "cache-2", "cache-3", "cache-4" }) ring.AddNode(n);
var keys = Enumerable.Range(0, 100_000).Select(i => $"user:{i}").ToArray();
var before = keys.ToDictionary(k => k, ring.GetNode);
ring.AddNode("cache-5");
var moved = keys.Count(k => before[k] != ring.GetNode(k));
Console.WriteLine($"Consistent hashing: di chuyển {moved * 100.0 / keys.Length:F1}% key");

var modMoved = keys.Count(k => (k.GetHashCode() & int.MaxValue) % 4 != (k.GetHashCode() & int.MaxValue) % 5);
Console.WriteLine($"Hash % N:           di chuyển {modMoved * 100.0 / keys.Length:F1}% key");
```

**Kết quả mong đợi:** consistent hashing di chuyển khoảng **20%** key (≈ 1/5, đúng phần của node mới); `hash % N` di chuyển khoảng **80%**.

## 3. Queue và rate limiter

### 3.1. Queue trong system design

Queue (đã học sâu ở Tuần 5) xuất hiện trong hầu hết thiết kế với các vai trò:

| Vai trò | Ví dụ |
|---|---|
| San tải (load leveling) | Flash sale: nhận đơn vào queue, worker xử lý theo năng lực |
| Tách rời / bất đồng bộ | Gửi email, resize ảnh sau khi upload |
| Fan-out | Một event → nhiều hệ thống (search, analytics, notification) |
| Buffer khi downstream chết | Đối tác chậm, message chờ trong queue |
| Ưu tiên | Queue riêng cho OTP (cao) và marketing (thấp) |

Những điểm phải nói khi đưa queue vào thiết kế: **at-least-once → idempotent consumer**; **DLQ** cho message lỗi; **backpressure** (queue dài mãi → autoscale worker theo độ dài queue, hoặc từ chối ở đầu vào); **thứ tự** (partition theo key nếu cần); giám sát **độ trễ queue** (tuổi message cũ nhất), không chỉ số lượng.

Trong một process .NET, `Channel<T>` có giới hạn (bounded) là hàng đợi nội bộ với backpressure — hữu ích cho batching ghi DB/log; nhưng mất khi process chết, nên không thay thế broker cho dữ liệu quan trọng.

### 3.2. Rate limiter – vì sao cần

Giới hạn số request một client (user/IP/API key) được gửi trong khoảng thời gian: chống lạm dụng/DDoS nhẹ, bảo vệ tài nguyên đắt, công bằng giữa tenant, kiểm soát chi phí (API trả phí ra ngoài). Vượt ngưỡng → **HTTP 429 Too Many Requests** kèm header `Retry-After`.

### 3.3. Các thuật toán

| Thuật toán | Ý tưởng | Ưu | Nhược |
|---|---|---|---|
| Fixed window | Đếm theo khung cố định (mỗi phút) | Đơn giản, ít bộ nhớ | Burst gấp đôi ở ranh giới khung |
| Sliding window log | Lưu timestamp từng request | Chính xác | Tốn bộ nhớ |
| Sliding window counter | Chia khung thành đoạn nhỏ, cộng có trọng số | Cân bằng | Xấp xỉ |
| Token bucket | Xô token nạp đều, mỗi request lấy 1 | Cho phép burst có kiểm soát | Hai tham số cần chỉnh |
| Leaky bucket | Request vào hàng, chảy ra đều | Đầu ra mượt | Burst bị trễ/xếp hàng |

Vấn đề ranh giới của fixed window: giới hạn 100/phút; client gửi 100 request lúc 0:59 và 100 lúc 1:00 → 200 request trong 2 giây.

**Token bucket** chi tiết: dung tích `capacity` (cho phép burst tối đa), tốc độ nạp `rate` token/giây. Mỗi request: nạp thêm `(now − lastRefill) × rate` token (không vượt capacity), nếu còn ≥ 1 token thì trừ 1 và cho qua, ngược lại từ chối.

**Sliding window counter**: ước lượng số request trong cửa sổ trượt = `count(khung hiện tại) + count(khung trước) × (phần khung trước còn nằm trong cửa sổ)`.

### 3.4. Rate limiter có sẵn trong ASP.NET Core

Từ .NET 7, middleware `Microsoft.AspNetCore.RateLimiting` (dựa trên `System.Threading.RateLimiting`) có 4 limiter: fixed window, sliding window, token bucket, concurrency.

```csharp
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = (ctx, _) =>
    {
        if (ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retry))
            ctx.HttpContext.Response.Headers.RetryAfter = ((int)retry.TotalSeconds).ToString();
        return ValueTask.CompletedTask;
    };

    // Token bucket theo API key: burst 20, nạp 10 token/giây
    o.AddPolicy("per-key", ctx => RateLimitPartition.GetTokenBucketLimiter(
        ctx.Request.Headers["X-Api-Key"].ToString() is { Length: > 0 } k ? k : "anon",
        _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = 20,
            TokensPerPeriod = 10,
            ReplenishmentPeriod = TimeSpan.FromSeconds(1),
            QueueLimit = 0,
            AutoReplenishment = true
        }));

    // Sliding window cho đăng nhập theo IP: 5 lần / phút, chia 6 đoạn
    o.AddPolicy("login", ctx => RateLimitPartition.GetSlidingWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new SlidingWindowRateLimiterOptions
        {
            PermitLimit = 5, Window = TimeSpan.FromMinutes(1), SegmentsPerWindow = 6
        }));
});

app.UseRateLimiter();
app.MapGet("/api/data", () => "ok").RequireRateLimiting("per-key");
app.MapPost("/login", () => "ok").RequireRateLimiting("login");
```

Hạn chế quan trọng: limiter này lưu trạng thái **trong bộ nhớ mỗi instance**. Với 5 instance sau load balancer, giới hạn thực tế thành gần 5× (tuỳ phân phối). Muốn giới hạn **toàn cục** cần store chung — Redis (đi sâu ở Ngày 3, đề "Rate limiter phân tán").

### 3.5. Token bucket trên Redis (xem trước)

Logic phải **nguyên tử** (đọc – tính – ghi trong một bước), nên dùng Lua script chạy trên Redis:

```csharp
using StackExchange.Redis;

public sealed class RedisTokenBucket(IConnectionMultiplexer redis)
{
    // KEYS[1] = key bucket; ARGV: capacity, rate (token/giây), now (ms)
    private const string Script = """
        local cap  = tonumber(ARGV[1])
        local rate = tonumber(ARGV[2])
        local now  = tonumber(ARGV[3])
        local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
        local tokens = tonumber(b[1]) or cap
        local ts     = tonumber(b[2]) or now
        tokens = math.min(cap, tokens + (now - ts) / 1000 * rate)
        local allowed = 0
        if tokens >= 1 then tokens = tokens - 1; allowed = 1 end
        redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
        redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) + 1000)
        return allowed
        """;

    public async Task<bool> TryAcquireAsync(string clientId, int capacity, double ratePerSec)
    {
        var db = redis.GetDatabase();
        var result = await db.ScriptEvaluateAsync(Script,
            [new RedisKey($"rl:{clientId}")],
            [capacity, ratePerSec, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()]);
        return (int)result == 1;
    }
}
```

## Tự kiểm tra

<details class="qa"><summary>Kể các tầng cache từ client đến DB và tác dụng của từng tầng.</summary>

Browser cache (Cache-Control) → CDN edge (nội dung tĩnh, API công khai) → gateway/output cache (response nguyên vẹn) → L1 in-process `IMemoryCache` (nhanh nhất, riêng mỗi instance) → L2 Redis (chia sẻ giữa instance) → buffer pool DB. Mỗi tầng chặn request trước tầng đắt hơn. `HybridCache` gộp L1+L2 và chống stampede.

</details>

<details class="qa"><summary>Read replica gây ra vấn đề gì và xử lý thế nào?</summary>

Replication lag → đọc dữ liệu cũ, đặc biệt "ghi xong đọc lại không thấy". Xử lý read-your-writes: đọc primary trong vài giây sau khi user ghi, đọc primary cho dữ liệu của chính user, hoặc chờ replica bắt kịp LSN. Chấp nhận dữ liệu trễ cho màn hình danh sách/báo cáo.

</details>

<details class="qa"><summary>Chọn shard key thế nào? Sharding có chi phí gì?</summary>

Shard key cần phân bố đều, có trong phần lớn query (tránh scatter-gather), gom dữ liệu cần transaction chung vào một shard (vd `TenantId`, `UserId`). Chi phí: mất JOIN/transaction xuyên shard, ID và unique toàn cục khó, rebalancing, hot shard, vận hành phức tạp gấp N. Chỉ shard sau khi đã tối ưu, scale dọc, replica và cache.

</details>

<details class="qa"><summary>Vì sao cần consistent hashing? Virtual node để làm gì?</summary>

Với `hash % N`, đổi N làm gần như mọi key đổi node (~80% khi 4→5) → cache miss hàng loạt hoặc di chuyển dữ liệu lớn. Consistent hashing đặt node và key trên vòng băm, thêm/bớt node chỉ di chuyển ~1/N key. Virtual node: mỗi node vật lý có nhiều điểm trên vòng để phân bố đều và cho phép gán trọng số theo năng lực.

</details>

<details class="qa"><summary>So sánh token bucket và sliding window. Bạn chọn cái nào cho API công khai?</summary>

Token bucket cho phép burst ngắn tới `capacity` rồi giới hạn trung bình theo tốc độ nạp — thân thiện với client thật (tải không đều), là lựa chọn phổ biến cho API công khai (AWS, Stripe dùng dạng này). Sliding window giới hạn chặt số request trong mọi cửa sổ, không có burst ranh giới như fixed window — hợp cho chống brute-force đăng nhập. Fixed window đơn giản nhất nhưng có burst gấp đôi ở ranh giới.

</details>

<details class="qa"><summary>Rate limiter tích hợp của ASP.NET Core có đủ cho 10 instance không?</summary>

Không nếu cần giới hạn toàn cục chính xác: nó lưu trạng thái trong bộ nhớ từng instance nên giới hạn thực tế nhân theo số instance. Cần store chung (Redis + Lua script nguyên tử) hoặc rate limit ở gateway/API management tập trung. Có thể kết hợp: limiter cục bộ để tự bảo vệ instance + limiter Redis cho hạn mức theo khách hàng.

</details>

## Nhớ nhanh

- Cache nhiều tầng: browser → CDN → gateway → L1 → L2 → DB; hit ratio 90% → 99% giảm tải DB 10 lần.
- `HybridCache` (.NET 9) = L1 + L2 + chống stampede + tag; L1 TTL ngắn hơn L2.
- CDN: file tĩnh có hash + `immutable`; `s-maxage` cho CDN; `private` cho dữ liệu cá nhân.
- Replication: leader–follower phổ biến; async nhanh nhưng lag → read-your-writes.
- Sharding là phương án cuối; shard key: đều, có trong query, gom transaction.
- Consistent hashing: đổi node chỉ dời ~1/N key; virtual node cho phân bố đều.
- Queue: san tải, tách rời, fan-out; luôn kèm idempotency, DLQ, backpressure, đo tuổi message.
- Rate limit: token bucket (burst), sliding window (chặt), fixed window (đơn giản, burst ranh giới); phân tán → Redis + Lua.

[← Về Tuần 6](/weeks/week-6)
