import React from "react";

export function LifeOSMark({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const dotSize =
    size === "lg" ? "h-3.5 w-3.5" : size === "sm" ? "h-2 w-2" : "h-2.5 w-2.5";
  const gap = size === "lg" ? "gap-2" : size === "sm" ? "gap-1" : "gap-1.5";
  return (
    <span className={`inline-grid grid-cols-2 ${gap}`} aria-hidden="true">
      <span className={`${dotSize} rounded-full bg-[#38BDF8]`} />
      <span className={`${dotSize} rounded-full bg-[#0F172A]`} />
      <span className={`${dotSize} rounded-full bg-[#0F172A]`} />
      <span className={`${dotSize} rounded-full bg-[#0F172A]`} />
    </span>
  );
}

export function LifeOSLogo({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LifeOSMark size={size === "sm" ? "sm" : "md"} />
      <span className="text-[17px] font-semibold tracking-tight text-ink">LifeOS</span>
    </span>
  );
}
