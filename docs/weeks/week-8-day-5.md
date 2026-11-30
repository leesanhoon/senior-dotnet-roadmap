# Tuần 8 · Ngày 5 – Hoàn thiện capstone

::: info Hôm nay học gì
Capstone "Order & Payment Platform" là bằng chứng cụ thể nhất cho năng lực của bạn — interviewer có thể mở repo trước buổi phỏng vấn, và bạn sẽ dùng nó để trả lời rất nhiều câu "bạn đã làm thế nào". Hôm nay đóng gói nó cho chỉn chu: README chuẩn, sơ đồ, ADR, CI xanh, bản demo chạy được, và một bài giới thiệu 3 phút. Thời lượng: ~120 phút.
:::

## Checklist hôm nay

<Task id="w8-13">README: kiến trúc, sơ đồ, quyết định (ADR), cách chạy</Task>

<Task id="w8-14">Đảm bảo CI xanh, có demo deploy</Task>

<Task id="w8-15">Chuẩn bị 3 phút giới thiệu dự án</Task>

## 1. README: kiến trúc, sơ đồ, ADR, cách chạy

### 1.1. README dành cho ai?

Người đọc README của bạn là **interviewer có 3–5 phút**. Họ muốn biết trong 30 giây đầu: dự án làm gì, kiến trúc ra sao, chạy thế nào, và bạn đã đưa ra quyết định gì. README không phải tài liệu đầy đủ — nó là "trang bìa" dẫn tới chi tiết (`docs/adr`, `docs/architecture.md`).

Lỗi hay gặp: README template mặc định; chỉ có lệnh chạy; liệt kê công nghệ mà không nói **vì sao**; sơ đồ quá chi tiết không đọc nổi; hướng dẫn chạy không chạy được trên máy sạch.

### 1.2. Mẫu README hoàn chỉnh

Thay số liệu bằng số bạn đo thật ở tuần 6–7.

````md
# Order & Payment Platform

Hệ thống đặt hàng – thanh toán mẫu viết bằng .NET 9, minh hoạ Clean Architecture, DDD,
Outbox + RabbitMQ, quan sát bằng OpenTelemetry và triển khai container.

[![CI](https://github.com/hoon/ordering/actions/workflows/ci-cd.yml/badge.svg)](…)
Demo: https://ordering-demo.example.com/swagger  ·  Trace: Jaeger (xem phần Demo)

## Tính năng
- Tạo đơn, thanh toán (cổng giả lập), huỷ đơn; JWT + phân quyền theo chủ đơn
- Sự kiện OrderPlaced/OrderPaid phát qua Outbox → RabbitMQ (MassTransit), consumer idempotent
- Cache Redis cho truy vấn sản phẩm, rate limiting, ProblemDetails, health check

## Kiến trúc

```
Client ─> Ordering.Api (Minimal API, JWT, rate limit)
              │ MediatR-style handlers
              v
        Ordering.Application ──> Ordering.Domain (Order aggregate, events)
              │
              v
        Ordering.Infrastructure ─┬─> SQL Server (EF Core, Outbox table)
                                 ├─> Redis (cache)
                                 └─> RabbitMQ ─> Notification consumer
        OpenTelemetry ─> Jaeger / Prometheus
```

| Project | Trách nhiệm | Phụ thuộc |
|---|---|---|
| Domain | Aggregate, value object, domain event | Không gì |
| Application | Use case, interface | Domain |
| Infrastructure | EF Core, Outbox, RabbitMQ, Redis | Application |
| Api | Endpoint, auth, middleware | Application, Infrastructure |

## Quyết định kiến trúc (ADR)
| # | Quyết định | Lý do chính |
|---|---|---|
| 0001 | Modular monolith + Clean Architecture | Team nhỏ, ranh giới rõ, tách sau được |
| 0002 | Outbox thay vì publish trực tiếp | Không mất event khi broker lỗi |
| 0003 | Optimistic concurrency (rowversion) cho Order | Xung đột hiếm, tránh khoá |
| 0004 | Testcontainers thay EF InMemory | Test với SQL thật |

## Chạy nhanh
Yêu cầu: Docker 24+, .NET 9 SDK (chỉ khi chạy test).

```bash
cp .env.example .env
docker compose up -d          # API + SQL Server + Redis + RabbitMQ + Jaeger
curl localhost:8080/health/ready
open http://localhost:8080/swagger   # API
open http://localhost:16686          # trace
```

## Test
```bash
dotnet test        # 45 unit test + 18 integration test (Testcontainers, cần Docker)
```

## Kết quả đo (k6, 4 vCPU, 8 GB)
| Kịch bản | Trước | Sau | Thay đổi |
|---|---|---|---|
| GET /products p95 | 180 ms | 22 ms | cache Redis + AsNoTracking |
| POST /orders throughput | 420 rps | 1.150 rps | bỏ sync-over-async, batch outbox |

## Đánh đổi & hạn chế
- Cổng thanh toán là giả lập; chưa xử lý hoàn tiền một phần
- Outbox relay polling 1s → độ trễ event tối đa ~1s
- Một DB cho mọi module; tách DB khi module cần scale độc lập

## Hướng phát triển
- Saga cho luồng thanh toán nhiều bước; tách Notification thành service riêng
````

### 1.3. Viết ADR

**ADR** (Architecture Decision Record) ghi **một** quyết định, ngắn (≤ 1 trang), đánh số, không sửa nội dung sau khi chấp nhận — nếu đổi ý thì viết ADR mới "thay thế ADR 0002". Mẫu `docs/adr/0002-transactional-outbox.md`:

```md
# 0002 – Dùng Transactional Outbox để phát sự kiện

- Trạng thái: Chấp nhận
- Ngày: 2026-11-10

## Bối cảnh
Khi đơn được thanh toán, cần lưu trạng thái vào SQL Server VÀ phát sự kiện OrderPaid
sang RabbitMQ. Hai hệ thống không chung transaction. Nếu commit DB xong mà publish lỗi,
sự kiện bị mất; nếu publish trước rồi commit lỗi, phát sự kiện "ma".

## Quyết định
Ghi sự kiện vào bảng OutboxMessages trong CÙNG transaction với thay đổi nghiệp vụ.
Một background relay đọc outbox và publish lên RabbitMQ, đánh dấu đã gửi.
Consumer xử lý idempotent theo MessageId (bảng InboxMessages).

## Phương án đã cân nhắc
1. Publish trực tiếp sau SaveChanges – đơn giản, nhưng mất sự kiện khi broker lỗi.
2. Distributed transaction (2PC) – RabbitMQ không hỗ trợ, phức tạp, chậm.
3. CDC (Debezium) đọc transaction log – mạnh nhưng thêm hạ tầng lớn cho quy mô hiện tại.

## Hệ quả
+ Không mất sự kiện; at-least-once delivery.
− Sự kiện có thể trùng → consumer bắt buộc idempotent.
− Độ trễ thêm tối đa bằng chu kỳ polling (1s). Bảng outbox cần dọn định kỳ.
```

Bốn ADR gợi ý cho capstone: (1) kiến trúc tổng thể, (2) outbox, (3) concurrency, (4) chiến lược test. Mỗi ADR là một câu trả lời "vì sao" bạn đã chuẩn bị sẵn cho phỏng vấn.

### 1.4. Chứng minh kiến trúc bằng test

README nói "Domain không phụ thuộc gì" — hãy để CI chứng minh điều đó bằng **architecture test** (package `NetArchTest.Rules`). Khi ai đó lỡ tham chiếu EF Core trong Domain, build đỏ ngay:

```csharp
using FluentAssertions;
using NetArchTest.Rules;
using Xunit;

public class ArchitectureTests
{
    private const string Domain = "Ordering.Domain";
    private const string Application = "Ordering.Application";
    private const string Infrastructure = "Ordering.Infrastructure";

    [Fact]
    public void Domain_does_not_depend_on_other_layers_or_EF()
    {
        var result = Types.InAssembly(typeof(Ordering.Domain.Order).Assembly)
            .ShouldNot()
            .HaveDependencyOnAny(Application, Infrastructure, "Microsoft.EntityFrameworkCore")
            .GetResult();

        // In ra tên type vi phạm để dễ sửa
        result.IsSuccessful.Should().BeTrue(string.Join(", ", result.FailingTypeNames ?? []));
    }

    [Fact]
    public void Application_does_not_depend_on_Infrastructure()
    {
        var result = Types.InAssembly(typeof(Ordering.Application.AssemblyMarker).Assembly)
            .ShouldNot().HaveDependencyOn(Infrastructure)
            .GetResult();

        result.IsSuccessful.Should().BeTrue();
    }
}
```

(`AssemblyMarker` là một class rỗng đặt trong project Application để tham chiếu assembly.) Nhắc tới test này khi phỏng vấn: nó cho thấy bạn biến quy tắc kiến trúc thành thứ được **kiểm tự động**, không chỉ là quy ước miệng.

### 1.5. Sơ đồ

- **Một** sơ đồ tổng thể (container/C4 level 2) trong README; chi tiết để ở `docs/`.
- Có thể vẽ ASCII (như trên) — luôn hiển thị đúng trên GitHub; hoặc ảnh PNG/SVG từ draw.io/Excalidraw lưu trong repo, kèm file nguồn để sửa được.
- Thêm một **sơ đồ luồng** cho tính năng quan trọng nhất (đặt hàng → thanh toán → sự kiện):

```
 Client      Api           Application        DB (Orders+Outbox)    Relay      RabbitMQ   Consumer
   │ POST /orders/{id}/pay │                    │                     │            │          │
   │──────────>│──Handle──>│ order.MarkPaid()   │                     │            │          │
   │           │           │──SaveChanges (1 tx: Orders + Outbox)──>  │            │          │
   │<──200─────│           │                    │                     │            │          │
   │           │           │                    │<──poll outbox───────│            │          │
   │           │           │                    │                     │──publish──>│──deliver>│
   │           │           │                    │<──mark sent─────────│            │   (idempotent)
```

## 2. CI xanh và demo deploy

### 2.1. Checklist "CI xanh"

- [ ] Workflow chạy trên PR và push `main` (mẫu ở bài Tuần 7 · Ngày 5)
- [ ] Build `-warnaserror`, `dotnet format --verify-no-changes`
- [ ] Unit + integration test xanh liên tục 5 lần chạy (không flaky)
- [ ] Quét package lỗ hổng, Trivy quét image
- [ ] Badge CI trong README
- [ ] Branch protection: `main` cần CI xanh

Kiểm tra flaky nhanh trên máy: chạy test lặp nhiều lần.

```bash
for i in 1 2 3 4 5; do dotnet test --no-build -c Release || { echo "Fail ở lần $i"; break; }; done
```

### 2.2. Demo deploy: chọn cách phù hợp

Mục tiêu: interviewer mở một link là thấy hệ thống chạy, không cần clone. Không cần Kubernetes thật cho demo.

| Cách | Chi phí | Phù hợp |
|---|---|---|
| Azure Container Apps | Có free tier, scale về 0 | Demo container + OIDC từ GitHub |
| VPS + docker compose | ~5 USD/tháng | Chạy đủ RabbitMQ, Redis, Jaeger |
| Render/Fly.io | Free tier giới hạn | API đơn giản |
| Video demo 2–3 phút | 0 | Dự phòng khi demo sập |

Cách đơn giản nhất cho capstone nhiều thành phần: **VPS + docker compose** (dùng lại `compose.yaml` Tuần 7 · Ngày 3), thêm reverse proxy có HTTPS.

Deploy tự động từ GitHub Actions lên VPS qua SSH (job thêm vào workflow sau `publish-image`):

```yaml
  deploy-demo:
    needs: publish-image
    runs-on: ubuntu-latest
    environment: demo
    steps:
      - name: Deploy qua SSH
        uses: appleboy/ssh-action@v1
        with:
          host: ${{ secrets.DEMO_HOST }}
          username: deploy
          key: ${{ secrets.DEMO_SSH_KEY }}       # khoá riêng chỉ có quyền user deploy
          script: |
            cd /opt/ordering
            export IMAGE_TAG=${{ needs.publish-image.outputs.tag }}
            docker compose pull api
            docker compose up -d api
            sleep 10
            curl --fail http://localhost:8080/health/ready
```

Trong `compose.yaml` trên server, service `api` dùng `image: ghcr.io/hoon/ordering-api:${IMAGE_TAG}` thay vì `build:`.

### 2.3. Chuẩn bị dữ liệu và kịch bản demo

- **Seed data**: vài sản phẩm, 2 user demo (thông tin đăng nhập ghi trong README, chỉ có quyền trên dữ liệu demo). Seed chạy khi môi trường là `Demo`, idempotent để chạy lại không nhân đôi dữ liệu:

```csharp
// Chạy sau khi migrate, chỉ ở môi trường Demo
public static class DemoSeeder
{
    public static async Task SeedAsync(OrderingDbContext db, CancellationToken ct = default)
    {
        if (await db.Products.AnyAsync(ct)) return;          // đã seed → bỏ qua (idempotent)

        db.Products.AddRange(
            new Product("Bàn phím cơ", 1_290_000m),
            new Product("Chuột không dây", 450_000m),
            new Product("Màn hình 27 inch", 5_990_000m));
        await db.SaveChangesAsync(ct);
    }
}

// Program.cs
if (app.Environment.IsEnvironment("Demo"))
{
    using var scope = app.Services.CreateScope();
    await DemoSeeder.SeedAsync(scope.ServiceProvider.GetRequiredService<OrderingDbContext>());
}
```

- **Kịch bản demo 2 phút** (luyện trước):
  1. Swagger: đăng nhập user A, tạo đơn → 201.
  2. Thanh toán → 200; mở Jaeger cho thấy một trace đi qua API → DB → RabbitMQ → consumer.
  3. Đăng nhập user B, đọc đơn của A → 404 (chống IDOR).
  4. Gọi liên tục → 429 (rate limit).
- Demo có thể sập đúng lúc phỏng vấn: luôn có **video ghi màn hình** dự phòng và ảnh chụp kết quả k6.
- Đặt lịch reset dữ liệu demo hằng ngày; đặt giới hạn tài nguyên để không bị lạm dụng.

## 3. Bài giới thiệu dự án 3 phút

### 3.1. Cấu trúc

| Thời gian | Nội dung |
|---|---|
| 0:00–0:20 | Vấn đề & mục tiêu |
| 0:20–1:00 | Kiến trúc tổng thể (chỉ vào sơ đồ) |
| 1:00–2:15 | 2 quyết định khó nhất + đánh đổi |
| 2:15–2:45 | Kết quả đo được |
| 2:45–3:00 | Sẽ làm khác gì / hướng tiếp |

### 3.2. Kịch bản mẫu (~420 từ, đọc to vừa 3 phút)

> "Dự án em muốn giới thiệu là Order & Payment Platform — một hệ thống đặt hàng và thanh toán em tự xây trong 8 tuần để luyện các kỹ năng của một backend Senior. Mục tiêu không phải nhiều tính năng, mà là làm đúng những phần khó: nhất quán dữ liệu giữa DB và message broker, chịu lỗi, đo lường được, và triển khai tự động.
>
> Về kiến trúc, em chọn modular monolith theo Clean Architecture trên .NET 9: Domain chứa aggregate Order với các quy tắc như không thanh toán đơn rỗng, không huỷ đơn đã trả; Application chứa use case; Infrastructure lo EF Core với SQL Server, Redis và RabbitMQ qua MassTransit. Toàn bộ chạy bằng một lệnh docker compose, có OpenTelemetry gửi trace sang Jaeger.
>
> Có hai quyết định em thấy đáng nói nhất. Thứ nhất là phát sự kiện OrderPaid. Nếu lưu DB rồi publish thẳng lên RabbitMQ, khi broker lỗi sự kiện sẽ mất. Em dùng transactional outbox: sự kiện được ghi vào bảng outbox trong cùng transaction, một relay đọc và publish. Đổi lại sự kiện có thể trùng, nên consumer phải idempotent — em lưu MessageId đã xử lý vào bảng inbox với unique constraint. Em đã ghi lại lựa chọn này và hai phương án bị loại trong ADR số 2.
>
> Thứ hai là chiến lược test. Ban đầu em dùng EF Core InMemory cho nhanh, nhưng nó không bắt được lỗi vi phạm unique index và lỗi concurrency. Em chuyển sang Testcontainers với SQL Server thật, dùng Respawn để reset dữ liệu giữa các test. CI chạy 63 test trong khoảng 3 phút.
>
> Về kết quả, em load test bằng k6: endpoint đọc sản phẩm từ p95 180 mili giây xuống 22 nhờ cache Redis và AsNoTracking; tạo đơn từ 420 lên khoảng 1.150 request mỗi giây sau khi bỏ một chỗ sync-over-async và gom batch cho outbox relay. Pipeline GitHub Actions build, test, quét lỗ hổng, đẩy image lên GHCR và tự deploy bản demo.
>
> Nếu làm lại, em sẽ cân nhắc dùng outbox có sẵn của MassTransit thay vì tự viết relay, và em muốn thêm saga cho luồng thanh toán nhiều bước. Anh chị muốn em đi sâu vào phần nào ạ?"

Câu kết **mời interviewer chọn hướng đào sâu** — bạn dẫn họ vào vùng bạn đã chuẩn bị kỹ.

### 3.3. Chuẩn bị cho các câu hỏi đào sâu

| Họ có thể hỏi | Bạn cần sẵn |
|---|---|
| Vì sao không microservices? | ADR 0001, tiêu chí khi nào tách |
| Relay chạy nhiều instance thì sao? | Khoá dòng `UPDLOCK, READPAST` hoặc một leader |
| Consumer idempotent làm thế nào? | Bảng inbox + unique MessageId, cùng transaction |
| Concurrency khi 2 request sửa 1 đơn? | rowversion, 409, retry phía client |
| Đo hiệu năng thế nào? | Kịch bản k6, môi trường, p95/p99, bottleneck tìm ra |
| Bảo mật? | JWT, kiểm chủ đơn, rate limit, quét dependency, secret |

Luyện: ghi âm 3 lần, mỗi lần ≤ 3 phút 15 giây; lần cuối nói không nhìn kịch bản, chỉ nhìn sơ đồ.

## Tự kiểm tra

<details class="qa"><summary>README tốt cho dự án portfolio cần những phần nào?</summary>

Mô tả ngắn + badge CI + link demo; tính năng; sơ đồ kiến trúc và bảng trách nhiệm project; bảng ADR (quyết định + lý do); cách chạy bằng một lệnh; cách chạy test; kết quả đo được; đánh đổi, hạn chế và hướng phát triển.

</details>

<details class="qa"><summary>ADR khác tài liệu thiết kế thông thường thế nào?</summary>

Ngắn, mỗi file một quyết định, có bối cảnh, phương án đã cân nhắc và hệ quả (cả tốt lẫn xấu), bất biến sau khi chấp nhận — thay đổi bằng ADR mới. Mục đích là lưu **lý do** để người sau hiểu, không phải mô tả toàn bộ hệ thống.

</details>

<details class="qa"><summary>Vì sao nên nói về hạn chế của dự án khi giới thiệu?</summary>

Cho thấy bạn hiểu đánh đổi và có tư duy phản biện — dấu hiệu Senior. Interviewer sẽ tự tìm ra hạn chế; bạn nói trước thì kiểm soát được câu chuyện và chứng minh đã cân nhắc.

</details>

<details class="qa"><summary>Demo bị lỗi ngay khi đang chia sẻ màn hình — xử lý thế nào?</summary>

Bình tĩnh nói rõ chuyện gì xảy ra, chuyển sang video/ảnh chụp dự phòng, và (nếu phù hợp) giải thích cách bạn sẽ chẩn đoán lỗi đó bằng log/trace — biến sự cố thành cơ hội thể hiện kỹ năng vận hành.

</details>

<details class="qa"><summary>Bài giới thiệu 3 phút nên kết thúc thế nào?</summary>

Bằng điều sẽ làm khác/hướng tiếp theo, rồi mời interviewer chọn phần muốn đi sâu — dẫn họ vào vùng bạn đã chuẩn bị (ADR, số liệu đo).

</details>

## Nhớ nhanh

- README là trang bìa cho người đọc 3 phút: làm gì, kiến trúc, vì sao, chạy thế nào, kết quả đo.
- ADR: một quyết định/file, bối cảnh – quyết định – phương án – hệ quả; đổi ý thì viết ADR mới.
- Một sơ đồ tổng thể + một sơ đồ luồng chính; ASCII hoặc ảnh có file nguồn.
- CI xanh ổn định (chạy lặp 5 lần), badge, branch protection.
- Demo: link chạy được + kịch bản 2 phút + video dự phòng.
- Giới thiệu 3 phút: vấn đề → kiến trúc → 2 quyết định khó + đánh đổi → số liệu → làm khác gì → mời đào sâu.

[← Về Tuần 8](/weeks/week-8)
