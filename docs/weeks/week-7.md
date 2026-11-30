# Tuần 7 – Testing, DevOps & Bảo mật

::: tip Mục tiêu tuần
Đưa code ra production một cách an toàn: kiểm thử đủ tầng, đóng gói container, CI/CD tự động và nắm các lỗi bảo mật phổ biến.
:::

## Lịch học & checklist

Mỗi ngày có một **bài học đầy đủ ngay trên web** — bấm "Vào học bài" của ngày đó. Tích vào từng việc khi xong (tích ở đây hay trong bài học đều được), tiến độ hiện ở trang [Tiến độ](/progress).

### Ngày 1 – Unit test

👉 [**Vào học bài Ngày 1**](/weeks/week-7-day-1)


<Task id="w7-1">xUnit, FluentAssertions/Shouldly, NSubstitute/Moq</Task>

<Task id="w7-2">Test pyramid, test gì & không test gì, AAA, đặt tên test</Task>

<Task id="w7-3">Test domain logic của aggregate <code>Order</code> trong capstone</Task>


### Ngày 2 – Integration test

👉 [**Vào học bài Ngày 2**](/weeks/week-7-day-2)


<Task id="w7-4"><code>WebApplicationFactory&lt;T&gt;</code>, thay thế service khi test</Task>

<Task id="w7-5">Testcontainers cho SQL Server/PostgreSQL/Redis/RabbitMQ</Task>

<Task id="w7-6">Respawn để reset DB giữa các test; contract test (Pact) ở mức khái niệm</Task>


### Ngày 3 – Docker

👉 [**Vào học bài Ngày 3**](/weeks/week-7-day-3)


<Task id="w7-7">Dockerfile multi-stage cho ASP.NET Core, image chiseled/non-root</Task>

<Task id="w7-8"><code>dotnet publish</code> tạo container không cần Dockerfile</Task>

<Task id="w7-9">docker compose cho môi trường dev (API + DB + Redis + RabbitMQ)</Task>


### Ngày 4 – Kubernetes cơ bản

👉 [**Vào học bài Ngày 4**](/weeks/week-7-day-4)


<Task id="w7-10">Pod, Deployment, Service, Ingress, ConfigMap, Secret</Task>

<Task id="w7-11">Liveness/readiness/startup probe, resource requests/limits, HPA</Task>

<Task id="w7-12">Rolling update, blue-green, canary</Task>


### Ngày 5 – CI/CD

👉 [**Vào học bài Ngày 5**](/weeks/week-7-day-5)


<Task id="w7-13">Pipeline: build → test → scan → publish image → deploy</Task>

<Task id="w7-14">GitHub Actions và Azure DevOps YAML pipeline</Task>

<Task id="w7-15">Quản lý secret: Key Vault, biến pipeline, OIDC thay cho secret lâu dài</Task>


### Ngày 6 – Bảo mật

👉 [**Vào học bài Ngày 6**](/weeks/week-7-day-6)


<Task id="w7-16">OWASP Top 10: injection, broken access control (IDOR), XSS, CSRF, SSRF</Task>

<Task id="w7-17">Lưu mật khẩu (hash + salt: PBKDF2/Argon2), Data Protection API</Task>

<Task id="w7-18">CORS, security headers, quét dependency (<code>dotnet list package --vulnerable</code>)</Task>


### Ngày 7 – Ôn tập

👉 [**Vào học bài Ngày 7**](/weeks/week-7-day-7)


<Task id="w7-19">Trả lời thành tiếng câu hỏi tuần 7</Task>

<Task id="w7-20">Ôn flashcard Testing/DevOps</Task>

<Task id="w7-21">Nhật ký tuần</Task>


## Kiến thức cốt lõi

### Integration test với WebApplicationFactory + Testcontainers
```csharp
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly MsSqlContainer _db = new MsSqlBuilder().Build();

    protected override void ConfigureWebHost(IWebHostBuilder builder) =>
        builder.ConfigureTestServices(s =>
        {
            s.RemoveAll<DbContextOptions<AppDbContext>>();
            s.AddDbContext<AppDbContext>(o => o.UseSqlServer(_db.GetConnectionString()));
        });

    public Task InitializeAsync() => _db.StartAsync();
    public new Task DisposeAsync() => _db.DisposeAsync().AsTask();
}

public class OrdersTests(ApiFactory f) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Create_order_returns_201()
    {
        var res = await f.CreateClient().PostAsJsonAsync("/v1/orders", new { customerId = 1 });
        res.StatusCode.Should().Be(HttpStatusCode.Created);
    }
}
```

### Dockerfile multi-stage
```dockerfile
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src
COPY . .
RUN dotnet publish src/Api -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:9.0-noble-chiseled
WORKDIR /app
COPY --from=build /app .
USER app
ENTRYPOINT ["dotnet", "Api.dll"]
```

### Probe trên Kubernetes
- **Liveness**: process còn sống không (không kiểm DB! nếu không DB chậm sẽ làm pod bị restart hàng loạt).
- **Readiness**: sẵn sàng nhận traffic chưa (có thể kiểm dependency).
- **Startup**: cho app khởi động chậm thời gian trước khi liveness bắt đầu.

### OWASP hay bị hỏi
- **Broken access control / IDOR**: `GET /orders/123` mà không kiểm order thuộc user hiện tại.
- **Injection**: luôn tham số hoá (EF Core/Dapper đã làm; cẩn thận `FromSqlRaw` + nối chuỗi).
- **SSRF**: API nhận URL rồi server đi tải → chặn IP nội bộ, whitelist domain.

## Câu hỏi phỏng vấn

Tự trả lời thành tiếng trước (1–2 phút/câu), rồi mới mở đáp án.

<details class="qa"><summary>Unit test và integration test khác nhau? Bạn phân bổ thế nào?</summary>

Unit test kiểm 1 đơn vị logic cô lập (nhanh, nhiều) — tập trung domain/business rule. Integration test kiểm nhiều thành phần thật cùng nhau (API + DB thật qua Testcontainers) — bắt lỗi mapping, SQL, cấu hình, middleware. Với API backend hiện đại, nhiều team ưu tiên integration test cho luồng chính ("testing trophy") vì mock DB dễ cho cảm giác an toàn giả.

</details>

<details class="qa"><summary>Khi nào nên mock, khi nào không?</summary>

Mock những gì **ngoài tầm kiểm soát** hoặc chậm/đắt: API bên thứ ba, email, thời gian (`TimeProvider`). Không nên mock DbContext/EF Core (hành vi khác DB thật) — dùng Testcontainers. Tránh mock quá nhiều khiến test bám vào chi tiết cài đặt, refactor là vỡ test.

</details>

<details class="qa"><summary>Liveness và readiness probe khác nhau thế nào? Lỗi hay gặp?</summary>

Liveness fail → Kubernetes **restart** container. Readiness fail → **rút pod khỏi Service** (không nhận traffic) nhưng không restart. Lỗi hay gặp: đặt kiểm DB vào liveness → DB chậm làm toàn bộ pod bị restart liên tục (cascading failure). Liveness nên rất nhẹ; dependency để ở readiness.

</details>

<details class="qa"><summary>Mô tả một pipeline CI/CD tốt cho service .NET.</summary>

CI (mỗi PR): restore → build → unit test → integration test (Testcontainers) → phân tích tĩnh/format → quét lỗ hổng dependency & secret → báo coverage. CD (merge main): build image 1 lần, gắn tag theo commit, đẩy lên registry → deploy dev → smoke test → staging → phê duyệt → production (rolling/canary) → giám sát và rollback tự động khi lỗi. Migration DB là bước riêng. Secret lấy từ Key Vault, xác thực cloud bằng OIDC.

</details>

<details class="qa"><summary>IDOR là gì và phòng chống thế nào trong ASP.NET Core?</summary>

Insecure Direct Object Reference: user đổi Id trên URL để truy cập dữ liệu người khác. Phòng: luôn kiểm quyền sở hữu ở server (resource-based authorization, `IAuthorizationService.AuthorizeAsync(user, resource, policy)`), lọc query theo `UserId/TenantId` (global query filter EF Core), không tin dữ liệu client gửi lên; Id khó đoán (GUID) chỉ là lớp phụ, không thay được kiểm quyền.

</details>

<details class="qa"><summary>Lưu mật khẩu người dùng như thế nào cho đúng?</summary>

Không bao giờ lưu plaintext hay mã hoá 2 chiều, không dùng MD5/SHA thuần. Dùng hàm hash chậm có salt: Argon2id, bcrypt, hoặc PBKDF2 với nhiều vòng (ASP.NET Core Identity `PasswordHasher` dùng PBKDF2). Kết hợp rate limit đăng nhập, khoá tạm, MFA. Tốt nhất dùng Identity provider có sẵn (Entra ID, Keycloak, Duende).

</details>

<details class="qa"><summary>Rolling update, blue-green và canary khác gì nhau?</summary>

Rolling: thay dần pod cũ bằng pod mới — không tốn tài nguyên thêm, nhưng 2 phiên bản cùng chạy một lúc (phải tương thích ngược). Blue-green: dựng đủ môi trường mới, chuyển toàn bộ traffic một lần — rollback tức thì, tốn gấp đôi tài nguyên. Canary: cho một phần nhỏ traffic (1–5%) vào bản mới, theo dõi metric rồi tăng dần — giảm rủi ro nhất, cần hạ tầng định tuyến & quan sát tốt.

</details>

<details class="qa"><summary>Tối ưu image Docker cho ASP.NET Core thế nào?</summary>

Multi-stage build (SDK chỉ ở stage build), base image runtime nhỏ (`aspnet` chiseled/alpine), chạy user non-root, copy `*.csproj` + restore trước để tận dụng layer cache, `.dockerignore`, cân nhắc trimming/AOT, không đưa secret vào image, quét image (Trivy), gắn tag bất biến theo commit.

</details>

## Bài thực hành

1. Viết unit test cho aggregate `Order` (≥ 10 case) và integration test cho API bằng `WebApplicationFactory` + Testcontainers.
2. Viết Dockerfile multi-stage + `compose.yaml` (API, DB, Redis, RabbitMQ, Jaeger).
3. Dựng **GitHub Actions**: build + test + build image + push GHCR khi merge `main`.
4. Rà soát capstone theo OWASP: thêm kiểm tra IDOR, security headers, `dotnet list package --vulnerable` trong CI.

## Đọc thêm (không bắt buộc)

Toàn bộ kiến thức cần thiết đã có trong các bài học từng ngày. Các link dưới chỉ dành cho khi bạn muốn đào sâu hơn.


- [Integration tests in ASP.NET Core](https://learn.microsoft.com/aspnet/core/test/integration-tests)
- [Testcontainers for .NET](https://dotnet.testcontainers.org/)
- [Containerize a .NET app](https://learn.microsoft.com/dotnet/core/docker/build-container)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/) · [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/)
