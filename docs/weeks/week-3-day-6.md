# Tuần 3 · Ngày 6 – Cache

::: info Hôm nay học gì
Cache là cách rẻ nhất để giảm tải database và giảm độ trễ — nhưng cũng là nguồn bug khó chịu nhất ("sao tôi sửa rồi mà màn hình vẫn hiện giá cũ?"). Bài này đi từ các chiến lược cache, ba API cache của .NET (`IMemoryCache`, `IDistributedCache`, `HybridCache`), đến các sự cố ở quy mô lớn: stampede, hot key, và cách dùng Redis đúng kiểu dữ liệu. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w3-16">Cache-aside, write-through, write-behind; TTL & invalidation</Task>

<Task id="w3-17"><code>IMemoryCache</code>, <code>IDistributedCache</code>/Redis, <code>HybridCache</code> (.NET 9)</Task>

<Task id="w3-18">Cache stampede, hot key; Redis data structures cơ bản</Task>

## 1. Cache-aside, write-through, write-behind; TTL & invalidation

### 1.1 Cache dùng để làm gì và khi nào không nên

**Cache** là bản sao dữ liệu đặt ở nơi đọc nhanh hơn (RAM của process, Redis) để tránh tính lại hoặc truy vấn lại. Cache phát huy khi:

- Dữ liệu **đọc nhiều hơn ghi rất nhiều** (danh mục sản phẩm, cấu hình, hồ sơ người dùng).
- Tính toán đắt (báo cáo tổng hợp, gọi API bên ngoài chậm/tính phí).
- Chấp nhận dữ liệu **cũ trong một khoảng** (vài giây đến vài phút).

Không nên cache khi: dữ liệu phải chính xác tuyệt đối tại mọi thời điểm (số dư tài khoản khi trừ tiền), tỉ lệ trúng (hit ratio) thấp vì mỗi key chỉ đọc một lần, hoặc DB vốn đã đủ nhanh — cache thêm một nguồn sự thật thứ hai và độ phức tạp.

### 1.2 Các chiến lược

**Cache-aside (lazy loading)** — phổ biến nhất. Ứng dụng tự quản lý:

```
Đọc:  App ──GET key──► Cache ──hit──► trả về
                         │ miss
                         ▼
                 App ──query──► DB ──► App SET key (kèm TTL) ──► trả về
Ghi:  App ──UPDATE──► DB ──► App DELETE key (invalidate)
```

Ưu: chỉ cache cái thực sự được đọc; cache chết thì app vẫn chạy (đọc DB). Nhược: lần đọc đầu luôn miss; có cửa sổ dữ liệu cũ.

**Read-through**: giống cache-aside nhưng chính thư viện cache tự gọi loader khi miss (`GetOrCreate` là một dạng read-through ở phía app).

**Write-through**: ghi vào cache **và** DB đồng bộ trong cùng thao tác ghi. Cache luôn mới, nhưng mỗi lần ghi chậm hơn và cache chứa cả dữ liệu không ai đọc.

**Write-behind (write-back)**: ghi vào cache trước, trả về ngay, **sau đó** ghi xuống DB bất đồng bộ (theo lô). Ghi cực nhanh, gộp được nhiều thao tác (bộ đếm lượt xem, like). Rủi ro: cache chết trước khi flush → **mất dữ liệu**; phức tạp khi xử lý lỗi.

| Chiến lược | Đọc | Ghi | Rủi ro chính |
|---|---|---|---|
| Cache-aside | Miss lần đầu | Ghi DB + xoá key | Dữ liệu cũ ngắn hạn |
| Write-through | Luôn hit sau ghi | Chậm hơn (2 nơi) | Cache dữ liệu không dùng |
| Write-behind | Nhanh | Rất nhanh | Mất dữ liệu nếu cache chết |
| Refresh-ahead | Không miss với key nóng | Không đổi | Làm mới cả key ít dùng |

### 1.3 TTL

**TTL (time-to-live)** là thời gian sống của entry. Hai loại hết hạn:

- **Absolute expiration**: hết hạn tại một thời điểm cố định sau khi ghi — giới hạn độ cũ tối đa.
- **Sliding expiration**: gia hạn mỗi khi được đọc — hợp với session, nhưng key được đọc liên tục sẽ **không bao giờ hết hạn** → luôn kết hợp với absolute.

Chọn TTL theo câu hỏi nghiệp vụ "dữ liệu cũ tối đa bao lâu thì chấp nhận được?" — giá sản phẩm có thể 5 phút, cấu hình hệ thống 1 giờ, tỉ giá theo tần suất nguồn cập nhật.

### 1.4 Invalidation

> "There are only two hard things in Computer Science: cache invalidation and naming things." — Phil Karlton

Các cách giữ cache đúng:

1. **TTL** làm lưới an toàn — dù quên xoá key thì dữ liệu cũng tự hết hạn.
2. **Xoá key khi ghi** (thay vì cập nhật giá trị mới vào cache). Xoá an toàn hơn vì tránh race: hai request ghi đồng thời có thể SET cache theo thứ tự ngược với thứ tự commit DB.
3. **Versioned key**: `product:42:v17` — đổi version khi ghi, key cũ tự hết hạn.
4. **Tag**: gom nhiều key theo tag (`category:5`) để xoá cả nhóm (`HybridCache.RemoveByTagAsync`).
5. **Event**: nhiều service/instance → publish sự kiện "product 42 changed" (Redis pub/sub, message bus) để mọi nơi xoá cache cục bộ.

Race condition kinh điển của cache-aside:

```
T1 (đọc): miss → đọc DB (giá 100) ......................... SET cache = 100
T2 (ghi):              UPDATE DB giá 120 → DELETE key
Kết quả: cache = 100 (cũ) cho đến hết TTL
```

Giảm thiểu: TTL ngắn; xoá key **sau** khi commit; "delayed double delete" (xoá lại sau vài trăm ms); hoặc chấp nhận vì xác suất thấp và TTL giới hạn thiệt hại.

## 2. IMemoryCache, IDistributedCache/Redis, HybridCache (.NET 9)

### 2.1 IMemoryCache — cache trong process

Lưu **object** trong RAM của chính process: nhanh nhất (không serialize, không mạng), nhưng mỗi instance một bản riêng, mất khi restart, tốn RAM của app.

```csharp
builder.Services.AddMemoryCache(o => o.SizeLimit = 10_000); // giới hạn theo "đơn vị size" tự định nghĩa

public class ProductService(IMemoryCache cache, ShopDbContext db)
{
    public async Task<ProductDto?> GetAsync(int id, CancellationToken ct)
    {
        return await cache.GetOrCreateAsync($"product:{id}", async entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5);
            entry.SlidingExpiration = TimeSpan.FromMinutes(1);
            entry.Size = 1;                       // bắt buộc khi đã đặt SizeLimit
            return await db.Products
                .Where(p => p.Id == id)
                .Select(p => new ProductDto(p.Id, p.Name, p.Price))
                .FirstOrDefaultAsync(ct);
        });
    }

    public void Invalidate(int id) => cache.Remove($"product:{id}");
}

public record ProductDto(int Id, string Name, decimal Price);
```

::: warning Hai bẫy của IMemoryCache
1. `GetOrCreateAsync` **không** chống stampede: 100 request miss đồng thời → factory chạy 100 lần.
2. Nó trả về **cùng instance** cho mọi caller. Nếu caller sửa object (vd đổi `List` bên trong) là sửa luôn bản trong cache. Cache kiểu bất biến (`record`, `IReadOnlyList<T>`).
:::

### 2.2 IDistributedCache — cache dùng chung giữa các instance

Interface chung cho cache ngoài process (Redis, SQL Server, NCache...). API làm việc với **`byte[]`** (và extension cho `string`) — bạn tự serialize.

```bash
dotnet add package Microsoft.Extensions.Caching.StackExchangeRedis
```

```csharp
builder.Services.AddStackExchangeRedisCache(o =>
{
    o.Configuration = builder.Configuration.GetConnectionString("Redis"); // "localhost:6379"
    o.InstanceName = "shop:";              // tiền tố cho mọi key
});

public class ProductCache(IDistributedCache cache, ShopDbContext db)
{
    private static readonly DistributedCacheEntryOptions Options = new()
    {
        AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5)
    };

    public async Task<ProductDto?> GetAsync(int id, CancellationToken ct)
    {
        var key = $"product:{id}";
        var json = await cache.GetStringAsync(key, ct);
        if (json is not null)
            return JsonSerializer.Deserialize<ProductDto>(json);       // hit

        var dto = await db.Products.Where(p => p.Id == id)
            .Select(p => new ProductDto(p.Id, p.Name, p.Price))
            .FirstOrDefaultAsync(ct);                                  // miss → DB
        if (dto is not null)
            await cache.SetStringAsync(key, JsonSerializer.Serialize(dto), Options, ct);
        return dto;
    }

    public Task InvalidateAsync(int id, CancellationToken ct) => cache.RemoveAsync($"product:{id}", ct);
}
```

Nhược điểm: mỗi lần đọc là một round-trip mạng (~0,2–1 ms) + chi phí serialize; vẫn không chống stampede; phải tự viết lặp lại mẫu "get → miss → load → set".

### 2.3 HybridCache — .NET 9

`HybridCache` (package `Microsoft.Extensions.Caching.Hybrid`, ra cùng thời .NET 9, chạy được cả trên .NET 8) gộp ưu điểm của hai loại trên:

- **Hai tầng**: L1 in-memory (từng instance) + L2 distributed (dùng `IDistributedCache` đã đăng ký, vd Redis). Đọc L1 trước, miss thì L2, miss nữa mới gọi factory.
- **Chống stampede sẵn**: các request đồng thời cùng key trong một instance chỉ chạy factory **một lần**, số còn lại chờ kết quả.
- Tự serialize (System.Text.Json mặc định, cắm được serializer khác).
- **Tag** để invalidate theo nhóm.
- API gọn: một lời gọi `GetOrCreateAsync`.

```bash
dotnet add package Microsoft.Extensions.Caching.Hybrid
```

```csharp
builder.Services.AddStackExchangeRedisCache(o => o.Configuration = "localhost:6379"); // L2 (tuỳ chọn)
builder.Services.AddHybridCache(o =>
{
    o.MaximumPayloadBytes = 1024 * 1024;             // giới hạn kích thước 1 entry
    o.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(5),        // TTL ở L2
        LocalCacheExpiration = TimeSpan.FromMinutes(1) // TTL ở L1 (ngắn hơn để giảm độ lệch giữa instance)
    };
});

public class ProductQueries(HybridCache cache, ShopDbContext db)
{
    public async Task<ProductDto?> GetAsync(int id, CancellationToken ct)
    {
        return await cache.GetOrCreateAsync(
            $"product:{id}",
            async cancel => await db.Products               // factory chỉ chạy khi miss cả L1 và L2
                .Where(p => p.Id == id)
                .Select(p => new ProductDto(p.Id, p.Name, p.Price))
                .FirstOrDefaultAsync(cancel),
            tags: ["products", $"category:{id % 10}"],
            cancellationToken: ct);
    }

    public async Task UpdatePriceAsync(int id, decimal price, CancellationToken ct)
    {
        await db.Products.Where(p => p.Id == id)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.Price, price), ct);
        await cache.RemoveAsync($"product:{id}", ct);       // xoá key sau khi ghi DB
    }

    public ValueTask InvalidateAllProductsAsync(CancellationToken ct)
        => cache.RemoveByTagAsync("products", ct);
}
```

Lưu ý: `RemoveAsync` xoá L2 và L1 **của instance hiện tại**; các instance khác vẫn giữ L1 đến khi `LocalCacheExpiration` hết → đó là lý do đặt TTL L1 ngắn. Factory nhận `CancellationToken` riêng — dùng nó thay vì token của request.

| | `IMemoryCache` | `IDistributedCache` | `HybridCache` |
|---|---|---|---|
| Vị trí | RAM process | Redis/SQL... | L1 RAM + L2 distributed |
| Chia sẻ giữa instance | Không | Có | Có (qua L2) |
| Serialize | Không | Tự làm (`byte[]`) | Tự động |
| Chống stampede | Không | Không | Có (trong instance) |
| Tag invalidation | Không | Không | Có |

Khuyến nghị: dự án mới trên .NET 8/9 → dùng `HybridCache` làm mặc định; `IMemoryCache` cho dữ liệu cục bộ rất nóng/tạm; dùng thẳng Redis (`StackExchange.Redis`) khi cần cấu trúc dữ liệu (mục 3).

## 3. Cache stampede, hot key; Redis data structures cơ bản

### 3.1 Cache stampede

**Cache stampede** (thundering herd, dog-piling): một key **nóng** hết hạn → hàng nghìn request đồng thời cùng miss → cùng đổ xuống DB tính lại → DB quá tải, request timeout, có khi sập dây chuyền.

```
t=0   key "home:feed" hết hạn
t=0+  5.000 request/s → miss → 5.000 query nặng vào DB → DB CPU 100%
```

Cách chống:

| Kỹ thuật | Ý tưởng |
|---|---|
| Single-flight / lock | Chỉ 1 request nạp lại, số còn lại chờ hoặc dùng bản cũ |
| TTL jitter | TTL ngẫu nhiên ±10–20% để key không hết hạn cùng lúc |
| Refresh-ahead | Làm mới trước khi hết hạn (job nền hoặc khi còn x% TTL) |
| Stale-while-revalidate | Trả bản cũ ngay, nạp bản mới ở nền |
| Warm-up | Nạp sẵn key nóng khi deploy/khởi động |

`HybridCache` đã làm single-flight **trong mỗi instance**. Với 20 instance, tệ nhất vẫn có 20 lần nạp — thường chấp nhận được. Cần chặt chẽ hơn thì dùng distributed lock (Redis `SET key value NX PX 10000`).

Tự cài single-flight với `IMemoryCache` (minh hoạ cơ chế):

```csharp
public sealed class SingleFlightCache(IMemoryCache cache)
{
    // Mỗi key một SemaphoreSlim; thực tế nên dọn semaphore không dùng
    private readonly ConcurrentDictionary<string, SemaphoreSlim> _locks = new();

    public async Task<T> GetOrCreateAsync<T>(string key, Func<Task<T>> factory, TimeSpan ttl)
    {
        if (cache.TryGetValue(key, out T? value)) return value!;

        var gate = _locks.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            // Kiểm tra lại: có thể request trước đã nạp xong trong lúc mình chờ
            if (cache.TryGetValue(key, out value)) return value!;

            value = await factory();
            // TTL jitter ±10% để tránh nhiều key hết hạn cùng lúc
            var jitter = TimeSpan.FromMilliseconds(ttl.TotalMilliseconds * Random.Shared.NextDouble() * 0.2 - ttl.TotalMilliseconds * 0.1);
            cache.Set(key, value, ttl + jitter);
            return value;
        }
        finally { gate.Release(); }
    }
}
```

Liên quan: **cache penetration** — request cho key **không tồn tại** (id rác, tấn công) luôn miss và luôn xuống DB. Chống: cache cả kết quả rỗng với TTL ngắn ("negative caching"), validate input, Bloom filter.

### 3.2 Hot key

**Hot key**: một key nhận lượng truy cập cực lớn (sản phẩm flash sale, bài viết viral). Trong Redis Cluster, mỗi key nằm trên **một** shard → shard đó quá tải CPU/mạng trong khi shard khác rảnh.

Cách xử lý:

- **L1 cache trong process** (chính là lý do `HybridCache` có L1): phần lớn lượt đọc không chạm Redis.
- **Nhân bản key**: lưu `product:42#0` … `product:42#9` (cùng nội dung), client chọn ngẫu nhiên một bản → tải chia đều lên nhiều shard. Khi ghi phải cập nhật/xoá cả 10.
- **Read replica** của Redis cho đọc.
- Tách **big key** (value vài MB, list triệu phần tử) thành nhiều key nhỏ — big key làm chậm mạng và chặn Redis (Redis xử lý lệnh trên một luồng chính).
- Phát hiện: `redis-cli --hotkeys` (khi dùng LFU eviction policy), `--bigkeys`, metric của cloud provider.

### 3.3 Redis data structures cơ bản

Redis không chỉ là key–value string. Chọn đúng cấu trúc thường thay được cả một bảng DB hoặc một service.

| Kiểu | Lệnh tiêu biểu | Dùng cho |
|---|---|---|
| String | `SET/GET`, `INCR`, `SET NX PX` | Cache JSON, bộ đếm, distributed lock |
| Hash | `HSET/HGET/HINCRBY` | Object nhiều field, sửa từng field |
| List | `LPUSH/RPOP/LRANGE` | Hàng đợi đơn giản, timeline mới nhất |
| Set | `SADD/SISMEMBER/SINTER` | Tập duy nhất: tag, người đã like |
| Sorted Set | `ZADD/ZINCRBY/ZREVRANGE` | Bảng xếp hạng, rate limit sliding window |
| Stream | `XADD/XREADGROUP` | Log sự kiện, consumer group |

Thêm: HyperLogLog (đếm xấp xỉ số phần tử duy nhất với ~12 KB), Bitmap, Geo, Pub/Sub.

Ví dụ dùng `StackExchange.Redis` trực tiếp:

```csharp
using StackExchange.Redis;

// ConnectionMultiplexer: tạo MỘT lần, dùng chung (Singleton) – đắt khi tạo, thread-safe
builder.Services.AddSingleton<IConnectionMultiplexer>(
    _ => ConnectionMultiplexer.Connect("localhost:6379"));

public class RedisExamples(IConnectionMultiplexer mux)
{
    private readonly IDatabase _db = mux.GetDatabase();

    // String + INCR: đếm lượt xem (atomic, không race)
    public Task<long> AddViewAsync(int postId) => _db.StringIncrementAsync($"post:{postId}:views");

    // Hash: giỏ hàng – field = productId, value = số lượng
    public Task AddToCartAsync(string userId, int productId, int qty)
        => _db.HashIncrementAsync($"cart:{userId}", productId, qty);
    public Task<HashEntry[]> GetCartAsync(string userId) => _db.HashGetAllAsync($"cart:{userId}");

    // Sorted Set: bảng xếp hạng điểm
    public Task AddScoreAsync(string player, double points)
        => _db.SortedSetIncrementAsync("leaderboard", player, points);
    public Task<SortedSetEntry[]> Top10Async()
        => _db.SortedSetRangeByRankWithScoresAsync("leaderboard", 0, 9, Order.Descending);

    // Set: ai đã like bài viết (không trùng)
    public Task<bool> LikeAsync(int postId, string userId) => _db.SetAddAsync($"post:{postId}:likes", userId);

    // Distributed lock đơn giản: SET NX với hạn
    public async Task<bool> TryRunExclusiveAsync(string job, Func<Task> work)
    {
        var token = Guid.NewGuid().ToString();
        if (!await _db.LockTakeAsync($"lock:{job}", token, TimeSpan.FromSeconds(30))) return false;
        try { await work(); return true; }
        finally { await _db.LockReleaseAsync($"lock:{job}", token); } // chỉ nhả nếu token khớp
    }
}
```

Một vài điều vận hành Redis cần biết khi phỏng vấn:

- **Eviction policy** khi đầy bộ nhớ: `allkeys-lru`/`allkeys-lfu` cho cache thuần; `noeviction` nếu Redis chứa dữ liệu không được mất (khi đó ghi sẽ lỗi khi đầy).
- **Persistence**: RDB (snapshot định kỳ) và AOF (log từng lệnh) — cache thuần có thể tắt.
- Tránh lệnh O(N) trên dữ liệu lớn ở production: `KEYS *` (dùng `SCAN`), `HGETALL` trên hash khổng lồ, `FLUSHALL`.
- Thiết kế key có namespace: `app:entity:id:field`, luôn có TTL cho key cache.

## Tự kiểm tra

<details class="qa"><summary>So sánh cache-aside, write-through và write-behind.</summary>

Cache-aside: app đọc cache, miss thì đọc DB rồi set; khi ghi thì ghi DB rồi xoá key — phổ biến, chịu được cache chết, có cửa sổ dữ liệu cũ. Write-through: ghi đồng thời DB và cache — cache luôn mới, ghi chậm hơn. Write-behind: ghi cache rồi flush DB bất đồng bộ — ghi rất nhanh, gộp được, nhưng có thể mất dữ liệu nếu cache chết.

</details>

<details class="qa"><summary>Khi ghi dữ liệu, nên cập nhật cache hay xoá key? Vì sao?</summary>

Thường nên **xoá key** sau khi commit DB. Cập nhật cache dễ gặp race: hai request ghi đồng thời có thể SET cache theo thứ tự ngược với thứ tự commit DB, để lại giá trị sai mãi đến hết TTL. Xoá key để lần đọc sau nạp lại từ DB. Vẫn còn race nhỏ của cache-aside (đọc chậm ghi đè sau khi xoá) → TTL làm lưới an toàn, có thể delayed double delete.

</details>

<details class="qa"><summary><code>HybridCache</code> giải quyết vấn đề gì so với <code>IMemoryCache</code> và <code>IDistributedCache</code>?</summary>

Gộp L1 in-memory + L2 distributed sau một API `GetOrCreateAsync`; tự serialize; chống stampede trong instance (factory chạy một lần cho các request đồng thời cùng key); hỗ trợ tag (`RemoveByTagAsync`); cấu hình TTL riêng cho L1 và L2. `IMemoryCache` không chia sẻ giữa instance và không chống stampede; `IDistributedCache` phải tự serialize, mỗi lần đọc đi qua mạng, không chống stampede.

</details>

<details class="qa"><summary>Cache stampede là gì? Kể ít nhất 3 cách chống.</summary>

Key nóng hết hạn → nhiều request đồng thời miss và cùng truy vấn DB → quá tải. Chống: single-flight/lock (`HybridCache`, `SemaphoreSlim`, Redis lock), TTL jitter, refresh-ahead / stale-while-revalidate, warm-up cache khi deploy. Liên quan: cache penetration (key không tồn tại) → negative caching, Bloom filter.

</details>

<details class="qa"><summary>Hot key trong Redis Cluster là gì và xử lý thế nào?</summary>

Một key nhận lưu lượng cực lớn → shard chứa key quá tải vì mỗi key chỉ nằm trên một shard. Xử lý: L1 cache trong process, nhân bản key thành nhiều bản có hậu tố ngẫu nhiên, read replica, tách big key. Phát hiện bằng `--hotkeys`/`--bigkeys` và metric.

</details>

<details class="qa"><summary>Thiết kế bảng xếp hạng top 100 người chơi real-time bằng Redis thế nào?</summary>

Sorted Set `leaderboard`: member = playerId, score = điểm. Cộng điểm `ZINCRBY` (atomic, O(log N)); top 100 `ZREVRANGE leaderboard 0 99 WITHSCORES`; hạng của một người `ZREVRANK`. Định kỳ lưu snapshot về DB nếu cần bền vững; theo mùa thì dùng key `leaderboard:2026-11`.

</details>

## Nhớ nhanh

- Cache-aside là mặc định: đọc cache → miss → DB → set; ghi DB → xoá key.
- Luôn có TTL; absolute + sliding; chọn TTL theo "dữ liệu cũ tối đa chấp nhận được".
- Invalidate: xoá key sau commit, versioned key, tag, event giữa các instance.
- `IMemoryCache`: nhanh, không chia sẻ, không chống stampede, trả cùng instance (cache object bất biến).
- `IDistributedCache`: chia sẻ, `byte[]`, round-trip mạng.
- `HybridCache` (.NET 9): L1 + L2, chống stampede, tag, serialize tự động — mặc định cho dự án mới.
- Stampede → single-flight + jitter + refresh-ahead; penetration → negative cache.
- Redis: String/Hash/List/Set/Sorted Set/Stream; `ConnectionMultiplexer` Singleton; tránh `KEYS *`.

[← Về Tuần 3](/weeks/week-3)
