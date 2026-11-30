interface TravlumeBrandProps {
  variant?: "light" | "dark";
  showSubtitle?: boolean;
  className?: string;
}

export function TravlumeBrand({
  variant = "light",
  showSubtitle = true,
  className = "",
}: TravlumeBrandProps) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {/* Brand Icon / Logo Mark */}
      <div className="relative h-10 w-10 rounded-xl bg-[#243354] border border-[#D9B68F]/40 flex items-center justify-center shadow-sm overflow-hidden flex-shrink-0">
        <span className="font-extrabold text-base tracking-tighter text-[#D9B68F]">
          LC
        </span>
        <div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#D9B68F] to-[#C59B6D]" />
      </div>

      {/* Typography */}
      <div className="flex flex-col">
        <div className="flex items-center gap-1.5 leading-none">
          <span
            className={`font-extrabold text-xl tracking-tight ${variant === "dark" ? "text-[#F8FAFC]" : "text-[#243354]"
              }`}
          >
            Lume
          </span>
          <span
            className={`text-xs font-semibold px-1.5 py-0.5 rounded border tracking-wide ${variant === "dark"
                ? "bg-[#243354] text-[#D9B68F] border-[#334155]"
                : "bg-[#F5EBE0] text-[#243354] border-[#D9B68F]/40"
              }`}
          >
            Connect
          </span>
        </div>
        {showSubtitle && (
          <span
            className={`text-[10px] tracking-wider font-semibold uppercase mt-1 ${variant === "dark" ? "text-[#CBD5E1]" : "text-[#64748B]"
              }`}
          >
            Enterprise Super Admin
          </span>
        )}
      </div>
    </div>
  );
}
