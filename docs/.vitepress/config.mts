import { defineConfig } from 'vitepress'

const weeks = [
  ['1', 'C# & .NET Runtime'],
  ['2', 'ASP.NET Core'],
  ['3', 'Dữ liệu: EF Core, SQL, Cache'],
  ['4', 'Kiến trúc & Thiết kế'],
  ['5', 'Hệ thống phân tán'],
  ['6', 'System Design & Hiệu năng'],
  ['7', 'Testing, DevOps & Bảo mật'],
]

// Tên bài học từng ngày (mỗi ngày là 1 trang: /weeks/week-N-day-D)
const days: Record<string, string[]> = {"1": ["CLR & kiểu dữ liệu", "Bộ nhớ & GC", "Span & hiệu năng", "async/await", "Threading", "C# hiện đại & LINQ", "Ôn tập"], "2": ["Hosting & Pipeline", "Dependency Injection", "Controllers & Minimal API", "Bảo mật", "API chất lượng production", "Logging & HttpClient", "Ôn tập"], "3": ["EF Core cơ bản sâu", "Hiệu năng EF Core", "SQL Server: index", "Transaction", "Dapper & thiết kế DB", "Cache", "Ôn tập"], "4": ["SOLID", "Design patterns", "Clean Architecture", "DDD", "CQRS & MediatR", "Monolith vs Microservices", "Ôn tập"], "5": ["Messaging", "Outbox & Inbox", "Saga", "Resilience", "Giao tiếp giữa service", "Observability", "Ôn tập"], "6": ["Khung trả lời system design", "Các khối xây dựng", "Luyện đề 1 & 2", "Luyện đề 3 & 4", "Đo hiệu năng .NET", "Tối ưu", "Ôn tập"], "7": ["Unit test", "Integration test", "Docker", "Kubernetes cơ bản", "CI/CD", "Bảo mật", "Ôn tập"]}

export default defineConfig({
  lang: 'vi-VN',
  title: '.NET Knowledge Base',
  description: 'Tài liệu kiến thức .NET: C#, ASP.NET Core, EF Core, SQL Server, kiến trúc và system design',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['meta', { name: 'theme-color', content: '#512bd4' }],
    // Cloudflare chưa bật "Always Use HTTPS" cho zone → tự chuyển http sang https
    ['script', {}, "if(location.protocol==='http:'&&location.hostname==='senior.tanninh.id.vn')location.replace('https://'+location.host+location.pathname+location.search+location.hash)"],
  ],
  themeConfig: {
    nav: [
      { text: 'Học', link: '/' },
      { text: 'Bài đọc', link: '/roadmap' },
      { text: 'Flashcard', link: '/flashcards' },
      { text: 'Tiến độ', link: '/progress' },
    ],
    sidebar: [
      { text: 'Bắt đầu', items: [
        { text: '🦉 Học kiểu Duolingo', link: '/' },
        { text: 'Tổng quan tài liệu', link: '/roadmap' },
        { text: 'Tiến độ của tôi', link: '/progress' },
        { text: 'Flashcard ôn ngắt quãng', link: '/flashcards' },
      ]},
      ...weeks.map(([n, t]) => ({
        text: `Tuần ${n} – ${t}`,
        collapsed: true,
        items: [
          { text: 'Tổng quan & câu hỏi ôn tập', link: `/weeks/week-${n}` },
          ...days[n].map((d, i) => ({ text: `Ngày ${i + 1} – ${d}`, link: `/weeks/week-${n}-day-${i + 1}` })),
        ],
      })),
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3], label: 'Trên trang này' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/leesanhoon/senior-dotnet-roadmap' }],
    lastUpdated: { text: 'Cập nhật' },
    docFooter: { prev: 'Trang trước', next: 'Trang sau' },
    darkModeSwitchLabel: 'Giao diện',
    returnToTopLabel: 'Lên đầu trang',
    sidebarMenuLabel: 'Menu',
    footer: { message: 'Tài liệu kiến thức .NET', copyright: 'senior.tanninh.id.vn' },
  },
})
