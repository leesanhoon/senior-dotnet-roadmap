# Tuần 2 · Ngày 4 – Bảo mật

::: info Hôm nay học gì
Bảo mật API là phần mà Senior bị hỏi kỹ nhất vì sai một chỗ là lộ dữ liệu. Bài này đi từ nền tảng (authentication khác authorization ra sao), cơ chế JWT và refresh token, các luồng OAuth2/OpenID Connect quan trọng (Authorization Code + PKCE, Client Credentials), đến cách ASP.NET Core thực thi phân quyền bằng policy, requirement/handler và resource-based authorization. Thời lượng ước tính: 90 phút.
:::

## Checklist hôm nay

<Task id="w2-10">Authentication vs Authorization; JWT bearer, refresh token</Task>

<Task id="w2-11">OAuth2 / OpenID Connect flows (Authorization Code + PKCE, Client Credentials)</Task>

<Task id="w2-12">Policy-based authorization, requirement/handler, resource-based auth</Task>

## 1. Authentication vs Authorization; JWT bearer, refresh token

### 1.1. Hai khái niệm khác nhau

| | Authentication (AuthN) | Authorization (AuthZ) |
|---|---|---|
| Câu hỏi | Bạn là ai? | Bạn được làm gì? |
| Kết quả | `ClaimsPrincipal` (`HttpContext.User`) | Cho phép / từ chối |
| Thất bại | **401** Unauthorized | **403** Forbidden |
| Middleware | `UseAuthentication` | `UseAuthorization` |

Lưu ý tên gây nhầm: HTTP 401 "Unauthorized" thực ra nghĩa là **chưa xác thực**; 403 mới là "đã biết bạn là ai nhưng không có quyền".

Trong ASP.NET Core, danh tính được biểu diễn bằng **claims**: các cặp (loại, giá trị) như `sub=123`, `email=a@b.vn`, `role=Admin`. `ClaimsPrincipal` chứa một hoặc nhiều `ClaimsIdentity`. **Authentication scheme** (cookie, JWT bearer, OpenID Connect…) là handler biết cách đọc request và tạo ra principal.

### 1.2. JWT là gì

**JWT** (JSON Web Token, RFC 7519) là chuỗi gồm 3 phần base64url ngăn cách bởi dấu chấm: `header.payload.signature`.

```
eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9 . eyJzdWIiOiIxMjMiLCJyb2xlIjoiQWRtaW4iLCJleHAiOjE3...} . SflKxwRJSMeKKF2QT4fw...
        header                                   payload (claims)                                 signature
```

```json
// header
{ "alg": "RS256", "typ": "JWT", "kid": "key-2026-11" }
// payload
{
  "iss": "https://auth.example.com",   // ai phát hành
  "aud": "orders-api",                 // token dành cho API nào
  "sub": "123",                        // định danh user
  "exp": 1796000000,                   // hết hạn (Unix time)
  "iat": 1795999100,                   // thời điểm phát hành
  "role": "Admin",
  "scope": "orders.read orders.write"
}
```

Điểm mấu chốt:

- JWT được **ký**, không được **mã hoá** (trừ JWE). Ai cũng đọc được payload bằng base64 decode → **không** đặt dữ liệu nhạy cảm vào đó.
- Chữ ký đảm bảo **toàn vẹn**: sửa payload → chữ ký sai. `HS256` dùng một khoá bí mật chung (bên ký và bên kiểm phải cùng giữ); `RS256`/`ES256` dùng cặp khoá: Identity Provider ký bằng private key, API kiểm bằng public key (lấy từ endpoint JWKS) — chuẩn cho hệ thống nhiều service.
- **Stateless**: API kiểm token không cần gọi DB/IdP → nhanh, scale dễ. Đổi lại: **khó thu hồi** token trước hạn.

### 1.3. Cấu hình JWT bearer trong ASP.NET Core

```csharp
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        // Cách 1 (khuyên dùng): IdP chuẩn OIDC — tự tải metadata + public key (JWKS) và xoay khoá
        options.Authority = "https://auth.example.com";
        options.Audience = "orders-api";

        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,           // chống dùng token của API khác cho API này
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ClockSkew = TimeSpan.FromSeconds(30) // mặc định 5 phút — thường nên giảm
        };
        options.MapInboundClaims = false;      // giữ nguyên tên claim "sub", "role" thay vì URI dài của .NET
    });

builder.Services.AddAuthorization();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/me", (System.Security.Claims.ClaimsPrincipal user) => new
{
    id = user.FindFirst("sub")?.Value,
    roles = user.FindAll("role").Select(c => c.Value)
}).RequireAuthorization();
```

Client gửi token trong header: `Authorization: Bearer <access_token>`.

Tự phát hành token (khi app tự làm login — demo/nội bộ; production nên dùng IdP như Keycloak, Entra ID, Duende IdentityServer, Auth0):

```csharp
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;

static string IssueToken(string userId, string role, string signingKey)
{
    var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)); // ≥ 32 byte cho HS256
    var token = new JwtSecurityToken(
        issuer: "https://my-api",
        audience: "my-api-clients",
        claims: [new Claim("sub", userId), new Claim("role", role)],
        expires: DateTime.UtcNow.AddMinutes(15),                              // access token NGẮN
        signingCredentials: new SigningCredentials(key, SecurityAlgorithms.HmacSha256));
    return new JwtSecurityTokenHandler().WriteToken(token);
}
```

### 1.4. Refresh token

Access token nên sống **ngắn** (5–15 phút) để giới hạn thiệt hại nếu bị lộ. Nhưng bắt user đăng nhập lại mỗi 15 phút thì không chấp nhận được → **refresh token**: chuỗi ngẫu nhiên sống lâu (ngày/tuần), chỉ dùng để đổi lấy access token mới tại endpoint của IdP.

```
 1. Login ─────────────────────────▶ IdP trả: access_token (15') + refresh_token (7 ngày)
 2. Gọi API với access_token ──────▶ 200
 3. access_token hết hạn ──────────▶ API trả 401
 4. POST /token (refresh_token) ───▶ IdP trả access_token MỚI + refresh_token MỚI
                                     (refresh_token cũ bị vô hiệu — rotation)
```

Thực hành an toàn:

- **Lưu phía server** (DB/Redis) dạng **hash**, gắn user, thiết bị, hạn dùng → thu hồi được (logout, đổi mật khẩu, khoá tài khoản).
- **Rotation**: mỗi lần dùng cấp refresh token mới, vô hiệu cái cũ. **Reuse detection**: nếu một refresh token đã dùng rồi lại được gửi lên → có thể bị đánh cắp → thu hồi **cả chuỗi** token của phiên đó.
- Lưu trên client: web → cookie `HttpOnly; Secure; SameSite=Strict` (JavaScript không đọc được, chống XSS đánh cắp); không lưu trong `localStorage`. Mobile → secure storage của OS.
- Kiến trúc **BFF** (Backend-for-Frontend) cho SPA: token nằm hết ở server, trình duyệt chỉ giữ cookie phiên — hiện là khuyến nghị cho SPA.

Thu hồi access token trước hạn (đổi mật khẩu, khoá user): giữ access token ngắn + thu hồi refresh token; nếu cần tức thì: denylist theo `jti` trong Redis, hoặc dùng *reference token* (token ngẫu nhiên, API gọi introspection endpoint) — đánh đổi lại tính stateless.

## 2. OAuth2 / OpenID Connect flows

### 2.1. OAuth2 và OIDC khác nhau thế nào

- **OAuth 2.0** (RFC 6749) là framework **ủy quyền** (delegated authorization): cho phép một ứng dụng (client) truy cập tài nguyên thay mặt người dùng mà **không cần biết mật khẩu** người dùng. Kết quả là **access token**. OAuth2 không định nghĩa "người dùng là ai".
- **OpenID Connect (OIDC)** là lớp **xác thực** xây trên OAuth2: thêm **ID token** (một JWT mô tả người dùng: `sub`, `name`, `email`), endpoint `userinfo`, discovery (`/.well-known/openid-configuration`), scope `openid`.

Các vai trò trong OAuth2:

| Vai trò | Ví dụ |
|---|---|
| Resource Owner | Người dùng |
| Client | SPA, mobile app, backend |
| Authorization Server | Keycloak, Entra ID, Google |
| Resource Server | Orders API của bạn |

Quy tắc dùng token: **ID token cho client** (biết ai đăng nhập), **access token cho API** (gửi trong `Authorization: Bearer`). Không gửi ID token cho API làm access token.

### 2.2. Authorization Code + PKCE

Luồng chuẩn cho mọi ứng dụng có người dùng tương tác: web app, SPA, mobile. OAuth 2.1 bắt buộc PKCE cho mọi client; luồng Implicit và Password (ROPC) đã bị loại bỏ.

**PKCE** (Proof Key for Code Exchange, RFC 7636) giải quyết: SPA/mobile là *public client*, không giữ được client secret (mã nguồn nằm trên máy người dùng). Nếu kẻ xấu chặn được `code` (qua app độc đăng ký cùng custom URL scheme, log, lịch sử trình duyệt), họ có thể đổi lấy token. PKCE ràng buộc `code` với một bí mật chỉ client gốc biết.

```
 Client                         Browser                     Authorization Server
   │ 1. tạo code_verifier (ngẫu nhiên 43–128 ký tự)                 │
   │    code_challenge = BASE64URL(SHA256(code_verifier))           │
   │ 2. redirect ─────────────────▶ GET /authorize?                 │
   │      response_type=code&client_id=spa&redirect_uri=...         │
   │      &scope=openid profile orders.read&state=xyz               │
   │      &code_challenge=...&code_challenge_method=S256 ──────────▶│
   │                                 3. Người dùng đăng nhập + đồng ý│
   │ ◀──────────── 4. redirect_uri?code=abc&state=xyz ──────────────│
   │ 5. kiểm tra state (chống CSRF)                                 │
   │ 6. POST /token  code=abc + code_verifier ─────────────────────▶│
   │                                 7. SHA256(verifier) == challenge?│
   │ ◀────────── 8. access_token + id_token + refresh_token ────────│
```

Các tham số bảo mật: `state` chống CSRF trên redirect; `nonce` (OIDC) chống replay ID token; `redirect_uri` phải khớp chính xác với đăng ký.

Tạo PKCE trong C# (ví dụ client .NET MAUI/console):

```csharp
using System.Security.Cryptography;
using System.Text;

static (string Verifier, string Challenge) CreatePkce()
{
    byte[] bytes = RandomNumberGenerator.GetBytes(32);
    string verifier = Base64Url(bytes);                                   // giữ bí mật trong client
    string challenge = Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier))); // gửi đi
    return (verifier, challenge);
}
static string Base64Url(byte[] b) =>
    Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
```

ASP.NET Core web app (server-side, có cookie) dùng OIDC handler — PKCE bật mặc định:

```csharp
builder.Services.AddAuthentication(o =>
{
    o.DefaultScheme = "Cookies";               // sau đăng nhập, phiên lưu bằng cookie
    o.DefaultChallengeScheme = "oidc";         // chưa đăng nhập → chuyển sang IdP
})
.AddCookie("Cookies")
.AddOpenIdConnect("oidc", o =>
{
    o.Authority = "https://auth.example.com";
    o.ClientId = "web-portal";
    o.ClientSecret = builder.Configuration["Oidc:ClientSecret"]; // confidential client (server)
    o.ResponseType = "code";                   // Authorization Code
    o.UsePkce = true;                          // mặc định true
    o.Scope.Add("orders.read");
    o.SaveTokens = true;                       // lưu access/refresh token vào cookie phiên để gọi API
    o.MapInboundClaims = false;
});
```

### 2.3. Client Credentials

Luồng cho **machine-to-machine**: không có người dùng. Service A gọi Service B (job đồng bộ, microservice nội bộ). Client xác thực bằng `client_id` + `client_secret` (hoặc tốt hơn: chứng chỉ / private key JWT) và nhận access token đại diện cho **chính ứng dụng**.

```
 Billing Service ── POST /token ─────────────────────────▶ Authorization Server
                    grant_type=client_credentials
                    client_id=billing&client_secret=***
                    scope=orders.read
                 ◀─ access_token (không có refresh token) ─
 Billing Service ── GET /orders  Authorization: Bearer ──▶ Orders API
```

```csharp
// Lấy token client credentials (thực tế: cache token tới gần hết hạn, đừng xin mỗi request)
public sealed class ClientCredentialsTokenProvider(HttpClient http, IConfiguration cfg)
{
    private string? _token;
    private DateTime _expiresAt;
    private readonly SemaphoreSlim _lock = new(1, 1);

    public async Task<string> GetTokenAsync(CancellationToken ct)
    {
        if (_token is not null && DateTime.UtcNow < _expiresAt) return _token;
        await _lock.WaitAsync(ct);
        try
        {
            if (_token is not null && DateTime.UtcNow < _expiresAt) return _token;
            var response = await http.PostAsync("https://auth.example.com/connect/token",
                new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "client_credentials",
                    ["client_id"] = cfg["Auth:ClientId"]!,
                    ["client_secret"] = cfg["Auth:ClientSecret"]!,
                    ["scope"] = "orders.read"
                }), ct);
            response.EnsureSuccessStatusCode();
            var body = await response.Content.ReadFromJsonAsync<TokenResponse>(ct);
            _token = body!.access_token;
            _expiresAt = DateTime.UtcNow.AddSeconds(body.expires_in - 60); // làm mới trước 60s
            return _token;
        }
        finally { _lock.Release(); }
    }
    private sealed record TokenResponse(string access_token, int expires_in);
}
```

Thư viện như Duende.AccessTokenManagement làm sẵn việc cache + gắn token vào `HttpClient`.

| Luồng | Client | Có người dùng | Ghi chú |
|---|---|---|---|
| Authorization Code + PKCE | Web, SPA, mobile | Có | Mặc định cho mọi app có UI |
| Client Credentials | Backend service | Không | M2M, không refresh token |
| Device Code | TV, CLI | Có (trên máy khác) | Nhập mã trên điện thoại |
| Implicit / Password | – | – | Đã lỗi thời, không dùng |

## 3. Policy-based authorization, requirement/handler, resource-based auth

### 3.1. Từ role tới policy

Cách đơn giản nhất: `[Authorize(Roles = "Admin,Manager")]`. Nhưng logic quyền thật thường phức tạp hơn: "phải có claim `department=Finance` **và** tuổi tài khoản > 30 ngày", "có scope `orders.write`". Rải điều kiện trong code thì khó bảo trì. **Policy** đặt tên cho một tập điều kiện, đăng ký một lần, dùng nhiều nơi.

```csharp
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AdminOnly", p => p.RequireRole("Admin"))
    .AddPolicy("CanWriteOrders", p => p
        .RequireAuthenticatedUser()
        .RequireClaim("scope", "orders.write"))   // lưu ý: scope dạng chuỗi cách nhau bởi dấu cách cần tách claim
    .AddPolicy("FinanceStaff", p => p.RequireAssertion(ctx =>
        ctx.User.HasClaim("department", "Finance") || ctx.User.IsInRole("Admin")));

// Controller
[Authorize(Policy = "CanWriteOrders")]
[HttpPost] public IActionResult Create() => Ok();

// Minimal API
app.MapDelete("/orders/{id}", (int id) => Results.NoContent()).RequireAuthorization("AdminOnly");
```

Có thể đặt **fallback policy** để mọi endpoint mặc định yêu cầu đăng nhập (an toàn mặc định — "secure by default"), endpoint công khai thì đánh `[AllowAnonymous]`:

```csharp
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
```

### 3.2. Requirement và handler

Bên trong, policy là danh sách **requirement** (`IAuthorizationRequirement` — dữ liệu mô tả yêu cầu). Mỗi requirement được đánh giá bởi một hoặc nhiều **handler** (`AuthorizationHandler<TRequirement>` — logic kiểm tra, có thể inject service, gọi DB). Policy thành công khi **mọi** requirement đều được ít nhất một handler đánh dấu `Succeed`.

```csharp
using Microsoft.AspNetCore.Authorization;

// Requirement: chỉ chứa dữ liệu
public sealed class MinimumAccountAgeRequirement(int days) : IAuthorizationRequirement
{
    public int Days { get; } = days;
}

// Handler: chứa logic, được DI tạo
public sealed class MinimumAccountAgeHandler(TimeProvider clock)
    : AuthorizationHandler<MinimumAccountAgeRequirement>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, MinimumAccountAgeRequirement requirement)
    {
        var createdClaim = context.User.FindFirst("account_created")?.Value;
        if (DateTimeOffset.TryParse(createdClaim, out var created) &&
            clock.GetUtcNow() - created >= TimeSpan.FromDays(requirement.Days))
        {
            context.Succeed(requirement);   // đạt
        }
        // Không gọi gì = "không ý kiến" (handler khác có thể Succeed).
        // context.Fail() = phủ quyết, policy thất bại dù handler khác Succeed.
        return Task.CompletedTask;
    }
}

builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<IAuthorizationHandler, MinimumAccountAgeHandler>();
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("TrustedUser", p => p.AddRequirements(new MinimumAccountAgeRequirement(30)));
```

Một requirement có thể có nhiều handler (logic "HOẶC"): ví dụ requirement "được duyệt chi" có handler cho trưởng phòng và handler cho kế toán trưởng.

### 3.3. Resource-based authorization

`[Authorize(Policy=...)]` chạy **trước** khi action tải dữ liệu, nên không biết tài nguyên cụ thể. Nhưng nhiều quyền phụ thuộc vào **chính tài nguyên**: "chỉ chủ sở hữu tài liệu hoặc Admin được sửa". Đây là chỗ hay sinh lỗ hổng **IDOR** (Insecure Direct Object Reference — user A đổi `id` trên URL thành của user B và đọc/sửa được) — nằm trong OWASP API Top 1 (Broken Object Level Authorization).

Giải pháp: tải tài nguyên trước, rồi gọi `IAuthorizationService.AuthorizeAsync(user, resource, requirement)` một cách **chủ động**:

```csharp
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using System.Security.Claims;

public class Document { public int Id { get; set; } public string OwnerId { get; set; } = ""; public string Content { get; set; } = ""; }

// Các thao tác dùng requirement có sẵn
public static class DocumentOperations
{
    public static readonly OperationAuthorizationRequirement Read = new() { Name = nameof(Read) };
    public static readonly OperationAuthorizationRequirement Edit = new() { Name = nameof(Edit) };
}

// Handler nhận cả requirement và resource
public sealed class DocumentAuthorizationHandler
    : AuthorizationHandler<OperationAuthorizationRequirement, Document>
{
    protected override Task HandleRequirementAsync(AuthorizationHandlerContext context,
        OperationAuthorizationRequirement requirement, Document doc)
    {
        var userId = context.User.FindFirstValue("sub");
        bool isOwner = doc.OwnerId == userId;
        bool isAdmin = context.User.IsInRole("Admin");

        if (requirement.Name == nameof(DocumentOperations.Read) && (isOwner || isAdmin))
            context.Succeed(requirement);
        if (requirement.Name == nameof(DocumentOperations.Edit) && isOwner)   // Admin chỉ đọc
            context.Succeed(requirement);
        return Task.CompletedTask;
    }
}

builder.Services.AddSingleton<IAuthorizationHandler, DocumentAuthorizationHandler>();

app.MapPut("/documents/{id:int}", async (int id, UpdateDocRequest req, ClaimsPrincipal user,
    IAuthorizationService authz, AppDbContext db, CancellationToken ct) =>
{
    var doc = await db.Documents.FindAsync([id], ct);
    if (doc is null) return Results.NotFound();

    var result = await authz.AuthorizeAsync(user, doc, DocumentOperations.Edit);
    if (!result.Succeeded)
        return Results.Forbid();          // 403 (hoặc trả 404 để không lộ sự tồn tại tài nguyên)

    doc.Content = req.Content;
    await db.SaveChangesAsync(ct);
    return Results.NoContent();
}).RequireAuthorization();

public record UpdateDocRequest(string Content);
```

Với danh sách, cách hiệu quả hơn là **lọc ngay trong query** (`db.Documents.Where(d => d.OwnerId == userId)`) — không tải hết rồi kiểm từng cái. Hệ thống multi-tenant: dùng EF Core global query filter theo `TenantId`.

| Kiểu | Biết tài nguyên? | Dùng khi |
|---|---|---|
| Role | Không | Phân quyền thô |
| Policy + requirement | Không | Quyền theo claim/logic |
| Resource-based | Có | Quyền theo chủ sở hữu/trạng thái |

## Tự kiểm tra

<details class="qa"><summary>Authentication và Authorization khác nhau thế nào? 401 và 403?</summary>

Authentication xác định danh tính, tạo `ClaimsPrincipal`; thất bại → 401 (chưa xác thực, kèm `WWW-Authenticate`). Authorization quyết định danh tính đó có quyền làm gì; thất bại → 403. Middleware `UseAuthentication` phải đứng trước `UseAuthorization`.

</details>

<details class="qa"><summary>JWT có được mã hoá không? Ưu nhược điểm của JWT so với session?</summary>

JWT thường chỉ được ký (JWS), payload base64 ai cũng đọc được → không đặt dữ liệu nhạy cảm. Ưu: stateless, API kiểm token không cần gọi DB/IdP, dễ scale và dùng giữa nhiều service. Nhược: khó thu hồi trước hạn, token to hơn session id, đổi quyền không có hiệu lực ngay. Giảm nhược điểm: access token ngắn + refresh token có thu hồi, denylist `jti` khi cần.

</details>

<details class="qa"><summary>Thiết kế refresh token an toàn như thế nào?</summary>

Chuỗi ngẫu nhiên, lưu hash phía server gắn user/thiết bị/hạn; rotation mỗi lần dùng; phát hiện tái sử dụng → thu hồi cả chuỗi phiên; thu hồi khi logout/đổi mật khẩu; web lưu trong cookie `HttpOnly; Secure; SameSite`, không localStorage; SPA tốt nhất dùng BFF giữ token ở server.

</details>

<details class="qa"><summary>PKCE chống lại tấn công gì? Mô tả luồng.</summary>

Chống kẻ chặn được authorization code (public client không có secret) đổi lấy token. Client tạo `code_verifier` ngẫu nhiên, gửi `code_challenge = BASE64URL(SHA256(verifier))` khi gọi /authorize; khi đổi code ở /token phải gửi kèm verifier; server băm và so khớp. Kẻ chặn code không có verifier nên không đổi được. Kèm `state` chống CSRF, `nonce` chống replay ID token.

</details>

<details class="qa"><summary>Khi nào dùng Client Credentials? Có refresh token không?</summary>

Giao tiếp machine-to-machine không có người dùng: service gọi service, job nền. Client xác thực bằng client_id/secret hoặc chứng chỉ, nhận access token đại diện cho ứng dụng. Không có refresh token — hết hạn thì xin lại; nên cache token tới gần hết hạn.

</details>

<details class="qa"><summary>IDOR là gì? Resource-based authorization giải quyết thế nào?</summary>

Insecure Direct Object Reference: API chỉ kiểm tra "đã đăng nhập" mà không kiểm tra tài nguyên có thuộc user không → đổi id trên URL là đọc/sửa dữ liệu người khác. Resource-based: tải tài nguyên rồi gọi `IAuthorizationService.AuthorizeAsync(user, resource, requirement)` với handler kiểm tra chủ sở hữu/vai trò; với danh sách thì lọc theo user/tenant ngay trong query.

</details>

## Nhớ nhanh

- AuthN = bạn là ai (401); AuthZ = được làm gì (403). Authentication trước Authorization.
- JWT = header.payload.signature, ký chứ không mã hoá; kiểm issuer, audience, lifetime, chữ ký; RS256 + JWKS cho nhiều service.
- Access token ngắn (5–15'), refresh token dài có rotation, lưu hash server-side, cookie HttpOnly; SPA → BFF.
- OAuth2 = ủy quyền (access token); OIDC = xác thực (ID token). ID token cho client, access token cho API.
- Authorization Code + PKCE cho mọi app có người dùng; Client Credentials cho M2M; Implicit/Password đã lỗi thời.
- Policy = tên cho tập requirement; handler chứa logic, inject được service; fallback policy để secure by default.
- Resource-based auth (`IAuthorizationService.AuthorizeAsync`) chống IDOR; danh sách thì lọc trong query.

[← Về Tuần 2](/weeks/week-2)
