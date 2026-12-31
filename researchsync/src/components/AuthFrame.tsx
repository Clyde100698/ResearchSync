import { BookCheck } from "lucide-react";

export function AuthFrame({ title, subtitle, children, wide, size }: {
  title: string; subtitle: string; children: React.ReactNode; wide?: boolean; size?: "xl";
}) {
  const xl = size === "xl";
  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 p-3 sm:p-4">
      <header className="mx-auto flex w-full max-w-5xl items-center gap-2 py-1">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-white">
          <BookCheck className="h-4 w-4" />
        </div>
        <span className="text-sm font-bold tracking-tight text-gray-900">ResearchSync</span>
      </header>

      <main className={`mx-auto w-full ${xl ? "my-3 max-w-4xl" : wide ? "my-8 max-w-md" : "my-8 max-w-sm"}`}>
        <div className={`rounded-xl border border-gray-200 bg-white shadow-sm ${xl ? "p-5 sm:px-8 sm:py-6" : "p-5 sm:p-6"}`}>
          <div className={`text-center ${xl ? "pb-3" : "pb-4"}`}>
            <div className={`mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary ${xl ? "hidden sm:flex" : ""}`}>
              <BookCheck className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-gray-900 sm:text-2xl">{title}</h2>
            <p className="mt-1 text-sm text-gray-500">{subtitle}</p>
          </div>
          {children}
          <div className={`border-t border-gray-100 pt-3 text-center ${xl ? "mt-4" : "mt-5"}`}>
            <p className="text-xs font-medium text-gray-500">Central Philippines State University • Main Campus</p>
            <p className="text-[10px] text-gray-400">AI-Assisted Research Title Checking &amp; Adviser Communication</p>
          </div>
        </div>
      </main>

      <footer className="mx-auto w-full max-w-5xl py-1 text-center text-[11px] text-gray-400">
        &copy; {new Date().getFullYear()} ResearchSync
      </footer>
    </div>
  );
}
