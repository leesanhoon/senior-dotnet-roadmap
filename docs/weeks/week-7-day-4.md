# Tuần 7 · Ngày 4 – Kubernetes cơ bản

::: info Hôm nay học gì
Kubernetes (K8s) là nền tảng điều phối container: tự đặt container lên máy, tự khởi động lại khi chết, tự scale, cập nhật phiên bản không downtime. Senior .NET không cần là chuyên gia vận hành cluster, nhưng phải viết được manifest cho service của mình, cấu hình probe và tài nguyên đúng, và giải thích được các chiến lược deploy. Thời lượng: ~90 phút.
:::

## Checklist hôm nay

<Task id="w7-10">Pod, Deployment, Service, Ingress, ConfigMap, Secret</Task>

<Task id="w7-11">Liveness/readiness/startup probe, resource requests/limits, HPA</Task>

<Task id="w7-12">Rolling update, blue-green, canary</Task>

## 1. Pod, Deployment, Service, Ingress, ConfigMap, Secret

### 1.1. Tư duy cốt lõi: khai báo trạng thái mong muốn

Bạn không ra lệnh "chạy container này trên máy kia". Bạn **khai báo** (declarative) bằng YAML: "tôi muốn 3 bản sao của image `ordering-api:3f2a91c`". **Control plane** (API server, scheduler, controller manager, etcd) liên tục so sánh trạng thái thực với trạng thái mong muốn và hành động để kéo về khớp — gọi là **reconciliation loop**. Pod chết → controller thấy chỉ còn 2 → tạo pod mới.

```
           kubectl apply -f deploy.yaml
                       │
                       v
  ┌──────────────── Control plane ────────────────┐
  │ API server ── etcd (lưu trạng thái mong muốn) │
  │ Scheduler (chọn node) · Controllers (reconcile)│
  └───────────────────────┬───────────────────────┘
                          │
        ┌─────────────────┼─────────────────┐
        v                 v                 v
     Node 1            Node 2            Node 3
   kubelet+pod       kubelet+pod       kubelet+pod
```

### 1.2. Các đối tượng chính

| Đối tượng | Là gì | Ví von |
|---|---|---|
| Pod | 1+ container chạy chung network/volume | Một "máy" nhỏ |
| Deployment | Quản lý N pod giống nhau + cập nhật phiên bản | Quản đốc |
| Service | IP/DNS ổn định trỏ tới nhóm pod | Tổng đài nội bộ |
| Ingress | Định tuyến HTTP từ ngoài vào Service | Lễ tân cổng chính |
| ConfigMap | Cấu hình không nhạy cảm | Bảng thông báo |
| Secret | Dữ liệu nhạy cảm (base64, nên mã hoá) | Két sắt |

- **Pod** là đơn vị nhỏ nhất. Pod có IP riêng nhưng **phù du**: chết là mất, pod mới có IP khác. Không bao giờ tạo pod trần cho app — luôn qua Deployment.
- **Deployment** tạo **ReplicaSet** (giữ đúng số pod), mỗi lần đổi template (image mới) tạo ReplicaSet mới và chuyển dần → rolling update, có lịch sử để rollback.
- **Service** chọn pod bằng **label selector**, cho DNS ổn định `ordering-api.<namespace>.svc.cluster.local` và cân bằng tải giữa các pod **đang ready**. Loại: `ClusterIP` (nội bộ, mặc định), `NodePort`, `LoadBalancer` (cloud cấp IP public).
- **Ingress** cần một **Ingress controller** (NGINX, Traefik, Azure Application Gateway) để hoạt động; định tuyến theo host/path, kết thúc TLS. (Gateway API là thế hệ kế tiếp của Ingress.)
- **ConfigMap/Secret** đưa vào pod qua biến môi trường hoặc mount thành file. Secret chỉ **base64-encoded**, không phải mã hoá — cần bật encryption at rest trong etcd, RBAC chặt, hoặc dùng External Secrets / CSI driver lấy từ Key Vault.

### 1.3. Manifest hoàn chỉnh cho Ordering API

```yaml
# configmap.yaml – cấu hình không nhạy cảm
apiVersion: v1
kind: ConfigMap
metadata:
  name: ordering-api-config
data:
  ASPNETCORE_ENVIRONMENT: "Production"
  Features__SendEmails: "true"
  OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel-collector.observability:4317"
---
# secret.yaml – thực tế KHÔNG commit file này; tạo bằng External Secrets/CSI từ Key Vault
apiVersion: v1
kind: Secret
metadata:
  name: ordering-api-secrets
type: Opaque
stringData:                       # stringData: K8s tự base64 khi lưu
  ConnectionStrings__Orders: "Server=sql;Database=Orders;User Id=app;Password=..."
  ConnectionStrings__Redis: "redis:6379,password=..."
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ordering-api
  labels: { app: ordering-api }
spec:
  replicas: 3
  revisionHistoryLimit: 5
  selector:
    matchLabels: { app: ordering-api }
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1          # tối đa thêm 1 pod vượt replicas khi cập nhật
      maxUnavailable: 0    # không bao giờ giảm dưới 3 pod ready
  template:
    metadata:
      labels: { app: ordering-api }
    spec:
      securityContext:
        runAsNonRoot: true
      terminationGracePeriodSeconds: 30
      containers:
        - name: api
          image: ghcr.io/hoon/ordering-api:3f2a91c   # tag bất biến theo commit
          ports:
            - containerPort: 8080
          envFrom:
            - configMapRef: { name: ordering-api-config }
            - secretRef: { name: ordering-api-secrets }
          resources:
            requests: { cpu: "250m", memory: "256Mi" }
            limits:   { memory: "512Mi" }
          startupProbe:
            httpGet: { path: /health/live, port: 8080 }
            periodSeconds: 5
            failureThreshold: 24          # cho tối đa 120 giây để khởi động
          livenessProbe:
            httpGet: { path: /health/live, port: 8080 }
            periodSeconds: 10
            failureThreshold: 3
          readinessProbe:
            httpGet: { path: /health/ready, port: 8080 }
            periodSeconds: 5
            failureThreshold: 2
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
---
apiVersion: v1
kind: Service
metadata:
  name: ordering-api
spec:
  type: ClusterIP
  selector: { app: ordering-api }     # khớp label của pod
  ports:
    - port: 80          # port của Service
      targetPort: 8080  # port container
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: ordering-api
spec:
  ingressClassName: nginx
  tls:
    - hosts: [api.example.com]
      secretName: api-example-tls
  rules:
    - host: api.example.com
      http:
        paths:
          - path: /orders
            pathType: Prefix
            backend:
              service: { name: ordering-api, port: { number: 80 } }
```

Luồng một request:

```
 Internet → Ingress controller (TLS, host/path) → Service ordering-api (ClusterIP)
          → chọn 1 pod READY theo label app=ordering-api → container :8080
```

Lệnh thường dùng:

```bash
kubectl apply -f k8s/                         # áp toàn bộ manifest
kubectl get pods -l app=ordering-api -o wide  # xem pod
kubectl describe pod <tên-pod>                # xem event: lỗi pull image, probe fail, OOMKilled
kubectl logs -f deploy/ordering-api           # log
kubectl rollout status deploy/ordering-api    # theo dõi cập nhật
kubectl rollout undo deploy/ordering-api      # rollback về revision trước
kubectl port-forward svc/ordering-api 8080:80 # gọi thử từ máy
```

## 2. Probe, resource requests/limits, HPA

### 2.1. Ba loại probe

| Probe | Câu hỏi | Fail thì sao |
|---|---|---|
| Startup | Đã khởi động xong chưa? | Chưa xong thì tạm hoãn 2 probe kia; quá ngưỡng → restart |
| Liveness | Process còn "sống" không? | **Restart** container |
| Readiness | Có nhận traffic được không? | **Rút khỏi Service**, không restart |

Nguyên tắc vàng:
- **Liveness phải nhẹ và chỉ kiểm bản thân process** (event loop còn chạy, không deadlock). **Không kiểm DB/Redis trong liveness**: DB chậm 30 giây → mọi pod fail liveness → K8s restart hàng loạt → khi DB hồi, các pod đang khởi động lại → sự cố lan rộng (cascading failure).
- **Readiness** có thể kiểm dependency thiết yếu: DB không kết nối được → pod tạm không nhận request. Nhưng cẩn thận: nếu **mọi** pod cùng not-ready vì DB chết, Service không còn endpoint → client nhận lỗi kết nối thay vì 503 có ý nghĩa. Nhiều team chỉ để readiness kiểm "app đã warm up xong" và để circuit breaker xử lý DB.
- **Startup** cho app khởi động chậm (migrate, warm cache) để liveness không giết nó giữa chừng.

### 2.2. Health check trong ASP.NET Core

```csharp
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHealthChecks()
    // Tag "live": chỉ kiểm process, luôn rẻ
    .AddCheck("self", () => HealthCheckResult.Healthy(), tags: ["live"])
    // Tag "ready": dependency (package AspNetCore.HealthChecks.SqlServer / .Redis)
    .AddSqlServer(builder.Configuration.GetConnectionString("Orders")!, tags: ["ready"])
    .AddRedis(builder.Configuration.GetConnectionString("Redis")!, tags: ["ready"]);

var app = builder.Build();

app.MapHealthChecks("/health/live", new HealthCheckOptions
{
    Predicate = c => c.Tags.Contains("live")
});
app.MapHealthChecks("/health/ready", new HealthCheckOptions
{
    Predicate = c => c.Tags.Contains("ready")
});

app.Run();
```

### 2.3. Graceful shutdown

Khi rolling update, K8s gửi `SIGTERM` cho pod cũ và đồng thời gỡ pod khỏi endpoint của Service — hai việc này **không đồng bộ**, nên vài giây đầu pod vẫn có thể nhận request. ASP.NET Core nhận `SIGTERM` → ngừng nhận kết nối mới, chờ request đang chạy xong (mặc định `HostOptions.ShutdownTimeout` 30 giây từ .NET 8). Thực tế hay thêm `preStop` sleep vài giây để Ingress/kube-proxy kịp cập nhật — nhưng image chiseled không có `sleep`, nên dùng `lifecycle.preStop.sleep` (tính năng native của K8s mới) hoặc delay trong app qua `IHostApplicationLifetime.ApplicationStopping`.

### 2.4. Requests và limits

- **requests**: lượng tài nguyên **đặt chỗ**. Scheduler dùng nó để chọn node (node phải còn đủ requests). Cũng là mốc để HPA tính phần trăm CPU.
- **limits**: trần. Vượt **memory limit** → container bị **OOMKilled**. Vượt **CPU limit** → bị **throttle** (chạy chậm lại), không bị giết.

| | CPU | Memory |
|---|---|---|
| Đơn vị | `250m` = 0,25 core | `256Mi` |
| Vượt limit | Bị throttle | OOMKilled, restart |
| Khuyến nghị | Đặt requests; limit tuỳ chọn | requests = mức thường, limit có đệm |

Lưu ý riêng cho .NET:
- .NET **nhận biết cgroup**: `Environment.ProcessorCount` và heap GC tính theo limit của container. GC mặc định dùng tối đa ~75% memory limit cho heap.
- **Server GC** tạo heap cho mỗi core → tốn RAM. Pod nhỏ (≤ 1 CPU) có thể dùng Workstation GC hoặc bật `DOTNET_GCHeapAffinitizeMask`/`GCHeapCount`; .NET 9 mặc định bật **DATAS** (Dynamic Adaptation To Application Sizes) cho Server GC giúp giảm RAM.
- CPU limit quá thấp → khởi động chậm (JIT tốn CPU) → startup probe fail. Đó là lý do nhiều team không đặt CPU limit, chỉ đặt requests.

### 2.5. HPA – Horizontal Pod Autoscaler

HPA tự tăng/giảm số pod dựa trên metric (CPU, memory, hoặc custom metric như độ dài queue qua KEDA).

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ordering-api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ordering-api
  minReplicas: 3
  maxReplicas: 20
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70     # % so với requests.cpu
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300   # chờ 5 phút ổn định mới giảm, tránh dao động
```

Công thức: `desired = ceil(current × currentMetric / targetMetric)`. Ví dụ 3 pod đang 140% CPU so với requests, mục tiêu 70% → `ceil(3 × 140/70) = 6` pod.

::: warning Bẫy HPA
- Không đặt `requests.cpu` → HPA theo CPU không hoạt động.
- Scale theo memory với .NET thường không hiệu quả: GC không trả RAM ngay nên số pod không giảm.
- Consumer đọc queue nên scale theo **độ dài queue** (KEDA) thay vì CPU.
- Scale API nhưng DB không scale được → chỉ dời điểm nghẽn. Kiểm connection pool: 20 pod × pool 100 = 2.000 kết nối tới SQL Server.
:::

## 3. Rolling update, blue-green, canary

### 3.1. Rolling update (mặc định của Deployment)

Thay dần pod cũ bằng pod mới, điều khiển bởi `maxSurge` và `maxUnavailable`. Với replicas 3, surge 1, unavailable 0:

```
 t0: v1 v1 v1
 t1: v1 v1 v1 v2(đang start)     ← thêm 1 pod mới
 t2: v1 v1 v2                    ← v2 ready → bỏ 1 v1
 t3: v1 v1 v2 v2(start) → v1 v2 v2 → ... → v2 v2 v2
```

Pod mới chỉ được tính là sẵn sàng khi **readiness** pass → readiness probe đúng là điều kiện để rolling update không downtime. Rollback: `kubectl rollout undo`.

Điều kiện bắt buộc: v1 và v2 **cùng chạy** một lúc → API, message, schema DB phải **tương thích ngược**. Đổi schema dùng **expand–contract**: (1) thêm cột mới, code ghi cả hai; (2) migrate dữ liệu; (3) code chỉ đọc cột mới; (4) bản sau mới xoá cột cũ.

### 3.2. Blue-green

Dựng đầy đủ môi trường mới (green) song song môi trường đang chạy (blue), test green, rồi **chuyển toàn bộ traffic một lần** (đổi selector của Service, đổi slot trên Azure App Service, hoặc đổi trọng số load balancer).

```yaml
# Service trỏ vào màu đang "live"; đổi version: blue → green để chuyển traffic
spec:
  selector:
    app: ordering-api
    version: green
```

Rollback = chuyển selector về blue (tức thì). Đánh đổi: tốn gấp đôi tài nguyên trong lúc chuyển; DB dùng chung vẫn phải tương thích cả hai phiên bản.

### 3.3. Canary

Cho một **phần nhỏ** traffic (1% → 5% → 25% → 100%) vào phiên bản mới, theo dõi metric (tỉ lệ lỗi 5xx, latency p99, metric nghiệp vụ như tỉ lệ thanh toán thành công), tự động dừng/rollback nếu xấu đi. Thực hiện bằng Ingress NGINX (annotation canary-weight), service mesh (Istio, Linkerd), Argo Rollouts, Flagger.

```yaml
# Ingress NGINX: Ingress thứ hai đánh dấu canary, nhận 10% traffic
metadata:
  name: ordering-api-canary
  annotations:
    nginx.ingress.kubernetes.io/canary: "true"
    nginx.ingress.kubernetes.io/canary-weight: "10"
```

### 3.4. So sánh

| | Rolling | Blue-green | Canary |
|---|---|---|---|
| Tài nguyên thêm | Ít (surge) | Gấp đôi | Ít |
| Tốc độ rollback | Vài phút | Tức thì | Nhanh (chỉ % nhỏ bị ảnh hưởng) |
| Rủi ro lộ lỗi | Dần dần, mọi user | Mọi user sau khi chuyển | Chỉ nhóm nhỏ |
| Độ phức tạp | Thấp | Trung bình | Cao (cần metric, routing) |

Bổ trợ: **feature flag** tách "deploy" khỏi "release" — code mới có thể lên production nhưng tắt, bật dần cho từng nhóm user mà không cần deploy lại.

::: tip Trả lời phỏng vấn
"Mặc định tôi dùng rolling update với readiness đúng và migration tương thích ngược. Với thay đổi rủi ro cao (thanh toán) tôi dùng canary có tiêu chí tự động rollback theo tỉ lệ lỗi và latency, kết hợp feature flag. Blue-green phù hợp khi cần rollback tức thì và có ngân sách tài nguyên, ví dụ deployment slot trên App Service."
:::

## Tự kiểm tra

<details class="qa"><summary>Pod chết thì chuyện gì xảy ra? Vì sao không gọi thẳng IP của pod?</summary>

ReplicaSet của Deployment thấy số pod thấp hơn mong muốn và tạo pod mới (có thể ở node khác, IP khác). Vì IP pod thay đổi, client gọi qua Service (DNS + virtual IP ổn định), Service tự cập nhật danh sách endpoint là các pod đang ready.

</details>

<details class="qa"><summary>Đặt kiểm tra DB trong liveness probe thì có vấn đề gì?</summary>

DB chậm/chết → mọi pod fail liveness → K8s restart toàn bộ → restart không chữa được DB, lại làm mất capacity và tạo bão kết nối khi DB hồi (cascading failure). Liveness chỉ kiểm process; dependency đặt ở readiness (hoặc để circuit breaker xử lý).

</details>

<details class="qa"><summary>Requests và limits khác nhau thế nào? Vượt limit thì sao?</summary>

Requests là mức đặt chỗ dùng để scheduling và làm mốc cho HPA; limits là trần. Vượt CPU limit → bị throttle (chậm); vượt memory limit → OOMKilled và restart. .NET đọc cgroup nên GC heap và `ProcessorCount` tính theo limit.

</details>

<details class="qa"><summary>Rolling update có thể gây downtime không? Làm sao tránh?</summary>

Có, nếu: readiness probe sai (pod nhận traffic khi chưa sẵn sàng), không graceful shutdown (request đang chạy bị cắt), `maxUnavailable` quá cao, hoặc schema DB/API không tương thích ngược. Tránh bằng: readiness đúng, xử lý SIGTERM + preStop delay, `maxUnavailable: 0`, migration expand–contract, PodDisruptionBudget.

</details>

<details class="qa"><summary>Khi nào chọn canary thay vì blue-green?</summary>

Canary khi muốn giới hạn số user bị ảnh hưởng nếu có lỗi và có hệ thống metric/routing đủ tốt để đánh giá tự động. Blue-green khi cần rollback tức thì toàn bộ, test được môi trường mới trước khi nhận traffic, và chấp nhận tốn gấp đôi tài nguyên. Cả hai đều yêu cầu DB tương thích hai phiên bản.

</details>

<details class="qa"><summary>Secret của Kubernetes có an toàn không?</summary>

Mặc định chỉ base64 — ai có quyền đọc Secret hoặc truy cập etcd là đọc được. Cần: bật encryption at rest, RBAC tối thiểu, không commit manifest chứa secret, dùng External Secrets Operator hoặc Secrets Store CSI driver lấy từ Azure Key Vault, workload identity thay cho mật khẩu.

</details>

## Nhớ nhanh

- K8s là declarative + reconciliation loop: khai báo mong muốn, controller kéo thực tế về khớp.
- Deployment → ReplicaSet → Pod; Service cho DNS ổn định tới pod ready; Ingress định tuyến HTTP từ ngoài.
- Secret chỉ base64; dùng Key Vault + External Secrets/CSI.
- Liveness nhẹ (không DB) → restart; readiness → rút khỏi Service; startup → cho app khởi động chậm.
- Requests để scheduling/HPA; vượt memory limit → OOMKilled; CPU → throttle.
- HPA cần requests.cpu; consumer queue scale bằng KEDA theo độ dài queue.
- Rolling (mặc định, cần tương thích ngược) · Blue-green (rollback tức thì, x2 tài nguyên) · Canary (% nhỏ, cần metric).
- Đổi schema: expand–contract; tách deploy khỏi release bằng feature flag.

[← Về Tuần 7](/weeks/week-7)
