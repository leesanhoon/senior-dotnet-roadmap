# Tuần 7 · Ngày 3 – Docker

::: info Hôm nay học gì
Container là đơn vị triển khai chuẩn của backend hiện đại: "build một lần, chạy mọi nơi". Senior phải viết được Dockerfile nhỏ, an toàn, build nhanh nhờ cache; biết `dotnet publish` tự tạo image không cần Dockerfile; và dựng môi trường dev bằng một lệnh `docker compose up`. Thời lượng: ~80 phút.
:::

## Checklist hôm nay

<Task id="w7-7">Dockerfile multi-stage cho ASP.NET Core, image chiseled/non-root</Task>

<Task id="w7-8"><code>dotnet publish</code> tạo container không cần Dockerfile</Task>

<Task id="w7-9">docker compose cho môi trường dev (API + DB + Redis + RabbitMQ)</Task>

## 1. Dockerfile multi-stage, image chiseled/non-root

### 1.1. Container là gì (nhắc nhanh nhưng đúng)

**Image** là gói chỉ-đọc gồm nhiều **layer** (lớp file system xếp chồng) + metadata (lệnh chạy, biến môi trường, user). **Container** là một tiến trình chạy từ image, được Linux kernel cô lập bằng **namespace** (thấy riêng process, network, file system) và giới hạn tài nguyên bằng **cgroup** (CPU, RAM). Khác VM: container **dùng chung kernel** với host, nên khởi động trong mili-giây và nhẹ hơn nhiều.

Mỗi lệnh `RUN`, `COPY`, `ADD` trong Dockerfile tạo một layer. Docker **cache** layer: nếu lệnh và input không đổi, dùng lại layer cũ. Khi một layer đổi, **mọi layer sau nó phải build lại** — đây là chìa khoá để tối ưu thứ tự lệnh.

### 1.2. Vì sao multi-stage?

Image SDK .NET (~800 MB) chứa compiler, NuGet, MSBuild — cần để build nhưng **không cần** để chạy. Image runtime `aspnet` chỉ ~220 MB, bản chiseled ~110 MB. Multi-stage cho phép build ở stage dùng SDK, rồi chỉ copy kết quả publish sang stage runtime nhỏ.

```
 Stage "build" (sdk:9.0)                 Stage "final" (aspnet:9.0-noble-chiseled)
 ┌──────────────────────────┐            ┌──────────────────────────┐
 │ restore → build → publish│──/app────> │ chỉ có runtime + /app    │  → image cuối
 │ (compiler, nuget cache)  │            │ không shell, non-root    │
 └──────────────────────────┘            └──────────────────────────┘
        bị bỏ đi
```

### 1.3. Dockerfile hoàn chỉnh cho capstone

```dockerfile
# syntax=docker/dockerfile:1

# ---------- Stage 1: build ----------
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
ARG BUILD_CONFIGURATION=Release
WORKDIR /src

# 1) Chỉ copy file project trước → layer restore được cache
#    khi chỉ sửa code .cs mà không đổi package
COPY Directory.Build.props Directory.Packages.props* ./
COPY src/Ordering.Api/Ordering.Api.csproj src/Ordering.Api/
COPY src/Ordering.Application/Ordering.Application.csproj src/Ordering.Application/
COPY src/Ordering.Domain/Ordering.Domain.csproj src/Ordering.Domain/
COPY src/Ordering.Infrastructure/Ordering.Infrastructure.csproj src/Ordering.Infrastructure/
RUN --mount=type=cache,id=nuget,target=/root/.nuget/packages \
    dotnet restore src/Ordering.Api/Ordering.Api.csproj

# 2) Copy toàn bộ source rồi publish
COPY . .
RUN --mount=type=cache,id=nuget,target=/root/.nuget/packages \
    dotnet publish src/Ordering.Api/Ordering.Api.csproj \
      -c $BUILD_CONFIGURATION -o /app/publish --no-restore /p:UseAppHost=false

# ---------- Stage 2: runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:9.0-noble-chiseled AS final
WORKDIR /app
# Từ .NET 8, ASP.NET Core trong image mặc định lắng nghe port 8080 (không phải 80)
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=build /app/publish .
# Image chiseled đã có user "app" (UID 1654); khai báo rõ để chắc chắn non-root
USER $APP_UID
ENTRYPOINT ["dotnet", "Ordering.Api.dll"]
```

Kèm `.dockerignore` (quan trọng không kém Dockerfile — tránh đưa `bin/obj`, `.git`, secret vào build context):

```text
**/bin
**/obj
**/.vs
**/.vscode
**/*.user
.git
.github
**/node_modules
**/appsettings.Development.json
**/*.env
tests/
docs/
```

Build và chạy:

```bash
docker build -t ordering-api:dev .
docker run --rm -p 8080:8080 -e ASPNETCORE_ENVIRONMENT=Development ordering-api:dev
curl http://localhost:8080/health/live     # mong đợi: 200 Healthy
docker images ordering-api                  # mong đợi: ~120–150 MB với chiseled
```

### 1.4. Chiseled là gì? Non-root để làm gì?

**Chiseled image** (Ubuntu "chiseled", tag `-noble-chiseled`) là image Ubuntu được "đục" chỉ còn đúng các file cần để chạy .NET: **không shell, không package manager (apt), không curl**, chạy sẵn với user non-root.

| Base image | Kích thước (xấp xỉ) | Shell | Ghi chú |
|---|---|---|---|
| `aspnet:9.0` (Debian) | ~220 MB | Có | Dễ debug, bề mặt tấn công lớn |
| `aspnet:9.0-alpine` | ~110 MB | Có (sh) | musl libc, cẩn thận ICU/culture |
| `aspnet:9.0-noble-chiseled` | ~110 MB | Không | Ít CVE, non-root sẵn |
| `runtime-deps:9.0-noble-chiseled` | ~20 MB | Không | Cho app self-contained/AOT |

Lợi ích bảo mật:
- **Ít package = ít CVE**: máy quét (Trivy) báo ít lỗ hổng hơn hẳn.
- **Không shell**: kẻ tấn công RCE được vào app cũng khó "đi tiếp" (không `sh`, không `curl` để tải mã độc).
- **Non-root**: nếu thoát được container, tiến trình không có quyền root trên host; Kubernetes có thể ép `runAsNonRoot: true`.

::: warning Bẫy hay gặp
- **Globalization**: chiseled mặc định không có ICU → nếu app cần culture (định dạng tiền `vi-VN`), dùng tag `-noble-chiseled-extra` hoặc bật `InvariantGlobalization` nếu không cần.
- **Healthcheck bằng curl** trong Dockerfile không chạy được vì không có curl → để Kubernetes probe gọi HTTP từ ngoài.
- **Debug**: không `docker exec sh` được → dùng `kubectl debug` với ephemeral container, hoặc image debug riêng.
- **Port 8080**: từ .NET 8 image mặc định port 8080 vì user non-root không bind được port < 1024. Ai vẫn map `-p 80:80` sẽ không truy cập được.
:::

### 1.5. Checklist tối ưu image

1. Multi-stage, runtime image nhỏ (chiseled/alpine).
2. Copy `.csproj` + restore trước → cache layer restore.
3. `.dockerignore` đầy đủ.
4. Non-root, không secret trong image (secret đến từ env/volume lúc chạy).
5. Tag bất biến theo commit SHA (`ordering-api:3f2a91c`), không chỉ `latest`.
6. Quét image (Trivy/Grype) trong CI.
7. Cân nhắc `PublishTrimmed`/Native AOT cho service nhỏ (đánh đổi: reflection, EF Core hạn chế).

## 2. `dotnet publish` tạo container không cần Dockerfile

### 2.1. Cơ chế

Từ .NET 7 (hoàn thiện ở .NET 8), SDK có sẵn khả năng build **OCI image** trực tiếp: `dotnet publish` biên dịch, rồi tự ghép output vào base image phù hợp và ghi ra Docker daemon hoặc đẩy thẳng lên registry — **không cần Docker để build** khi push thẳng registry, không cần Dockerfile.

SDK tự chọn base image theo dự án: web app → `aspnet`, console → `runtime`, self-contained/AOT → `runtime-deps`. Mặc định chạy non-root và port 8080.

### 2.2. Thực hành

```bash
# Build image vào Docker daemon local
dotnet publish src/Ordering.Api -c Release /t:PublishContainer

# Chạy
docker run --rm -p 8080:8080 ordering-api:latest
```

Cấu hình bằng MSBuild property trong `.csproj`:

```xml
<PropertyGroup>
  <ContainerRepository>hoon/ordering-api</ContainerRepository>
  <ContainerImageTags>1.0.0;latest</ContainerImageTags>
  <!-- Chọn base chiseled -->
  <ContainerFamily>noble-chiseled</ContainerFamily>
  <!-- Hoặc chỉ định đầy đủ: <ContainerBaseImage>mcr.microsoft.com/dotnet/aspnet:9.0-noble-chiseled</ContainerBaseImage> -->
  <ContainerUser>app</ContainerUser>
</PropertyGroup>

<ItemGroup>
  <ContainerPort Include="8080" Type="tcp" />
  <ContainerEnvironmentVariable Include="DOTNET_gcServer" Value="1" />
  <ContainerLabel Include="org.opencontainers.image.source" Value="https://github.com/hoon/ordering" />
</ItemGroup>
```

Đẩy thẳng lên registry trong CI (không cần Docker daemon, xác thực qua `docker login` hoặc biến môi trường):

```bash
dotnet publish src/Ordering.Api -c Release /t:PublishContainer \
  -p ContainerRegistry=ghcr.io \
  -p ContainerRepository=hoon/ordering-api \
  -p ContainerImageTags=${GITHUB_SHA}
```

Hoặc xuất ra file tar để quét trước khi đẩy: `-p ContainerArchiveOutputPath=./out/image.tar.gz`.

### 2.3. Khi nào dùng cái nào?

| Tiêu chí | Dockerfile | `dotnet publish` container |
|---|---|---|
| Cần cài thêm gói OS | Được (`RUN apt-get`) | Không (chỉ đổi base image) |
| Repo nhiều ngôn ngữ | Thống nhất 1 cách | Chỉ cho .NET |
| Đơn giản, ít bảo trì | Phải tự giữ best practice | Microsoft lo mặc định tốt |
| Build không có Docker | Cần BuildKit/Kaniko | Được (push thẳng registry) |

Câu trả lời Senior: "Service .NET thuần, không cần gói OS → tôi dùng `PublishContainer` vì ít thứ phải bảo trì và mặc định đã non-root. Khi cần tool hệ thống (vd: `libgdiplus`, font cho xuất PDF) hoặc tổ chức chuẩn hoá Dockerfile → viết Dockerfile multi-stage."

## 3. docker compose cho môi trường dev (API + DB + Redis + RabbitMQ)

### 3.1. Mục tiêu

Người mới clone repo chạy **một lệnh** là có toàn bộ hệ thống: `docker compose up -d`. Compose mô tả nhiều service, network nội bộ (service gọi nhau bằng **tên service** như hostname), volume giữ dữ liệu, và thứ tự khởi động có điều kiện health.

### 3.2. `compose.yaml` hoàn chỉnh

```yaml
name: ordering

services:
  api:
    build:
      context: .
      dockerfile: src/Ordering.Api/Dockerfile
    ports:
      - "8080:8080"
    environment:
      ASPNETCORE_ENVIRONMENT: Development
      # Tên service (sqlserver, redis, rabbitmq) chính là hostname trong network của compose
      ConnectionStrings__Orders: "Server=sqlserver,1433;Database=Orders;User Id=sa;Password=${SA_PASSWORD};TrustServerCertificate=True"
      ConnectionStrings__Redis: "redis:6379"
      ConnectionStrings__RabbitMq: "amqp://guest:guest@rabbitmq:5672"
      OTEL_EXPORTER_OTLP_ENDPOINT: "http://jaeger:4317"
    depends_on:
      sqlserver:
        condition: service_healthy   # chờ DB thật sự sẵn sàng, không chỉ "đã start"
      redis:
        condition: service_healthy
      rabbitmq:
        condition: service_healthy

  sqlserver:
    image: mcr.microsoft.com/mssql/server:2022-latest
    environment:
      ACCEPT_EULA: "Y"
      MSSQL_SA_PASSWORD: "${SA_PASSWORD}"
    ports:
      - "1433:1433"
    volumes:
      - sqldata:/var/opt/mssql
    healthcheck:
      test: ["CMD-SHELL", "/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P \"$${MSSQL_SA_PASSWORD}\" -C -Q 'SELECT 1' || exit 1"]
      interval: 10s
      timeout: 5s
      retries: 10
      start_period: 20s

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 5

  rabbitmq:
    image: rabbitmq:3-management-alpine
    ports:
      - "5672:5672"     # AMQP
      - "15672:15672"   # UI quản trị: http://localhost:15672 (guest/guest)
    volumes:
      - rabbitdata:/var/lib/rabbitmq
    healthcheck:
      test: ["CMD", "rabbitmq-diagnostics", "-q", "ping"]
      interval: 10s
      retries: 5

  jaeger:
    image: jaegertracing/all-in-one:latest
    ports:
      - "16686:16686"   # UI xem trace
      - "4317:4317"     # OTLP gRPC

volumes:
  sqldata:
  rabbitdata:
```

File `.env` cạnh `compose.yaml` (đưa vào `.gitignore`, commit bản `.env.example`):

```bash
SA_PASSWORD=Dev_Passw0rd!2026
```

Giải thích các điểm quan trọng:
- `ConnectionStrings__Orders`: dấu `__` (2 gạch dưới) trong biến môi trường được ASP.NET Core map thành `:` → `ConnectionStrings:Orders`.
- `depends_on` + `condition: service_healthy`: không có điều kiện thì compose chỉ chờ container **start**, trong khi SQL Server cần 10–20 giây mới nhận kết nối → API crash khi migrate.
- `$$` trong healthcheck: thoát ký tự `$` để compose không tự thay biến, shell trong container sẽ thay.
- Volume có tên (`sqldata`) giữ dữ liệu khi `docker compose down`; muốn xoá sạch: `docker compose down -v`.

### 3.3. Lệnh dùng hằng ngày

```bash
docker compose up -d                 # dựng toàn bộ chạy nền
docker compose up -d --build api     # build lại riêng API sau khi sửa code
docker compose ps                    # xem trạng thái + health
docker compose logs -f api           # theo dõi log API
docker compose exec redis redis-cli  # mở CLI trong container redis
docker compose down                  # dừng, giữ volume
docker compose down -v               # dừng và xoá dữ liệu
```

Kết quả mong đợi sau `up -d`: `docker compose ps` hiện cả 5 service `running (healthy)`; `curl localhost:8080/health/ready` trả 200; mở `localhost:15672` thấy exchange của MassTransit; `localhost:16686` thấy trace của request vừa gọi.

::: tip Mẹo dev
Thường chỉ chạy hạ tầng bằng compose (`docker compose up -d sqlserver redis rabbitmq jaeger`) còn API chạy bằng `dotnet watch` trên máy để debug/hot reload. Khi đó connection string dùng `localhost` thay vì tên service. .NET Aspire là lựa chọn khác cho dev orchestration, nhưng compose vẫn là kiến thức nền bắt buộc.
:::

::: danger Đừng mang compose dev lên production
Compose ở đây dùng mật khẩu đơn giản, `sa`, guest/guest, không TLS, không giới hạn tài nguyên. Production dùng Kubernetes/dịch vụ managed (Azure SQL, Azure Cache for Redis) và secret từ Key Vault.
:::

## Tự kiểm tra

<details class="qa"><summary>Vì sao copy file <code>.csproj</code> và restore trước khi copy toàn bộ source?</summary>

Mỗi lệnh tạo một layer được cache; layer đổi thì mọi layer sau build lại. Code `.cs` đổi thường xuyên còn danh sách package ít đổi. Copy `.csproj` + `dotnet restore` trước → khi chỉ sửa code, layer restore (tải NuGet, tốn nhiều thời gian nhất) được dùng lại từ cache.

</details>

<details class="qa"><summary>Chiseled image là gì, lợi ích và bất tiện?</summary>

Image Ubuntu tối giản chỉ chứa file cần cho .NET runtime: không shell, không package manager, chạy non-root sẵn. Lợi: nhỏ, ít CVE, giảm bề mặt tấn công. Bất tiện: không `exec sh` để debug (dùng `kubectl debug`), không có ICU (dùng biến thể `-extra`), không cài thêm gói được, healthcheck kiểu curl trong container không chạy.

</details>

<details class="qa"><summary>Vì sao container .NET 8+ lắng nghe port 8080 thay vì 80?</summary>

Image mặc định chạy user non-root; trên Linux, user thường không bind được port dưới 1024. Microsoft đổi mặc định sang 8080 (biến `ASPNETCORE_HTTP_PORTS`). Khi nâng cấp từ .NET 7 phải cập nhật mapping port, Service/Ingress và probe trên Kubernetes.

</details>

<details class="qa"><summary><code>depends_on</code> trong compose có đảm bảo DB sẵn sàng không?</summary>

Mặc định không — chỉ đảm bảo thứ tự **khởi động container**. Phải khai báo `healthcheck` cho DB và `depends_on: condition: service_healthy` cho API. Dù vậy app vẫn nên có retry khi kết nối (EF Core `EnableRetryOnFailure`, Polly) vì trong production không có `depends_on`.

</details>

<details class="qa"><summary>Khi nào dùng <code>dotnet publish /t:PublishContainer</code> thay cho Dockerfile?</summary>

Khi service .NET không cần cài gói OS thêm: ít file để bảo trì, mặc định tốt (non-root, port 8080, base image đúng), build/push được mà không cần Docker daemon. Dùng Dockerfile khi cần `RUN apt-get` (font, native lib), cần kiểm soát chi tiết từng layer, hoặc tổ chức chuẩn hoá Dockerfile cho mọi ngôn ngữ.

</details>

<details class="qa"><summary>Secret (connection string, API key) nên đưa vào container thế nào?</summary>

Không bao giờ `COPY` hay `ENV` secret trong Dockerfile — nó nằm vĩnh viễn trong layer, ai pull image cũng đọc được (kể cả khi lệnh sau xoá). Truyền lúc chạy: biến môi trường từ Kubernetes Secret, file mount, hoặc app đọc trực tiếp Key Vault bằng managed identity. Secret cần lúc build (NuGet feed riêng) dùng `RUN --mount=type=secret`.

</details>

## Nhớ nhanh

- Multi-stage: SDK để build, `aspnet` (chiseled) để chạy → image nhỏ, ít CVE.
- Copy `.csproj` + restore trước để tận dụng cache; luôn có `.dockerignore`.
- Chiseled: không shell, không apt, non-root; cần ICU thì dùng `-extra`.
- .NET 8+: port mặc định 8080, user `app` (UID 1654).
- `dotnet publish /t:PublishContainer` tạo image không cần Dockerfile, cấu hình bằng `Container*` property.
- Compose: tên service là hostname; `depends_on` + `service_healthy`; biến `__` thành `:`.
- Không đưa secret vào image; tag image theo commit SHA; quét image trong CI.

[← Về Tuần 7](/weeks/week-7)
