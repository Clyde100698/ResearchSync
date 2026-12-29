import { BookCheck } from "lucide-react";

export function Logo({ subtitle = "Title Checking System" }: { subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-white">
        <BookCheck className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <h1 className="truncate text-xs leading-tight font-bold text-gray-900">ResearchSync</h1>
        <p className="truncate text-[10px] leading-tight text-gray-500">{subtitle}</p>
      </div>
    </div>
  );
}
