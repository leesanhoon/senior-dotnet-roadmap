import { defineConfig } from 'vitepress'

const weeks = [
  ['1', 'C# & .NET Runtime'],
  ['2', 'ASP.NET Core'],
  ['3', 'Dữ liệu: EF Core, SQL, Cache'],
  ['4', 'Kiến trúc & Thiết kế'],
  ['5', 'Hệ thống phân tán'],
  ['6', 'System Design & Hiệu năng'],
  ['7', 'Testing, DevOps & Bảo mật'],
  ['8', 'Phỏng vấn thử & Kỹ năng Senior'],
]

// Tên bài học từng ngày (mỗi ngày là 1 trang: /weeks/week-N-day-D)
const days: Record<string, string[]> = {"1": ["CLR & kiểu dữ liệu", "Bộ nhớ & GC", "Span & hiệu năng", "async/await", "Threading", "C# hiện đại & LINQ", "Ôn tập"], "2": ["Hosting & Pipeline", "Dependency Injection", "Controllers & Minimal API", "Bảo mật", "API chất lượng production", "Logging & HttpClient", "Ôn tập"], "3": ["EF Core cơ bản sâu", "Hiệu năng EF Core", "SQL Server: index", "Transaction", "Dapper & thiết kế DB", "Cache", "Ôn tập"], "4": ["SOLID", "Design patterns", "Clean Architecture", "DDD", "CQRS & MediatR", "Monolith vs Microservices", "Ôn tập"], "5": ["Messaging", "Outbox & Inbox", "Saga", "Resilience", "Giao tiếp giữa service", "Observability", "Ôn tập"], "6": ["Khung trả lời system design", "Các khối xây dựng", "Luyện đề 1 & 2", "Luyện đề 3 & 4", "Đo hiệu năng .NET", "Tối ưu", "Ôn tập"], "7": ["Unit test", "Integration test", "Docker", "Kubernetes cơ bản", "CI/CD", "Bảo mật", "Ôn tập"], "8": ["Kỹ năng Senior", "Mock interview kỹ thuật 1", "Mock interview kỹ thuật 2", "Mock system design", "Hoàn thiện capstone", "Hồ sơ & câu hỏi ngược", "Tổng ôn"]}

export default defineConfig({
  lang: 'vi-VN',
  title: 'Senior .NET',
  description: 'Lộ trình 8 tuần ôn tập phỏng vấn Senior .NET Developer',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['meta', { name: 'theme-color', content: '#512bd4' }],
    // Cloudflare chưa bật "Always Use HTTPS" cho zone → tự chuyển http sang https
    ['script', {}, "if(location.protocol==='http:'&&location.hostname==='senior.tanninh.id.vn')location.replace('https://'+location.host+location.pathname+location.search+location.hash)"],
  ],
  themeConfig: {
    nav: [
      { text: 'Lộ trình', link: '/roadmap' },
      { text: 'Tiến độ', link: '/progress' },
      { text: 'Flashcard', link: '/flashcards' },
      { text: 'Phỏng vấn', items: [
        { text: 'System Design', link: '/interview/system-design' },
        { text: 'Behavioral (STAR)', link: '/interview/behavioral' },
        { text: 'Dự án thực hành', link: '/interview/capstone' },
      ]},
      { text: 'Nhật ký', link: '/journal/' },
    ],
    sidebar: [
      { text: 'Bắt đầu', items: [
        { text: 'Tổng quan lộ trình', link: '/roadmap' },
        { text: 'Tiến độ của tôi', link: '/progress' },
        { text: 'Flashcard ôn ngắt quãng', link: '/flashcards' },
      ]},
      ...weeks.map(([n, t]) => ({
        text: `Tuần ${n} – ${t}`,
        collapsed: true,
        items: [
          { text: 'Tổng quan & câu hỏi phỏng vấn', link: `/weeks/week-${n}` },
          ...days[n].map((d, i) => ({ text: `Ngày ${i + 1} – ${d}`, link: `/weeks/week-${n}-day-${i + 1}` })),
        ],
      })),
      { text: 'Phỏng vấn', items: [
        { text: 'System Design', link: '/interview/system-design' },
        { text: 'Behavioral (STAR)', link: '/interview/behavioral' },
        { text: 'Dự án thực hành (capstone)', link: '/interview/capstone' },
      ]},
      { text: 'Nhật ký học', link: '/journal/' },
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'Trên trang này' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/leesanhoon/senior-dotnet-roadmap' }],
    lastUpdated: { text: 'Cập nhật' },
    docFooter: { prev: 'Trang trước', next: 'Trang sau' },
    darkModeSwitchLabel: 'Giao diện',
    returnToTopLabel: 'Lên đầu trang',
    sidebarMenuLabel: 'Menu',
    footer: { message: 'Tự ôn tập – Senior .NET trong 8 tuần', copyright: 'senior.tanninh.id.vn' },
  },
})
