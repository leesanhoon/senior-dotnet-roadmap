# Tuần 8 · Ngày 3 – Mock interview kỹ thuật 2

::: info Hôm nay học gì
Buổi phỏng vấn thử thứ hai tập trung vào **dữ liệu** (SQL, EF Core, cache – tuần 3) và **kiến trúc** (Clean Architecture, DDD, CQRS – tuần 4), cộng thêm một bài **live coding 45 phút**: viết một API nhỏ có test. Nhiều công ty dùng vòng live coding để xem bạn làm việc thật như thế nào — chia nhỏ vấn đề, nói ra suy nghĩ, viết test, xử lý khi bị kẹt. Bài có đề, lời giải mẫu đầy đủ và phiếu tự chấm. Thời lượng: ~120 phút.
:::

## Checklist hôm nay

<Task id="w8-7">Bấm giờ: câu hỏi Dữ liệu + Kiến trúc từ tuần 3–4</Task>

<Task id="w8-8">Live coding 1 bài: viết API nhỏ có test trong 45 phút</Task>

<Task id="w8-9">Ôn lại phần yếu</Task>

## 1. Câu hỏi Dữ liệu + Kiến trúc (bấm giờ 35 phút)

### 1.1. Cách chạy buổi

- Chọn ngẫu nhiên **5 câu Dữ liệu + 4 câu Kiến trúc** từ ngân hàng dưới (dùng lại đoạn code chọn ngẫu nhiên của Ngày 2).
- Mỗi câu tối đa 3 phút, bao gồm câu hỏi đào sâu. Ghi âm.
- Câu nào có thể vẽ (index, kiến trúc) thì vẽ ra giấy trong lúc nói — interviewer thật đánh giá cao việc này.
- Chấm theo rubric 5 tiêu chí của Ngày 2.

### 1.2. Ngân hàng câu hỏi Dữ liệu (D1–D10)

<details class="qa"><summary>D1. Clustered index và non-clustered index khác nhau thế nào? Covering index là gì?</summary>

Clustered index **là** bảng: dữ liệu được lưu sắp xếp theo khoá (B+ tree, lá chứa cả dòng), mỗi bảng tối đa một. Non-clustered index là cấu trúc riêng, lá chứa khoá index + con trỏ (khoá clustered) → tra xong thường phải **key lookup** về bảng. **Covering index** chứa đủ mọi cột query cần (qua `INCLUDE`) → không cần lookup.

```sql
-- Query: lấy đơn của khách theo thời gian
SELECT Id, Total, Status FROM Orders WHERE CustomerId = @c ORDER BY CreatedAt DESC;

-- Index bao phủ: cột lọc trước, cột sắp xếp sau, cột trả về để INCLUDE
CREATE INDEX IX_Orders_Customer_Created
  ON Orders (CustomerId, CreatedAt DESC) INCLUDE (Total, Status);
```

*Đào sâu:* "Nhiều index có hại gì?" → chậm ghi, tốn dung lượng, optimizer chọn sai; xem `sys.dm_db_index_usage_stats` để xoá index không dùng.

</details>

<details class="qa"><summary>D2. Các mức isolation level và hiện tượng mỗi mức ngăn được?</summary>

| Mức | Ngăn |
|---|---|
| Read Uncommitted | Không gì (dirty read) |
| Read Committed (mặc định SQL Server) | Dirty read |
| Repeatable Read | + non-repeatable read |
| Serializable | + phantom read |
| Snapshot / RCSI | Đọc phiên bản cũ nhất quán, không khoá đọc |

Bật **Read Committed Snapshot (RCSI)** giảm đọc chặn ghi, đổi lại tốn tempdb. Ghi đè lẫn nhau (lost update) cần optimistic concurrency hoặc khoá.

</details>

<details class="qa"><summary>D3. Optimistic và pessimistic concurrency — làm trong EF Core thế nào?</summary>

Optimistic: không khoá, kiểm phiên bản khi ghi; trong EF Core dùng `[Timestamp] byte[] RowVersion` (SQL Server `rowversion`) hoặc `IsConcurrencyToken()`; xung đột → `DbUpdateConcurrencyException`, xử lý bằng thử lại/báo 409. Pessimistic: khoá trước (`SELECT ... WITH (UPDLOCK, ROWLOCK)` hoặc `SELECT FOR UPDATE` trên Postgres) — dùng khi xung đột thường xuyên (trừ tồn kho flash sale), đổi lại giảm đồng thời, nguy cơ deadlock.

</details>

<details class="qa"><summary>D4. N+1 query là gì? Phát hiện và sửa thế nào trong EF Core?</summary>

Lấy N dòng cha bằng 1 query rồi mỗi dòng phát thêm 1 query lấy con → N+1 round-trip. Phát hiện: log SQL của EF Core, MiniProfiler, trace số lượng span DB. Sửa: projection `Select` sang DTO (EF tự join), `Include` (cân nhắc `AsSplitQuery` để tránh cartesian explosion), batch bằng `Where(x => ids.Contains(x.Id))`. Tắt lazy loading.

</details>

<details class="qa"><summary>D5. Cache-aside hoạt động thế nào? Các vấn đề của cache?</summary>

Đọc: tìm cache → miss thì đọc DB → ghi cache có TTL. Ghi: cập nhật DB → **xoá** key cache. Vấn đề: dữ liệu cũ (TTL + xoá khi ghi), **cache stampede** (nhiều request cùng miss → khoá/single-flight, `HybridCache` .NET 9 có sẵn), cache penetration (key không tồn tại → cache giá trị rỗng), hot key, không nhất quán khi xoá cache lỗi (outbox/retry).

</details>

<details class="qa"><summary>D6. Phân trang offset và keyset khác gì?</summary>

Offset (`OFFSET 100000 ROWS FETCH NEXT 20`) phải quét bỏ 100.000 dòng → càng về sau càng chậm, và lệch dữ liệu khi có dòng mới chèn. Keyset (cursor): `WHERE (CreatedAt, Id) < (@lastCreated, @lastId) ORDER BY CreatedAt DESC, Id DESC` dùng index trực tiếp, tốc độ ổn định; đổi lại không nhảy tới trang bất kỳ.

</details>

<details class="qa"><summary>D7. Deadlock là gì và xử lý thế nào?</summary>

Hai transaction giữ khoá mà bên kia cần → chờ vòng tròn; SQL Server chọn một nạn nhân và rollback (lỗi 1205). Giảm: truy cập tài nguyên theo cùng thứ tự, transaction ngắn, index tốt (ít dòng bị khoá), RCSI; xem deadlock graph trong Extended Events (`system_health`). Ứng dụng nên retry lỗi 1205 (EF Core `EnableRetryOnFailure`).

</details>

<details class="qa"><summary>D8. Tối ưu một query chậm — quy trình của bạn?</summary>

Đo (Query Store/trace để có thời gian và tần suất thật) → xem **execution plan thực tế**: scan thay vì seek, key lookup nhiều, ước lượng số dòng lệch (thống kê cũ), sort/spill tempdb, implicit conversion (`nvarchar` vs `varchar`) → sửa: index, viết lại query (sargable — không bọc cột trong hàm), cập nhật statistics, parameter sniffing (`OPTION (RECOMPILE)` có cân nhắc) → đo lại.

</details>

<details class="qa"><summary>D9. Khi nào dùng Dapper thay cho EF Core?</summary>

EF Core cho phần lớn CRUD và domain (change tracking, migration, LINQ an toàn). Dapper (hoặc `SqlQuery` của EF Core 8) cho query đọc phức tạp/báo cáo, SQL được tinh chỉnh tay, hot path cần tối thiểu overhead. Dùng chung trong một dự án là bình thường (CQRS: ghi bằng EF, đọc bằng Dapper).

</details>

<details class="qa"><summary>D10. Migration trên bảng lớn production — lưu ý gì?</summary>

Tránh khoá bảng lâu: tạo index `ONLINE = ON`, thêm cột nullable rồi backfill theo lô, expand–contract để tương thích ngược, chạy ngoài giờ cao điểm, thử trên bản sao dữ liệu thật, có kế hoạch rollback, migration là bước riêng trong pipeline (script idempotent/bundle).

</details>

### 1.3. Ngân hàng câu hỏi Kiến trúc (K1–K8)

<details class="qa"><summary>K1. Clean Architecture là gì? Quy tắc phụ thuộc?</summary>

Tổ chức theo vòng: Domain (entity, rule) ở giữa → Application (use case, interface) → Infrastructure/API ở ngoài. **Phụ thuộc chỉ hướng vào trong**: Domain không biết EF Core, HTTP. Infrastructure cài đặt interface do Application định nghĩa (dependency inversion). Lợi: test domain độc lập, thay hạ tầng dễ. Đánh đổi: nhiều project/mapping; với CRUD đơn giản là thừa — vertical slice có thể phù hợp hơn.

</details>

<details class="qa"><summary>K2. Aggregate trong DDD là gì? Thiết kế ranh giới thế nào?</summary>

Cụm entity/value object được xem là một đơn vị nhất quán, truy cập qua **aggregate root**, mọi invariant được đảm bảo trong một transaction. Quy tắc: aggregate nhỏ; tham chiếu aggregate khác bằng Id; mỗi transaction sửa một aggregate; nhất quán giữa aggregate dùng domain event (eventual consistency). Ví dụ: `Order` chứa `OrderLine`, nhưng `Customer` là aggregate riêng.

</details>

<details class="qa"><summary>K3. CQRS là gì? Có bắt buộc 2 database không?</summary>

Tách mô hình ghi (command, qua domain, kiểm invariant) và mô hình đọc (query, tối ưu cho hiển thị, DTO, có thể SQL thẳng). **Không** bắt buộc hai DB — dạng đơn giản dùng chung DB. Tách store đọc (read model, Elasticsearch) chỉ khi cần scale đọc/truy vấn phức tạp, đổi lại eventual consistency và độ phức tạp đồng bộ.

</details>

<details class="qa"><summary>K4. MediatR có cần thiết không?</summary>

Tiện để tách handler, gắn pipeline behavior (validation, logging, transaction). Nhưng thêm gián tiếp (khó điều hướng code), có chi phí; và từ 2025 MediatR chuyển sang license thương mại cho bản mới. Có thể thay bằng gọi handler trực tiếp qua DI, endpoint filter, hoặc thư viện khác. Senior nên trả lời theo đánh đổi, không theo trào lưu.

</details>

<details class="qa"><summary>K5. Domain event và integration event khác nhau thế nào?</summary>

Domain event: xảy ra trong một bounded context, xử lý trong cùng process (thường cùng transaction hoặc ngay sau commit), ví dụ `OrderPlaced` → cập nhật thống kê nội bộ. Integration event: gửi sang service khác qua broker, phải bền vững (outbox), có versioning, idempotent phía nhận. Thường domain event được chuyển thành integration event ở rìa.

</details>

<details class="qa"><summary>K6. Modular monolith và microservices — chọn thế nào?</summary>

Microservices đổi độ phức tạp code lấy độ phức tạp phân tán: network, nhất quán dữ liệu, quan sát, deploy, nhiều đội. Hợp khi nhiều team cần deploy độc lập, các phần có nhu cầu scale khác nhau rõ ràng. Team nhỏ, domain chưa rõ → modular monolith với ranh giới module rõ, tách dần khi có lý do đo được.

</details>

<details class="qa"><summary>K7. ADR là gì? Viết thế nào?</summary>

Architecture Decision Record: tài liệu ngắn ghi một quyết định kiến trúc: **Bối cảnh → Quyết định → Phương án đã cân nhắc → Hệ quả (tốt/xấu)**, trạng thái (đề xuất/chấp nhận/thay thế). Lưu cùng repo (`docs/adr/0003-use-outbox.md`). Giúp người sau hiểu "vì sao", tránh tranh cãi lại.

</details>

<details class="qa"><summary>K8. Value object là gì? Ví dụ trong C#?</summary>

Đối tượng định nghĩa bởi giá trị, không có danh tính, bất biến, tự kiểm hợp lệ khi tạo. Ví dụ `Money(Amount, Currency)` — hai `Money` cùng giá trị là bằng nhau; cộng khác tiền tệ thì ném lỗi. Trong C# dùng `record`/`readonly record struct`; EF Core map bằng owned type hoặc complex type (.NET 8).

</details>

## 2. Live coding: API nhỏ có test trong 45 phút

### 2.1. Đề bài

> Viết API quản lý **mã giảm giá (coupon)** bằng ASP.NET Core minimal API:
> - `POST /coupons` tạo coupon: `code` (duy nhất, 4–20 ký tự chữ/số, không phân biệt hoa thường), `percent` (1–90), `maxUses` (≥ 1), `expiresAt`.
> - `POST /coupons/{code}/redeem` dùng coupon: trả phần trăm giảm; lỗi nếu không tồn tại (404), hết hạn hoặc hết lượt (409).
> - `GET /coupons/{code}` xem thông tin, số lượt còn lại.
> - Có test. Lưu trữ trong bộ nhớ là chấp nhận được, nhưng phải an toàn khi nhiều request redeem đồng thời.

### 2.2. Cách làm trong 45 phút

| Phút | Việc | Nói ra thành tiếng |
|---|---|---|
| 0–5 | Hỏi làm rõ | "Code có phân biệt hoa thường không? Redeem có cần idempotency theo user không? Lưu DB hay in-memory?" |
| 5–10 | Thiết kế | Domain `Coupon` + store + 3 endpoint; nêu đánh đổi in-memory |
| 10–25 | Domain + unit test | Rule nằm trong `Coupon`, test trước các case chính |
| 25–38 | Endpoint + integration test | `WebApplicationFactory` |
| 38–45 | Hoàn thiện | Chạy test, nói phần sẽ làm thêm nếu có thời gian |

Nguyên tắc live coding: **nói ra suy nghĩ** liên tục; làm cho chạy được trước rồi mới đẹp; bị kẹt quá 2 phút thì nói ra và chọn cách đơn giản hơn; cuối giờ tự nêu hạn chế ("đang in-memory, production sẽ dùng DB với unique index và update có điều kiện").

### 2.3. Lời giải mẫu – domain

```csharp
// File: Coupons/Coupon.cs
namespace CouponApi.Coupons;

public sealed class Coupon
{
    private int _used;                 // số lượt đã dùng (thay đổi bằng Interlocked)

    public string Code { get; }
    public int Percent { get; }
    public int MaxUses { get; }
    public DateTimeOffset ExpiresAt { get; }
    public int Remaining => MaxUses - Volatile.Read(ref _used);

    private Coupon(string code, int percent, int maxUses, DateTimeOffset expiresAt)
        => (Code, Percent, MaxUses, ExpiresAt) = (code, percent, maxUses, expiresAt);

    // Factory kiểm hợp lệ, trả lỗi thay vì ném exception cho lỗi đầu vào dự đoán được
    public static (Coupon? Coupon, string? Error) Create(
        string code, int percent, int maxUses, DateTimeOffset expiresAt, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(code) || code.Length is < 4 or > 20 || !code.All(char.IsLetterOrDigit))
            return (null, "Code phải 4–20 ký tự chữ hoặc số");
        if (percent is < 1 or > 90) return (null, "Percent phải từ 1 đến 90");
        if (maxUses < 1) return (null, "MaxUses phải ≥ 1");
        if (expiresAt <= now) return (null, "ExpiresAt phải ở tương lai");
        return (new Coupon(code.ToUpperInvariant(), percent, maxUses, expiresAt), null);
    }

    // Trả kết quả redeem; an toàn đa luồng nhờ vòng lặp compare-and-swap
    public RedeemResult TryRedeem(DateTimeOffset now)
    {
        if (now >= ExpiresAt) return RedeemResult.Expired;
        while (true)
        {
            var used = Volatile.Read(ref _used);
            if (used >= MaxUses) return RedeemResult.Exhausted;
            // Chỉ tăng nếu không ai tăng chen giữa; nếu có thì đọc lại và thử lại
            if (Interlocked.CompareExchange(ref _used, used + 1, used) == used)
                return RedeemResult.Ok;
        }
    }
}

public enum RedeemResult { Ok, Expired, Exhausted }
```

### 2.4. Lời giải mẫu – store và endpoint

```csharp
// File: Program.cs
using System.Collections.Concurrent;
using CouponApi.Coupons;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<CouponStore>();
builder.Services.AddProblemDetails();

var app = builder.Build();
app.UseExceptionHandler();

var coupons = app.MapGroup("/coupons");

coupons.MapPost("/", (CreateCouponRequest req, CouponStore store, TimeProvider clock) =>
{
    var (coupon, error) = Coupon.Create(req.Code, req.Percent, req.MaxUses, req.ExpiresAt, clock.GetUtcNow());
    if (error is not null)
        return Results.ValidationProblem(new Dictionary<string, string[]> { ["coupon"] = [error] });
    if (!store.TryAdd(coupon!))
        return Results.Problem("Code đã tồn tại", statusCode: StatusCodes.Status409Conflict);
    return Results.Created($"/coupons/{coupon!.Code}", CouponDto.From(coupon));
});

coupons.MapGet("/{code}", (string code, CouponStore store) =>
    store.Find(code) is { } c ? Results.Ok(CouponDto.From(c)) : Results.NotFound());

coupons.MapPost("/{code}/redeem", (string code, CouponStore store, TimeProvider clock) =>
{
    if (store.Find(code) is not { } c) return Results.NotFound();
    return c.TryRedeem(clock.GetUtcNow()) switch
    {
        RedeemResult.Ok => Results.Ok(new { c.Code, c.Percent, c.Remaining }),
        RedeemResult.Expired => Results.Problem("Coupon đã hết hạn", statusCode: 409),
        _ => Results.Problem("Coupon đã hết lượt", statusCode: 409),
    };
});

app.Run();

public sealed record CreateCouponRequest(string Code, int Percent, int MaxUses, DateTimeOffset ExpiresAt);

public sealed record CouponDto(string Code, int Percent, int Remaining, DateTimeOffset ExpiresAt)
{
    public static CouponDto From(Coupon c) => new(c.Code, c.Percent, c.Remaining, c.ExpiresAt);
}

// Store in-memory; key không phân biệt hoa thường
public sealed class CouponStore
{
    private readonly ConcurrentDictionary<string, Coupon> _items = new(StringComparer.OrdinalIgnoreCase);
    public bool TryAdd(Coupon c) => _items.TryAdd(c.Code, c);   // nguyên tử → không tạo trùng
    public Coupon? Find(string code) => _items.GetValueOrDefault(code);
}

public partial class Program;   // cho WebApplicationFactory
```

### 2.5. Lời giải mẫu – test

```csharp
// Project test: xunit + FluentAssertions + Microsoft.AspNetCore.Mvc.Testing
//               + Microsoft.Extensions.TimeProvider.Testing
using System.Net;
using System.Net.Http.Json;
using CouponApi.Coupons;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
using Xunit;

public class CouponTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 1, 0, 0, 0, TimeSpan.Zero);

    // ---- Unit test domain ----
    [Theory]
    [InlineData("AB", 10, 1)]      // code quá ngắn
    [InlineData("SALE10", 0, 1)]   // percent < 1
    [InlineData("SALE10", 95, 1)]  // percent > 90
    [InlineData("SALE10", 10, 0)]  // maxUses < 1
    public void Invalid_input_is_rejected(string code, int percent, int maxUses)
    {
        var (coupon, error) = Coupon.Create(code, percent, maxUses, Now.AddDays(1), Now);

        coupon.Should().BeNull();
        error.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public void Cannot_redeem_after_expiry()
    {
        var (c, _) = Coupon.Create("SALE10", 10, 5, Now.AddDays(1), Now);

        c!.TryRedeem(Now.AddDays(2)).Should().Be(RedeemResult.Expired);
    }

    [Fact]
    public async Task Concurrent_redeems_never_exceed_max_uses()
    {
        var (c, _) = Coupon.Create("SALE10", 10, 100, Now.AddDays(1), Now);

        // 1.000 lượt redeem song song, chỉ đúng 100 lượt được thành công
        var results = await Task.WhenAll(Enumerable.Range(0, 1000)
            .Select(_ => Task.Run(() => c!.TryRedeem(Now))));

        results.Count(r => r == RedeemResult.Ok).Should().Be(100);
        c!.Remaining.Should().Be(0);
    }

    // ---- Integration test API ----
    private static HttpClient CreateClient()
    {
        var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
            b.ConfigureTestServices(s => s.AddSingleton<TimeProvider>(new FakeTimeProvider(Now))));
        return factory.CreateClient();
    }

    [Fact]
    public async Task Create_then_redeem_until_exhausted()
    {
        var client = CreateClient();
        var create = await client.PostAsJsonAsync("/coupons",
            new { code = "Tet2027", percent = 15, maxUses = 1, expiresAt = Now.AddDays(10) });
        create.StatusCode.Should().Be(HttpStatusCode.Created);

        var first = await client.PostAsync("/coupons/TET2027/redeem", null);   // khác hoa thường vẫn tìm thấy
        var second = await client.PostAsync("/coupons/tet2027/redeem", null);

        first.StatusCode.Should().Be(HttpStatusCode.OK);
        second.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Duplicate_code_returns_409()
    {
        var client = CreateClient();
        var body = new { code = "DUP1", percent = 10, maxUses = 1, expiresAt = Now.AddDays(1) };

        await client.PostAsJsonAsync("/coupons", body);
        var again = await client.PostAsJsonAsync("/coupons", body);   // gửi lại đúng code cũ

        again.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Unknown_coupon_returns_404()
    {
        var res = await CreateClient().PostAsync("/coupons/NOPE/redeem", null);
        res.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }
}
```

Kết quả mong đợi: `dotnet test` → 8 test pass (4 case Theory + 4 Fact), test đồng thời luôn đúng 100 lượt.

::: tip Khi interviewer hỏi "lên production thì sao?"
In-memory không chạy được khi có nhiều instance. Với SQL: bảng `Coupons` có unique index trên `Code` (collation không phân biệt hoa thường), redeem bằng một câu **update có điều kiện** nguyên tử:
`UPDATE Coupons SET Used = Used + 1 WHERE Code = @code AND Used < MaxUses AND ExpiresAt > @now` — số dòng bị ảnh hưởng = 0 nghĩa là hết lượt/hết hạn. Thêm idempotency key theo đơn hàng để một đơn không redeem hai lần khi client retry.
:::

### 2.6. Phiếu tự chấm live coding

| Tiêu chí | Đạt? |
|---|---|
| Hỏi làm rõ trước khi code | ☐ |
| Nói ra suy nghĩ trong suốt buổi | ☐ |
| Code chạy được trong 45 phút | ☐ |
| Rule nghiệp vụ nằm ở domain, không rải ở endpoint | ☐ |
| Có test cho case chính + case biên + đồng thời | ☐ |
| Status code đúng (201/404/409/400) | ☐ |
| Tự nêu hạn chế và hướng production | ☐ |

## 3. Ôn lại phần yếu

Dùng cùng quy trình của Ngày 2 (lấy 3 câu điểm thấp nhất → đọc lại bài tuần 3–4 → viết dàn ý 4 bước → nói lại có ghi âm). Bổ sung cho phần live coding:

1. **Làm lại bài coupon** từ đầu không nhìn lời giải, bấm giờ 35 phút. Lần hai thường nhanh hơn 30–40% — nếu không, điểm nghẽn nằm ở thao tác (tạo project, cú pháp test), hãy luyện riêng.
2. **Chuẩn bị "bộ khung" sẵn trong đầu**: lệnh tạo solution, project test, package hay dùng:

```bash
dotnet new sln -n CouponApi
dotnet new web -n CouponApi -o src/CouponApi
dotnet new xunit -n CouponApi.Tests -o tests/CouponApi.Tests
dotnet sln add src/CouponApi tests/CouponApi.Tests
dotnet add tests/CouponApi.Tests reference src/CouponApi
dotnet add tests/CouponApi.Tests package Microsoft.AspNetCore.Mvc.Testing
dotnet add tests/CouponApi.Tests package FluentAssertions
dotnet add tests/CouponApi.Tests package Microsoft.Extensions.TimeProvider.Testing
dotnet test
```

3. Các đề live coding tương tự để luyện thêm: URL shortener (tạo/redirect/đếm lượt), API giỏ hàng (thêm/xoá/tính tổng có khuyến mãi), rate limiter in-memory theo user, API đặt chỗ ngồi không bán trùng.

## Tự kiểm tra

<details class="qa"><summary>Trong live coding, vì sao nên hỏi làm rõ trước khi viết code?</summary>

Đề cố tình mơ hồ để xem bạn có làm rõ yêu cầu không (giống công việc thật). Hỏi đúng chỗ (hoa thường, đồng thời, lưu trữ, idempotency) cho thấy tư duy Senior và tránh viết sai hướng mất thời gian.

</details>

<details class="qa"><summary>Làm sao đảm bảo redeem coupon không vượt số lượt khi nhiều request đồng thời?</summary>

Trong bộ nhớ: thao tác nguyên tử (`Interlocked.CompareExchange` hoặc `lock`). Với DB: update có điều kiện nguyên tử `WHERE Used < MaxUses` và kiểm số dòng ảnh hưởng, hoặc optimistic concurrency với rowversion. Không làm kiểu "đọc → kiểm → ghi" tách rời vì có race condition.

</details>

<details class="qa"><summary>Tại sao inject <code>TimeProvider</code> thay vì gọi DateTimeOffset.UtcNow?</summary>

Để test được logic hết hạn một cách tất định: test thay bằng `FakeTimeProvider` đặt giờ cố định hoặc tua thời gian, không phụ thuộc đồng hồ máy chạy CI.

</details>

<details class="qa"><summary>Câu hỏi "bạn sẽ đánh index thế nào cho query này?" — trả lời theo trình tự nào?</summary>

Xem điều kiện lọc bằng (equality) → cột lọc phạm vi/sắp xếp → cột trả về. Đề xuất index ghép theo thứ tự đó, `INCLUDE` cột trả về để bao phủ, kiểm execution plan thực tế, cân nhắc chi phí ghi và index trùng lặp.

</details>

<details class="qa"><summary>Bị kẹt giữa buổi live coding thì làm gì?</summary>

Nói ra đang kẹt ở đâu và các hướng đang cân nhắc; chọn giải pháp đơn giản hơn để có thứ chạy được (đánh dấu TODO), quay lại sau nếu còn thời gian. Interviewer thường gợi ý khi thấy bạn suy nghĩ rõ ràng — im lặng mới là điểm trừ.

</details>

## Nhớ nhanh

- Dữ liệu: clustered vs non-clustered, covering index, isolation/RCSI, optimistic concurrency, N+1, cache-aside & stampede, keyset pagination.
- Kiến trúc: phụ thuộc hướng vào trong, aggregate nhỏ + sửa 1 aggregate/transaction, CQRS không bắt buộc 2 DB, ADR.
- Live coding: hỏi làm rõ → thiết kế → domain + test → endpoint → test tích hợp → nêu hạn chế.
- Nói ra suy nghĩ liên tục; chạy được trước, đẹp sau.
- Đồng thời: thao tác nguyên tử (Interlocked / update có điều kiện), không đọc-kiểm-ghi rời.
- Thời gian qua `TimeProvider`, test bằng `FakeTimeProvider`.
- Luyện lại bài đã làm để tăng tốc thao tác; thuộc lòng lệnh dựng solution + test.

[← Về Tuần 8](/weeks/week-8)
