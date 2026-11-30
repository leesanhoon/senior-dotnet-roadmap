# Tuần 6 · Ngày 3 – Luyện đề 1 & 2

::: info Hôm nay học gì
Hai đề kinh điển nhất của vòng system design: **URL shortener** (đọc ≫ ghi, sinh ID, cache) và **rate limiter phân tán** (thuật toán, Redis, tính nguyên tử). Mỗi đề có lời giải mẫu đầy đủ theo khung 6 bước — hãy **tự làm trước 45 phút** trên giấy, rồi mới đọc lời giải để so sánh. Cuối bài là quy trình ghi âm và tự chấm. Thời lượng: ~120 phút (2 × 45 phút luyện + đọc lời giải + nghe lại).
:::

## Checklist hôm nay

<Task id="w6-7">Đề: URL shortener (vẽ sơ đồ + nói 45 phút)</Task>

<Task id="w6-8">Đề: Rate limiter phân tán</Task>

<Task id="w6-9">Tự ghi âm và nghe lại cách trình bày</Task>

## 1. Đề: URL shortener

> "Thiết kế dịch vụ rút gọn URL như bit.ly: nhập URL dài, nhận URL ngắn; truy cập URL ngắn thì chuyển hướng tới URL dài."

### Bước 1 – Làm rõ yêu cầu

Câu hỏi nên hỏi và giả định chốt lại:

| Câu hỏi | Giả định |
|---|---|
| Người dùng tự chọn alias được không? | Có (tuỳ chọn) |
| Link có hết hạn? | Có thể đặt hạn; mặc định giữ 5 năm |
| Có cần thống kê click? | Có, nhưng không cần realtime tuyệt đối |
| Quy mô? | 100 triệu link mới/tháng; đọc : ghi = 100 : 1 |
| Độ dài mã ngắn? | Càng ngắn càng tốt, ≤ 7 ký tự |
| Sửa/xoá link? | Chủ link có thể vô hiệu hoá |

**Chức năng:** (1) tạo link ngắn, (2) chuyển hướng, (3) alias tuỳ chọn + hạn dùng, (4) thống kê click. Ngoài phạm vi: quản lý tài khoản chi tiết, chống spam nâng cao (nhắc tới cuối).

**Phi chức năng:** chuyển hướng **latency thấp** (p99 < 50 ms), **availability rất cao** cho luồng đọc (link chết = hỏng chiến dịch của khách), mã ngắn **không đoán được tuần tự** (tránh dò quét), dữ liệu bền.

### Bước 2 – Ước lượng

```
Ghi:  100M link/tháng ÷ (30 × 10⁵ s) ≈ 40 link/s, đỉnh ×5 ≈ 200/s
Đọc:  ×100 → ≈ 4.000 redirect/s, đỉnh ≈ 20.000/s

Số link 5 năm: 100M × 12 × 5 = 6 × 10⁹ link
Kích thước bản ghi: mã 7B + URL dài ~200B + metadata ~100B ≈ 500 B (làm tròn)
Lưu trữ: 6 × 10⁹ × 500 B = 3 TB (chưa nhân bản) → ~9 TB với 3 bản sao

Không gian mã: base62 (a-z, A-Z, 0-9), 7 ký tự → 62⁷ ≈ 3,5 × 10¹² ≫ 6 × 10⁹ → đủ dùng
Cache: 20% link nóng của ngày: 4.000 × 10⁵ × 20% × 500 B ≈ 40 GB → một cụm Redis nhỏ
Băng thông đọc: 20.000 × ~500 B ≈ 10 MB/s → nhỏ
```

Kết luận: hệ thống **đọc cực nhiều, ghi ít**; dữ liệu vài TB → cache là trọng tâm; ghi 200/s một DB chịu thoải mái; kho dữ liệu cần scale ngang về lâu dài (key-value).

### Bước 3 – API và mô hình dữ liệu

```
POST /api/links
  body: { "longUrl": "https://...", "alias": "sale-tet" (tuỳ chọn), "expiresAt": "..." (tuỳ chọn) }
  header: Authorization, Idempotency-Key (tuỳ chọn)
  → 201 { "code": "aZ3kP9q", "shortUrl": "https://sho.rt/aZ3kP9q" }
  → 409 nếu alias đã tồn tại

GET /{code}
  → 302 Location: <longUrl>   (hoặc 301, xem đi sâu)
  → 404 không có; 410 Gone nếu hết hạn/vô hiệu

GET /api/links/{code}/stats → { "clicks": 1234, "byDay": [...] }
DELETE /api/links/{code}    → vô hiệu hoá
```

**Dữ liệu:**

```sql
CREATE TABLE Links (
    Code        VARCHAR(16)   NOT NULL PRIMARY KEY,  -- tra cứu chính theo Code
    LongUrl     NVARCHAR(2048) NOT NULL,
    OwnerId     BIGINT        NULL,
    CreatedAt   DATETIME2     NOT NULL,
    ExpiresAt   DATETIME2     NULL,
    IsActive    BIT           NOT NULL DEFAULT 1
);
CREATE INDEX IX_Links_Owner ON Links(OwnerId) INCLUDE (CreatedAt);

-- Thống kê: KHÔNG ghi đồng bộ mỗi click; tổng hợp theo ngày từ stream
CREATE TABLE LinkDailyClicks (
    Code   VARCHAR(16) NOT NULL,
    Day    DATE        NOT NULL,
    Clicks BIGINT      NOT NULL,
    PRIMARY KEY (Code, Day)
);
```

Chọn DB: truy cập thuần key-value theo `Code`, không JOIN → hợp với key-value/NoSQL (DynamoDB, Cosmos DB, Cassandra) khi lên hàng tỷ bản ghi. Bắt đầu với SQL Server/PostgreSQL vẫn ổn (3 TB, 200 ghi/s), shard theo `Code` sau nếu cần.

### Bước 4 – Thiết kế tổng thể

```
                     ┌───────── luồng ghi ─────────┐
Client ──> CDN/LB ──> [Link API (stateless)] ──> [ID Generator] 
                          │        │                    
                          │        └──> [DB Links (primary + replica)]
                          │
                     ┌──── luồng đọc ──────────────────────────────┐
Browser ─GET /aZ3─> CDN/LB ─> [Redirect service] ─> [Redis cache] ─miss─> [DB replica]
                                   │
                                   └─ publish ClickEvent ─> [Kafka] ─> [Stats worker] ─> LinkDailyClicks
                                                                         └> (data warehouse)
```

**Luồng ghi:** API validate URL (định dạng, độ dài, danh sách đen domain độc hại) → lấy mã từ ID generator (hoặc dùng alias, kiểm tra trùng) → INSERT → (tuỳ chọn) ghi luôn vào cache → trả mã.

**Luồng đọc:** Redirect service tra Redis `link:{code}`; miss → đọc replica → set cache (TTL 24h, kể cả cache "không tồn tại" ngắn 60s để chống penetration) → trả 302. Bắn `ClickEvent` bất đồng bộ (fire-and-forget vào buffer → Kafka) để **không làm chậm** redirect.

Tách Redirect service khỏi Link API vì tải và yêu cầu availability khác nhau hẳn (scale độc lập).

### Bước 5 – Đi sâu

**5.1. Sinh mã ngắn – phần khó nhất.** So sánh các cách:

| Cách | Ý tưởng | Vấn đề |
|---|---|---|
| Hash URL (MD5) lấy 7 ký tự | `base62(md5(url))[..7]` | Va chạm → phải kiểm tra + thử lại; cùng URL ra cùng mã (có thể muốn hoặc không) |
| Random 7 ký tự | Sinh ngẫu nhiên, INSERT, trùng thì thử lại | Xác suất trùng tăng dần khi đầy; mỗi lần ghi phải kiểm tra |
| Counter toàn cục + base62 | ID tăng → base62 | Một counter là điểm nghẽn; mã đoán được tuần tự |
| **Dải ID cấp trước (range allocation)** | Mỗi instance xin dải 1.000 ID từ DB/ZooKeeper, cấp trong bộ nhớ | Mất dải khi instance chết (chấp nhận được) |
| Snowflake (64 bit) | timestamp + machine + sequence | Mã dài hơn (~11 ký tự base62) |

Lời giải đề xuất: **range allocation + xáo trộn**. Bảng `IdRanges` cấp dải bằng một câu UPDATE nguyên tử; mỗi instance tiêu dải trong bộ nhớ (không cần gọi DB mỗi link). Để mã không lộ thứ tự, áp một **hoán vị khả nghịch** (vd nhân với số nguyên tố lẻ modulo 2⁴¹, hoặc mã hoá khối nhỏ như Feistel) trước khi base62 — vẫn đảm bảo duy nhất vì hoán vị là song ánh.

```csharp
public sealed class RangeIdGenerator(IServiceScopeFactory scopes)
{
    private const int RangeSize = 1000;
    private long _next, _end;                 // dải hiện tại [_next, _end)
    private readonly SemaphoreSlim _lock = new(1, 1);

    public async Task<long> NextAsync(CancellationToken ct)
    {
        await _lock.WaitAsync(ct);
        try
        {
            if (_next >= _end)
            {
                // Xin dải mới: UPDATE ... OUTPUT nguyên tử, nhiều instance không bao giờ trùng dải
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var end = await db.Database.SqlQuery<long>($"""
                    UPDATE IdRanges SET NextValue = NextValue + {RangeSize}
                    OUTPUT inserted.NextValue AS Value
                    WHERE Name = 'links'
                    """).SingleAsync(ct);
                (_next, _end) = (end - RangeSize, end);
            }
            return _next++;
        }
        finally { _lock.Release(); }
    }
}

public static class ShortCode
{
    private const string Alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private const long Mask = (1L << 41) - 1;          // 2^41 ≈ 2,2 × 10^12 < 62^7
    private const long Prime = 0x1E3779B97F4A7C15 & Mask | 1; // số lẻ → khả nghịch modulo 2^41

    public static string Encode(long id)
    {
        var scrambled = (id * Prime) & Mask;           // hoán vị: id liền nhau → mã trông ngẫu nhiên
        Span<char> buf = stackalloc char[7];
        for (var i = 6; i >= 0; i--)
        {
            buf[i] = Alphabet[(int)(scrambled % 62)];
            scrambled /= 62;
        }
        return new string(buf);                         // luôn đủ 7 ký tự (đệm '0')
    }
}
```

Nhân với số lẻ modulo 2ⁿ là song ánh (luôn có nghịch đảo), nên mỗi ID cho đúng một mã. Đây là xáo trộn "che mắt", không phải mã hoá an toàn; nếu cần chống đoán thật sự, dùng random + kiểm tra trùng, hoặc Feistel với khoá bí mật.

**5.2. 301 hay 302?**

| Mã | Ý nghĩa | Hệ quả |
|---|---|---|
| 301 Moved Permanently | Trình duyệt cache chuyển hướng | Giảm tải server; **mất số liệu click** lần sau; không đổi đích được |
| 302 Found / 307 | Tạm thời, mỗi lần hỏi lại server | Đếm click chính xác, đổi/khoá link được |

Chọn **302** vì có yêu cầu thống kê và vô hiệu hoá link; bù lại bằng cache Redis + CDN cache ngắn (vài phút) cho link cực nóng nếu chấp nhận số liệu xấp xỉ.

**5.3. Redirect service tối giản và nhanh:**

```csharp
app.MapGet("/{code}", async (string code, IConnectionMultiplexer redis, ReadDbContext db,
    ClickChannel clicks, HttpContext http, CancellationToken ct) =>
{
    var cache = redis.GetDatabase();
    var cached = await cache.StringGetAsync($"link:{code}");
    string? url;
    if (cached.HasValue)
        url = cached == "__none__" ? null : cached.ToString();
    else
    {
        url = await db.Links.Where(l => l.Code == code && l.IsActive
                    && (l.ExpiresAt == null || l.ExpiresAt > DateTime.UtcNow))
                 .Select(l => l.LongUrl).FirstOrDefaultAsync(ct);
        // Cache cả kết quả "không tồn tại" (ngắn) để chống dò mã ngẫu nhiên
        await cache.StringSetAsync($"link:{code}", url ?? "__none__",
            url is null ? TimeSpan.FromSeconds(60) : TimeSpan.FromHours(24));
    }
    if (url is null) return Results.NotFound();

    // Không await ghi thống kê: đẩy vào Channel có giới hạn, worker nền gửi lô sang Kafka
    clicks.TryWrite(new ClickEvent(code, DateTime.UtcNow, http.Request.Headers.Referer.ToString()));
    return Results.Redirect(url, permanent: false); // 302
});
```

Khi link bị vô hiệu hoá/hết hạn: API xoá key cache (và đặt `ExpiresAt` làm TTL tối đa của cache).

**5.4. Thống kê click:** 20.000 click/s mà ghi `UPDATE Clicks = Clicks + 1` đồng bộ thì DB nghẽn và hot row. Thay vào đó: redirect service đẩy event vào Kafka → worker gộp theo `(code, phút)` trong bộ nhớ → ghi lô (upsert) vào `LinkDailyClicks`. Mất vài event khi crash là chấp nhận được (số liệu thống kê); nếu cần chính xác, dùng at-least-once + dedup theo event id.

**5.5. Scale lưu trữ:** khi vượt một node, shard theo `hash(Code)` (consistent hashing hoặc DynamoDB/Cosmos partition key = `Code`). Mọi truy vấn chính đều có `Code` → không scatter-gather. Truy vấn "link của tôi" theo `OwnerId` → bảng/chỉ mục phụ riêng.

### Bước 6 – Tổng kết và đánh đổi

- **Điểm nghẽn:** DB khi cache miss hàng loạt (khởi động lạnh) → cache warming top link; Redis chết → đọc thẳng replica, giới hạn bằng bulkhead.
- **Chống lạm dụng:** rate limit tạo link theo user/IP (xem đề 2), quét URL độc hại (Safe Browsing), trang cảnh báo trung gian.
- **Giám sát:** p99 redirect, cache hit ratio, tỷ lệ 404 (dò quét), độ trễ consumer Kafka.
- **Đa vùng:** redirect service + Redis + replica đọc ở nhiều vùng (GeoDNS), ghi về một vùng chính — chấp nhận link mới mất vài trăm ms mới đọc được ở vùng khác.
- **Đánh đổi đã chọn:** 302 (số liệu) thay 301 (hiệu năng); range allocation (nhanh, có thể "lãng phí" ID) thay counter toàn cục; thống kê eventual.

## 2. Đề: Rate limiter phân tán

> "Thiết kế dịch vụ rate limiting cho API platform phục vụ nhiều khách hàng (API key), chạy trên hàng chục instance gateway."

### Bước 1 – Làm rõ yêu cầu

| Câu hỏi | Giả định |
|---|---|
| Giới hạn theo gì? | API key (chính), IP (phụ), endpoint |
| Quy tắc thay đổi động? | Có, theo gói dịch vụ (Free 10 rps, Pro 100 rps) |
| Mức chính xác? | Sai lệch vài % chấp nhận được |
| Khi limiter lỗi? | **Fail-open** (cho qua) — không để limiter làm sập API |
| Quy mô? | 1 triệu API key, 500.000 request/s đỉnh toàn hệ thống |
| Đặt ở đâu? | Middleware trong gateway (YARP) |

**Chức năng:** kiểm tra và từ chối request vượt hạn mức (429 + `Retry-After` + header `RateLimit-*`), cấu hình quy tắc theo gói/khách hàng, quan sát (ai đang bị chặn).

**Phi chức năng:** thêm latency rất thấp (< 2 ms p99), availability cao, nhất quán toàn cục tương đối.

### Bước 2 – Ước lượng

```
500.000 req/s đỉnh → 500.000 lần kiểm tra/s
Redis: ~100.000 ops/s/shard (Lua script nặng hơn GET) → cần ≥ 5–10 shard → Redis Cluster
Bộ nhớ: 1M key × ~100 B (hash tokens + ts) ≈ 100 MB → nhỏ, vừa RAM
Băng thông gateway↔Redis: 500.000 × ~200 B ≈ 100 MB/s → chấp nhận được trong datacenter
Latency: 1 round-trip Redis ~0,5–1 ms → đạt mục tiêu < 2 ms
```

Kết luận: store tập trung Redis Cluster shard theo key là khả thi; điểm cần quan tâm là **hot key** (một khách hàng cực lớn) và **Redis lỗi**.

### Bước 3 – API và dữ liệu

Rate limiter thường là thư viện/middleware chứ không phải API riêng (thêm một hop mạng là thêm latency). Giao diện nội bộ:

```
CheckAsync(clientKey, rule) → { Allowed, Remaining, RetryAfter }

Header trả về client (theo bản nháp IETF RateLimit headers):
  RateLimit-Limit: 100
  RateLimit-Remaining: 37
  Retry-After: 2            (khi 429)
```

**Quy tắc (rule)** lưu ở DB cấu hình, cache trong gateway, làm mới mỗi 30 giây:

```json
{ "plan": "pro", "algorithm": "token_bucket", "capacity": 200, "refillPerSec": 100,
  "scope": "api_key", "endpoints": ["/v1/*"] }
```

**Trạng thái** trong Redis: `rl:{apiKey}:{ruleId}` → hash `{tokens, ts}`, TTL tự hết khi không dùng.

### Bước 4 – Thiết kế tổng thể

```
Client ──> L4/L7 LB ──> [Gateway 1..N (YARP)]
                         │  middleware RateLimit
                         │   1. lấy rule (cache cục bộ)
                         │   2. kiểm tra local limiter (bảo vệ instance)
                         │   3. EVALSHA token bucket trên Redis
                         │   4. 429 hoặc chuyển tiếp
                         ▼
                 [Redis Cluster (hash slot theo key)]      [Rule DB] ─> [Config service]
                         │
                         └─ metrics: allowed/rejected theo plan ─> Prometheus
```

### Bước 5 – Đi sâu

**5.1. Chọn thuật toán.** Token bucket: cho phép burst có kiểm soát, chỉ 2 giá trị mỗi key, hợp API platform. Sliding window counter: thay thế tốt khi cần "không quá N trong mọi cửa sổ 1 phút". Fixed window: tránh vì burst gấp đôi ở ranh giới.

**5.2. Tính nguyên tử – race condition.** Cách ngây thơ `GET tokens` → tính → `SET tokens` từ hai gateway đồng thời: cả hai đọc 1 token, cả hai cho qua → vượt hạn mức. Giải pháp: **Lua script** chạy nguyên tử trên Redis (Redis đơn luồng thực thi script trọn vẹn). Script token bucket đã có ở Ngày 2; ở đây trả thêm số token còn lại và thời gian chờ:

```csharp
public sealed record RateLimitResult(bool Allowed, int Remaining, TimeSpan RetryAfter);

public sealed class DistributedTokenBucket(IConnectionMultiplexer redis, ILogger<DistributedTokenBucket> log)
{
    private const string Lua = """
        local cap, rate, now = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
        local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
        local tokens = tonumber(b[1]) or cap
        local ts = tonumber(b[2]) or now
        tokens = math.min(cap, tokens + math.max(0, now - ts) / 1000 * rate)
        local allowed = 0
        local retryMs = 0
        if tokens >= 1 then
            tokens = tokens - 1
            allowed = 1
        else
            retryMs = math.ceil((1 - tokens) / rate * 1000)
        end
        redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
        redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) + 1000)
        return { allowed, math.floor(tokens), retryMs }
        """;

    public async Task<RateLimitResult> CheckAsync(string key, int capacity, double ratePerSec)
    {
        try
        {
            // StackExchange.Redis tự cache script (EVALSHA) sau lần gọi đầu
            var r = (RedisResult[])(await redis.GetDatabase().ScriptEvaluateAsync(Lua,
                [new RedisKey("rl:" + key)],
                [capacity, ratePerSec, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()]))!;
            return new((int)r[0] == 1, (int)r[1], TimeSpan.FromMilliseconds((long)r[2]));
        }
        catch (Exception ex) when (ex is RedisException or TimeoutException)
        {
            // Fail-open: Redis lỗi thì cho qua, ghi metric để cảnh báo
            log.LogWarning(ex, "Rate limiter fail-open cho {Key}", key);
            return new(true, capacity, TimeSpan.Zero);
        }
    }
}
```

Lưu ý: script chỉ chạm một key nên chạy được trên Redis Cluster (mọi key trong một script phải cùng hash slot). Thời gian `now` lấy từ gateway có thể lệch giữa các máy; chính xác hơn là dùng `redis.call('TIME')` trong script (Redis 5+ cho phép với script replication theo hiệu ứng).

**Middleware trong gateway:**

```csharp
app.Use(async (ctx, next) =>
{
    var apiKey = ctx.Request.Headers["X-Api-Key"].ToString();
    if (string.IsNullOrEmpty(apiKey)) { ctx.Response.StatusCode = 401; return; }

    var rule = ruleCache.Get(apiKey); // plan → capacity, rate (cache cục bộ, làm mới định kỳ)
    var result = await limiter.CheckAsync(apiKey, rule.Capacity, rule.RefillPerSec);

    ctx.Response.Headers["RateLimit-Limit"] = rule.Capacity.ToString();
    ctx.Response.Headers["RateLimit-Remaining"] = result.Remaining.ToString();
    if (!result.Allowed)
    {
        ctx.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        ctx.Response.Headers.RetryAfter = Math.Ceiling(result.RetryAfter.TotalSeconds).ToString();
        return;
    }
    await next();
});
```

**5.3. Hot key và giảm tải Redis.** Một khách hàng lớn gửi 50.000 rps → một key nằm trên một shard Redis → shard đó quá tải. Giải pháp:
- **Chia hạn mức cục bộ (local quota)**: mỗi gateway xin một "lô" token từ Redis (vd 100 token một lần) rồi tiêu trong bộ nhớ → giảm số lời gọi Redis 100 lần; đổi lại sai lệch tối đa ≈ số gateway × kích thước lô.
- **Sharding key**: `rl:{key}:0..k`, mỗi phần giữ 1/k hạn mức, request chọn ngẫu nhiên phần → phân tán lên nhiều shard (sai lệch nhỏ khi phân phối không đều).
- **Local limiter trước Redis**: chặn ngay các client vượt quá xa (vd > 10× hạn mức) không cần hỏi Redis.

**5.4. Khi Redis lỗi.** Fail-open toàn bộ = mất bảo vệ; fail-closed = sập API. Thiết kế hợp lý: **fallback về limiter cục bộ** (`System.Threading.RateLimiting` trong bộ nhớ) với hạn mức = hạn mức toàn cục ÷ số instance; circuit breaker quanh Redis để không chờ timeout mỗi request; alert ngay.

**5.5. Đa vùng.** Redis riêng mỗi vùng, hạn mức chia theo tỷ lệ traffic từng vùng, hoặc đồng bộ bất đồng bộ (CRDT counter) — chấp nhận sai lệch. Không gọi Redis xuyên vùng trên đường nóng (150 ms là không chấp nhận được).

### Bước 6 – Tổng kết và đánh đổi

| Quyết định | Lựa chọn | Đánh đổi |
|---|---|---|
| Thuật toán | Token bucket | Cho burst; cần chỉnh 2 tham số |
| Store | Redis Cluster + Lua | Thêm ~1 ms; phụ thuộc Redis |
| Khi lỗi | Fallback local, fail-open có kiểm soát | Có thể vượt hạn mức tạm thời |
| Hot key | Lô token cục bộ | Sai lệch ≈ N × lô |
| Vị trí | Gateway | Không bảo vệ được gọi nội bộ bỏ qua gateway |

Giám sát: số 429 theo plan/khách hàng (khách hàng hay bị chặn → gợi ý nâng gói), latency của bước kiểm tra, tỷ lệ fail-open, CPU Redis theo shard. Mở rộng: hạn mức theo chi phí (endpoint đắt trừ nhiều token), hạn mức theo tháng (quota) lưu bền ở DB.

## 3. Tự ghi âm và nghe lại

### 3.1. Quy trình luyện (mỗi đề)

1. **Chuẩn bị**: giấy A3 hoặc bảng trắng (hoặc Excalidraw), đồng hồ 45 phút, điện thoại ghi âm/quay màn hình.
2. **Đọc đề, bấm giờ, nói thành tiếng** như có người phỏng vấn ngồi cạnh. Tự đặt câu hỏi làm rõ và tự trả lời bằng giả định.
3. **Đặt mốc thời gian** dán ở góc bảng: 5' / 10' / 15' / 25' / 40' / 45'. Lệch quá 3 phút ở mốc nào thì ghi chú.
4. **Không mở lời giải** trong lúc làm. Bí thì nói "tôi chưa chắc, phương án A có nhược điểm X, tôi sẽ chọn A và quay lại sau".
5. Xong, nghỉ 5 phút, **nghe lại ở tốc độ 1,5×** và chấm theo bảng dưới.
6. So với lời giải mẫu ở trên: ghi 3 ý mình thiếu, 1 ý mình làm tốt hơn.

### 3.2. Phiếu tự chấm

| Tiêu chí | 0 | 1 | 2 |
|---|---|---|---|
| Hỏi yêu cầu, nêu giả định | Không | Có nhưng sơ sài | Rõ, viết lên bảng |
| Có ước lượng bằng số | Không | Có số nhưng không dùng | Số dẫn tới quyết định |
| API + data model | Thiếu | Có một phần | Đủ, có khoá/index |
| Sơ đồ + đi qua luồng đọc/ghi | Thiếu | Có sơ đồ | Có sơ đồ và đi qua luồng |
| Đi sâu phần khó | Không | Lướt | So sánh ≥ 2 phương án |
| Xử lý lỗi + giám sát | Không | Nhắc qua | Cụ thể (timeout, fail-open, alert) |
| Đánh đổi | Không | Một ít | Nêu rõ cho mỗi quyết định lớn |
| Quản lý thời gian | Lệch > 10' | Lệch 5–10' | Đúng mốc |

Tổng 16 điểm: ≥ 13 là sẵn sàng; 9–12 luyện thêm 2 đề; < 9 đọc lại Ngày 1–2.

### 3.3. Nghe lại để tìm gì

- **Từ đệm** ("ờ", "kiểu là", "thì là"): đếm số lần trong 5 phút đầu; mục tiêu giảm một nửa ở lần sau.
- **Khoảng lặng > 10 giây**: thay bằng câu "để tôi nghĩ một chút về phần sinh ID" — im lặng có báo trước thì không sao.
- **Thuật ngữ sai/nói vòng**: ghi lại, tra lại bài.
- **Có hỏi lại người nghe không**: mỗi bước lớn nên có một câu kiểm tra ("phần này anh/chị muốn tôi đi sâu không?").
- **Kết luận rõ ràng**: mỗi quyết định nên kết thúc bằng "vì vậy tôi chọn…".

::: tip Mẹo
Lần luyện thứ hai của cùng đề nên đổi một ràng buộc (vd URL shortener với 10× tải, hoặc rate limiter đa vùng) để không học thuộc lời giải mà luyện cách thích nghi.
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao 7 ký tự base62 đủ cho URL shortener 6 tỷ link?</summary>

62⁷ ≈ 3,5 × 10¹², gấp khoảng 580 lần 6 × 10⁹ link trong 5 năm. Với random code, xác suất trùng mỗi lần sinh vẫn thấp (≈ 0,2% khi đã đầy 6 tỷ) và xử lý bằng thử lại; với ID tăng dần + base62 thì không bao giờ trùng.

</details>

<details class="qa"><summary>So sánh các cách sinh mã ngắn. Bạn chọn gì?</summary>

Hash URL (va chạm, cần kiểm tra), random (kiểm tra trùng mỗi lần ghi), counter toàn cục (nghẽn, đoán được), Snowflake (dài hơn), range allocation (mỗi instance xin dải ID, nhanh, không trùng). Chọn range allocation + hoán vị khả nghịch để mã không lộ thứ tự; nếu cần chống đoán mạnh thì random + unique constraint.

</details>

<details class="qa"><summary>301 hay 302 cho redirect? Vì sao?</summary>

301 để trình duyệt cache vĩnh viễn → giảm tải nhưng mất số liệu click và không thể đổi/khoá link. 302 mỗi lần hỏi server → đếm được click, vô hiệu hoá được. Chọn 302 khi có yêu cầu thống kê/quản lý link, bù hiệu năng bằng Redis và CDN cache ngắn.

</details>

<details class="qa"><summary>Vì sao rate limiter phân tán cần Lua script?</summary>

Kiểm tra – trừ token là thao tác đọc-sửa-ghi; nhiều gateway đồng thời đọc cùng số token sẽ cùng cho qua → vượt hạn mức (race condition). Lua script được Redis thực thi nguyên tử trọn vẹn nên loại bỏ race mà chỉ tốn một round-trip. Phương án khác là `MULTI/WATCH` (optimistic) nhưng phải retry khi xung đột.

</details>

<details class="qa"><summary>Redis của rate limiter chết thì sao?</summary>

Không fail-closed (sập API). Fail-open có kiểm soát: circuit breaker quanh Redis để không chờ timeout, chuyển sang limiter cục bộ trong bộ nhớ với hạn mức chia theo số instance, ghi metric và alert. Chấp nhận sai lệch tạm thời.

</details>

<details class="qa"><summary>Một khách hàng gửi 50.000 rps làm nóng một shard Redis. Xử lý?</summary>

Mỗi gateway xin lô token (vd 100) và tiêu cục bộ → giảm 100 lần số lời gọi Redis; hoặc chia key thành k phần trên các shard khác nhau; thêm limiter cục bộ chặn sớm traffic vượt xa hạn mức. Đánh đổi: sai lệch hạn mức tăng theo kích thước lô × số gateway.

</details>

## Nhớ nhanh

- URL shortener: đọc ≫ ghi → cache + tách redirect service; base62 7 ký tự ≈ 3,5 × 10¹².
- Sinh mã: range allocation + hoán vị; tránh counter toàn cục; random cần unique constraint.
- 302 để đếm click/khoá link; thống kê click bất đồng bộ qua Kafka, ghi lô.
- Cache cả "không tồn tại" ngắn hạn để chống dò mã.
- Rate limiter phân tán: token bucket + Redis Lua (nguyên tử), header `RateLimit-*` + `Retry-After`.
- Redis lỗi → fail-open có kiểm soát + limiter cục bộ; hot key → lô token cục bộ.
- Luyện: bấm giờ 45', nói thành tiếng, ghi âm, chấm theo phiếu 16 điểm, so lời giải mẫu.

[← Về Tuần 6](/weeks/week-6)
